import { useContext, useRef } from "react"
import { Bookmark, Settings2, type LucideIcon } from "lucide-react"
import { RoutineContext, routineLabels } from "../lib/routines"
import type { AppView } from "../lib/app-view"
import { ALL_NAVIGATION } from "../lib/navigation"
import { COMMANDS, commandScore, SETTINGS_SECTIONS, type CommandId } from "../lib/settings-sections"
import { SearchAddMenu } from "./search-add-menu"
import { CommandEmpty, CommandGroup, CommandItem } from "./ui/command"

export function AppCommandMenu({
  open,
  onOpenChange,
  icons,
  onViewChange,
  onCommand,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  icons: Partial<Record<AppView, LucideIcon>>
  onViewChange: (view: AppView, id?: string) => void
  onCommand: (id: CommandId) => void
}) {
  // Restore focus to the launcher before the next dialog captures its return target.
  const routines = useContext(RoutineContext)
  const pending = useRef<(() => void) | null>(null)
  function run(action: () => void) {
    pending.current = action
    onOpenChange(false)
  }
  function afterClose() {
    const action = pending.current
    pending.current = null
    if (!action) return
    if (document.activeElement === document.body) {
      Array.from(document.querySelectorAll<HTMLElement>('[aria-label="Search or add"]')).find((button) => button.getClientRects().length)?.focus({ preventScroll: true })
    }
    action()
  }

  return (
    <SearchAddMenu onClosed={afterClose} filter={commandScore} open={open} onOpenChange={onOpenChange} placeholder="Search pages and actions">
      {(query) => <>
        <CommandEmpty className="px-6 wrap-anywhere text-muted-foreground">Nothing matched “{query}”. Try “theme” or “log”.</CommandEmpty>
        <CommandGroup heading="Actions">
          {COMMANDS.filter((item) => query || !("tab" in item)).map(({ id, label, keywords, icon: Icon }) => (
            <CommandItem key={id} value={label} keywords={[...keywords]} onSelect={() => run(() => onCommand(id))} className="gap-3 py-2 font-medium">
              <span className="grid size-7 shrink-0 place-items-center rounded-md bg-primary/10 text-primary"><Icon aria-hidden /></span>
              {label}
            </CommandItem>
          ))}
        </CommandGroup>
        {routines.rows.length > 0 && <CommandGroup heading="Saved views and presets">
          {routines.rows.map((item) => <CommandItem key={item.id} value={`saved ${item.id}`} keywords={[item.name, routineLabels[item.options.kind], "saved view", "preset"]} onSelect={() => run(() => routines.open(item))} className="gap-3 py-2">
            <Bookmark aria-hidden /><span className="min-w-0 flex-1 truncate">{item.name}</span>
            <span className="text-xs text-muted-foreground">{routineLabels[item.options.kind]}{item.launch ? " · On launch" : ""}</span>
          </CommandItem>)}
        </CommandGroup>}
        <CommandGroup heading="Go to">
          {ALL_NAVIGATION.map((item) => {
            const Icon = icons[item.id] ?? Settings2
            return (
              <CommandItem key={item.id} value={item.label} keywords={[item.id, item.description]} onSelect={() => run(() => onViewChange(item.id))} className="gap-3 py-2">
                <Icon className="mx-1.5 text-muted-foreground" aria-hidden />
                <span className="flex min-w-0 flex-col sm:flex-row sm:items-baseline sm:gap-3">
                  <span className="shrink-0">{item.label}</span>
                  <span className="truncate text-xs text-muted-foreground">{item.description}</span>
                </span>
              </CommandItem>
            )
          })}
        </CommandGroup>
        {query && <CommandGroup heading="Settings sections">
          {SETTINGS_SECTIONS.map(({ id, label, icon: Icon, keywords }) => (
            <CommandItem key={id} value={`settings ${label}`} keywords={[label, ...keywords]} onSelect={() => run(() => onViewChange("settings", id))} className="gap-3 py-2">
              <Icon className="mx-1.5 text-muted-foreground" aria-hidden />
              {label}
            </CommandItem>
          ))}
        </CommandGroup>}
      </>}
    </SearchAddMenu>
  )
}
