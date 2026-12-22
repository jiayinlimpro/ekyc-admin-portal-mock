import { RETRY_PHASE_LABELS, RETRY_PHASES, RISK_CATEGORIES, RISK_CATEGORY_LABELS, type Flow, type FlowRevision } from '@/domain/types'

/** Version history and save-bar wording for the fields recorded by flowSettings.diffFlow (DEC-50, DEC-118). */
export const FIELD_LABELS: Record<string, string> = {
  name: 'Name',
  description: 'Description',
  'checks.FACE_MATCH.threshold': 'Face match threshold',
  'checks.LIVENESS.threshold': 'Liveness threshold',
  ...Object.fromEntries(RETRY_PHASES.map((p) => [`retries.${p}`, `${RETRY_PHASE_LABELS[p]} retries allowed`])),
  cooldownMin: 'Cooldown after Rejected (min)',
  unsuccessfulCooldownMin: 'Cooldown after Unsuccessful (min)',
  acceptedDocuments: 'Accepted documents',
  'risk.enabled': 'Risk assessment on',
  ...Object.fromEntries(RISK_CATEGORIES.map((c) => [`risk.minimums.${c}`, `${RISK_CATEGORY_LABELS[c]} minimum`])),
}

/** A revision's label, e.g. W4-R2 (DEC-51). */
export const labelOf = (flow: Pick<Flow, 'workflowVersion'>, r: Pick<FlowRevision, 'revision'>) => `${flow.workflowVersion}-R${r.revision}`

/** REQ: DEC-118 — "Default: n" beside a field. */
export const defaultHint = (n: number) => `Default: ${n}`
