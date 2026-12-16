import { Dialog as DialogPrimitive } from "@base-ui/react/dialog"
import { useState } from "react"
import { toast } from "sonner"
import { formatExamDate, formatExamLabel, type TimetableEntry } from "../lib/timetable"
import { Button } from "./ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "./ui/dialog"

const items = [
  { id: "venue", label: "Confirm the venue and arrival time with my school" },
  { id: "travel", label: "Plan how I’ll get there" },
  { id: "rules", label: "Check which materials are allowed for this exam" },
  { id: "pack", label: "Pack what I need" },
] as const

export function ExamDayChecklist({ entry, storageUserId }: { entry: TimetableEntry; storageUserId?: string }) {
  // ponytail: checklist progress is device-local; add sync only if it needs to follow the account.
  const storageKey = `examtrack:exam-day-checklist:${storageUserId ?? "guest"}:${entry.id}`
  const [checked, setChecked] = useState(() => {
    try {
      const stored: unknown = JSON.parse(localStorage.getItem(storageKey) ?? "null")
      return Array.isArray(stored) ? items.filter(({ id }) => stored.includes(id)).map(({ id }) => id) : []
    } catch {
      return []
    }
  })
  const exam = formatExamLabel(entry)

  function toggle(id: (typeof items)[number]["id"], value: boolean) {
    const next = value ? [...checked, id] : checked.filter((item) => item !== id)
    setChecked(next)
    try {
      localStorage.setItem(storageKey, JSON.stringify(next))
    } catch {
      toast.error("Checklist changes couldn’t be saved on this device.")
    }
  }

  return (
    <Dialog>
      <DialogPrimitive.Trigger render={<Button size="sm" variant="outline" />} aria-label={`Exam-day checklist for ${exam}, ${checked.length} of ${items.length} ready`}>
        <span>Checklist <span className="text-muted-foreground tabular-nums">{checked.length}/{items.length}</span></span>
      </DialogPrimitive.Trigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Exam-day checklist</DialogTitle>
          <DialogDescription>{exam} · {formatExamDate(entry)}. Progress stays on this device.</DialogDescription>
        </DialogHeader>
        <ul className="divide-y rounded-lg border">
          {items.map(({ id, label }) => (
            <li key={id}>
              <label className="flex min-h-11 cursor-pointer items-center gap-3 px-3 py-2">
                <input type="checkbox" className="size-4 shrink-0 accent-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" checked={checked.includes(id)} onChange={(event) => toggle(id, event.target.checked)} />
                {label}
              </label>
            </li>
          ))}
        </ul>
        <a className="self-start text-primary underline underline-offset-4" href="https://www.vcaa.vic.edu.au/assessment/vce/examination-rules" target="_blank" rel="noreferrer">VCAA examination rules</a>
      </DialogContent>
    </Dialog>
  )
}
