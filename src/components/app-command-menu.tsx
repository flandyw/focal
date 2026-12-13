import { FilePlus2, History, ListPlus, Settings2, Timer, type LucideIcon } from "lucide-react"
import type { AppView } from "../lib/app-view"
import { ALL_NAVIGATION } from "../lib/navigation"
import { SETTINGS_SECTIONS } from "../lib/settings-sections"
import { SearchAddMenu } from "./search-add-menu"
import { CommandEmpty, CommandGroup, CommandItem } from "./ui/command"

export function AppCommandMenu({
  open,
  onOpenChange,
  icons,
  onViewChange,
  onLogExam,
  onLogMistake,
  onLogPastStudy,
  onStartExam,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  icons: Partial<Record<AppView, LucideIcon>>
  onViewChange: (view: AppView, id?: string) => void
  onLogExam: () => void
  onLogMistake: () => void
  onLogPastStudy: () => void
  onStartExam: () => void
}) {
  function run(action: () => void) {
    onOpenChange(false)
    action()
  }

  const actions = [
    { label: "Log practice exam", keywords: ["add", "result"], Icon: FilePlus2, action: onLogExam },
    { label: "Log past study", keywords: ["add", "record", "session"], Icon: History, action: onLogPastStudy },
    { label: "Log mistake", keywords: ["add", "revision card"], Icon: ListPlus, action: onLogMistake },
    { label: "Start timed paper", keywords: ["exam", "timer", "practice"], Icon: Timer, action: onStartExam },
  ]

  return (
    <SearchAddMenu open={open} onOpenChange={onOpenChange} placeholder="Search pages and actions">
      {(query) => <>
        <CommandEmpty className="px-6 wrap-anywhere text-muted-foreground">Nothing matched “{query}”. Try “theme” or “log”.</CommandEmpty>
        <CommandGroup heading="Quick add">
          {actions.map(({ label, keywords, Icon, action }) => (
            <CommandItem key={label} value={label} keywords={keywords} onSelect={() => run(action)} className="gap-3 py-2 font-medium">
              <span className="grid size-7 shrink-0 place-items-center rounded-md bg-primary/10 text-primary"><Icon aria-hidden /></span>
              {label}
            </CommandItem>
          ))}
        </CommandGroup>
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
            <CommandItem key={id} value={`settings ${label}`} keywords={[...keywords]} onSelect={() => run(() => onViewChange("settings", id))} className="gap-3 py-2">
              <Icon className="mx-1.5 text-muted-foreground" aria-hidden />
              {label}
            </CommandItem>
          ))}
        </CommandGroup>}
      </>}
    </SearchAddMenu>
  )
}
