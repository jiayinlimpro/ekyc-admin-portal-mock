import { describe, expect, it } from 'vitest'
import { defaultVersion, internalOnlyFlow, internalOnlySession, merchantAccessError, readDefinition, selectableForNewFlow, setDefaultError, statusChangeError, syncWithBallerine, withDefault } from './registryRules'
import type { RegistryEntry, RegistryStatus } from './types'

const W5 = { workflowCode: 'W5', name: 'ID + Liveness + component risk', steps: ['DOCUMENT', 'LIVENESS', 'RISK'], tunable: ['FACE_MATCH', 'LIVENESS', 'RISK_MINIMUMS'] }
const json = (o: Record<string, unknown>) => JSON.stringify(o)
const pretty = (o: Record<string, unknown>) => JSON.stringify(o, null, 2)

const entry = (code: string, status: RegistryStatus, isDefault = false): RegistryEntry => {
  const definition = pretty({ ...W5, workflowCode: code, name: code })
  return {
    entryId: `wfv_test${code.toLowerCase().padStart(20, '0')}`,
    ...readDefinition(pretty(W5)).definition!,
    code,
    name: code,
    definition,
    accessMerchantIds: [],
    status,
    isDefault,
    activatedAt: status === 'DRAFT' ? undefined : '2026-01-01T00:00:00.000Z',
    registeredAt: '2026-01-01T00:00:00.000Z',
    registeredBy: 'Lim Wei Jie',
    updatedAt: '2026-01-01T00:00:00.000Z',
    updatedBy: 'Lim Wei Jie',
  }
}

const message = (o: unknown) => readDefinition(typeof o === 'string' ? o : JSON.stringify(o)).errors[0]?.message

describe('registry: the workflow JSON (DEC-115, DEC-119)', () => {
  it('Given W5’s workflow JSON, then the portal reads its code, name, steps, tunables and risk minimums per flow; other keys are ignored', () => {
    expect(readDefinition(json({ ...W5, stateMachine: 'onboard_v5' }))).toEqual({
      definition: { code: 'W5', name: 'ID + Liveness + component risk', phases: ['ID_CAPTURE', 'LIVENESS_CHECK', 'RISK_ASSESSMENT'], faceMatchMethod: 'ID_VS_LIVENESS', configurableChecks: ['FACE_MATCH', 'LIVENESS'], riskMinimumsPerFlow: true },
      errors: [],
    })
  })

  it('Given a version with a SELFIE step, then the face is matched ID vs selfie, not entered by anyone; without RISK_MINIMUMS the minimums are fixed', () => {
    expect(readDefinition(json({ workflowCode: 'W1', name: 'ID + Selfie + Liveness', steps: ['DOCUMENT', 'SELFIE', 'LIVENESS'], tunable: ['LIVENESS', 'FACE_MATCH'] })).definition).toEqual({
      code: 'W1',
      name: 'ID + Selfie + Liveness',
      phases: ['ID_CAPTURE', 'SELFIE_CAPTURE', 'LIVENESS_CHECK'],
      faceMatchMethod: 'ID_VS_SELFIE',
      configurableChecks: ['FACE_MATCH', 'LIVENESS'],
      riskMinimumsPerFlow: false,
    })
  })

  it('Given a JSON the portal can’t read, then one message saying why', () => {
    expect(message('  ')).toBe('The definition is empty.')
    expect(message('{ steps: [')).toBe('This is not valid JSON.')
    expect(message([W5])).toMatch(/must be a JSON object/)
    expect(message({ ...W5, workflowCode: undefined })).toBe('The JSON has no "workflowCode".')
    expect(message({ ...W5, workflowCode: 'v5x' })).toBe('"workflowCode" must follow the format W<number>, e.g., W5.') // DEC-116
    expect(message({ ...W5, name: ' ' })).toBe('The JSON has no "name".')
    expect(message({ ...W5, steps: [] })).toMatch(/needs "steps"/)
    expect(message({ ...W5, steps: ['DOCUMENT', 'FACE', 'LIVENESS'] })).toBe('Unknown step "FACE". Steps are DOCUMENT, SELFIE, LIVENESS, RISK.')
    expect(message({ ...W5, steps: ['DOCUMENT', 'LIVENESS', 'LIVENESS'] })).toBe('A step is listed twice.')
    expect(message({ ...W5, steps: ['LIVENESS', 'DOCUMENT'] })).toBe('DOCUMENT must be the first step.')
    expect(message({ ...W5, steps: ['DOCUMENT', 'SELFIE'] })).toBe('Every workflow has a LIVENESS step.')
    expect(message({ ...W5, tunable: 'FACE_MATCH' })).toMatch(/needs "tunable"/)
    expect(message({ ...W5, tunable: ['FACE_MATCH', 'DOCUMENT'] })).toBe('Unknown tunable "DOCUMENT". Tunables are FACE_MATCH, LIVENESS, RISK_MINIMUMS.')
    expect(message({ ...W5, tunable: ['RISK_MINIMUMS'] })).toBe('"tunable" needs at least one threshold: FACE_MATCH or LIVENESS.')
  })

  it('Given RISK_MINIMUMS without the RISK step, then refused (DEC-107)', () => {
    expect(message({ ...W5, steps: ['DOCUMENT', 'LIVENESS'] })).toBe('RISK_MINIMUMS needs the RISK step.')
  })
})

describe('registry: read from Ballerine (DEC-119)', () => {
  const AT = '2026-12-23T02:00:00.000Z'
  const ids = () => 'wfv_new'
  const W3 = { workflowCode: 'W3', name: 'ID + Liveness', steps: ['DOCUMENT', 'LIVENESS'], tunable: ['FACE_MATCH', 'LIVENESS'] }
  const registry = [{ ...entry('W3', 'ACTIVE', true), ...readDefinition(pretty(W3)).definition!, definition: pretty(W3) }]

  it('Given the same definitions, then nothing changes', () => {
    expect(syncWithBallerine(registry, [json(W3)], AT, ids)).toEqual({ registry, added: [], changed: [] })
  })

  it('Given a new definition, then it becomes a Draft version found by SYSTEM, read from its JSON, with no merchants and not the default', () => {
    const sync = syncWithBallerine(registry, [json(W3), json({ ...W5, workflowCode: 'W7', name: 'Next' })], AT, ids)
    expect(sync.added).toEqual([
      expect.objectContaining({ entryId: 'wfv_new', code: 'W7', name: 'Next', status: 'DRAFT', isDefault: false, accessMerchantIds: [], phases: ['ID_CAPTURE', 'LIVENESS_CHECK', 'RISK_ASSESSMENT'], riskMinimumsPerFlow: true, registeredAt: AT, registeredBy: 'SYSTEM', updatedBy: 'SYSTEM' }),
    ])
    expect(sync.registry.map((e) => e.code)).toEqual(['W3', 'W7'])
    expect(sync.added[0].definition).toBe(pretty({ ...W5, workflowCode: 'W7', name: 'Next' })) // stored pretty-printed
  })

  it('Given a changed definition, then the version follows it; status, default and Merchant access stay; the old and new name and JSON are kept for the audit', () => {
    const next = { ...W3, name: 'ID + Liveness + Risk', steps: ['DOCUMENT', 'LIVENESS', 'RISK'] }
    const sync = syncWithBallerine(registry, [json(next)], AT, ids)
    expect(sync.registry[0]).toMatchObject({ code: 'W3', name: 'ID + Liveness + Risk', phases: ['ID_CAPTURE', 'LIVENESS_CHECK', 'RISK_ASSESSMENT'], status: 'ACTIVE', isDefault: true, updatedAt: AT, updatedBy: 'SYSTEM' })
    expect(sync.changed).toEqual([
      {
        code: 'W3',
        changes: [
          { field: 'name', from: 'ID + Liveness', to: 'ID + Liveness + Risk' },
          { field: 'definition', from: json(W3), to: json(next) },
        ],
      },
    ])
  })

  it('Given an unreadable definition, or a version no longer in Ballerine, then not handled: skipped, and kept as it was', () => {
    const sync = syncWithBallerine(registry, ['{ not json', json({ ...W5, workflowCode: 'W8', steps: [] })], AT, ids)
    expect(sync).toEqual({ registry, added: [], changed: [] })
  })

  it('Given Merchant access, then only while Limited release (DEC-56)', () => {
    expect(merchantAccessError(entry('W5', 'LIMITED_RELEASE'))).toBeUndefined()
    for (const s of ['DRAFT', 'INTERNAL_TESTING', 'ACTIVE', 'DEPRECATED'] as const) expect(merchantAccessError(entry('W5', s)), s).toBe('Merchant access applies only while the version is in Limited release.')
  })
})

describe('registry: statuses, no lifecycle (DEC-56)', () => {
  it('Given any other status with a reason, then allowed, Draft and back included', () => {
    expect(statusChangeError(entry('W5', 'DRAFT'), 'INTERNAL_TESTING', 'Engine build ready')).toBeUndefined()
    expect(statusChangeError(entry('W5', 'INTERNAL_TESTING'), 'LIMITED_RELEASE', 'Pilot with Atoz')).toBeUndefined()
    expect(statusChangeError(entry('W3', 'ACTIVE'), 'DEPRECATED', 'Replaced by W4')).toBeUndefined()
    expect(statusChangeError(entry('W3', 'DEPRECATED'), 'DRAFT', 'Back to the drawing board')).toBeUndefined()
  })

  it('Given the same status or no reason, then refused; no state machine references are needed (DEC-115)', () => {
    expect(statusChangeError(entry('W3', 'ACTIVE'), 'ACTIVE', 'x')).toBe('This version already has that status.')
    expect(statusChangeError(entry('W3', 'ACTIVE'), 'DEPRECATED', '  ')).toBe('Reason for change is required.')
    for (const to of ['INTERNAL_TESTING', 'LIMITED_RELEASE', 'ACTIVE'] as const) expect(statusChangeError(entry('W5', 'DRAFT'), to, 'Go'), to).toBeUndefined()
  })

  it('Given the default version, then it must stay Active (DEC-57)', () => {
    expect(statusChangeError(entry('W1', 'ACTIVE', true), 'DEPRECATED', 'Old')).toBe('Set another version as default first: the default for new merchants must stay Active.')
    expect(statusChangeError(entry('W1', 'ACTIVE', true), 'INTERNAL_TESTING', 'Retest')).toMatch(/must stay Active/)
  })
})

describe('registry: default for new merchants (DEC-57)', () => {
  const entries = [entry('W1', 'ACTIVE', true), entry('W3', 'ACTIVE'), entry('W4', 'ACTIVE'), entry('W5', 'DRAFT')]

  it('Given a new default, then exactly one entry holds the flag', () => {
    const next = withDefault(entries, 'W4')
    expect(next.filter((e) => e.isDefault).map((e) => e.code)).toEqual(['W4'])
    expect(defaultVersion(next)?.code).toBe('W4')
  })

  it('Given a Draft or Deprecated version, then it cannot become the default', () => {
    expect(setDefaultError(entry('W5', 'DRAFT'))).toBe('Only an Active version can be the default.')
    expect(setDefaultError(entry('W3', 'ACTIVE'))).toBeUndefined()
  })

  it('Given flow creation, then Active for everyone; Internal testing for internal users only; Limited release also for listed merchants (DEC-56)', () => {
    const all = [...entries, entry('W2X', 'DEPRECATED'), entry('W6', 'INTERNAL_TESTING'), { ...entry('W7', 'LIMITED_RELEASE'), accessMerchantIds: ['mer_a'] }]
    const codes = (who: { internal: boolean; merchantId?: string }) => selectableForNewFlow(all, who).map((e) => e.code)
    expect(codes({ internal: false, merchantId: 'mer_b' })).toEqual(['W1', 'W3', 'W4'])
    expect(codes({ internal: false, merchantId: 'mer_a' })).toEqual(['W1', 'W3', 'W4', 'W7'])
    expect(codes({ internal: true })).toEqual(['W1', 'W3', 'W4', 'W6', 'W7'])
  })
})

describe('registry: Internal testing is hidden from merchants (DEC-56)', () => {
  it('Given a flow on an Internal testing version, then internal only; on any other status (or an unknown version), not', () => {
    expect(internalOnlyFlow('INTERNAL_TESTING')).toBe(true)
    for (const s of ['DRAFT', 'LIMITED_RELEASE', 'ACTIVE', 'DEPRECATED', undefined] as const) expect(internalOnlyFlow(s)).toBe(false)
  })

  it('Given a session that was not charged (run on Internal testing), then internal only; a charged one is not', () => {
    expect(internalOnlySession({ charged: false })).toBe(true)
    expect(internalOnlySession({ charged: true })).toBe(false)
  })
})
