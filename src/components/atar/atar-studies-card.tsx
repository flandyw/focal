import { useState } from "react"
import { Dialog as DialogPrimitive } from "@base-ui/react/dialog"
import { Calculator, Info, Lock, LockOpen, Plus, X } from "lucide-react"
import { Button } from "../ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "../ui/card"
import { Input } from "../ui/input"
import { Popover, PopoverContent, PopoverTrigger } from "../ui/popover"
import { SubjectCombobox } from "../subject-combobox"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "../ui/dialog"
import { mockExamPapers, mockStudyScore, sacPercentileFromRank } from "../../lib/study-score"
import type { AssessmentReference, AtarEstimatorRow } from "../../lib/exam-data"
import type { AtarModel, AtarModelRow } from "../../lib/atar-model"
import type { ScalingReference } from "../../lib/scaling"

// Measure the space inside the card, accounting for the sidebar and reading width.
const columns = "@[34rem]:grid-cols-[minmax(12rem,1.25fr)_minmax(8rem,1fr)_5rem_4rem_2rem]"

export function AtarStudiesCard({ references, model, showEstimate, studies, subjects, unscaledSubjects, onUpdate, onLock, onAdd, onRemove, onLogPractice }: {
  model: AtarModel
  showEstimate: boolean
  studies: ScalingReference[]
  references: AssessmentReference[]
  subjects: string[]
  unscaledSubjects: string[]
  onUpdate: (id: string, patch: Partial<AtarEstimatorRow>) => void
  onLock: (subject: string, score: number | null) => void
  onAdd: () => void
  onRemove: (id: string) => void
  onLogPractice: () => void
}) {
  const { rows } = model
  const selected = new Set(rows.map((item) => item.row.code))
  return (
    <Card className="min-w-0 gap-0 overflow-visible pt-0">
      <CardHeader className="sticky top-0 z-10 flex flex-wrap items-center justify-between rounded-t-lg bg-card py-3 [[data-desktop]_&]:top-14">
        <CardTitle>{showEstimate && model.estimate ? <span className="text-primary tabular-nums">ATAR {model.estimate.atarLabel}</span> : "Study scores"}</CardTitle>
        <Button size="sm" variant="outline" onClick={onAdd}><Plus />Add study</Button>
      </CardHeader>
      <CardContent className="@container min-w-0">
        {unscaledSubjects.map((subject) => <p key={subject} className="mb-2 text-xs text-destructive">{subject} has no published scaling data. Add a matching study to include it.</p>)}
        <div aria-hidden className={`hidden gap-3 pb-2 text-xs font-medium text-muted-foreground @[34rem]:grid ${columns}`}>
          <span>Study</span><span>Adjust score</span><span className="text-center">Raw</span><span className="text-right">Scaled</span>
        </div>
        <div className="border-t divide-y">
          {rows.toSorted((a, b) => Number(a.completedYear !== undefined) - Number(b.completedYear !== undefined)).map((item) => (
            <StudyRow
              key={item.row.id}
              references={references}
              item={item}
              options={studies.filter((study) => study.code === item.row.code || !selected.has(study.code)).map((study) => study.studyName)}
              subjects={subjects}
              onUpdate={(patch) => onUpdate(item.row.id, patch)}
              onLock={(score) => item.study && onLock(item.study.studyName, score)}
              onStudy={(name) => {
                const code = studies.find((study) => study.studyName === name)?.code ?? ""
                if (code === item.row.code) return
                onUpdate(item.row.id, { code, raw: "", usePrediction: false })
                if (code) requestAnimationFrame(() => document.getElementById(`atar-score-${item.row.id}`)?.focus())
              }}
              onRemove={rows.length > 1 ? () => onRemove(item.row.id) : undefined}
              onLogPractice={onLogPractice}
            />
          ))}
        </div>
      </CardContent>
    </Card>
  )
}

function StudyRow({ references, item, options, subjects, onUpdate, onLock, onStudy, onRemove, onLogPractice }: {
  item: AtarModelRow
  options: string[]
  references: AssessmentReference[]
  subjects: string[]
  onUpdate: (patch: Partial<AtarEstimatorRow>) => void
  onLock: (score: number | null) => void
  onStudy: (name: string) => void
  onRemove?: () => void
  onLogPractice: () => void
}) {
  const { row, study, scaling, prediction, completedYear, rawScore, scaledScore } = item
  const locked = item.source === "final"
  const invalid = item.issue === "invalid-manual"
  const name = study?.studyName ?? "subject"
  const delta = scaledScore !== null && rawScore !== null ? scaledScore - rawScore : null
  const manual = (raw: string) => onUpdate({ raw, usePrediction: false })
  return (
    <div role="group" aria-label={name} className={`relative grid grid-cols-2 @[18rem]:grid-cols-[minmax(0,1fr)_5rem_4rem] items-center gap-x-3 gap-y-2 py-3 last:pb-0 tabular-nums ${columns}`}>
      <div className="col-span-full min-w-0 pr-12 @[34rem]:col-span-1 @[34rem]:pr-0">
        <label className="sr-only" htmlFor={`atar-study-${row.id}`}>Choose a study</label>
        <SubjectCombobox id={`atar-study-${row.id}`} subjects={options} preferredSubjects={subjects} value={study?.studyName ?? ""} onValueChange={onStudy} className="w-full" placeholder="Choose a study" />
      </div>
      <div className="col-span-full flex flex-wrap items-center gap-1.5 @[34rem]:row-start-2">
        {locked ? (
          <Button size="sm" variant="secondary" aria-label={`Unlock the final study score for ${name}`} onClick={() => onLock(null)}><LockOpen />Unlock final score</Button>
        ) : (
          <>
            <div className="inline-flex rounded-md bg-muted p-0.5" role="group" aria-label={`Score source for ${name}`}>
              {["Focal", "Manual"].map((label) => (
                <Button key={label} size="xs" variant="ghost" className="text-muted-foreground aria-pressed:bg-card aria-pressed:text-primary aria-pressed:shadow-xs" aria-pressed={row.usePrediction === (label === "Focal")} onClick={() => onUpdate({ usePrediction: label === "Focal" })}>{label}</Button>
              ))}
            </div>
            {study && <MockScore key={study.code} subject={name} references={references} onApply={manual} />}
            {row.usePrediction && study ? <PracticeDetails item={item} onLogPractice={onLogPractice} /> : null}
            {completedYear !== undefined && !row.usePrediction && rawScore !== null ? (
              <Button size="sm" variant="outline" aria-label={`Lock in ${rawScore} as the final study score for ${name} across all scenarios`} onClick={() => onLock(rawScore)}><Lock />Lock in</Button>
            ) : null}
          </>
        )}
        {completedYear !== undefined ? (
          <span className="text-xs text-muted-foreground">
            {locked ? "Locked across scenarios · " : ""}Completed {completedYear}
            {scaling ? ` · ${scaling.year} scaling${scaling.year !== completedYear ? " (fallback)" : ""}` : ""}
          </span>
        ) : null}
        {!study && row.code ? <span className="text-xs text-destructive">No scaling for {row.code}. Choose a matching study.</span> : null}
        {invalid ? <span id={`score-error-${row.id}`} className="text-xs text-destructive">Enter a whole score from 20 to 50.</span> : null}
      </div>
      <div className="col-span-full min-w-0 @[18rem]:col-span-1 @[34rem]:col-start-2 @[34rem]:row-start-1">
        {rawScore === null ? (
          <div className="flex gap-1" role="group" aria-label={`Try a manual score for ${name}`}>
            {[30, 35, 40].map((score) => <Button key={score} variant="ghost" size="sm" disabled={!study} aria-label={`Set ${name} to ${score}`} className="min-w-0 flex-1 bg-muted/70 px-0 text-muted-foreground hover:bg-secondary hover:text-primary" onClick={() => manual(String(score))}>{score}</Button>)}
          </div>
        ) : (
          <input type="range" aria-label={`Adjust raw score for ${name}`} className="block h-10 w-full cursor-pointer accent-primary pointer-coarse:min-h-11 disabled:cursor-default" min={20} max={50} step={1} value={rawScore} disabled={locked} onChange={(event) => manual(event.target.value)} />
        )}
      </div>
      <div className="@[34rem]:col-start-3 @[34rem]:row-start-1">
        <Input
          id={`atar-score-${row.id}`}
          aria-label={`Raw study score for ${name}`}
          aria-invalid={invalid || undefined}
          aria-describedby={invalid ? `score-error-${row.id}` : undefined}
          className="px-1 text-center font-medium [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
          type="number" inputMode="numeric" min="20" max="50" step="1"
          value={locked ? rawScore ?? "" : row.usePrediction ? prediction?.studyScore ?? "" : row.raw}
          disabled={locked || !study}
          placeholder="20–50"
          onChange={(event) => manual(event.target.value)}
        />
      </div>
      <div className="text-right @[34rem]:col-start-4 @[34rem]:row-start-1">
        <span className="block text-xs text-muted-foreground @[34rem]:sr-only">Scaled</span>
        <span className="text-base font-semibold">{scaledScore?.toFixed(1) ?? "—"}</span>
        {delta !== null ? <span className="block text-xs text-muted-foreground">{delta > 0 ? "+" : ""}{delta.toFixed(1)}</span> : null}
      </div>
      <Button variant="ghost" size="icon-sm" className="absolute top-3 right-0 text-muted-foreground @[34rem]:static @[34rem]:col-start-5 @[34rem]:row-start-1" aria-label={`Remove ${name}`} disabled={!onRemove} onClick={onRemove}><X /></Button>
    </div>
  )
}

function PracticeDetails({ item, onLogPractice }: { item: AtarModelRow; onLogPractice: () => void }) {
  const { prediction, study } = item
  const label = !prediction ? "No practice estimate" : prediction.studyScore < 20 ? "Below scaling range" : `Likely ${prediction.low}–${prediction.high} · ${prediction.confidence.toLowerCase()} confidence`
  return (
    <Popover>
      <PopoverTrigger render={<Button size="xs" variant="ghost" className="h-auto max-w-full py-1 text-left whitespace-normal text-muted-foreground" />} aria-label={`${label}. Focal estimate details for ${study?.studyName}`}>
        <Info />{label}
      </PopoverTrigger>
      <PopoverContent align="start" className="max-w-[calc(100vw-2rem)] p-4">
        <p className="font-medium">{study?.studyName}</p>
        {prediction ? <>
          {prediction.studyScore < 20 ? <p>VTAC publishes scaling from 20. This prediction falls below that range.</p> : null}
          <p>{prediction.evidence.length} practice results used, {prediction.excludedAttemptCount} excluded.</p>
          <ul className="max-h-48 space-y-1 overflow-auto text-xs text-muted-foreground">{prediction.evidence.toSorted((a, b) => b.attempt.completedAt.localeCompare(a.attempt.completedAt)).map((evidence) => <li key={evidence.attempt.id}>{evidence.attempt.title} · {evidence.attempt.completedAt} · {evidence.referenceYear} distribution</li>)}</ul>
          <p>Recent results carry more weight. Focal uses practice papers to project SAC performance and missing maths papers. Recorded SAC marks are excluded.</p>
        </> : <p>Log a practice paper with valid marks and a matching grade distribution, or enter a manual score.</p>}
        <Button variant="outline" size="sm" onClick={onLogPractice}>Log practice</Button>
      </PopoverContent>
    </Popover>
  )
}

function MockScore({ subject, references, onApply }: {
  subject: string
  references: AssessmentReference[]
  onApply: (raw: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [byRank, setByRank] = useState(false)
  const [values, setValues] = useState<Record<string, string>>({})
  const papers = open ? mockExamPapers(subject, references) : []
  const hasBands = papers.every((paper) => paper.reference)
  const examWeight = papers.reduce((sum, paper) => sum + paper.weightPercent, 0)
  const rank = sacPercentileFromRank(Number(values.rank), Number(values.size), Number(values.median || 30))
  const invalidRank = byRank && values.rank && values.size && rank === null
  const marks = papers.map((paper) => Number(values[paper.label] || NaN))
  const sac = Number(values.sac || NaN)
  const percent = (value: number) => value >= 0 && value <= 100
  const valid = marks.every(percent) && (byRank ? rank !== null && (!values.median || (Number(values.median) >= 0 && Number(values.median) <= 50)) : percent(sac))
  const score = open && valid ? mockStudyScore(papers, marks, sac, byRank ? rank : hasBands ? null : sac) : null

  function field(key: string, label: string, min = 0, max?: number, step: number | "any" = "any") {
    return (
      <label key={key} className="grid min-w-0 gap-1.5 text-sm font-medium">
        {label}
        <Input type="number" inputMode={step === 1 ? "numeric" : "decimal"} min={min} max={max} step={step}
          required={key !== "median"} placeholder={key === "median" ? "30" : undefined}
          value={values[key] ?? ""} onChange={(event) => setValues({ ...values, [key]: event.target.value })} />
      </label>
    )
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogPrimitive.Trigger render={<Button size="xs" variant="outline" />} aria-label={`Mock score for ${subject}`}><Calculator />Mock score</DialogPrimitive.Trigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Mock study score</DialogTitle>
          <DialogDescription>{subject} · Try hypothetical results without logging practice.</DialogDescription>
        </DialogHeader>
        <form className="grid gap-4" onSubmit={(event) => {
          event.preventDefault()
          if (score === null || score < 20) return
          onApply(String(score))
          setOpen(false)
        }}>
          <fieldset className="grid gap-2">
            <legend className="mb-2 font-medium">SACs · {100 - examWeight}%</legend>
            <div className="flex rounded-md bg-muted p-1">
              {[hasBands ? "Average mark" : "Percentile", "School rank"].map((label, index) => (
                <Button key={label} type="button" size="sm" variant="ghost" className="flex-1 aria-pressed:bg-card aria-pressed:shadow-xs" aria-pressed={byRank === (index === 1)} onClick={() => setByRank(index === 1)}>{label}</Button>
              ))}
            </div>
            {byRank ? <>
              <div className="grid grid-cols-2 gap-3">
                {field("rank", "Your rank", 1, undefined, 1)}
                {field("size", "Cohort size", 1, undefined, 1)}
              </div>
              {invalidRank && <p role="alert" className="text-xs text-destructive">Enter a whole rank from 1 to the cohort size.</p>}
              {field("median", "School median study score (optional)", 0, 50)}
              <p className="text-xs text-muted-foreground">Rank 1 is highest. A blank median assumes 30.</p>
            </> : <>
              {field("sac", hasBands ? "SAC average (%)" : "SAC percentile", 0, 100)}
              <p className="text-xs text-muted-foreground">{hasBands ? "Uses exam grade bands as a rough guide to SAC difficulty. Choose rank if you know your position." : "Some exam bands are unavailable. Enter your estimated statewide SAC percentile."}</p>
            </>}
          </fieldset>
          <div className="grid auto-cols-fr grid-flow-col gap-3">
            {papers.map(({ label, weightPercent, reference }) => field(label, `${label} ${reference ? "(%)" : "percentile"} · ${weightPercent}%`, 0, 100))}
          </div>
          {(!byRank && (sac < 0 || sac > 100) || marks.some((mark) => mark < 0 || mark > 100)) && <p role="alert" className="text-xs text-destructive">Enter marks and percentiles from 0 to 100.</p>}
          {byRank && (Number(values.median) < 0 || Number(values.median) > 50) && <p role="alert" className="text-xs text-destructive">Enter a school median from 0 to 50.</p>}
          <div role="status" className="grid gap-1 rounded-lg bg-muted p-3">
            <div className="flex items-center justify-between font-medium">Estimated raw score <span className="text-xl tabular-nums">{score ?? "—"} / 50</span></div>
            <p className="text-xs text-muted-foreground">{score !== null && score < 20 ? "VTAC scaling starts at 20. This score can’t be applied." : valid && score === null ? "No grade band matches these marks." : `${papers.map(({ reference, label }) => reference ? label + " · " + reference.year + " VCAA" : label + " · estimated percentile").join(" / ")}. Actual moderation may differ.`}</p>
          </div>
          <Button type="submit" disabled={score === null || score < 20}>Use in ATAR as manual score</Button>
        </form>
      </DialogContent>
    </Dialog>
  )
}
