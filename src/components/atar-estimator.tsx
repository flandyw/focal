import { useEffect, useDeferredValue, useMemo, useRef, useState } from "react"
import { useInView } from "framer-motion"
import { toast } from "sonner"
import { Save } from "lucide-react"
import { Button } from "./ui/button"
import { Input } from "./ui/input"
import { Label } from "./ui/label"
import { PageHeader } from "./page-header"
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./ui/select"
import { AtarStudiesCard } from "./atar/atar-studies-card"
import { AtarSummary } from "./atar/atar-summary"
import { AtarScenariosCard } from "./atar/atar-scenarios-card"
import { AtarWidgetCard } from "./atar/atar-widget-card"
import { macDesktop } from "../lib/widgets"
import { AtarTrendCard, StudyBreakdown } from "./atar/atar-charts"
import { atarYears, buildAtarHistory, buildAtarModel, subjectAtarRows } from "../lib/atar-model"
import type { AppData, AssessmentReference, AtarEstimatorRow, SavedAtarEstimate } from "../lib/exam-data"
import { atarScalingReference, normaliseScalingStudyName, type ScalingReference } from "../lib/scaling"
import { prioritiseSubjects } from "../lib/subjects"
import { workspaceKey } from "../lib/workspace"
import { isAtarEstimatorRow } from "../lib/exam-data"
import { IS_PREVIEW } from "../lib/host"

type Row = AtarEstimatorRow

function loadDraft() {
  try {
    const draft = JSON.parse(localStorage.getItem(workspaceKey("examtrack:atar-draft:v1")) ?? "null") as { year: number; rows: Row[]; target: number | null } | null
    if (draft && Number.isInteger(draft.year) && Array.isArray(draft.rows) && draft.rows.length && draft.rows.every(isAtarEstimatorRow)
        && (draft.target === null || Number.isFinite(draft.target) && draft.target >= 1 && draft.target <= 99.95)) return draft
  } catch { /* A damaged draft cannot replace a saved scenario. */ }
  return null
}

function newRow(code = ""): Row {
  return { id: crypto.randomUUID(), code, raw: "", usePrediction: Boolean(code) }
}

export function AtarEstimator({
  data,
  references,
  scalingReferences,
  savedEstimates,
  onSaveEstimate,
  onDeleteEstimate,
  onLogPractice,
  onTargetChange,
  onLockScore,
}: {
  data: AppData
  references: AssessmentReference[]
  scalingReferences: ScalingReference[]
  savedEstimates: SavedAtarEstimate[]
  onSaveEstimate: (estimate: SavedAtarEstimate) => void
  onDeleteEstimate: (id: string) => void
  onLogPractice: () => void
  onTargetChange: (target: number, deadline: string) => void
  onLockScore: (subject: string, score: number | null) => void
}) {
  const summary = useRef<HTMLDivElement>(null)
  const summaryVisible = useInView(summary, { initial: true })
  const years = useMemo(() => atarYears(scalingReferences), [scalingReferences])
  const [draft] = useState(loadDraft)
  const goal = data.learning.goals.find((item) => item.kind === "atar" && !item.archivedAt)
  const [trial, setTrial] = useState<number | null | undefined>(draft?.target)
  const target = trial === undefined ? goal?.target ?? null : trial
  const [latest] = useState(() => savedEstimates.toSorted((first, second) => second.savedAt.localeCompare(first.savedAt))[0])
  const [year, setYear] = useState(draft?.year ?? latest?.year ?? years[0] ?? 2025)
  const studies = useMemo(() => {
    const available = [...new Set(scalingReferences.map((reference) => reference.code))].flatMap((code) => atarScalingReference(scalingReferences, code, year) ?? [])
    const order = new Map(prioritiseSubjects(available.map((study) => study.studyName), data.subjects).map((subject, index) => [subject, index]))
    return available.toSorted((first, second) => (order.get(first.studyName) ?? 0) - (order.get(second.studyName) ?? 0))
  }, [data.subjects, scalingReferences, year])
  const matches = (subject: string) => studies.find((study) => normaliseScalingStudyName(study.studyName) === normaliseScalingStudyName(subject))
  const [rows, setRows] = useState<Row[]>(() => {
    if (draft) return draft.rows
    if (latest) return latest.rows.map((row) => ({ ...row }))
    const own = subjectAtarRows(data.subjects, scalingReferences)
    if (own.length) return own.map((row) => newRow(row.code))
    return ["English", "Mathematical Methods", "Biology", "Chemistry"].map((name) => ({ ...newRow(matches(name)?.code), usePrediction: false }))
  })

  const [initial] = useState({ rows, year })
  useEffect(() => {
    if (rows === initial.rows && year === initial.year && trial === undefined) return
    try {
      localStorage.setItem(workspaceKey("examtrack:atar-draft:v1"), JSON.stringify({ year, rows, target }))
    } catch {
      toast.error("Draft couldn’t be saved. Keep this page open or save a scenario.", { id: "atar-draft" })
    }
  }, [initial, rows, year, target, trial])

  const model = useMemo(() => buildAtarModel({ data, references, scaling: scalingReferences, rows, year, target }), [data, references, scalingReferences, rows, year, target])
  const historyRows = useDeferredValue(rows)
  const history = useMemo(() => buildAtarHistory({ data, references, scaling: scalingReferences, rows: historyRows, year }), [data, references, scalingReferences, historyRows, year])
  const estimate = model.estimate
  const blanks = model.rows.filter((item) => item.issue === "blank" || (item.issue === "no-estimate" && !item.prediction))

  const [saveOpen, setSaveOpen] = useState(false)
  const [scenarioName, setScenarioName] = useState("")

  function addStudy() {
    const row = newRow()
    setRows((current) => [...current, row])
    requestAnimationFrame(() => document.getElementById(`atar-study-${row.id}`)?.focus())
  }

  function updateRow(id: string, patch: Partial<Row>) {
    setRows((current) => current.map((row) => row.id === id ? { ...row, ...patch } : row))
  }

  function tryScores(scores: Map<string, number>) {
    const original = new Map<Row, Row>()
    const next = rows.map((row) => {
      const score = scores.get(row.id)
      if (score === undefined) return row
      const updated = { ...row, raw: String(score), usePrediction: false }
      original.set(updated, row)
      return updated
    })
    setRows(next)
    toast("Manual scores applied", {
      duration: 8000,
      // Only restore rows that haven't since been edited or replaced by another scenario.
      action: { label: "Undo", onClick: () => setRows((current) => current.map((row) => original.get(row) ?? row)) },
    })
  }

  function saveEstimate() {
    if (!estimate) return
    const name = scenarioName.trim()
    onSaveEstimate({
      id: crypto.randomUUID(),
      ...(name ? { name } : {}),
      year,
      rows: rows.map((row) => ({ ...row })),
      atarLabel: estimate.atarLabel,
      aggregate: estimate.aggregate,
      savedAt: new Date().toISOString(),
    })
    setSaveOpen(false)
    setScenarioName("")
  }

  function renameEstimate(saved: SavedAtarEstimate, name: string) {
    const trimmed = name.trim()
    const { name: _, ...rest } = saved
    onSaveEstimate(trimmed ? { ...rest, name: trimmed } : rest)
  }

  function deleteEstimate(saved: SavedAtarEstimate) {
    onDeleteEstimate(saved.id)
    toast("Scenario deleted", { duration: 8000, action: { label: "Undo", onClick: () => onSaveEstimate(saved) } })
  }

  function loadEstimate(saved: SavedAtarEstimate) {
    summary.current?.scrollIntoView({ block: "start" })
    setYear(saved.year)
    setRows(saved.rows.map((row) => ({ ...row })))
    const count = saved.rows.filter((row) => row.code).length
    toast(`Loaded ${saved.name ? `"${saved.name}"` : "saved scenario"}: ${count} ${count === 1 ? "study" : "studies"}, ${saved.year} VTAC`)
  }

  return (
    <div className="@container/atar grid min-w-0 grid-cols-1 gap-5 lg:gap-6">
      <PageHeader title="ATAR calculator" description="See how your scaled study scores add up to an estimated ATAR.">
        <Select value={String(year)} onValueChange={(value) => setYear(Number(value))}>
          <SelectTrigger className="w-32" aria-label="VTAC report year"><SelectValue>{year} VTAC</SelectValue></SelectTrigger>
          <SelectContent>{years.map((item) => <SelectItem key={item} value={String(item)}>{item} VTAC</SelectItem>)}</SelectContent>
        </Select>
        <Popover open={saveOpen} onOpenChange={(open) => { setSaveOpen(open); if (!open) setScenarioName("") }}>
          <PopoverTrigger render={<Button disabled={!estimate} />}><Save />Save scenario</PopoverTrigger>
          <PopoverContent align="end" className="w-72 max-w-[calc(100vw-2rem)]">
            <form className="grid gap-3" onSubmit={(event) => { event.preventDefault(); saveEstimate() }}>
              <div className="grid gap-1.5">
                <Label htmlFor="atar-scenario-name">Scenario name <span className="font-normal text-muted-foreground">(optional)</span></Label>
                <Input id="atar-scenario-name" autoFocus maxLength={60} placeholder="e.g. Conservative, Target scores" value={scenarioName} onChange={(event) => setScenarioName(event.target.value)} />
              </div>
              <div className="flex justify-end gap-2">
                <Button type="button" variant="ghost" size="sm" onClick={() => { setSaveOpen(false); setScenarioName("") }}>Cancel</Button>
                <Button type="submit" size="sm" disabled={!estimate}><Save />Save</Button>
              </div>
            </form>
          </PopoverContent>
        </Popover>
      </PageHeader>

      <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
        <span>{IS_PREVIEW ? "Sample draft · Resets on reload" : "Draft stays on this device. Save a scenario to compare later."}</span>
        {rows.length === 4 && !data.subjects.length && rows.every((row) => !row.raw && row.code) &&
          <Button size="sm" variant="outline" onClick={() => tryScores(new Map(rows.map((row, index) => [row.id, [35, 37, 33, 36][index]])))}>Try example scores</Button>}
      </div>
      <div ref={summary} className="min-w-0 scroll-mt-16">
        <AtarSummary model={model} blanks={blanks} onTargetChange={setTrial} onTryPath={tryScores} goal={goal} onMakeGoal={onTargetChange} />
      </div>
      <div className="grid min-w-0 grid-cols-1 items-start gap-4 @[58rem]/atar:grid-cols-[minmax(0,1.9fr)_minmax(20rem,1fr)]">
        <AtarStudiesCard
          references={references}
          model={model}
          showEstimate={!summaryVisible}
          studies={studies}
          subjects={data.subjects}
          unscaledSubjects={data.subjects.filter((subject) => !matches(subject))}
          onUpdate={updateRow}
          onLock={onLockScore}
          onAdd={addStudy}
          onRemove={(id) => setRows((current) => current.filter((row) => row.id !== id))}
          onLogPractice={onLogPractice}
        />
        <div className="grid min-w-0 grid-cols-1 gap-4 @[58rem]/atar:col-start-2 @[58rem]/atar:row-span-2">
          <StudyBreakdown model={model} blanks={blanks.length} onFill={(score) => tryScores(new Map(blanks.map((item) => [item.row.id, score])))} />
          <AtarScenariosCard saved={savedEstimates} currentEstimate={estimate} currentYear={year} onLoad={loadEstimate} onRename={renameEstimate} onDelete={deleteEstimate} />
        </div>
        <AtarTrendCard history={history} target={model.target} />
      </div>
      {macDesktop() ? <AtarWidgetCard saved={savedEstimates} onLoad={loadEstimate} /> : null}

      <p className="max-w-[80ch] text-xs leading-relaxed text-muted-foreground">
        Estimates use {year} VTAC aggregate bands and interpolated scaling for raw scores of 20–50. VTAC recalculates both each year. Course eligibility also depends on prerequisites and selection requirements.
      </p>
    </div>
  )
}
