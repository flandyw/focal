import { useContext, useState } from "react"
import { BookmarkPlus, Trash2 } from "lucide-react"
import { toast } from "sonner"
import { IS_PREVIEW } from "../lib/host"
import { sameStudySubject } from "../lib/studySubjects"
import { loadRoutines, RoutineContext, routineLabels, type Routine, type ViewOptions } from "../lib/routines"
import { Button } from "./ui/button"
import { Checkbox } from "./ui/checkbox"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "./ui/dialog"
import { Input } from "./ui/input"
import { Label } from "./ui/label"

function withRoutine(rows: Routine[], item: Routine) {
  const next = rows.map((row) => row.id === item.id ? item : {
    ...row,
    launch: row.launch && !item.launch,
    bySubject: row.bySubject && !(item.bySubject && sameStudySubject(row.options.subject, item.options.subject)),
  })
  return next.includes(item) ? next : [...next, item]
}

export function SavedView({ options, summary }: { options: ViewOptions; summary: string }) {
  const { rows, save } = useContext(RoutineContext)
  const [show, setShow] = useState(false)
  const [name, setName] = useState("")
  const [launch, setLaunch] = useState(false)
  const [bySubject, setBySubject] = useState(false)
  if (IS_PREVIEW) return null
  const { kind, subject } = options
  const timer = kind === "timer"
  const label = timer || kind === "paper" ? "Save preset" : "Save view"
  const existing = rows.find((item) => item.name.toLowerCase() === name.trim().toLowerCase())
  const startup = rows.find((item) => item.launch)

  return <>
    <Button type="button" variant="outline" size="sm" title={label} aria-label={label} onClick={() => { setName(""); setBySubject(false); setLaunch(false); setShow(true) }}>
      <BookmarkPlus /><span className="max-sm:sr-only">{label}</span>
    </Button>
    <Dialog open={show} onOpenChange={setShow}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{label} · {routineLabels[kind]}</DialogTitle>
          <DialogDescription>Saved on this device. Open by name from Search or add. Opening a view never starts a clock or grades a card.</DialogDescription>
        </DialogHeader>
        <form className="grid gap-3" onSubmit={(event) => {
          event.preventDefault()
          if (!name.trim() || (existing && existing.options.kind !== kind)) return
          const item = { id: existing?.id ?? crypto.randomUUID(), name: name.trim(), options, launch, bySubject: timer && Boolean(subject) && bySubject }
          if (save(withRoutine(rows, item))) { toast.success(`Saved ${item.name}`); setShow(false) }
        }}>
          <p className="text-sm text-pretty wrap-anywhere">{options.kind === "library" && options.mine ? "My subjects" : subject && subject !== "all" ? subject : timer ? "Unassigned" : "All subjects"} · {summary}</p>
          <Label className="grid gap-2">Name<Input autoFocus value={name} maxLength={60} placeholder={timer ? "e.g. Evening focus" : "e.g. Methods papers"} onChange={(event) => setName(event.target.value)} /></Label>
          {existing && <p className="text-sm text-muted-foreground">{existing.options.kind === kind ? "Saving updates this name and its defaults." : "This name is used by another tool. Choose a different name."}</p>}
          <Label className="flex gap-2"><Checkbox checked={launch} onCheckedChange={setLaunch} />Open on launch{startup && launch && startup !== existing ? ` in place of ${startup.name}` : ""}</Label>
          {timer && subject && <Label className="flex gap-2"><Checkbox checked={bySubject} onCheckedChange={setBySubject} />Default for {subject}</Label>}
          <Button type="submit" disabled={!name.trim() || Boolean(existing && existing.options.kind !== kind)}>{existing?.options.kind === kind ? "Update saved settings" : label}</Button>
        </form>
        <SavedViews kind={kind} onOpen={() => setShow(false)} />
      </DialogContent>
    </Dialog>
  </>
}

export function SavedViews({ kind, onOpen }: { kind?: ViewOptions["kind"]; onOpen?: () => void }) {
  const { rows, open, save } = useContext(RoutineContext)
  const list = kind ? rows.filter((item) => item.options.kind === kind) : rows
  if (IS_PREVIEW || (kind && !list.length)) return null

  function remove(item: Routine) {
    if (!save(rows.filter((row) => row !== item))) return
    toast(`Removed ${item.name}`, { action: { label: "Undo", onClick: () => {
      const latest = loadRoutines()
      if (latest.some((row) => row.name.toLowerCase() === item.name.toLowerCase() || row.id === item.id)) {
        toast("That name is in use. Your newer view was kept.")
        return
      }
      save([...latest, {
        ...item,
        launch: item.launch && !latest.some((row) => row.launch),
        bySubject: item.bySubject && !latest.some((row) => row.bySubject && sameStudySubject(row.options.subject, item.options.subject)),
      }])
    } } })
  }

  return <section data-setting="Saved views" className="grid min-w-0 gap-3 border-b py-4">
    <h3 tabIndex={-1} className="text-sm font-medium">{kind ? "Saved for this tool" : "Saved views and presets"}</h3>
    {!kind && <p className="text-sm text-muted-foreground">Choose Save view in a tool or Save preset in a timer. Open a favourite by name from Search or add. Only one view opens on launch, and direct links still open the page you chose.</p>}
    {list.map((item) => <div key={item.id} role="group" aria-label={item.name} className="grid min-w-0 gap-1 border-t pt-2">
      <div className="flex items-center gap-2">
        <Button variant="link" size="sm" className="mr-auto h-auto min-w-0 shrink whitespace-normal px-0 text-left wrap-anywhere" onClick={() => { onOpen?.(); open(item) }}>{item.name}</Button>
        {!kind && <span className="text-xs text-muted-foreground">{routineLabels[item.options.kind]}</span>}
        <Button variant="ghost" size="icon-sm" aria-label={`Remove ${item.name}`} onClick={() => remove(item)}><Trash2 /></Button>
      </div>
      <div className="flex flex-wrap items-center gap-3 text-xs">
        <Label className="flex gap-2"><Checkbox checked={item.launch} onCheckedChange={(launch) => save(withRoutine(rows, { ...item, launch }))} />Open on launch</Label>
        {item.options.kind === "timer" && item.options.subject && <Label className="flex gap-2"><Checkbox checked={item.bySubject} onCheckedChange={(bySubject) => save(withRoutine(rows, { ...item, bySubject }))} />Default for {item.options.subject}</Label>}
      </div>
    </div>)}
  </section>
}
