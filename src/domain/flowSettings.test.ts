import { describe, expect, it } from 'vitest'
import { advancedErrors, createFlow, defaultsFor, diffFlow, newFlowSettings, resetAllBlocked, resetAllToDefault, restoreBlocked, restoredSettings, saveFlow, validateFlow } from './flowSettings'
import type { Flow, FlowSettings, RegistryEntry, RiskScores } from './types'
import { fx } from '@/lib/ids'

const NOW = new Date('2026-10-20T02:00:00.000Z')
const OWNER = { userId: fx('USR-2026-0002'), fullName: 'Tan Mei Ling' }
const W4: Pick<RegistryEntry, 'code' | 'phases' | 'configurableChecks'> = { code: 'W4', phases: ['ID_CAPTURE', 'LIVENESS_CHECK', 'RISK_ASSESSMENT'], configurableChecks: ['FACE_MATCH', 'LIVENESS'] }
const W1: typeof W4 = { code: 'W1', phases: ['ID_CAPTURE', 'SELFIE_CAPTURE', 'LIVENESS_CHECK'], configurableChecks: ['FACE_MATCH', 'LIVENESS'] }

const complete = (s: FlowSettings): FlowSettings => ({ ...s, acceptedDocuments: ['MYKAD'] })
const draft = () => createFlow({ flowId: fx('FLW-0009'), project: { projectId: fx('PRJ-0001'), merchantId: fx('MER-0001') } }, { name: ' Malaysian onboarding ', description: '' }, W4, NOW, OWNER)
const active = (): Flow => ({ ...draft(), status: 'ACTIVE', revision: 2, settings: complete(draft().settings) })
const fields = (e: { field: string }[]) => e.map((x) => x.field)

describe('new flow (DEC-50, OQ-19)', () => {
  it('Given a new W4 flow, then Draft, no revision, Standard presets, 3 retries, no cooldown and risk on', () => {
    const f = draft()
    expect(f).toMatchObject({ name: 'Malaysian onboarding', status: 'DRAFT', revision: 0, workflowVersion: 'W4' })
    expect(f.settings.checks.LIVENESS).toEqual({ threshold: { preset: 'STANDARD' } })
    expect(f.settings.retries).toEqual({ DOCUMENT: 3, SELFIE: 3, LIVENESS: 3 }) // DEC-108
    expect(f.settings.cooldownMin).toBe(0)
    expect(f.settings.unsuccessfulCooldownMin).toBe(0) // DEC-26: a new session at once
    expect(f.settings.risk).toEqual({ enabled: true, minimums: { EXIF: 50, NOISE: 50, EMAIL_VALIDITY: 50, OSINT: 50 } }) // DEC-107, OQ-34
    expect(newFlowSettings(W1).risk).toBeUndefined()
  })

  it('Given accepted documents is an open question (OQ-19), then it starts empty and is required; session expiry is not a flow setting (DEC-50)', () => {
    expect(fields(validateFlow(draft(), W4))).toEqual(['acceptedDocuments'])
    expect(draft().settings).not.toHaveProperty('sessionExpiryMin')
  })
})

describe('validation (DEC-53)', () => {
  it('Given Advanced values out of order or range, then the FRS messages', () => {
    const s = complete(draft().settings)
    s.checks.FACE_MATCH.threshold = { preset: 'ADVANCED', autoReject: 90, autoPass: 80 }
    s.checks.LIVENESS.threshold = { preset: 'ADVANCED', autoReject: Number.NaN, autoPass: 120 }
    expect(validateFlow({ name: 'x', settings: s }, W4).map((e) => e.message)).toEqual([
      'Auto-Reject threshold must be lower than Auto-Pass threshold',
      'Auto-Reject threshold is required',
      'Value must be between 0.00 and 100.00',
    ])
  })

  it('Given retries outside 1–5 or a negative cooldown, then errors per phase; Selfie only for W1 (OQ-03, DEC-108)', () => {
    const s = complete(draft().settings)
    s.retries = { DOCUMENT: 0, SELFIE: 9, LIVENESS: 6 }
    s.cooldownMin = -1
    s.unsuccessfulCooldownMin = 1.5
    expect(fields(validateFlow({ name: 'x', settings: s }, W4))).toEqual(['retries.DOCUMENT', 'retries.LIVENESS', 'cooldownMin', 'unsuccessfulCooldownMin']) // W4 has no selfie step
    expect(fields(validateFlow({ name: 'x', settings: s }, W1))).toEqual(['retries.DOCUMENT', 'retries.SELFIE', 'retries.LIVENESS', 'cooldownMin', 'unsuccessfulCooldownMin'])
  })
})

describe('risk minimums (DEC-107)', () => {
  const ready = (minimums: RiskScores): Pick<Flow, 'name' | 'settings'> => ({
    name: 'x',
    settings: { ...newFlowSettings(W4), acceptedDocuments: ['MYKAD'], risk: { enabled: true, minimums } },
  })
  const custom = { EXIF: 40, NOISE: 60, EMAIL_VALIDITY: 50, OSINT: 30 }

  it('Given W4 (fixed minimums), then changing one is refused; W5 (per flow) may set each', () => {
    expect(validateFlow(ready(custom), { ...W4, riskMinimumsPerFlow: false })).toEqual([{ field: 'risk', message: 'Risk minimums are fixed for this workflow version' }])
    expect(validateFlow(ready(custom), { ...W4, riskMinimumsPerFlow: true })).toEqual([])
  })

  it('Given a minimum outside 0–100 or not whole, then that category errors', () => {
    expect(validateFlow(ready({ ...custom, NOISE: 101, OSINT: 2.5 }), { ...W4, riskMinimumsPerFlow: true }).map((e) => e.field)).toEqual(['risk.minimums.NOISE', 'risk.minimums.OSINT'])
  })

  it('Given a changed minimum, then the history names the category', () => {
    const base = ready({ EXIF: 50, NOISE: 50, EMAIL_VALIDITY: 50, OSINT: 50 })
    expect(diffFlow({ ...base, description: '' }, { ...ready(custom), description: '' }).map((c) => `${c.field}: ${c.from} → ${c.to}`)).toEqual([
      'risk.minimums.EXIF: 50 → 40',
      'risk.minimums.NOISE: 50 → 60',
      'risk.minimums.OSINT: 50 → 30',
    ])
  })
})

describe('Advanced is Super admin only (DEC-19)', () => {
  const base = complete(draft().settings)
  const adv = (autoReject: number, autoPass: number): FlowSettings => ({ ...base, checks: { ...base.checks, FACE_MATCH: { threshold: { preset: 'ADVANCED', autoReject, autoPass } } } })

  it('Given a merchant user, when choosing Advanced, then refused; Super admin may', () => {
    expect(advancedErrors(base, adv(80, 92), false)[0]).toEqual({ field: 'checks.FACE_MATCH.threshold', message: 'Only Super admin can set Advanced thresholds' })
    expect(advancedErrors(base, adv(80, 92), true)).toEqual([])
  })

  it('Given Advanced set by the platform, then a merchant user may keep it or switch back to a preset, but not change the numbers', () => {
    const set = adv(80, 92)
    expect(advancedErrors(set, set, false)).toEqual([])
    expect(advancedErrors(set, base, false)).toEqual([])
    expect(advancedErrors(set, adv(80, 93), false)).toHaveLength(1)
  })

  it('Given Advanced numbers an earlier revision holds, when a merchant user restores them, then allowed; other numbers are not (DEC-118)', () => {
    const r2 = adv(82, 93)
    expect(advancedErrors(base, r2, false, [base, r2])).toEqual([])
    expect(advancedErrors(base, adv(82, 94), false, [base, r2])).toHaveLength(1)
  })
})

describe('save with revision (DEC-51, DEC-52)', () => {
  const ctx = { entry: W4, canSetAdvanced: false, reason: '' }

  it('Given a Draft, then it saves without a reason and without a revision, even when incomplete', () => {
    const f = draft()
    const r = saveFlow(f, { ...f, description: 'Malaysians with MyKad' }, ctx, NOW, OWNER)
    expect('flow' in r && r.flow.revision).toBe(0)
  })

  it('Given an Active flow, when saved without a 10-character reason, then refused', () => {
    const f = active()
    const next = { ...f, settings: { ...f.settings, cooldownMin: 60 } }
    const r = saveFlow(f, next, { ...ctx, reason: 'too short' }, NOW, OWNER)
    expect('errors' in r && fields(r.errors)).toEqual(['reason'])
  })

  it('Given an Active flow with a reason, then the next revision and old → new changes', () => {
    const f = active()
    const settings = { ...f.settings, checks: { ...f.settings.checks, LIVENESS: { threshold: { preset: 'HIGH' as const } } }, retries: { ...f.settings.retries, DOCUMENT: 2 } }
    const r = saveFlow(f, { ...f, settings }, { ...ctx, reason: 'Tighten liveness after spoof attempts' }, NOW, OWNER)
    if (!('flow' in r)) throw new Error(JSON.stringify(r.errors))
    expect(r.flow.revision).toBe(3)
    expect(r.changes).toEqual([
      { field: 'checks.LIVENESS.threshold', from: 'Standard (reject < 70, approve ≥ 85)', to: 'High (reject < 80, approve ≥ 92)' },
      { field: 'retries.DOCUMENT', from: '3', to: '2' },
    ])
  })

  it('Given no changes, or a retiring flow, then nothing is saved', () => {
    const f = active()
    expect(fields((saveFlow(f, f, { ...ctx, reason: 'nothing changed here' }, NOW, OWNER) as { errors: [] }).errors)).toEqual(['form'])
    expect(fields((saveFlow({ ...f, status: 'RETIRING' }, f, ctx, NOW, OWNER) as { errors: [] }).errors)).toEqual(['status'])
  })

  it('Given a diff, then accepted documents compare as a set', () => {
    const f = active()
    expect(diffFlow(f, { ...f, settings: { ...f.settings, acceptedDocuments: ['PASSPORT', 'MYKAD'] } })).toEqual([{ field: 'acceptedDocuments', from: 'MYKAD', to: 'MYKAD, PASSPORT' }])
  })
})

describe('version history: restore a revision (DEC-118)', () => {
  it('Given a revision with other settings, then Restore puts them in the form; with the same settings, Restore is disabled with the reason', () => {
    const current = complete(newFlowSettings(W4))
    const r1 = { settings: { ...current, checks: { FACE_MATCH: { threshold: { preset: 'LOW' as const } }, LIVENESS: { threshold: { preset: 'LOW' as const } } } } }
    expect(restoredSettings(r1, W4).checks.FACE_MATCH.threshold).toEqual({ preset: 'LOW' })
    expect(restoreBlocked(current, r1, W4)).toBeUndefined()
    expect(restoreBlocked(current, { settings: structuredClone(current) }, W4)).toBe('Same as the current settings')
  })

  it('Given a revision saved before the version gained a RISK step, then it restores on the default minimums (DEC-115)', () => {
    const old = { settings: { ...complete(newFlowSettings(W1)), risk: undefined } }
    expect(restoredSettings(old, W4).risk).toEqual({ enabled: true, minimums: { EXIF: 50, NOISE: 50, EMAIL_VALIDITY: 50, OSINT: 50 } })
  })

  it('Given a restored Advanced revision, when a merchant user saves it with a reason, then the next revision (never a reused number, DEC-51)', () => {
    const f = active()
    const r1 = { ...f.settings, checks: { ...f.settings.checks, FACE_MATCH: { threshold: { preset: 'ADVANCED' as const, autoReject: 82, autoPass: 93 } } } }
    const ctx = { entry: W4, canSetAdvanced: false, reason: 'Restored from W4-R1: back to the agreed band', earlier: [r1, f.settings] }
    const r = saveFlow(f, { ...f, settings: restoredSettings({ settings: r1 }, W4) }, ctx, NOW, OWNER)
    expect('flow' in r && r.flow.revision).toBe(3)
  })
})

describe('defaults and Reset all to default (DEC-118)', () => {
  const W5 = { ...W4, code: 'W5', riskMinimumsPerFlow: true }
  const W4fixed = { ...W4, riskMinimumsPerFlow: false }

  it('Given the defaults, then they are what a new flow starts with: Standard, 3 retries, cooldowns 0, risk minimums 50', () => {
    expect(defaultsFor(W4)).toEqual(newFlowSettings(W4))
  })

  it('Given a flow off its defaults, when Reset all to default, then thresholds Standard, retries 3, cooldowns 0; accepted documents untouched', () => {
    const s: FlowSettings = {
      ...complete(newFlowSettings(W4)),
      checks: { FACE_MATCH: { threshold: { preset: 'ADVANCED', autoReject: 82, autoPass: 93 } }, LIVENESS: { threshold: { preset: 'HIGH' } } },
      retries: { DOCUMENT: 5, SELFIE: 3, LIVENESS: 1 },
      cooldownMin: 60,
      unsuccessfulCooldownMin: 15,
      acceptedDocuments: ['PASSPORT'],
    }
    const reset = resetAllToDefault(s, W4fixed)
    expect(reset.checks).toEqual({ FACE_MATCH: { threshold: { preset: 'STANDARD' } }, LIVENESS: { threshold: { preset: 'STANDARD' } } })
    expect(reset.retries).toEqual({ DOCUMENT: 3, SELFIE: 3, LIVENESS: 3 })
    expect(reset).toMatchObject({ cooldownMin: 0, unsuccessfulCooldownMin: 0, acceptedDocuments: ['PASSPORT'] })
    expect(s.cooldownMin).toBe(60) // a new object: the form state is not mutated
    expect(resetAllBlocked(s, W4fixed)).toBeUndefined()
    expect(resetAllBlocked(reset, W4fixed)).toBe('Already at the defaults')
  })

  it('Given W4 (no selfie step), then Selfie retries are neither reset nor block the button (DEC-108)', () => {
    const s = { ...complete(newFlowSettings(W4)), retries: { DOCUMENT: 3, SELFIE: 2, LIVENESS: 3 } }
    expect(resetAllToDefault(s, W4fixed).retries.SELFIE).toBe(2)
    expect(resetAllBlocked(s, W4fixed)).toBe('Already at the defaults')
    expect(resetAllBlocked(s, W1)).toBeUndefined()
  })

  it('Given risk minimums, then only W5 (set per flow) is reset; W4 keeps its fixed minimums (DEC-107)', () => {
    const s = { ...complete(newFlowSettings(W4)), risk: { enabled: true, minimums: { EXIF: 40, NOISE: 60, EMAIL_VALIDITY: 50, OSINT: 30 } } }
    expect(resetAllToDefault(s, W5).risk!.minimums).toEqual({ EXIF: 50, NOISE: 50, EMAIL_VALIDITY: 50, OSINT: 50 })
    expect(resetAllToDefault(s, W4fixed).risk).toEqual(s.risk)
    expect(resetAllBlocked(s, W4fixed)).toBe('Already at the defaults')
  })

  it('Given a check the version does not let the flow set, then its threshold is left as it is (DEC-115)', () => {
    const s = { ...complete(newFlowSettings(W4)), checks: { FACE_MATCH: { threshold: { preset: 'HIGH' as const } }, LIVENESS: { threshold: { preset: 'LOW' as const } } } }
    const reset = resetAllToDefault(s, { ...W4fixed, configurableChecks: ['FACE_MATCH'] })
    expect(reset.checks.FACE_MATCH.threshold.preset).toBe('STANDARD')
    expect(reset.checks.LIVENESS.threshold.preset).toBe('LOW')
  })
})
