// REQ: DEC-118 — the platform defaults on Flow Detail: "Changed from default" on a card's header, with ⋯ → Reset to default.
import { MoreVertical, RotateCcw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'

/** Nothing while the card holds the defaults. The menu only for users who may edit the card (DEC-78: hide what they can't do). */
export function ChangedFromDefault({ card, changed, onReset }: { card: string; changed: boolean; onReset?: () => void }) {
  if (!changed) return null
  return (
    <span className="flex items-center gap-1">
      <span className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">Changed from default</span>
      {onReset && (
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button variant="ghost" size="icon-sm" aria-label={`${card} actions`}>
                <MoreVertical aria-hidden />
              </Button>
            }
          />
          <DropdownMenuContent align="end" className="w-44">
            <DropdownMenuItem onClick={onReset}>
              <RotateCcw aria-hidden /> Reset to default
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </span>
  )
}
