import { useState } from "react"
import { ArrowRight, Compass, Plus, X } from "lucide-react"
import { sameStudySubject, subjectColor } from "../lib/studySubjects"
import { validCompletionYear } from "../lib/subject-completion"
import { StudyLandscape } from "./study-landscape"
import { SubjectCombobox } from "./subject-combobox"
import { Button } from "./ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "./ui/dialog"
import { Input } from "./ui/input"

export type OnboardingFinish = "today" | "sign-in" | "tour" | null

export function OnboardingDialog({ subjects, selectedSubjects, completedSubjects, signedIn, canSignIn, onSubjectsChange, onSubjectCompletion, subjectCompletionYears, onFinish }: {
  subjects: string[]
  selectedSubjects: string[]
  completedSubjects: string[]
  subjectCompletionYears: Record<string, number>
  onSubjectCompletion: (subject: string, year: number | null) => void
  signedIn: boolean
  canSignIn: boolean
  onSubjectsChange: (subjects: string[]) => void
  onFinish: (next: OnboardingFinish) => void
}) {
  const [addingCompleted, setAddingCompleted] = useState(false)
  const [year] = useState(() => new Date().getFullYear())
  const available = subjects.filter((subject) => !selectedSubjects.some((name) => sameStudySubject(name, subject)))
  const finished = (subject: string) => completedSubjects.some((name) => sameStudySubject(name, subject))
  const suggestions = ["English", "Mathematical Methods", "Chemistry"].filter((name) => available.includes(name))

  function add(subject: string) {
    if (!available.includes(subject)) return
    onSubjectsChange([...selectedSubjects, subject])
    if (addingCompleted || finished(subject)) onSubjectCompletion(subject, addingCompleted ? year : null)
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onFinish(null) }}>
      <DialogContent initialFocus={false} className="gap-5 sm:max-w-lg">
        <DialogHeader className="relative isolate -mx-6 -mt-6 shrink-0 overflow-hidden bg-primary/8 px-6 pt-8 pb-5 text-left">
          <StudyLandscape />
          <DialogTitle className="relative text-xl sm:text-2xl font-semibold tracking-tight">Welcome to Focal</DialogTitle>
          <DialogDescription className="relative max-w-[60%] text-foreground/85">Plan study sessions and track your VCE marks.</DialogDescription>
        </DialogHeader>
        <div className="grid min-h-24 gap-3 overflow-y-auto overscroll-contain px-1 py-1 -mx-1">
          <div>
            <label className="font-semibold" htmlFor="welcome-subject">What are you studying?</label>
            <p className="mt-1 text-muted-foreground">Pick your subjects now or add them later in Settings.</p>
          </div>
          <div className="flex rounded-lg bg-muted p-1" role="group" aria-label="Add subject as">
            {["Studying now", "Completed"].map((label, i) => (
              <Button key={label} variant="ghost" aria-pressed={addingCompleted === (i === 1)} className="flex-1 aria-pressed:bg-card aria-pressed:text-primary aria-pressed:shadow-xs" onClick={() => setAddingCompleted(i === 1)}>{label}</Button>
            ))}
          </div>
          <SubjectCombobox disabled={!subjects.length} key={selectedSubjects.length} id="welcome-subject" subjects={available} preferredSubjects={[]} value="" onValueChange={add} className="w-full" placeholder={!subjects.length ? "Subject list unavailable" : addingCompleted ? "Search completed subjects" : "Search VCE subjects"} />
          {addingCompleted && <p className="text-xs text-muted-foreground">Finished a subject early? Add it here and check the year for your ATAR estimate.</p>}
          {!selectedSubjects.length && suggestions.length > 0 && <div className="flex flex-wrap gap-2">
            {suggestions.map((name) => <Button key={name} size="sm" variant="outline" onClick={() => add(name)}><Plus />{name}</Button>)}
          </div>}
          {selectedSubjects.length > 0 && <div>
            <p role="status" className="text-xs font-medium text-muted-foreground">{selectedSubjects.length} selected · Saved automatically</p>
            <ul className="mt-1 divide-y">
              {selectedSubjects.toSorted((a, b) => Number(finished(a)) - Number(finished(b))).map((subject) => {
                const completed = finished(subject)
                return <li key={subject} className={`flex items-center gap-2 py-1.5 ${completed ? "text-muted-foreground" : ""}`}>
                  <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ backgroundColor: completed ? "currentColor" : subjectColor(subject) }} />
                  <span className="min-w-0 flex-1 wrap-anywhere font-medium">{subject}</span>
                  {completed && <Input key={subjectCompletionYears[subject]} className="w-20" aria-label={`Completion year for ${subject}`} type="number" min={1900} max={9999} defaultValue={subjectCompletionYears[subject]} onBlur={(event) => {
                    const next = Number(event.target.value)
                    if (!validCompletionYear(next)) event.target.value = String(subjectCompletionYears[subject])
                    else if (next !== subjectCompletionYears[subject]) onSubjectCompletion(subject, next)
                  }} />}
                  <Button variant="ghost" size="sm" className="px-1 text-primary" aria-label={`${completed ? "Studying again" : "Mark completed"}: ${subject}`} onClick={() => onSubjectCompletion(subject, completed ? null : year)}>{completed ? "Resume" : "Mark done"}</Button>
                  <Button variant="ghost" size="icon" aria-label={`Remove ${subject}`} onClick={() => {
                    onSubjectsChange(selectedSubjects.filter((item) => item !== subject))
                    if (completed) onSubjectCompletion(subject, null)
                  }}><X /></Button>
                </li>
              })}
            </ul>
          </div>}
        </div>
        <div className="grid shrink-0 gap-3 border-t pt-4">
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" className="flex-1" onClick={() => onFinish("today")}>Go to Today</Button>
            <Button className="flex-1" onClick={() => onFinish("tour")}><Compass />Take the tour</Button>
          </div>
          <p className="text-center text-xs text-muted-foreground">{signedIn ? "Your work syncs across devices." : <>Saved on this device. {canSignIn && <button className="inline-flex items-center gap-1 font-medium text-primary hover:underline" onClick={() => onFinish("sign-in")}>Sign in to sync <ArrowRight className="size-3" /></button>}</>}</p>
        </div>
      </DialogContent>
    </Dialog>
  )
}
