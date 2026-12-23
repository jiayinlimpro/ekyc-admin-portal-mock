// Workflow Registry API (mock). DEC-56 … DEC-58, DEC-115, DEC-119. A record only: nothing here builds, deploys or calls the
// workflow. The workflow decides what runs; every version is a workflow definition read from Ballerine (DEC-119): the
// portal never registers or edits one. Only status, Default for new merchants and Merchant access are portal settings.
//   GET  /registry                    list           → 200 RegistryRow[]           (Super admin)
//   GET  /registry/selectable?merchantId=  listSelectable → 200 SelectableVersion[]  (anyone who may create flows; DEC-56)
//   PUT  /registry/{code}/access      setMerchantAccess → 200 RegistryEntry | 422 VALIDATION (Limited release only)
//   POST /registry/{code}/status      changeStatus   → 200 RegistryEntry | 422 VALIDATION
//   POST /registry/{code}/default     setDefault     → 200 RegistryEntry | 422 VALIDATION
//   GET  /registry/{code}/flows       flowsUsing     → 200 FlowUsingVersion[] (replaces the Merchant Workflow Directory, DEC-85)
import { canOnPlatform, isInternal, projectsWhere } from '@/domain/access'
import { makeAudit } from '@/domain/audit'
import { locksFields, merchantAccessError, selectableForNewFlow, setDefaultError, statusChangeError, syncWithBallerine, withDefault } from '@/domain/registryRules'
import type { Actor, AuditAction, Flow, RegistryEntry, RegistryStatus, WorkflowCode } from '@/domain/types'
import { now } from '@/lib/clock'
import { ballerine } from '@/mocks/ballerine'
import { db } from '@/mocks/mockDb'
import { accountOf, requireActive } from './accessGuard'
import { ServiceError } from './errors'
import { clientIpFor, simulateNetwork, wire } from './network'
import { validation } from './projectService'
import { newId } from '@/lib/ids'

/** Registry row with "flows using it" (DEC-85: replaces the Merchant Workflow Directory). */
export type RegistryRow = RegistryEntry & { flowsUsing: number }

/** What a flow creator needs to pick a version: what the portal read from its JSON. The JSON itself stays internal. */
export type SelectableVersion = Pick<RegistryEntry, 'code' | 'name' | 'phases' | 'faceMatchMethod' | 'configurableChecks' | 'riskMinimumsPerFlow' | 'isDefault'>

/** A flow on a version, with where it lives. */
export interface FlowUsingVersion {
  flowId: string
  name: string
  status: Flow['status']
  projectId: string // REQ: DEC-109 — the link opens the flow inside its project
  projectName: string
  merchantName: string
}

export interface RegistryService {
  list(actor: Actor): Promise<RegistryRow[]>
  flowsUsing(code: WorkflowCode, actor: Actor): Promise<FlowUsingVersion[]>
  /** REQ: DEC-56 — what this user may choose for a new flow in that merchant (Internal testing: internal users only). */
  listSelectable(actor: Actor, merchantId?: string): Promise<SelectableVersion[]>
  /** REQ: DEC-56 / DEC-119 — the merchants that may choose a Limited release version. */
  setMerchantAccess(code: WorkflowCode, merchantIds: readonly string[], actor: Actor): Promise<RegistryEntry>
  changeStatus(code: WorkflowCode, to: RegistryStatus, reason: string, actor: Actor): Promise<RegistryEntry>
  setDefault(code: WorkflowCode, actor: Actor): Promise<RegistryEntry>
}

// REQ: DEC-70 / DEC-99 — Workflow Registry: super admin, or platform staff with Registry View (read) / Manage (changes).
function requireRegistry(actor: Actor, action: 'viewRegistry' | 'manageRegistry' = 'manageRegistry') {
  if (!canOnPlatform(accountOf(actor), action)) throw new ServiceError('FORBIDDEN', action === 'viewRegistry' ? 'You do not have permission to view the Workflow Registry.' : 'You do not have permission to manage the Workflow Registry.')
}

function load(code: WorkflowCode): RegistryEntry {
  const e = db.state().registry.find((x) => x.code === code)
  if (!e) throw new ServiceError('NOT_FOUND', `Workflow version ${code} not found.`)
  return e
}

function put(entry: RegistryEntry) {
  db.setState((st) => ({ registry: st.registry.map((e) => (e.code === entry.code ? entry : e)) }))
}

// Registry events have no merchant or project, so only Super admin sees them in the Audit Log.
function audit(actor: Actor, action: AuditAction, code: WorkflowCode, details: Record<string, unknown>) {
  db.appendAudit(makeAudit({ id: '', now: now(), action, actor, actorRole: 'Super admin', ip: clientIpFor(actor), details: { code, ...details } }))
}

const merchantsText = (ids: readonly string[]) => ids.map((id) => db.state().merchants.find((m) => m.merchantId === id)?.name ?? id).join(', ') || '—'

/**
 * REQ: DEC-119 — brings the registry in step with Ballerine: new definitions become Draft versions, changed ones replace the
 * stored JSON. Each is audited by SYSTEM. In the product the backend does this; the mock does it whenever the registry is read.
 */
export function syncFromBallerine(): void {
  const at = now()
  const sync = syncWithBallerine(db.state().registry, ballerine.definitions(), at.toISOString(), () => newId('wfv'))
  if (!sync.added.length && !sync.changed.length) return
  db.setState({ registry: sync.registry })
  const system = (action: AuditAction, code: WorkflowCode, details: Record<string, unknown>) =>
    db.appendAudit(makeAudit({ id: '', now: at, action, actor: 'SYSTEM', ip: '-', details: { code, ...details } }))
  for (const e of sync.added) system('WORKFLOW_REGISTERED', e.code, { name: e.name, phases: e.phases, status: e.status })
  for (const c of sync.changed) system('WORKFLOW_UPDATED', c.code, { changes: c.changes })
}

export const mockRegistryService: RegistryService = {
  async list(actor) {
    await simulateNetwork('list registry')
    requireRegistry(actor, 'viewRegistry')
    syncFromBallerine()
    const flows = db.state().flows
    return wire(db.state().registry.map((e) => ({ ...e, flowsUsing: flows.filter((f) => f.workflowVersion === e.code).length })))
  },

  async flowsUsing(code, actor) {
    await simulateNetwork('flows using version')
    requireRegistry(actor, 'viewRegistry')
    syncFromBallerine()
    load(code)
    const s = db.state()
    return wire(
      s.flows
        .filter((f) => f.workflowVersion === code)
        .map((f) => {
          const p = s.projects.find((x) => x.projectId === f.projectId)
          return { flowId: f.flowId, name: f.name, status: f.status, projectId: f.projectId, projectName: p?.name ?? f.projectId, merchantName: s.merchants.find((m) => m.merchantId === f.merchantId)?.name ?? f.merchantId }
        })
        .sort((a, b) => a.merchantName.localeCompare(b.merchantName) || a.projectName.localeCompare(b.projectName) || a.name.localeCompare(b.name)),
    )
  },

  // REQ: DEC-56 — Active versions only; for anyone who may create flows somewhere.
  async listSelectable(actor, merchantId) {
    await simulateNetwork('list selectable versions')
    if (projectsWhere(accountOf(actor), 'createFlows', db.state().projects).length === 0) throw new ServiceError('FORBIDDEN', 'You do not have permission to create flows.')
    syncFromBallerine()
    return wire(
      selectableForNewFlow(db.state().registry, { internal: isInternal(accountOf(actor)), merchantId: merchantId ?? accountOf(actor).merchantId }).map(({ code, name, phases, faceMatchMethod, configurableChecks, riskMinimumsPerFlow, isDefault }) => ({
        code,
        name,
        phases,
        faceMatchMethod,
        configurableChecks,
        riskMinimumsPerFlow,
        isDefault,
      })),
    )
  },

  // REQ: DEC-56 / DEC-119 — Merchant access is the only setting besides status and default; Limited release only.
  async setMerchantAccess(code, merchantIds, actor) {
    await simulateNetwork('set merchant access')
    requireActive(actor)
    requireRegistry(actor)
    const e = load(code)
    const blocked = merchantAccessError(e)
    if (blocked) throw validation([{ field: 'accessMerchantIds', message: blocked }])
    const ids = [...new Set(merchantIds)].filter((id) => db.state().merchants.some((m) => m.merchantId === id))
    const from = merchantsText(e.accessMerchantIds)
    const to = merchantsText(ids)
    if (ids.length === e.accessMerchantIds.length && ids.every((id) => e.accessMerchantIds.includes(id))) throw validation([{ field: 'form', message: 'There are no changes to save.' }])
    const updated: RegistryEntry = { ...e, accessMerchantIds: ids, updatedAt: now().toISOString(), updatedBy: actor.fullName }
    put(updated)
    audit(actor, 'WORKFLOW_UPDATED', code, { changes: [{ field: 'accessMerchantIds', from, to }] })
    return wire(updated)
  },

  // REQ: DEC-56 / DEC-57 — any status with a reason; the default stays Active.
  async changeStatus(code, to, reason, actor) {
    await simulateNetwork('change workflow status')
    requireActive(actor)
    requireRegistry(actor)
    const e = load(code)
    const blocked = statusChangeError(e, to, reason)
    if (blocked) throw validation([{ field: 'status', message: blocked }])
    const at = now().toISOString()
    const updated: RegistryEntry = { ...e, status: to, activatedAt: e.activatedAt ?? (locksFields(to) ? at : undefined), updatedAt: at, updatedBy: actor.fullName }
    put(updated)
    audit(actor, 'WORKFLOW_STATUS_CHANGED', code, { reason: reason.trim(), changes: [{ field: 'Status', from: e.status, to }] })
    return wire(updated)
  },

  async setDefault(code, actor) {
    await simulateNetwork('set default workflow')
    requireActive(actor)
    requireRegistry(actor)
    const e = load(code)
    const blocked = setDefaultError(e)
    if (blocked) throw validation([{ field: 'default', message: blocked }])
    const before = db.state().registry.find((x) => x.isDefault)?.code ?? '—'
    db.setState((st) => ({ registry: withDefault(st.registry, code) }))
    audit(actor, 'WORKFLOW_DEFAULT_CHANGED', code, { changes: [{ field: 'Default for new merchants', from: before, to: code }] })
    return wire(load(code))
  },
}

export const registryService: RegistryService = mockRegistryService
