import { useState } from "react"
import { ArrowRight, Calculator, Compass, FileText, ListPlus, Plus, Timer, X } from "lucide-react"
import { subjectColor } from "../lib/studySubjects"
import { CompletedSubjects, CompletionDialog, type CompletionAction, type SubjectManager } from "./subject-completion"
import { StudyLandscape } from "./study-landscape"
import { SubjectCombobox } from "./subject-combobox"
import { Button } from "./ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "./ui/dialog"

export type OnboardingFinish = "task" | "focus" | "library" | "atar" | "sign-in" | "tour" | null

export function OnboardingDialog({ manager, signedIn, canSignIn, onSubjectsChange, onFinish }: {
  manager: SubjectManager
  signedIn: boolean
  canSignIn: boolean
  onSubjectsChange: (subjects: string[]) => void
  onFinish: (next: OnboardingFinish) => void
}) {
  const { data, current, available } = manager
  const [action, setAction] = useState<CompletionAction | null>(null)
  const suggestions = ["English", "Mathematical Methods", "Chemistry"].filter((name) => available.includes(name))

  function add(subject: string) {
    if (available.includes(subject)) onSubjectsChange([...data.subjects, subject])
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onFinish(null) }}>
      <DialogContent initialFocus={false} className="gap-5 sm:max-w-lg">
        <DialogHeader className="relative isolate -mx-6 -mt-6 shrink-0 overflow-hidden bg-primary/8 px-6 pt-8 pb-5 text-left">
          <StudyLandscape />
          <DialogTitle className="relative text-xl sm:text-2xl font-semibold tracking-tight">Welcome to Focal</DialogTitle>
          <DialogDescription className="relative max-w-[60%] text-foreground/85">What would you like to do first?</DialogDescription>
        </DialogHeader>
        <div className="grid min-h-24 gap-3 overflow-y-auto overscroll-contain px-1 py-1 -mx-1">
          <div className="grid gap-2 min-[400px]:grid-cols-2">
            <Button className="justify-start" size="lg" onClick={() => onFinish("task")}><ListPlus />Plan today</Button>
            <Button className="justify-start" variant="outline" size="lg" onClick={() => onFinish("focus")}><Timer />Start a timer</Button>
            <Button className="justify-start" variant="outline" size="lg" onClick={() => onFinish("library")}><FileText />Find a paper</Button>
            <Button className="justify-start" variant="outline" size="lg" onClick={() => onFinish("atar")}><Calculator />Estimate ATAR</Button>
          </div>
          <details>
            <summary className="cursor-pointer rounded-md py-2 text-sm font-medium focus-visible:ring-2 focus-visible:ring-ring">Set up my subjects {current.length ? `(${current.length})` : "· Optional"}</summary>
            <div className="grid gap-3 py-2">
          <div>
            <label className="font-semibold" htmlFor="welcome-subject">What are you studying?</label>
            <p className="mt-1 text-muted-foreground">Pick your subjects now or add them later in Settings.</p>
          </div>
          <SubjectCombobox disabled={!available.length} key={current.length} id="welcome-subject" subjects={available} preferredSubjects={[]} value="" onValueChange={add} className="w-full" placeholder={!available.length ? "Subject list unavailable" : "Search current subjects"} />
          {!current.length && suggestions.length > 0 && <div className="flex flex-wrap gap-2">
            {suggestions.map((name) => <Button key={name} size="sm" variant="outline" onClick={() => add(name)}><Plus />{name}</Button>)}
          </div>}
          {current.length > 0 && <ul className="divide-y">
            {current.map((subject) => (
              <li key={subject} className="flex items-center gap-2 py-1.5">
                <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ backgroundColor: subjectColor(subject) }} />
                <span className="min-w-0 flex-1 wrap-anywhere font-medium">{subject}</span>
                <Button variant="ghost" size="sm" aria-label={`Complete ${subject}`} onClick={() => setAction({ kind: "finish", subject })}>Complete</Button>
                <Button variant="ghost" size="icon" aria-label={`Remove ${subject}`} onClick={() => onSubjectsChange(data.subjects.filter((item) => item !== subject))}><X /></Button>
              </li>
            ))}
          </ul>}
          <Button variant="outline" onClick={() => setAction({ kind: "add" })}><Plus />Add a completed subject</Button>
          <CompletedSubjects data={data} onAction={setAction} onOpen={(subject) => setAction({ kind: "edit", subject })} />
            </div>
          </details>
          {action && <CompletionDialog manager={manager} action={action} onClose={() => setAction(null)} />}
        </div>
        <div className="grid shrink-0 gap-3 border-t pt-4">
          <div className="flex flex-wrap gap-2">
            <Button variant="ghost" className="flex-1" onClick={() => onFinish(null)}>Explore on my own</Button>
            <Button variant="ghost" className="flex-1" onClick={() => onFinish("tour")}><Compass />Take the tour</Button>
          </div>
          <p className="text-center text-xs text-muted-foreground">{signedIn ? "Your work syncs across devices." : <>Saved on this device. {canSignIn && <button className="inline-flex items-center gap-1 font-medium text-primary hover:underline" onClick={() => onFinish("sign-in")}>Sign in to sync <ArrowRight className="size-3" /></button>}</>}</p>
        </div>
      </DialogContent>
    </Dialog>
  )
}
