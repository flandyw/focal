import { useState } from "react"
import { Check, ChevronRight, Pencil, RotateCcw } from "lucide-react"
import type { AppData } from "../lib/exam-data"
import { isCompletedSac } from "../lib/sac"
import { subjectCompletionYear, subjectStudyScore, type SubjectResult } from "../lib/subject-completion"
import { sameStudySubject, subjectColor } from "../lib/studySubjects"
import { count } from "../lib/utils"
import { SubjectCombobox } from "./subject-combobox"
import { Meter } from "./workspace-layout"
import { Button } from "./ui/button"
import { Checkbox } from "./ui/checkbox"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./ui/dialog"
import { Input } from "./ui/input"

export type SubjectManager = {
  data: AppData
  current: string[]
  available: string[]
  onSave: (year: number | null, results: SubjectResult[]) => void
}

export type CompletionAction =
  | { kind: "batch" | "add" }
  | { kind: "finish" | "edit" | "resume"; subject: string }

export function CompletionDialog({ manager, action, onClose }: {
  manager: SubjectManager
  action: CompletionAction
  onClose: () => void
}) {
  const { data, current, available, onSave } = manager
  const [added, setAdded] = useState("")
  const [thisYear] = useState(() => new Date().getFullYear())
  const [checked, setChecked] = useState<string[]>([])
  const name = "subject" in action ? action.subject : added
  const year = subjectCompletionYear(data, name)
  const score = subjectStudyScore(data, name)
  const batch = action.kind === "batch"
  const editing = action.kind === "edit"
  const resume = action.kind === "resume"
  const selected = batch ? current.filter((subject) => checked.includes(subject)) : name ? [name] : []
  const allSelected = selected.length === current.length
  const title = {
    batch: "Finish a year",
    add: "Add a completed subject",
    finish: `Complete ${name}`,
    edit: `Edit ${name}`,
    resume: `Resume ${name}?`,
  }[action.kind]

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose() }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="wrap-anywhere">{title}</DialogTitle>
          <DialogDescription>
            {resume ? <>Tasks, classes and reviews will return to current work. Resuming clears the completion year{score != null && ` and final score of ${score}`}. Your study history stays available.</>
              : editing ? "Update your result or clear the score to use estimates again."
              : batch ? "Select the subjects you finished. The others stay current. You can still see results and study history for every subject."
              : action.kind === "add" ? "Record a subject you finished before using Focal."
              : "Completed subjects leave current work, including classes, tasks and reviews. You can still see your results and study history."}
          </DialogDescription>
        </DialogHeader>
        <form className="grid min-w-0 gap-5" onSubmit={(event) => {
          event.preventDefault()
          if (!selected.length) return
          const form = new FormData(event.currentTarget)
          onSave(resume ? null : Number(form.get("year")), selected.map((subject) => {
            const value = form.get(`score-${subject}`)
            return { subject, score: value ? Number(value) : null }
          }))
          onClose()
        }}>
          {action.kind === "add" && <SubjectCombobox
            subjects={available} preferredSubjects={[]} value={added} onValueChange={setAdded}
            placeholder={available.length ? "Search VCE subjects" : "No subjects available"} disabled={!available.length} className="w-full"
          />}
          {!resume && <>
            <label className="flex items-center justify-between gap-3 font-medium">
              Completion year
              <Input className="w-24" type="number" inputMode="numeric" name="year" required min={1900} max={9999} defaultValue={year ?? thisYear} />
            </label>
            <div className="grid gap-2">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium">Final study {batch ? "scores" : "score"} <span className="font-normal text-muted-foreground">(optional)</span></span>
                {batch && <Button type="button" size="sm" variant="ghost" onClick={() => setChecked(allSelected ? [] : current)}>{allSelected ? "Clear all" : "Select all"}</Button>}
              </div>
              {batch ? <div className="divide-y rounded-lg border">
                {current.map((subject) => {
                  const included = selected.includes(subject)
                  return <div key={subject} className="flex items-center gap-2 px-3 py-1.5">
                    <label className="flex min-h-10 min-w-0 flex-1 items-center gap-2 wrap-anywhere">
                      <Checkbox checked={included} onCheckedChange={(next) => setChecked(next ? [...selected, subject] : selected.filter((item) => item !== subject))} />
                      {subject}
                    </label>
                    <ScoreInput subject={subject} disabled={!included} />
                  </div>
                })}
              </div> : <ScoreInput subject={name} score={score} />}
              <p className="text-xs text-muted-foreground">Enter a whole number from 20 to 50 or leave it blank. A final score replaces predictions and manual scores in every ATAR estimate.</p>
            </div>
          </>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={!selected.length}>
              {resume ? <><RotateCcw />Resume study</> : <><Check />{editing ? "Save changes" : batch ? `Complete ${count(selected.length, "subject")}` : "Mark completed"}</>}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function ScoreInput({ subject, score, disabled }: { subject: string; score?: number; disabled?: boolean }) {
  return <Input type="number" inputMode="numeric" className={disabled === undefined ? undefined : "w-20"} name={`score-${subject}`} min={20} max={50} defaultValue={score} disabled={disabled} placeholder="20–50" aria-label={`Final study score for ${subject}`} />
}

export function CompletedSubjects({ data, onAction, onOpen, showResults }: {
  data: AppData
  onAction: (action: CompletionAction) => void
  onOpen: (subject: string) => void
  showResults?: boolean
}) {
  const years = [...new Set(data.completedSubjects.map((name) => data.subjectCompletionYears[name]))].sort((a, b) => b - a)
  return <div className="grid gap-5">
    {years.map((year) => (
      <section key={year} className="grid gap-2">
        <h3 className="text-sm font-medium text-muted-foreground">Completed in {year}</h3>
        <ul className="divide-y rounded-lg border bg-card">
          {data.completedSubjects.filter((name) => data.subjectCompletionYears[name] === year).toSorted((a, b) => a.localeCompare(b)).map((subject) => {
            const score = data.subjectStudyScores[subject]
            const papers = showResults && data.attempts.filter((attempt) => sameStudySubject(attempt.subject, subject) && attempt.rawMax > 0).length
            const sacs = showResults && data.sacRecords.filter((record) => sameStudySubject(record.subject, subject) && isCompletedSac(record)).length
            return <li key={subject} className="flex flex-wrap items-center gap-x-2 px-3 py-2 sm:px-4">
              <button className="group flex min-h-10 min-w-0 flex-1 items-center gap-3 rounded-md text-left hover:text-primary focus-visible:ring-2 focus-visible:ring-ring" onClick={() => onOpen(subject)}>
                <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ background: subjectColor(subject) }} />
                <span className="grid min-w-0 gap-1 py-1">
                  <span className="wrap-anywhere text-sm font-medium">{subject}</span>
                  {(papers || sacs) ? <span className="text-xs text-muted-foreground">{[papers && count(papers, "paper"), sacs && count(sacs, "SAC")].filter(Boolean).join(" · ")}</span> : null}
                </span>
                <ChevronRight className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 max-sm:hidden" />
              </button>
              {showResults && score != null && <Meter value={score} max={50} className="hidden w-1/5 sm:block" />}
              <Button size="sm" variant="ghost" className="sm:w-28" aria-label={`Edit result for ${subject}, ${score == null ? "add score" : score + " out of 50"}`} onClick={() => onAction({ kind: "edit", subject })}>
                {score == null ? "Add score" : <span className="tabular-nums">{score} <span className="text-muted-foreground">/ 50</span></span>}<Pencil />
              </Button>
              <Button size="sm" variant="outline" aria-label={`Resume ${subject}`} onClick={() => onAction({ kind: "resume", subject })}><RotateCcw /><span className="max-sm:sr-only">Resume</span></Button>
            </li>
          })}
        </ul>
      </section>
    ))}
  </div>
}
