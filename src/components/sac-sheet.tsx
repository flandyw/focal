import { useMemo, useState, type FormEvent } from "react"
import { Button } from "./ui/button"
import { DiscardChangesDialog } from "./discard-changes-dialog"
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "./ui/field"
import { Input } from "./ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./ui/select"
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "./ui/sheet"
import { Textarea } from "./ui/textarea"
import { SubjectCombobox } from "./subject-combobox"
import { PerformanceContextFields } from "./performance-context-fields"
import { prioritiseSubjects } from "../lib/subjects"
import { hasPerformanceContext, type PerformanceContext } from "../lib/performance-context"
import { SAC_UNITS, moveSacDate, sacDay, validateSac, type SacRecord, type SacUnit } from "../lib/sac"
import { localDate } from "../lib/local-date"

type SacSheetProps = {
  open: boolean
  subjects: string[]
  preferredSubjects: string[]
  scopedSubject?: string
  initialRecord?: SacRecord | null
  onOpenChange: (open: boolean) => void
  onSave: (record: SacRecord) => void
}

const today = () => localDate(new Date())

export function SacSheet({ open, subjects, preferredSubjects, scopedSubject, initialRecord, onOpenChange, onSave }: SacSheetProps) {
  const options = useMemo(() => prioritiseSubjects(subjects, preferredSubjects), [preferredSubjects, subjects])
  const [subject, setSubject] = useState(initialRecord?.subject ?? scopedSubject ?? preferredSubjects[0] ?? "")
  const [provider, setProvider] = useState(initialRecord?.provider ?? "")
  const [title, setTitle] = useState(initialRecord?.title ?? "")
  const [sacNumber, setSacNumber] = useState(initialRecord?.sacNumber ?? "")
  const [unit, setUnit] = useState<SacUnit | null>(initialRecord?.unit ?? null)
  const [areaOfStudy, setAreaOfStudy] = useState(initialRecord?.areaOfStudy ?? "")
  const [scheduledAt, setScheduledAt] = useState(initialRecord?.scheduledAt ?? today())
  const [durationMinutes, setDurationMinutes] = useState(initialRecord?.durationMinutes ?? 50)
  const [logging, setLogging] = useState(Boolean(initialRecord))
  const [score, setScore] = useState(initialRecord?.score?.toString() ?? "")
  const [maxScore, setMaxScore] = useState(initialRecord?.maxScore?.toString() ?? "")
  const [weighting, setWeighting] = useState(initialRecord?.weighting?.toString() ?? "")
  const [notes, setNotes] = useState(initialRecord?.notes ?? "")
  const [performanceContext, setPerformanceContext] = useState<PerformanceContext>(initialRecord?.performanceContext ?? {})
  const [error, setError] = useState<{ message: string; fields?: string[] } | null>(null)
  const errorProps = (field: string) => error?.fields?.includes(field) ? { "aria-invalid": true, "aria-describedby": "sac-error" } : {}
  const mark = score.trim() === "" ? NaN : Number(score)
  const maximum = maxScore.trim() === "" ? NaN : Number(maxScore)
  const percent = Number.isFinite(maximum) && maximum > 0 && mark >= 0 && mark <= maximum ? mark / maximum * 100 : null
  const [initialSnapshot] = useState(() => JSON.stringify({
    subject, provider, title, sacNumber, unit, areaOfStudy, scheduledAt, durationMinutes,
    score, maxScore, weighting, notes, performanceContext,
  }))
  const dirty = JSON.stringify({
    subject, provider, title, sacNumber, unit, areaOfStudy, scheduledAt, durationMinutes,
    score, maxScore, weighting, notes, performanceContext,
  }) !== initialSnapshot
  const [confirmingClose, setConfirmingClose] = useState(false)

  function handleOpenChange(next: boolean) {
    if (!next && dirty) {
      setConfirmingClose(true)
      return
    }
    onOpenChange(next)
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (unit === null) {
      setError({ message: "Choose the unit for this assessment.", fields: ["unit"] })
      document.getElementById("sac-unit")?.focus()
      return
    }
    const parsedScore = !logging || score.trim() === "" ? undefined : Number(score)
    const parsedMaximum = !logging || maxScore.trim() === "" ? undefined : Number(maxScore)
    const parsedWeighting = weighting.trim() === "" ? undefined : Number(weighting)
    const candidate = {
      subject: subject.trim(),
      provider: provider.trim(),
      title: title.trim(),
      unit,
      scheduledAt,
      durationMinutes,
      score: parsedScore,
      maxScore: parsedMaximum,
      weighting: parsedWeighting,
    }
    const validationError = validateSac(candidate)
    if (validationError) {
      const blank = (value: string, field: string) => value.trim() ? [] : [field]
      const fields = ({
        "Subject, school/provider, and SAC title are required.": [...blank(subject, "subject"), ...blank(provider, "provider"), ...blank(title, "title")],
        "SAC date is required.": ["date"],
        "Duration must be greater than zero.": ["duration"],
        "Enter both the mark and maximum, or leave both blank.": [parsedScore === undefined ? "score" : "maximum"],
        "Maximum mark must be greater than zero.": ["maximum"],
        "Mark must be zero or greater.": ["score"],
        "Mark cannot exceed the maximum.": ["score"],
        "Weighting must be greater than 0 and at most 100%.": ["weighting"],
      } as Record<string, string[]>)[validationError]
      setError({ message: validationError, fields })
      return
    }
    const timestamp = new Date().toISOString()
    onSave({
      id: initialRecord?.id ?? crypto.randomUUID(),
      ...candidate,
      sacNumber: sacNumber.trim() || undefined,
      areaOfStudy: areaOfStudy.trim() || undefined,
      completedAt: parsedScore !== undefined ? (initialRecord?.completedAt ?? scheduledAt) : undefined,
      notes: notes.trim() || undefined,
      performanceContext: logging && hasPerformanceContext(performanceContext) ? performanceContext : undefined,
      timing: initialRecord?.timing,
      createdAt: initialRecord?.createdAt ?? timestamp,
      updatedAt: timestamp,
    })
    onOpenChange(false)
  }

  return (
    <Sheet open={open} onOpenChange={handleOpenChange}>
      <SheetContent resizable className="w-full">
        <SheetHeader>
          <SheetTitle>{initialRecord ? "Edit SAC" : "Plan or log SAC"}</SheetTitle>
          <SheetDescription>{initialRecord ? "Update assessment details or add your result." : logging ? "Enter your mark and the maximum to record a result." : "Add it to your calendar now. You can record a mark later."}</SheetDescription>
        </SheetHeader>
        <form id="sac-form" className="px-4 pb-4" onChange={() => setError(null)} onSubmit={submit}>
          <FieldGroup>
            {!initialRecord && <div role="group" aria-label="Assessment type" className="flex flex-wrap gap-2">
              <Button type="button" aria-pressed={!logging} variant={logging ? "outline" : "secondary"} onClick={() => setLogging(false)}>Plan upcoming</Button>
              <Button type="button" aria-pressed={logging} variant={logging ? "secondary" : "outline"} onClick={() => setLogging(true)}>Log result</Button>
            </div>}
            <div className="grid gap-5 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="sac-subject">Subject</FieldLabel>
                {scopedSubject ? <Input id="sac-subject" value={subject} readOnly {...errorProps("subject")} /> : <SubjectCombobox id="sac-subject" subjects={options} preferredSubjects={preferredSubjects} value={subject} onValueChange={(value) => { setSubject(value); setError(null) }} allowCustom required placeholder="Search or enter a subject" {...errorProps("subject")} />}
              </Field>
              <Field>
                <FieldLabel htmlFor="sac-provider">School / provider</FieldLabel>
                <Input id="sac-provider" value={provider} onChange={(event) => setProvider(event.target.value)} placeholder="School or practice provider" required {...errorProps("provider")} />
              </Field>
            </div>
            <div className="grid gap-5 sm:grid-cols-[1fr_10rem]">
              <Field>
                <FieldLabel htmlFor="sac-title">SAC title</FieldLabel>
                <Input id="sac-title" value={title} onChange={(event) => setTitle(event.target.value)} placeholder="e.g. Outcome assessment" required {...errorProps("title")} />
              </Field>
              <Field>
                <FieldLabel htmlFor="sac-number">SAC number <span className="text-muted-foreground">(optional)</span></FieldLabel>
                <Input id="sac-number" value={sacNumber} onChange={(event) => setSacNumber(event.target.value)} placeholder="e.g. 2 or 3A" />
              </Field>
            </div>
            <div className="grid gap-5 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="sac-unit">Unit</FieldLabel>
                <Select items={SAC_UNITS.map((option) => ({ value: String(option), label: `Unit ${option}` }))} value={unit === null ? null : String(unit)} onValueChange={(value) => { setUnit(value === null ? null : Number(value) as SacUnit); setError(null) }}>
                  <SelectTrigger id="sac-unit" className="w-full" {...errorProps("unit")}><SelectValue placeholder="Select unit" /></SelectTrigger>
                  <SelectContent>{SAC_UNITS.map((option) => <SelectItem key={option} value={String(option)}>Unit {option}</SelectItem>)}</SelectContent>
                </Select>
                {error?.fields?.includes("unit") && <FieldError id="sac-error">{error.message}</FieldError>}
                <FieldDescription>Set this per subject so you can mix Units 1/2 and 3/4 if you’re accelerating.</FieldDescription>
              </Field>
              <Field>
                <FieldLabel htmlFor="sac-aos">Area of Study <span className="text-muted-foreground">(optional)</span></FieldLabel>
                <Input id="sac-aos" value={areaOfStudy} onChange={(event) => setAreaOfStudy(event.target.value)} placeholder="Area of Study 1" />
              </Field>
            </div>
            <div className="grid gap-5 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="sac-date">Date</FieldLabel>
                <Input id="sac-date" type="date" value={sacDay(scheduledAt)} onChange={(event) => setScheduledAt(moveSacDate(event.target.value, initialRecord?.scheduledAt))} required {...errorProps("date")} />
              </Field>
              <Field>
                <FieldLabel htmlFor="sac-duration">Time allowed (min)</FieldLabel>
                <Input id="sac-duration" type="number" inputMode="numeric" min="1" max="360" value={Number.isFinite(durationMinutes) ? durationMinutes : ""} onChange={(event) => setDurationMinutes(event.target.valueAsNumber)} required {...errorProps("duration")} />
              </Field>
            </div>
            <div className="border-t pt-5">
              {logging && <p className="mb-4 flex items-baseline justify-between gap-3 text-sm font-medium">Result{percent !== null && <span className="tabular-nums">{percent.toFixed(1)}%</span>}</p>}
              <div className="grid grid-cols-2 gap-5 sm:grid-cols-3">
                {logging && <><Field>
                  <FieldLabel htmlFor="sac-score">Mark</FieldLabel>
                  <Input id="sac-score" required={!initialRecord} type="number" min="0" step="any" value={score} onChange={(event) => setScore(event.target.value)} placeholder="—" {...errorProps("score")} />
                </Field>
                <Field>
                  <FieldLabel htmlFor="sac-maximum">Out of</FieldLabel>
                  <Input id="sac-maximum" required={!initialRecord} type="number" min="0.5" step="any" value={maxScore} onChange={(event) => setMaxScore(event.target.value)} placeholder="—" {...errorProps("maximum")} />
                </Field></>}
                <Field className="col-span-2 sm:col-span-1">
                  <FieldLabel htmlFor="sac-weighting">Weighting % <span className="text-muted-foreground">(optional)</span></FieldLabel>
                  <Input id="sac-weighting" type="number" min="0.1" max="100" step="any" value={weighting} onChange={(event) => setWeighting(event.target.value)} {...errorProps("weighting")} />
                </Field>
              </div>
              {initialRecord && <FieldDescription className="mt-2">Leave mark and maximum blank to keep a planned SAC.</FieldDescription>}
            </div>
            {logging && (score.trim() !== "" || maxScore.trim() !== "") ? <PerformanceContextFields value={performanceContext} onChange={setPerformanceContext} idPrefix="sac-context" /> : null}
            <Field>
              <FieldLabel htmlFor="sac-notes">Notes <span className="text-muted-foreground">(optional)</span></FieldLabel>
              <Textarea id="sac-notes" value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Topics to revise or feedback from your teacher" />
            </Field>
            {error && !error.fields?.includes("unit") && <FieldError id="sac-error">{error.message}</FieldError>}
          </FieldGroup>
        </form>
        <SheetFooter><Button type="submit" form="sac-form">{initialRecord ? "Save changes" : "Save SAC"}</Button></SheetFooter>
      </SheetContent>
      <DiscardChangesDialog
        open={confirmingClose}
        onKeep={() => setConfirmingClose(false)}
        onDiscard={() => { setConfirmingClose(false); onOpenChange(false) }}
      />
    </Sheet>
  )
}
