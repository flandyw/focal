import { useState } from "react"
import { buildDayPlans } from "../lib/day-plan"
import { localDate } from "../lib/local-date"
import { studyCapacity, type AdaptivePlanSource, type PlanEntry, type PlanProposal } from "../lib/adaptive-plan"
import { useTickingNow } from "../hooks/use-ticking-now"
import { count } from "../lib/utils"
import { Button } from "./ui/button"
import { Checkbox } from "./ui/checkbox"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./ui/dialog"
import { Input } from "./ui/input"
import { Label } from "./ui/label"

const dayLabel = (value: string) => new Date(`${value}T12:00:00`).toLocaleDateString("en-AU", { weekday: "short", day: "numeric", month: "short" })

export function PlanPreview({ plan, source, onCancel, onApply }: {
  plan: PlanProposal
  source: AdaptivePlanSource
  onCancel: () => void
  onApply: (entries: PlanEntry[]) => Promise<void>
}) {
  const [entries, setEntries] = useState(plan.entries)
  const [busy, setBusy] = useState(false)
  const now = useTickingNow()
  const today = localDate(now)
  const changes = entries.filter(({ task }) => task.plannedFor)
  const live = changes.filter(({ task }) => !task.archivedAt)
  const archived = changes.length - live.length
  const omitted = entries.filter(({ task }, i) => !task.plannedFor && !plan.entries[i].task.archivedAt).length
  const dates = [...new Set(live.map(({ task }) => task.plannedFor))].sort()
  const replaced = new Set(changes.map(({ task }) => task.id))
  const tasks = [...source.learning.tasks.filter((item) => !replaced.has(item.id)), ...live.map(({ task }) => task)]
  const days = buildDayPlans(dates, { ...source, learning: { ...source.learning, tasks } }, null, now.getTime())
  const invalid = live.some(({ task }) => task.plannedFor < today || !/^\d{4}-\d\d-\d\d$/.test(task.plannedFor))
  function setDate(index: number, plannedFor: string) {
    setEntries((all) => all.map((entry, i) => i === index ? { ...entry, task: { ...entry.task, plannedFor } } : entry))
  }
  return <Dialog open onOpenChange={(open) => { if (!open && !busy) onCancel() }}>
    <DialogContent showCloseButton={!busy} className="max-h-[min(90dvh,calc(100dvh-var(--keyboard-inset)-1rem))] gap-3 overflow-hidden sm:max-w-2xl">
      <DialogHeader>
        <DialogTitle>{plan.title}</DialogTitle>
        <DialogDescription>Check your workload before applying. Blank dates leave tasks unchanged.</DialogDescription>
      </DialogHeader>
      <div className="-mx-1 min-h-0 overflow-y-auto overscroll-contain px-1 py-1">
        {omitted > 0 && <p role="status" className="mb-3 rounded-lg bg-muted p-3 text-sm">{count(omitted, "task")} without a date. Choose a day below to include {omitted === 1 ? "it" : "them"}.</p>}
        {days.length > 0 && <section aria-label="Daily workload" className="mb-3">
          <h3 className="font-medium">Study time including existing work</h3>
          <ul className="grid gap-x-5 gap-y-1 py-2 text-sm sm:grid-cols-2">{days.map((day) => {
            const load = Math.ceil(day.completedMinutes + day.plannedMinutes)
            const capacity = studyCapacity(day.date, source)
            return <li key={day.date} className="flex flex-wrap justify-between gap-x-2 tabular-nums">
              <span>{dayLabel(day.date)}</span><span>{load} / {capacity} min</span>
              {load > capacity && <span className="w-full text-xs font-medium text-warning">{capacity ? `${load - capacity} min over target` : "Rest day"}</span>}
            </li>
          })}</ul>
        </section>}
        <ul className="divide-y border-y">{entries.map(({ task, previous, before }, index) => (
          <li key={task.id} className="flex flex-wrap items-center gap-3 py-3">
            <div className="min-w-0 flex-1 basis-52">
              <p className="font-medium wrap-anywhere">{task.title}</p>
              <p className="text-xs text-muted-foreground">{[task.subject, `${task.durationMinutes} min`, previous && `Currently ${dayLabel(previous.plannedFor)}`, before && `Before ${dayLabel(before)}`].filter(Boolean).join(" · ")}</p>
              {before && task.plannedFor >= before && <p className="text-xs font-medium text-warning">On or after the deadline</p>}
              {task.detail && <details className="mt-1 text-xs text-muted-foreground"><summary className="w-fit cursor-pointer py-1">Details</summary><p className="wrap-anywhere">{task.detail}</p></details>}
            </div>
            {task.archivedAt ? <Label className="flex gap-2"><Checkbox disabled={busy} checked={Boolean(task.plannedFor)} onCheckedChange={(checked) => setDate(index, checked ? plan.entries[index].task.plannedFor : "")} />Archive</Label>
              : <Label className="grid min-w-0 gap-1 text-xs">
                {!task.plannedFor ? "Unscheduled" : previous ? "Reschedule" : "Add on"}
                <Input type="date" min={today} value={task.plannedFor} disabled={busy} aria-label={`Date for ${task.title}, task ${index + 1}`} onChange={(event) => setDate(index, event.target.value)} />
              </Label>}
          </li>
        ))}</ul>
      </div>
      <DialogFooter className="shrink-0 flex-row flex-wrap items-center border-t pt-3">
        <p className="mr-auto text-sm" aria-live="polite">{invalid ? "Choose today or a later date." : [count(live.length, "task"), `${live.reduce((sum, item) => sum + item.task.durationMinutes, 0)} min`, archived ? `${archived} to archive` : ""].filter(Boolean).join(" · ")}</p>
        <Button variant="outline" disabled={busy} onClick={onCancel}>Cancel</Button>
        <Button disabled={busy || invalid || !changes.length} onClick={async () => {
          setBusy(true)
          try { await onApply(changes) } finally { setBusy(false) }
        }}>{busy ? "Applying…" : "Apply"}</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
}
