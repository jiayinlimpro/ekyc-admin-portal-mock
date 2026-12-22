// Flow Detail settings: defaults, validation, Advanced guard, diff and save with revision (DEC-19, DEC-50 … DEC-53).
import { hasRisk } from './registryRules'
import { DEFAULT_COOLDOWN_MIN, DEFAULT_RISK_MINIMUMS, RETRY_LIMITS } from './openQuestions'
import { PRESET_LABELS, resolveThreshold } from './thresholds'
import { CHECKS, RETRY_PHASE_LABELS, RETRY_PHASES, RISK_CATEGORIES, RISK_CATEGORY_LABELS, type Check, type Flow, type FlowRevision, type FlowSettings, type Project, type RegistryEntry, type RuleError, type SettingChange, type ThresholdChoice } from './types'

type By = Flow['updatedBy']

/**
 * A new flow starts on Standard with the default retries and cooldown. Accepted documents have no default: required until
 * OQ-19 is answered. Session expiry is not a flow setting (DEC-50, 2026-11-25).
 */
/**
 * REQ: DEC-115 / DEC-107 — a version's definition can gain a RISK step after its flows were made: such a flow has no risk
 * minimums yet, so it shows and runs on the defaults (OQ-34) until it is saved.
 */
export function settingsForVersion(settings: FlowSettings, entry: Pick<RegistryEntry, 'phases'>): FlowSettings {
  return hasRisk(entry) && !settings.risk ? { ...settings, risk: { enabled: true, minimums: { ...DEFAULT_RISK_MINIMUMS } } } : settings
}

export function newFlowSettings(entry: Pick<RegistryEntry, 'phases'>): FlowSettings {
  const check = { threshold: { preset: 'STANDARD' } as ThresholdChoice }
  return {
    checks: { FACE_MATCH: { ...check }, LIVENESS: { ...check } },
    retries: { DOCUMENT: RETRY_LIMITS.default, SELFIE: RETRY_LIMITS.default, LIVENESS: RETRY_LIMITS.default }, // REQ: DEC-108
    cooldownMin: DEFAULT_COOLDOWN_MIN,
    unsuccessfulCooldownMin: DEFAULT_COOLDOWN_MIN, // REQ: DEC-26 / DEC-112
    acceptedDocuments: [],
    risk: hasRisk(entry) ? { enabled: true, minimums: { ...DEFAULT_RISK_MINIMUMS } } : undefined, // REQ: DEC-107
  }
}

export function createFlow(
  ids: { flowId: string; project: Pick<Project, 'projectId' | 'merchantId'> },
  input: { name: string; description: string },
  entry: Pick<RegistryEntry, 'code' | 'phases'>,
  now: Date,
  by: By,
): Flow {
  return {
    flowId: ids.flowId,
    projectId: ids.project.projectId,
    merchantId: ids.project.merchantId,
    name: input.name.trim(),
    description: input.description.trim(),
    workflowVersion: entry.code,
    status: 'DRAFT',
    settings: newFlowSettings(entry),
    revision: 0,
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
    updatedBy: by,
  }
}

const whole = (n: number, min: number, max = Number.POSITIVE_INFINITY) => Number.isInteger(n) && n >= min && n <= max

// REQ: DEC-53 — FRS messages where the FRS has one. Also the settings gate for activating a flow (flowRules.activateError).
export function validateFlow(flow: Pick<Flow, 'name' | 'settings'>, entry: Pick<RegistryEntry, 'phases' | 'configurableChecks'> & Partial<Pick<RegistryEntry, 'riskMinimumsPerFlow'>>): RuleError[] {
  const errors: RuleError[] = []
  const s = flow.settings
  if (!flow.name.trim()) errors.push({ field: 'name', message: 'Flow name is required' })
  for (const c of entry.configurableChecks) {
    const f = (k: string) => `checks.${c}.${k}`
    const t = s.checks[c].threshold
    if (t.preset === 'ADVANCED') {
      const inRange = (n: number) => Number.isFinite(n) && n >= 0 && n <= 100
      if (!Number.isFinite(t.autoReject)) errors.push({ field: f('autoReject'), message: 'Auto-Reject threshold is required' })
      else if (!inRange(t.autoReject)) errors.push({ field: f('autoReject'), message: 'Value must be between 0.00 and 100.00' })
      if (!Number.isFinite(t.autoPass)) errors.push({ field: f('autoPass'), message: 'Auto-Pass threshold is required' })
      else if (!inRange(t.autoPass)) errors.push({ field: f('autoPass'), message: 'Value must be between 0.00 and 100.00' })
      if (inRange(t.autoReject) && inRange(t.autoPass) && t.autoReject >= t.autoPass) {
        errors.push({ field: f('autoReject'), message: 'Auto-Reject threshold must be lower than Auto-Pass threshold' })
      }
    }
  }
  // REQ: DEC-108 — retries per phase; Selfie only where the version has a selfie step (W1).
  for (const p of RETRY_PHASES.filter((x) => x !== 'SELFIE' || entry.phases.includes('SELFIE_CAPTURE'))) {
    if (!whole(s.retries[p], RETRY_LIMITS.min, RETRY_LIMITS.max)) {
      errors.push({ field: `retries.${p}`, message: `${RETRY_PHASE_LABELS[p]} retries allowed must be a whole number between ${RETRY_LIMITS.min} and ${RETRY_LIMITS.max}` })
    }
  }
  // REQ: DEC-26 — two cooldowns, whole minutes, 0 or more.
  for (const [field, label] of [['cooldownMin', 'Cooldown after Rejected'], ['unsuccessfulCooldownMin', 'Cooldown after Unsuccessful']] as const) {
    if (!Number.isFinite(s[field])) errors.push({ field, message: `${label} is required. Enter 0 for no cooldown` })
    else if (!whole(s[field], 0)) errors.push({ field, message: `${label} must be a whole number of minutes, 0 or more` })
  }
  if (s.acceptedDocuments.length === 0) errors.push({ field: 'acceptedDocuments', message: 'Select at least one accepted document' })
  if (hasRisk(entry) && !s.risk) errors.push({ field: 'risk', message: 'Risk settings are required for this workflow version' })
  // REQ: DEC-107 — one minimum per category, 0–100; only versions with "Risk minimums set per flow" (W5) may change them.
  if (s.risk) {
    for (const c of RISK_CATEGORIES) {
      if (!whole(s.risk.minimums[c], 0, 100)) errors.push({ field: `risk.minimums.${c}`, message: `${RISK_CATEGORY_LABELS[c]} minimum must be a whole number from 0 to 100` })
    }
    if (entry.riskMinimumsPerFlow === false && RISK_CATEGORIES.some((c) => s.risk!.minimums[c] !== DEFAULT_RISK_MINIMUMS[c]))
      errors.push({ field: 'risk', message: 'Risk minimums are fixed for this workflow version' })
  }
  return errors
}

/**
 * REQ: DEC-19 — only Super admin (or staff with Calibrate, DEC-99) sets Advanced values. Anyone who may edit the flow can
 * move from Advanced back to a preset, but cannot create Advanced values or change them.
 * REQ: DEC-118 — restoring a revision may bring back Advanced values a Calibrate holder set earlier: `earlier` are the
 * flow's saved revisions; numbers equal to one of them are allowed, new numbers are not.
 */
export function advancedErrors(base: Pick<FlowSettings, 'checks'>, next: Pick<FlowSettings, 'checks'>, canSetAdvanced: boolean, earlier: readonly Pick<FlowSettings, 'checks'>[] = []): RuleError[] {
  if (canSetAdvanced) return []
  const same = (a: ThresholdChoice, n: Extract<ThresholdChoice, { preset: 'ADVANCED' }>) => a.preset === 'ADVANCED' && a.autoReject === n.autoReject && a.autoPass === n.autoPass
  return CHECKS.flatMap((c) => {
    const n = next.checks[c].threshold
    if (n.preset !== 'ADVANCED') return []
    const known = [base, ...earlier].some((s) => same(s.checks[c].threshold, n))
    return known ? [] : [{ field: `checks.${c}.threshold`, message: 'Only Super admin can set Advanced thresholds' }]
  })
}

export type FlowChange = SettingChange

const show = {
  threshold: (c: Check, t: ThresholdChoice) => {
    const v = resolveThreshold(c, t)
    return `${PRESET_LABELS[t.preset]} (reject < ${v.autoReject}, approve ≥ ${v.autoPass})`
  },
  docs: (d: readonly string[]) => [...d].sort().join(', ') || '—',
  num: (n: number) => (Number.isFinite(n) ? String(n) : '—'),
}

/** Field-level changes, worded for Version history and the FLOW_SETTING_CHANGED audit entry (old and new value). */
export function diffFlow(base: Pick<Flow, 'name' | 'description' | 'settings'>, next: Pick<Flow, 'name' | 'description' | 'settings'>): FlowChange[] {
  const out: FlowChange[] = []
  const push = (field: string, from: string, to: string) => {
    if (from !== to) out.push({ field, from, to })
  }
  push('name', base.name, next.name)
  push('description', base.description, next.description)
  for (const c of CHECKS) {
    push(`checks.${c}.threshold`, show.threshold(c, base.settings.checks[c].threshold), show.threshold(c, next.settings.checks[c].threshold))
  }
  for (const p of RETRY_PHASES) push(`retries.${p}`, show.num(base.settings.retries[p]), show.num(next.settings.retries[p]))
  push('cooldownMin', show.num(base.settings.cooldownMin), show.num(next.settings.cooldownMin))
  push('unsuccessfulCooldownMin', show.num(base.settings.unsuccessfulCooldownMin), show.num(next.settings.unsuccessfulCooldownMin))
  push('acceptedDocuments', show.docs(base.settings.acceptedDocuments), show.docs(next.settings.acceptedDocuments))
  push('risk.enabled', String(base.settings.risk?.enabled ?? '—'), String(next.settings.risk?.enabled ?? '—'))
  for (const c of RISK_CATEGORIES) push(`risk.minimums.${c}`, show.num(base.settings.risk?.minimums[c] ?? Number.NaN), show.num(next.settings.risk?.minimums[c] ?? Number.NaN))
  return out
}

export const MIN_REASON_LENGTH = 10

/** Only Draft and Active flows are edited; Retiring and Inactive flows keep their last settings. */
export function editError(flow: Pick<Flow, 'status'>): string | undefined {
  return flow.status === 'DRAFT' || flow.status === 'ACTIVE' ? undefined : 'Retiring and inactive flows are read-only.'
}

/**
 * REQ: DEC-51 — a Draft flow saves freely (only the name is required; full validation runs on activation). Saving an
 * Active flow is fully validated, needs a reason (min 10 characters) and creates the next revision; it applies to new
 * sessions only (DEC-52). Returns errors, or the saved flow and its changes.
 */
export function saveFlow(
  flow: Flow,
  next: Pick<Flow, 'name' | 'description' | 'settings'>,
  ctx: { entry: Pick<RegistryEntry, 'phases' | 'configurableChecks'>; canSetAdvanced: boolean; reason: string; earlier?: readonly Pick<FlowSettings, 'checks'>[] },
  now: Date,
  by: By,
): { errors: RuleError[] } | { flow: Flow; changes: FlowChange[] } {
  const locked = editError(flow)
  if (locked) return { errors: [{ field: 'status', message: locked }] }
  const validation = validateFlow(next, ctx.entry).filter((e) => flow.status === 'ACTIVE' || e.field === 'name')
  const errors = [...validation, ...advancedErrors(flow.settings, next.settings, ctx.canSetAdvanced, ctx.earlier)]
  const changes = diffFlow(flow, next)
  if (changes.length === 0) errors.push({ field: 'form', message: 'There are no changes to save.' })
  if (flow.status === 'ACTIVE' && ctx.reason.trim().length < MIN_REASON_LENGTH) {
    errors.push({ field: 'reason', message: `Reason for change is required (minimum ${MIN_REASON_LENGTH} characters).` })
  }
  if (errors.length) return { errors }
  const saved: Flow = {
    ...flow,
    name: next.name.trim(),
    description: next.description.trim(),
    settings: structuredClone(next.settings),
    revision: flow.status === 'ACTIVE' ? flow.revision + 1 : flow.revision,
    updatedAt: now.toISOString(),
    updatedBy: by,
  }
  return { flow: saved, changes }
}

// ── Version history, restore and defaults (DEC-118) ─────────────────────────────────────────────────────────────────

/** REQ: DEC-108 — the retry phases this version has (Selfie only with a selfie step, W1). */
export function retryPhasesFor(entry: Pick<RegistryEntry, 'phases'>) {
  return RETRY_PHASES.filter((p) => p !== 'SELFIE' || entry.phases.includes('SELFIE_CAPTURE'))
}

/**
 * REQ: DEC-118 — a revision's settings as they would go into the form: the version's current shape (DEC-115: risk
 * minimums added on the defaults when the version gained a RISK step later).
 */
export function restoredSettings(revision: Pick<FlowRevision, 'settings'>, entry: Pick<RegistryEntry, 'phases'>): FlowSettings {
  return settingsForVersion(structuredClone(revision.settings), entry)
}

/** REQ: DEC-118 / DEC-78 — why Restore is disabled now: the revision holds the current settings. */
export function restoreBlocked(current: FlowSettings, revision: Pick<FlowRevision, 'settings'>, entry: Pick<RegistryEntry, 'phases'>): string | undefined {
  const at = (settings: FlowSettings) => ({ name: '', description: '', settings: settingsForVersion(settings, entry) })
  return diffFlow(at(current), at(restoredSettings(revision, entry))).length === 0 ? 'Same as the current settings' : undefined
}

/** REQ: DEC-118 — the defaults are the values a new flow starts with (newFlowSettings): platform values only. */
export function defaultsFor(entry: Pick<RegistryEntry, 'phases'>): FlowSettings {
  return newFlowSettings(entry)
}

type ResetEntry = Pick<RegistryEntry, 'phases' | 'configurableChecks'> & Partial<Pick<RegistryEntry, 'riskMinimumsPerFlow'>>

/**
 * REQ: DEC-118 — Reset all to default, in the form only (saved as usual, with a reason on an Active flow): the thresholds
 * the version lets the flow set → Standard (also a platform-set Advanced), the retries of the version's phases (Selfie on
 * W1 only, DEC-108), both cooldowns, and the risk minimums where the flow sets them (W5). Never the name, description,
 * accepted documents (no default), W4's fixed risk minimums or the integration.
 */
export function resetAllToDefault(s: FlowSettings, entry: ResetEntry): FlowSettings {
  const d = defaultsFor(entry)
  return {
    ...s,
    checks: { ...s.checks, ...(Object.fromEntries(entry.configurableChecks.map((c) => [c, structuredClone(d.checks[c])])) as Partial<FlowSettings['checks']>) },
    retries: { ...s.retries, ...Object.fromEntries(retryPhasesFor(entry).map((p) => [p, d.retries[p]])) },
    cooldownMin: d.cooldownMin,
    unsuccessfulCooldownMin: d.unsuccessfulCooldownMin,
    risk: entry.riskMinimumsPerFlow && d.risk ? { enabled: true, minimums: { ...d.risk.minimums } } : s.risk,
  }
}

/** REQ: DEC-118 / DEC-78 — why Reset all to default is disabled now: nothing it resets differs from the defaults. */
export function resetAllBlocked(s: FlowSettings, entry: ResetEntry): string | undefined {
  const at = (settings: FlowSettings) => ({ name: '', description: '', settings })
  return diffFlow(at(s), at(resetAllToDefault(s, entry))).length === 0 ? 'Already at the defaults' : undefined
}
