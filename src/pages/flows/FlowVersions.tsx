// REQ: DEC-118 — Version history (centred dialog), the view-mode strip, and the save bar's list of changes.
import { Eye } from 'lucide-react'
import { DisabledReason } from '@/components/common/DisabledReason'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import type { Flow, FlowRevision, SettingChange } from '@/domain/types'
import { formatMyt } from '@/lib/format'
import { FIELD_LABELS, labelOf } from './flowLabels'

/** "{Field}: {from} → {to}", one line per change. */
export function ChangeList({ changes, className = 'mt-1 list-disc pl-5 text-xs' }: { changes: readonly SettingChange[]; className?: string }) {
  if (changes.length === 0) return null
  return (
    <ul className={className}>
      {changes.map((c) => (
        <li key={c.field}>
          {FIELD_LABELS[c.field] ?? c.field}: {c.from} → {c.to}
        </li>
      ))}
    </ul>
  )
}

/**
 * Every saved version, newest first: label (the newest marked Current), when, who, the reason and the changes. View opens
 * one read-only on Flow Detail (not on Current: that is the page itself).
 */
export function VersionHistoryDialog({ flow, revisions, open, onOpenChange, onView }: { flow: Flow; revisions: readonly FlowRevision[]; open: boolean; onOpenChange: (open: boolean) => void; onView: (r: FlowRevision) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Version history</DialogTitle>
          <DialogDescription>
            {flow.name}: every saved version, newest first. A version applies to the sessions started while it was current.
          </DialogDescription>
        </DialogHeader>
        <ol aria-label="Versions" className="max-h-[60vh] space-y-2 overflow-y-auto pr-1">
          {[...revisions].reverse().map((r) => {
            const label = labelOf(flow, r)
            const current = r.revision === flow.revision
            return (
              <li key={r.revisionId} aria-label={label} className="rounded-md border p-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 font-medium">
                      <span className="font-mono">{label}</span>
                      {current && <Badge variant="secondary">Current</Badge>}
                    </div>
                    <div className="text-xs text-muted-foreground">
                      {formatMyt(r.savedAt)} MYT · {r.savedBy.fullName}
                    </div>
                  </div>
                  {!current && (
                    <Button size="sm" variant="outline" aria-label={`View ${label}`} onClick={() => onView(r)}>
                      <Eye aria-hidden /> View
                    </Button>
                  )}
                </div>
                <p className="mt-1 text-muted-foreground">“{r.reason}”</p>
                <ChangeList changes={r.changes} />
              </li>
            )
          })}
        </ol>
      </DialogContent>
    </Dialog>
  )
}

/** View mode: which version is shown, read-only, with Restore (when allowed) and Back to current. */
export function ViewingStrip({ flow, revision, restore, onBack }: { flow: Flow; revision: FlowRevision; restore?: { blocked?: string; onRestore: () => void }; onBack: () => void }) {
  const label = labelOf(flow, revision)
  return (
    <section aria-label={`Viewing ${label}`} className="rounded-lg border border-blue-300 bg-blue-50 px-4 py-3 text-sm text-blue-950 dark:border-blue-500/40 dark:bg-blue-500/10 dark:text-blue-100">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-0.5">
          <p className="font-medium">
            Viewing <span className="font-mono">{label}</span> (read-only)
          </p>
          <p className="text-xs opacity-80">
            Saved {formatMyt(revision.savedAt)} MYT · {revision.savedBy.fullName} · “{revision.reason}”
          </p>
          <ChangeList changes={revision.changes} className="list-disc pl-5 text-xs opacity-80" />
        </div>
        <div className="flex flex-wrap gap-2">
          {restore &&
            (restore.blocked ? (
              <DisabledReason reason={restore.blocked}>
                <Button size="sm" disabled>
                  Restore this version…
                </Button>
              </DisabledReason>
            ) : (
              <Button size="sm" onClick={restore.onRestore}>
                Restore this version…
              </Button>
            ))}
          <Button size="sm" variant="outline" onClick={onBack}>
            Back to current
          </Button>
        </div>
      </div>
    </section>
  )
}

/** The save bar's "Review": every change in the form, from → to, before it is saved. */
export function ReviewChangesDialog({ changes, open, onOpenChange }: { changes: readonly SettingChange[]; open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Changes to save</DialogTitle>
          <DialogDescription>From the current settings to the form.</DialogDescription>
        </DialogHeader>
        <ChangeList changes={changes} className="list-disc space-y-1 pl-5 text-sm" />
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
