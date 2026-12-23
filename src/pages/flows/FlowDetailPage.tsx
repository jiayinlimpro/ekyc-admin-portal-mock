import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link, useParams, useSearchParams } from 'react-router'
import { AlertTriangle, ArrowLeft, History, RotateCcw } from 'lucide-react'
import { toast } from 'sonner'
import { useAccess } from '@/app/access'
import { FormField } from '@/components/common/FormField'
import { OpenQuestionTag } from '@/components/common/OpenQuestionTag'
import { DisabledReason } from '@/components/common/DisabledReason'
import { EmptyState, ErrorState } from '@/components/common/States'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { canInProject } from '@/domain/access'
import { revisionLabel } from '@/domain/flowRules'
import { defaultsFor, diffFlow, MIN_REASON_LENGTH, resetAllBlocked, resetAllToDefault, restoreBlocked, restoredSettings } from '@/domain/flowSettings'
import { hasRisk } from '@/domain/registryRules'
import { RISK_CATEGORIES, RISK_CATEGORY_LABELS, type DocumentType, type Flow, type FlowRevision, type FlowSettings } from '@/domain/types'
import { errorMessage, useLoad } from '@/hooks/useLoad'
import { formatMyt } from '@/lib/format'
import { DOCUMENT_TYPE_LABELS } from '@/lib/labels'
import { isServiceError } from '@/services/errors'
import { flowService, type FlowDetail, type FlowEdit } from '@/services/flowService'
import { useSession } from '@/stores/sessionStore'
import { FlowStatusBadge } from './FlowsListPage'
import { RetriesCard } from './RetriesCard'
import { ThresholdCard } from './ThresholdCard'
import { Card } from '../projects/settingsUi'
import { FlowIntegration } from './FlowIntegration'
import { defaultHint, labelOf } from './flowLabels'
import { ReviewChangesDialog, VersionHistoryDialog, ViewingStrip } from './FlowVersions'

const DOCUMENTS: DocumentType[] = ['MYKAD', 'PASSPORT', 'DRIVING_LICENSE']

const numberOrNaN = (s: string) => (s.trim() === '' ? Number.NaN : Number(s))
const shown = (n: number) => (Number.isFinite(n) ? String(n) : '')

/** What the user may do on this flow (DEC-70, DEC-99, DEC-102, DEC-117, DEC-118). */
function useFlowAccess(flow: Flow) {
  const { account, projects } = useAccess()
  const project = projects.find((p) => p.projectId === flow.projectId)
  const can = (a: Parameters<typeof canInProject>[1]) => !!account && !!project && canInProject(account, a, project)
  // REQ: DEC-99 / DEC-102 — Flows View is read-only; saving needs Edit (staff: Flows Edit).
  const canEdit = can('editFlows')
  // REQ: DEC-70 — thresholds, retries and risk minimums need Change verification level and retries.
  return { canEdit, canChangeLevel: can('changeVerificationLevel'), canSetAdvanced: can('setAdvancedThresholds'), canViewIntegration: can('viewIntegration') /* REQ: DEC-117 */ }
}

function Editor({
  detail,
  onSaved,
  viewing,
  restoreFrom,
  onDirtyChange,
  headerSlot,
}: {
  detail: FlowDetail
  onSaved: () => void
  viewing?: FlowRevision // REQ: DEC-118 — view mode: this revision, read-only
  restoreFrom?: FlowRevision // REQ: DEC-118 — Restore: this revision's settings start in the form
  onDirtyChange: (dirty: boolean) => void
  headerSlot: HTMLElement | null // REQ: DEC-118 — Reset all to default sits in the header, beside Version history
}) {
  const actor = useSession((s) => s.actor)
  const { flow, entry } = detail
  const { canEdit, canChangeLevel, canSetAdvanced, canViewIntegration } = useFlowAccess(flow)
  const editable = !viewing && canEdit && (flow.status === 'DRAFT' || flow.status === 'ACTIVE')
  const shownRevision = viewing ?? restoreFrom
  const [draft, setDraft] = useState<FlowEdit>(() => ({ name: flow.name, description: flow.description, settings: shownRevision ? restoredSettings(shownRevision, entry) : structuredClone(flow.settings) }))
  const [reason, setReason] = useState(restoreFrom ? `Restored from ${labelOf(flow, restoreFrom)}: ` : '')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [reviewing, setReviewing] = useState(false)
  const set = (s: Partial<FlowSettings>) => setDraft({ ...draft, settings: { ...draft.settings, ...s } })
  const s = draft.settings
  const changes = viewing ? [] : diffFlow(flow, draft)
  const dirty = changes.length > 0
  const nextRevision = flow.status === 'ACTIVE' ? `${flow.workflowVersion}-R${flow.revision + 1}` : undefined
  useEffect(() => onDirtyChange(dirty), [dirty, onDirtyChange])
  // REQ: DEC-118 — the defaults: "Default: n" beside each field; Reset all to default fills the form (saved as usual).
  const defaults = defaultsFor(entry)
  // Only for users who may change every setting it resets (like Restore); never in view mode or on Retiring / Inactive.
  const canResetAll = editable && canChangeLevel
  const resetBlocked = resetAllBlocked(s, entry)
  const resetAll = () => {
    setDraft({ ...draft, settings: resetAllToDefault(draft.settings, entry) })
    if (flow.status === 'ACTIVE' && reason.trim() === '') setReason('Reset to defaults: ')
    toast.success('Default settings are in the form', {
      description: flow.status === 'ACTIVE' ? 'Nothing is saved yet: give a reason and save to apply them as a new revision.' : 'Nothing is saved yet: save the draft to keep them.',
    })
  }

  const save = async () => {
    setBusy(true)
    setErrors({})
    try {
      await flowService.save(flow.flowId, draft, reason, actor)
      toast.success(nextRevision ? `Saved as ${nextRevision}` : 'Draft saved', { description: nextRevision ? 'Applies to new sessions only.' : undefined })
      setReason('')
      onSaved()
    } catch (e) {
      if (isServiceError(e) && Array.isArray(e.details)) setErrors(Object.fromEntries((e.details as { field: string; message: string }[]).map((x) => [x.field, x.message])))
      toast.error(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-4 pb-28">
      {!viewing && !canEdit && <p className="rounded-md bg-muted px-3 py-2 text-sm">Read-only: you can view this flow but not change it.</p>}
      {!viewing && canEdit && !editable && <p className="rounded-md bg-muted px-3 py-2 text-sm">{flow.status === 'RETIRING' ? 'Retiring' : 'Inactive'} flows are read-only: they keep their last settings.</p>}

      <Card title="General">
        <fieldset disabled={!editable} className="grid gap-4 sm:grid-cols-2">
          <legend className="sr-only">General</legend>
          <FormField id="fl-name" label="Flow name" error={errors.name}>
            <Input id="fl-name" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} aria-invalid={!!errors.name} />
          </FormField>
          <FormField id="fl-version" label="Workflow version" hint={flow.revision > 0 ? 'Locked once the flow has been active. To change it, create a new flow.' : 'To use another version, create a new flow.'}>
            <Input id="fl-version" value={`${entry.code} — ${entry.name}`} readOnly />
          </FormField>
          <FormField id="fl-desc" label="Description" className="sm:col-span-2">
            <Textarea id="fl-desc" rows={2} value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} />
          </FormField>
        </fieldset>
      </Card>

      {editable && !canChangeLevel && (
        <p className="rounded-md bg-muted px-3 py-2 text-sm">Thresholds, retries and the risk minimums are read-only for you: they need the “Change verification level and retries” permission.</p>
      )}
      <section aria-label="Thresholds" className="grid gap-4 lg:grid-cols-2">
        {entry.configurableChecks.map((c) => (
          <ThresholdCard key={c} check={c} value={s.checks[c]} onChange={(v) => set({ checks: { ...s.checks, [c]: v } })} canSetAdvanced={canSetAdvanced} disabled={!editable || !canChangeLevel} errors={errors} />
        ))}
      </section>
      {/* REQ: DEC-108 — retries per phase, apart from the thresholds. */}
      <RetriesCard
        entry={entry}
        value={s.retries}
        onChange={(retries) => set({ retries })}
        disabled={!editable || !canChangeLevel}
        errors={errors}
      />

      {/* REQ: DEC-26 / DEC-112 / DEC-113 — the verification's status picks the cooldown, whichever phase ended it. */}
      <Card title="Cooldown">
        <fieldset disabled={!editable} className="grid gap-4 sm:grid-cols-2">
          <legend className="sr-only">Cooldown</legend>
          <FormField id="fl-cooldown" label="Cooldown after Rejected (min)" hint={`How long the same Reference ID waits before a new session after a rejection, by the engine or a reviewer. 0 = no wait. ${defaultHint(defaults.cooldownMin)}.`} error={errors.cooldownMin}>
            <Input id="fl-cooldown" type="number" min={0} step={1} value={shown(s.cooldownMin)} onChange={(e) => set({ cooldownMin: numberOrNaN(e.target.value) })} aria-invalid={!!errors.cooldownMin} />
          </FormField>
          <FormField id="fl-unsuccessful-cooldown" label="Cooldown after Unsuccessful (min)" hint={`How long the same Reference ID waits before a new session after Unsuccessful: no usable ID image or selfie when retries ran out. 0 = no wait. ${defaultHint(defaults.unsuccessfulCooldownMin)}.`} error={errors.unsuccessfulCooldownMin}>
            <Input id="fl-unsuccessful-cooldown" type="number" min={0} step={1} value={shown(s.unsuccessfulCooldownMin)} onChange={(e) => set({ unsuccessfulCooldownMin: numberOrNaN(e.target.value) })} aria-invalid={!!errors.unsuccessfulCooldownMin} />
          </FormField>
        </fieldset>
      </Card>

      {/* REQ: DEC-50 — the documents this flow accepts, pushed to the workflow. No session expiry: a platform value (2026-11-25). */}
      <Card title="Accepted documents" aside={<OpenQuestionTag id="OQ-19" />}>
        <fieldset disabled={!editable}>
          <fieldset aria-describedby={errors.acceptedDocuments ? 'fl-docs-error' : undefined}>
            <legend className="mb-1 text-sm text-muted-foreground">Which documents users of this flow can scan. The workflow reads them; at least one.</legend>
            {DOCUMENTS.map((d) => (
              <label key={d} className="flex items-center gap-2 py-0.5 text-sm">
                <input
                  type="checkbox"
                  checked={s.acceptedDocuments.includes(d)}
                  onChange={(e) => set({ acceptedDocuments: e.target.checked ? [...s.acceptedDocuments, d] : s.acceptedDocuments.filter((x) => x !== d) })}
                />
                {DOCUMENT_TYPE_LABELS[d]}
              </label>
            ))}
            {errors.acceptedDocuments && (
              <p id="fl-docs-error" role="alert" className="mt-1 text-xs text-destructive">
                {errors.acceptedDocuments}
              </p>
            )}
          </fieldset>
        </fieldset>
      </Card>

      {/* REQ: DEC-107 — one minimum per category (0–100, higher = more genuine). W5: set by the flow; W4: fixed, read-only. */}
      {hasRisk(entry) && s.risk && (
        <Card
          title="Risk Assessment"
          aside={<OpenQuestionTag id="OQ-34" />}
        >
          <p className="mb-3 text-sm text-muted-foreground">
            {entry.riskMinimumsPerFlow ? 'One minimum per category.' : `Fixed by the platform for ${entry.code}.`} A category below its minimum makes the risk result High risk: a case that
            passed every check goes to Pending Review. Risk never rejects.
          </p>
          <fieldset disabled={!editable || !canChangeLevel || !entry.riskMinimumsPerFlow} className="grid max-w-3xl gap-3 sm:grid-cols-4">
            <legend className="sr-only">Risk minimums</legend>
            {RISK_CATEGORIES.map((c) => (
              <FormField key={c} id={`fl-risk-${c}`} label={`${RISK_CATEGORY_LABELS[c]} minimum`} hint={entry.riskMinimumsPerFlow && defaults.risk ? defaultHint(defaults.risk.minimums[c]) : undefined} error={errors[`risk.minimums.${c}`]}>
                <Input
                  id={`fl-risk-${c}`}
                  type="number"
                  min={0}
                  max={100}
                  step={1}
                  value={shown(s.risk!.minimums[c])}
                  onChange={(e) => set({ risk: { enabled: true, minimums: { ...s.risk!.minimums, [c]: numberOrNaN(e.target.value) } } })}
                  aria-invalid={!!errors[`risk.minimums.${c}`]}
                />
              </FormField>
            ))}
          </fieldset>
          {errors.risk && <p role="alert" className="mt-2 text-sm text-destructive">{errors.risk}</p>}
        </Card>
      )}

      {/* REQ: DEC-117 — the flow's API keys and webhook; saved at once, not part of a revision, so not in view mode (DEC-118). */}
      {!viewing && <FlowIntegration flow={flow} canView={canViewIntegration} />}

      {editable && (
        <div className="fixed right-0 bottom-0 left-0 z-20 border-t bg-background/95 px-6 py-3 backdrop-blur lg:left-60" role="region" aria-label="Save changes">
          <div className="mx-auto flex max-w-[1100px] flex-wrap items-end gap-3">
            {flow.status === 'ACTIVE' ? (
              <FormField id="fl-reason" label={`Reason for change (min ${MIN_REASON_LENGTH} characters)`} error={errors.reason} className="min-w-64 flex-1">
                <Input id="fl-reason" value={reason} onChange={(e) => setReason(e.target.value)} aria-invalid={!!errors.reason} placeholder="Why are these settings changing?" />
              </FormField>
            ) : (
              <p className="flex-1 text-sm text-muted-foreground">Draft: save freely. Full validation runs when you activate.</p>
            )}
            {/* REQ: DEC-118 — every change, from → to, before saving. */}
            {dirty && (
              <p className="text-xs text-muted-foreground">
                {changes.length} change{changes.length === 1 ? '' : 's'} ·{' '}
                <button type="button" className="font-medium text-blue-700 underline-offset-2 hover:underline dark:text-blue-400" onClick={() => setReviewing(true)}>
                  Review
                </button>
                {nextRevision && <> · Creates {nextRevision} · applies to new sessions only</>}
              </p>
            )}
            <Button disabled={busy || !dirty} onClick={() => void save()}>
              {busy ? 'Saving…' : flow.status === 'ACTIVE' ? 'Save new revision' : 'Save draft'}
            </Button>
          </div>
        </div>
      )}
      <ReviewChangesDialog changes={changes} open={reviewing} onOpenChange={setReviewing} />
      {canResetAll &&
        headerSlot &&
        createPortal(
          resetBlocked ? (
            <DisabledReason reason={resetBlocked}>
              <Button size="sm" variant="outline" disabled>
                <RotateCcw aria-hidden /> Reset all to default
              </Button>
            </DisabledReason>
          ) : (
            <Button size="sm" variant="outline" onClick={resetAll}>
              <RotateCcw aria-hidden /> Reset all to default
            </Button>
          ),
          headerSlot,
        )}
    </div>
  )
}

// REQ: DEC-50 … DEC-53, DEC-94 — one flow's settings; only what applies to its workflow version.
// REQ: DEC-118 — Version history in the header; `?revision=n` shows that revision read-only (view mode).
export function FlowDetailPage() {
  const { flowId = '' } = useParams()
  const actor = useSession((s) => s.actor)
  const selectProject = useSession((s) => s.selectProject)
  const headerProject = useSession((s) => s.projectId)
  const detail = useLoad(() => flowService.get(flowId, actor), [flowId, actor.userId])
  const d = detail.data?.flow.flowId === flowId ? detail.data : undefined
  // REQ: DEC-102 — Activate / retire and Duplicate each need their own permission.
  const { account, projects } = useAccess()
  const flowProject = d && projects.find((p) => p.projectId === d.flow.projectId)
  const may = (a: 'activateFlows' | 'createFlows' | 'editFlows' | 'changeVerificationLevel') => !!account && !!flowProject && canInProject(account, a, flowProject)
  const [sp, setSp] = useSearchParams()
  const [historyOpen, setHistoryOpen] = useState(false)
  const [restoreFrom, setRestoreFrom] = useState<FlowRevision>()
  const [resetSlot, setResetSlot] = useState<HTMLSpanElement | null>(null)
  const dirty = useRef(false)
  const onDirtyChange = useCallback((v: boolean) => {
    dirty.current = v
  }, [])

  // REQ: DEC-96 — settings work on one project: follow the flow's project in the header.
  useEffect(() => {
    if (d && headerProject !== d.flow.projectId) selectProject(d.flow.projectId)
  }, [d, headerProject, selectProject])

  const act = async (fn: () => Promise<unknown>, ok: string) => {
    try {
      await fn()
      toast.success(ok)
      detail.reload()
    } catch (e) {
      toast.error(errorMessage(e))
    }
  }

  if (detail.error && !d) {
    return /not found/i.test(detail.error) ? (
      <EmptyState title={`${flowId} not found`} action={<Link to="/flows" className="text-sm text-blue-700 hover:underline dark:text-blue-400">Back to Flows</Link>}>
        It doesn’t exist, or it belongs to a project you can’t access.
      </EmptyState>
    ) : (
      <ErrorState message={detail.error} onRetry={detail.reload} />
    )
  }
  if (!d) return <div className="mx-auto h-40 max-w-[1100px] animate-pulse rounded-lg bg-muted" aria-busy aria-label="Loading flow" />
  const f = d.flow
  // REQ: DEC-118 — an unknown number, or the current one, shows the current settings.
  const viewing = d.revisions.find((r) => r.revision === Number(sp.get('revision')) && r.revision !== f.revision)
  // REQ: DEC-118 — Restore: only on an Active flow, for users who may change every setting a revision holds.
  const canRestore = f.status === 'ACTIVE' && may('editFlows') && may('changeVerificationLevel')
  const goTo = (r?: FlowRevision) =>
    setSp((prev) => {
      const next = new URLSearchParams(prev)
      if (r) next.set('revision', String(r.revision))
      else next.delete('revision')
      return next
    })
  const view = (r: FlowRevision) => {
    if (dirty.current && !window.confirm('Discard unsaved changes?')) return
    setHistoryOpen(false)
    setRestoreFrom(undefined)
    goTo(r)
  }
  const restore = (r: FlowRevision) => {
    setRestoreFrom(r)
    goTo(undefined)
    toast.success(`${labelOf(f, r)} settings are in the form`, { description: 'Nothing is saved yet: give a reason and save to apply them as a new revision.' })
  }

  return (
    <div className="mx-auto max-w-[1100px] space-y-4">
      <Link to="/flows" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden /> Flows
      </Link>
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold">{f.name}</h1>
            <FlowStatusBadge status={f.status} />
          </div>
          <p className="text-sm text-muted-foreground">
            {f.workflowVersion} · {revisionLabel(f) ? <span className="font-mono">{revisionLabel(f)}</span> : 'no revision yet'} · {d.inFlightCases} open case(s) · updated {formatMyt(f.updatedAt)} MYT by {f.updatedBy.fullName}
          </p>
          {d.entry.status === 'DEPRECATED' && (
            <p className="flex items-center gap-1 text-sm text-amber-700 dark:text-amber-300">
              <AlertTriangle className="size-4" aria-hidden /> Version {d.entry.code} is deprecated. This flow keeps running; new flows can’t use it.
            </p>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          {d.revisions.length === 0 ? (
            <DisabledReason reason={`No versions yet: activating records ${f.workflowVersion}-R1`}>
              <Button size="sm" variant="outline" disabled>
                <History aria-hidden /> Version history
              </Button>
            </DisabledReason>
          ) : (
            <Button size="sm" variant="outline" onClick={() => setHistoryOpen(true)}>
              <History aria-hidden /> Version history
            </Button>
          )}
          {/* REQ: DEC-118 — Reset all to default, rendered by the editor (it works on the form). */}
          <span ref={setResetSlot} className="contents" />
          {/* REQ: DEC-118 — these act on the live flow, not on a revision: hidden in view mode. */}
          {!viewing && may('activateFlows') && f.status !== 'ACTIVE' && (
            <Button size="sm" onClick={() => void act(() => flowService.activate(f.flowId, actor), `${f.name} activated`)}>
              Activate
            </Button>
          )}
          {!viewing && may('activateFlows') && f.status === 'ACTIVE' && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => window.confirm(`Retire ${f.name}? New sessions with its API keys are refused. ${d.inFlightCases ? `It finishes its ${d.inFlightCases} open case(s), then becomes Inactive.` : 'It becomes Inactive.'}`) && void act(() => flowService.retire(f.flowId, actor), `${f.name} retired`)}
            >
              Retire
            </Button>
          )}
          {!viewing && may('createFlows') && (
            <Button size="sm" variant="outline" onClick={() => void act(() => flowService.duplicate(f.flowId, actor), `${f.name} duplicated as Draft`)}>
              Duplicate
            </Button>
          )}
        </div>
      </header>
      {viewing && <ViewingStrip flow={f} revision={viewing} restore={canRestore ? { blocked: restoreBlocked(f.settings, viewing, d.entry), onRestore: () => restore(viewing) } : undefined} onBack={() => goTo(undefined)} />}
      <Editor
        key={`${f.flowId}|${f.revision}|${f.status}|${f.updatedAt}|${viewing?.revisionId ?? ''}|${restoreFrom?.revisionId ?? ''}`}
        detail={d}
        viewing={viewing}
        restoreFrom={viewing ? undefined : restoreFrom}
        onDirtyChange={onDirtyChange}
        headerSlot={resetSlot}
        onSaved={() => {
          setRestoreFrom(undefined)
          detail.reload()
        }}
      />
      <VersionHistoryDialog flow={f} revisions={d.revisions} open={historyOpen} onOpenChange={setHistoryOpen} onView={view} />
    </div>
  )
}
