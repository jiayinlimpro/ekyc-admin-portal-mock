// REQ: DEC-113 / DEC-26 — one verification per workflow execution: a returning Reference ID starts a new verification.
// Pure: the caller passes the project's verifications (or the latest one) and the time.
import { cooldownFor, newSessionAllowedAt } from './flowRules'
import type { Flow, FlowSettings, Verification } from './types'

export type SessionStartRefusal = 'FLOW_NOT_ACTIVE' | 'IN_PROGRESS' | 'IN_REVIEW' | 'APPROVED' | 'COOLDOWN'

export type SessionStart = { kind: 'NEW_VERIFICATION' } | { kind: 'REFUSED'; code: SessionStartRefusal; message: string; allowedFrom?: string }

/**
 * REQ: DEC-113 — the latest verification of a Reference ID in a project (projects are isolated, OQ-37): the one created last.
 * Never by ID (DEC-97).
 */
export function latestVerification<V extends Pick<Verification, 'projectId' | 'referenceId' | 'createdAt'>>(verifications: readonly V[], projectId: string, referenceId: string): V | undefined {
  let latest: V | undefined
  for (const v of verifications) if (v.projectId === projectId && v.referenceId === referenceId && (!latest || v.createdAt > latest.createdAt)) latest = v
  return latest
}

/**
 * What a create-session request with this Reference ID does.
 * `latest` = the latest verification of the Reference ID in the target flow's project (`latestVerification`).
 * `rulesOfLatest` = the settings of the revision it ran on (its cooldowns, DEC-26).
 * An ended verification never changes: an allowed request always starts a new one, with a new Verification ID.
 */
export function decideSessionStart(
  latest: Pick<Verification, 'status' | 'lastUpdatedAt'> | undefined,
  target: Pick<Flow, 'status'>,
  rulesOfLatest: Pick<FlowSettings, 'cooldownMin' | 'unsuccessfulCooldownMin'> | undefined,
  now: Date,
): SessionStart {
  if (target.status !== 'ACTIVE') return { kind: 'REFUSED', code: 'FLOW_NOT_ACTIVE', message: 'The flow is not active.' } // DEC-95
  if (!latest) return { kind: 'NEW_VERIFICATION' }
  // REQ: OQ-38 — not expected; refused until the PO says otherwise.
  if (latest.status === 'PROCESSING') return { kind: 'REFUSED', code: 'IN_PROGRESS', message: 'This Reference ID already has a session in progress.' }
  if (latest.status === 'PENDING_REVIEW') return { kind: 'REFUSED', code: 'IN_REVIEW', message: 'This Reference ID is waiting for review.' }
  if (latest.status === 'APPROVED') return { kind: 'REFUSED', code: 'APPROVED', message: 'This Reference ID is already approved.' }
  // REJECTED or UNSUCCESSFUL: the cooldown its status picks (DEC-26).
  const until = rulesOfLatest ? newSessionAllowedAt(latest.lastUpdatedAt, cooldownFor(latest.status, rulesOfLatest)) : undefined
  if (until && now < until) return { kind: 'REFUSED', code: 'COOLDOWN', message: 'Cooldown running.', allowedFrom: until.toISOString() }
  return { kind: 'NEW_VERIFICATION' }
}
