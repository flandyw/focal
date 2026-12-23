import { useMemo, useState } from "react"
import { ExternalLink, FileCheck2, Play } from "lucide-react"
import { CartesianGrid, Line, LineChart, ReferenceLine, XAxis, YAxis } from "recharts"
import { Badge } from "./ui/badge"
import { Button } from "./ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "./ui/card"
import { ChartContainer, ChartLegend, ChartLegendContent, ChartTooltip, ChartTooltipContent, type ChartConfig } from "./ui/chart"
import { FieldError } from "./ui/field"
import { Input } from "./ui/input"
import { Label } from "./ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./ui/select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "./ui/table"
import { PageHeader } from "./page-header"
import { SubjectCombobox } from "./subject-combobox"
import {
  buildVcaaYearInsights,
  formatOrdinal,
  formatReferenceName,
  normaliseComparisonName,
  type AssessmentReference,
  type ExamAttempt,
} from "../lib/exam-data"
import { firstPreferredSubject, prioritiseSubjects } from "../lib/subjects"
import type { ExamTimerPreset } from "./exam-timer-mode"
import { getKnownExamConditions } from "../lib/exam-conditions"
import { getCachedVcaaExams, getVcaaExamCompanions, getVcaaExamPaper, getVcaaExamProvider, type VcaaStudyResources } from "../lib/vcaa-resources"

const chartConfig = {
  aPlusCutoffPercentage: { label: "A+ cutoff", color: "var(--chart-1)" },
  meanPercentage: { label: "Estimated mean", color: "var(--chart-3)" },
  medianPercentage: { label: "Estimated median", color: "var(--chart-4)" },
} satisfies ChartConfig

function formatPercent(value: number | null) {
  return value === null ? "—" : `${value.toFixed(1)}%`
}

export type VcaaExplorerPreset = {
  subject: string
  paper: string
  score: number
}

export function VcaaExplorer({ references, attempts, preferredSubjects, studies = [], initialSelection, onOpenLibrary, onStart }: { references: AssessmentReference[]; attempts: ExamAttempt[]; preferredSubjects: string[]; studies?: VcaaStudyResources[]; initialSelection?: VcaaExplorerPreset | null; onOpenLibrary?: (subject: string) => void; onStart?: (preset: ExamTimerPreset) => void }) {
  const scoredAttempts = attempts.filter((attempt) => Number.isFinite(attempt.rawScore) && Number.isFinite(attempt.rawMax) && attempt.rawMax > 0)
    .toSorted((a, b) => b.completedAt.localeCompare(a.completedAt))
  const subjects = useMemo(
    () => prioritiseSubjects(references.map((reference) => reference.studyName), preferredSubjects),
    [preferredSubjects, references],
  )
  const resourceSubjects = useMemo(() => new Set(getCachedVcaaExams(studies).map((exam) => normaliseComparisonName(exam.studyName))), [studies])
  const presetSubject = subjects.find((item) => normaliseComparisonName(item) === normaliseComparisonName(initialSelection?.subject ?? ""))
  const attemptSubject = scoredAttempts.flatMap((attempt) => subjects.filter((item) => normaliseComparisonName(item) === normaliseComparisonName(attempt.subject)))[0]
  const initialSubject = presetSubject || firstPreferredSubject(subjects, preferredSubjects) || attemptSubject || subjects.find((item) => resourceSubjects.has(normaliseComparisonName(item))) || (subjects[0] ?? "")
  const latestAttempt = scoredAttempts.find((attempt) => normaliseComparisonName(attempt.subject) === normaliseComparisonName(initialSubject))
  const [subjectValue, setSubject] = useState(initialSubject)
  const subject = subjects.includes(subjectValue) ? subjectValue : initialSubject
  const subjectReferences = useMemo(() => references.filter((reference) => reference.studyName === subject), [references, subject])
  const papers = useMemo(() => [...new Map(subjectReferences.map((reference) => [
    normaliseComparisonName(reference.name),
    formatReferenceName(reference.name),
  ])).entries()], [subjectReferences])
  const latestPaperKey = initialSelection && normaliseComparisonName(initialSelection.subject) === normaliseComparisonName(subject)
    ? normaliseComparisonName(initialSelection.paper)
    : latestAttempt && subject === initialSubject ? normaliseComparisonName(latestAttempt.paper) : ""
  const [paper, setPaper] = useState(papers.some(([key]) => key === latestPaperKey) ? latestPaperKey : (papers[0]?.[0] ?? ""))
  const selectedPaper = papers.some(([key]) => key === paper) ? paper : (papers[0]?.[0] ?? "")
  const paperLabel = papers.find(([key]) => key === selectedPaper)?.[1]
  const initialScore = initialSelection && normaliseComparisonName(initialSelection.subject) === normaliseComparisonName(initialSubject)
    ? initialSelection.score
    : latestAttempt
    ? (latestAttempt.rawScore / latestAttempt.rawMax) * 100
    : 75
  const [score, setScore] = useState(() => Math.min(100, Math.max(0, initialScore || 0)))
  const [example, setExample] = useState(!initialSelection && !latestAttempt)
  const [scoreText, setScoreText] = useState(() => String(score))
  const scoreInvalid = scoreText.trim() === "" || !(Number(scoreText) >= 0 && Number(scoreText) <= 100)
  const matchingReferences = useMemo(() => subjectReferences.filter(
    (reference) => normaliseComparisonName(reference.name) === selectedPaper,
  ), [subjectReferences, selectedPaper])
  const [bandYear, setBandYear] = useState<number | null>(null)
  const bandReferences = useMemo(() => matchingReferences.toSorted((a, b) => b.year - a.year), [matchingReferences])
  const bandReference = bandReferences.find((reference) => reference.year === bandYear) ?? bandReferences[0]
  const insights = useMemo(() => buildVcaaYearInsights(matchingReferences, score), [matchingReferences, score])
  const estimatedGrade = insights.find((insight) => insight.year === bandReference?.year)?.grade
  const latest = insights.at(-1)
  const cohortTotal = insights.reduce((total, insight) => total + (insight.cohortSize ?? 0), 0)
  const selectedStudy = useMemo(() => studies.find((study) => normaliseComparisonName(study.studyName) === normaliseComparisonName(subject)), [studies, subject])
  const selectedExams = useMemo(() => getCachedVcaaExams(selectedStudy ? [selectedStudy] : []), [selectedStudy])
  const selectedExam = useMemo(() => selectedExams.filter((exam) =>
    normaliseComparisonName(getVcaaExamPaper(exam)) === selectedPaper && exam.year !== null,
  ).toSorted((first, second) => (second.year ?? 0) - (first.year ?? 0))[0], [selectedExams, selectedPaper])
  const selectedCompanions = selectedExam ? getVcaaExamCompanions(selectedExam, selectedStudy) : null
  const selectedReference = selectedExam ? matchingReferences.find((reference) => reference.year === selectedExam.year) : undefined
  const selectedConditions = selectedExam ? getKnownExamConditions(selectedExam.studyName, getVcaaExamPaper(selectedExam)) : null
  const selectedTimerPreset: ExamTimerPreset | null = selectedExam?.year === null || !selectedExam ? null : {
    subject: selectedExam.studyName,
    provider: getVcaaExamProvider(selectedExam),
    examYear: selectedExam.year,
    paper: getVcaaExamPaper(selectedExam),
    marks: selectedConditions?.marks ?? selectedReference?.maxScore ?? 100,
    readingMinutes: selectedConditions?.readingMinutes,
    writingMinutes: selectedConditions?.writingMinutes,
  }
  const summary = insights.length
    ? `${subject} ${paperLabel ?? "exam"}: ${insights.length} years of official grade bands. A ${score.toFixed(1)}% score is estimated as ${latest?.grade ?? "ungraded"} and the ${latest?.percentile === null || latest?.percentile === undefined ? "unknown" : formatOrdinal(latest.percentile)} percentile in ${latest?.year}.`
    : `No VCAA grade distributions are available for ${subject}.`

  if (!references.length) {
    return (
      <div className="grid gap-5 lg:gap-6">
        <PageHeader title="Benchmarks" description="Compare a mark with official VCAA grade distributions" />
        <Card><CardContent className="grid justify-items-center gap-3 py-10 text-center text-sm text-muted-foreground"><p>Couldn’t load the VCAA reference data. Check your connection and try reloading.</p><Button variant="outline" onClick={() => window.location.reload()}>Reload</Button></CardContent></Card>
      </div>
    )
  }

  return (
    <div className="grid gap-5 lg:gap-6">
      <PageHeader title="Benchmarks" description="Compare a mark with official VCAA grade distributions">
        {onOpenLibrary ? <Button variant="outline" onClick={() => onOpenLibrary(subject)}>Paper library</Button> : null}
      </PageHeader>

      <Card className="min-w-0 border-border bg-card">
        <CardContent className="grid grid-cols-2 items-start gap-4 md:grid-cols-3">
          <div className="col-span-2 grid min-w-0 gap-2 md:col-span-1">
            <Label htmlFor="vcaa-subject">Benchmark subject</Label>
            <SubjectCombobox subjects={subjects} preferredSubjects={preferredSubjects} value={subject} onValueChange={(value) => { setSubject(value); setPaper("") }} id="vcaa-subject" className="w-full" placeholder="Search VCAA subjects" />
          </div>
          <div className="grid min-w-0 gap-2">
            {papers.length > 1 ? (
              <>
                <Label htmlFor="vcaa-paper">Exam</Label>
                <Select value={selectedPaper} onValueChange={(value) => setPaper(value ?? "")}>
                  <SelectTrigger id="vcaa-paper" className="w-full"><SelectValue>{paperLabel ?? "Choose an exam"}</SelectValue></SelectTrigger>
                  <SelectContent>{papers.map(([key, label]) => <SelectItem key={key} value={key}>{label}</SelectItem>)}</SelectContent>
                </Select>
              </>
            ) : (
              <dl className="grid gap-2">
                <dt className="text-sm leading-none font-medium">Exam</dt>
                <dd className="flex min-h-9 items-center rounded-sm border border-border bg-muted/40 px-2.5 max-sm:min-h-11">{paperLabel ?? "—"}</dd>
              </dl>
            )}
          </div>
          <div className="grid min-w-0 gap-2">
            <Label htmlFor="vcaa-score">{example ? "Example score (%)" : "Score to compare (%)"}</Label>
            <Input id="vcaa-score" type="number" min={0} max={100} step="any" value={scoreText} aria-invalid={scoreInvalid || undefined} aria-describedby={scoreInvalid ? "vcaa-score-error" : undefined} onChange={(event) => {
              const next = event.currentTarget.value
              setExample(false)
              setScoreText(next)
              const value = Number(next)
              if (next.trim() !== "" && value >= 0 && value <= 100) setScore(value)
            }} />
            {scoreInvalid ? <FieldError id="vcaa-score-error">Enter a score from 0 to 100. Showing {score.toFixed(1)}%.</FieldError> : null}
          </div>
          <div className="col-span-full grid grid-cols-3 gap-3 border-t pt-4 text-xs text-muted-foreground sm:text-sm" aria-live="polite">
            <div>Latest grade<strong className="mt-1 block font-heading text-2xl text-primary">{latest?.grade ?? "—"}</strong></div>
            <div>Percentile<strong className="mt-1 block font-heading text-2xl text-foreground">{latest?.percentile == null ? "—" : formatOrdinal(latest.percentile)}</strong></div>
            <div>A+ cutoff<strong className="mt-1 block font-heading text-2xl text-foreground">{formatPercent(latest?.aPlusCutoffPercentage ?? null)}</strong></div>
          </div>
        </CardContent>
      </Card>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(18rem,1fr)]">
        <Card className="min-w-0">
          <CardHeader>
            <CardTitle>Grade boundaries over time</CardTitle>
            <CardDescription>{summary}</CardDescription>
          </CardHeader>
          <CardContent className="min-w-0">
            <ChartContainer config={chartConfig} className="h-64 w-full min-w-0 aspect-auto sm:h-80" role="group" aria-label="Grade boundaries chart">
              <LineChart data={insights} margin={{ left: 4, right: 12, top: 12 }} accessibilityLayer>
                <CartesianGrid vertical={false} />
                <XAxis dataKey="year" tick={{ fill: "var(--muted-foreground)" }} tickLine={false} axisLine={false} allowDecimals={false} />
                <YAxis domain={[0, 100]} width={42} tick={{ fill: "var(--muted-foreground)" }} tickLine={false} axisLine={false} tickFormatter={(value) => `${value}%`} />
                <ChartTooltip filterNull={false} content={<ChartTooltipContent formatter={(value, name) => <div className="flex flex-1 items-center justify-between gap-4"><span className="text-muted-foreground">{chartConfig[name as keyof typeof chartConfig]?.label}</span><span className="font-medium tabular-nums">{formatPercent(value == null ? null : Number(value))}</span></div>} />} />
                <ChartLegend content={<ChartLegendContent />} />
                <ReferenceLine y={score} stroke="var(--foreground)" strokeDasharray="4 4" label={{ value: `${example ? "Example" : "Score"} ${score.toFixed(1)}%`, position: "insideTopRight", fontSize: 11, fill: "var(--foreground)" }} />
                <Line type="monotone" dataKey="aPlusCutoffPercentage" stroke="var(--color-aPlusCutoffPercentage)" strokeWidth={2} connectNulls isAnimationActive={false} />
                <Line type="monotone" dataKey="meanPercentage" stroke="var(--color-meanPercentage)" strokeWidth={2} isAnimationActive={false} />
                <Line type="monotone" dataKey="medianPercentage" stroke="var(--color-medianPercentage)" strokeWidth={2} strokeDasharray="5 3" isAnimationActive={false} />
              </LineChart>
            </ChartContainer>
            <p className="mt-3 text-xs text-muted-foreground">A+ cutoffs are official. Mean, median, and percentile values are estimates because VCAA publishes grouped grade bands rather than individual marks.</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Coverage</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-5">
            <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-3 text-sm">
              <dt className="text-muted-foreground">Years</dt><dd className="text-right font-medium tabular-nums">{insights.length}</dd>
              <dt className="text-muted-foreground">Range</dt><dd className="text-right font-medium tabular-nums">{insights.length ? `${insights[0].year}–${latest?.year}` : "—"}</dd>
              <dt className="text-muted-foreground">Students represented</dt><dd className="text-right font-medium tabular-nums">{cohortTotal ? cohortTotal.toLocaleString("en-AU") : "—"}</dd>
            </dl>
            {selectedExam ? (
              <div className="grid gap-2 border-t pt-4">
                <p className="text-sm font-medium">Latest paper · {selectedExam.year}</p>
                {selectedTimerPreset && onStart ? <Button onClick={() => onStart(selectedTimerPreset)}><Play />Start timed attempt</Button> : null}
                <Button nativeButton={false} variant="outline" render={<a href={selectedExam.url} target="_blank" rel="noreferrer" />}><ExternalLink />Open exam paper</Button>
                {selectedCompanions?.reports.map((report, _, reports) => {
                  const name = (label: string) => /assessment guide/i.test(label) ? "Assessment guide" : "Examiner report"
                  // Two reports with the same short name show their official labels so each link stays distinct.
                  const ambiguous = reports.filter(({ label }) => name(label) === name(report.label)).length > 1
                  return <Button nativeButton={false} key={report.url} variant="outline" className={ambiguous ? "h-auto min-h-9 py-2 text-left whitespace-normal" : undefined} render={<a href={report.url} target="_blank" rel="noreferrer" />}><FileCheck2 />{ambiguous ? report.label : name(report.label)}</Button>
                })}
              </div>
            ) : selectedStudy ? <Button nativeButton={false} variant="outline" render={<a href={selectedStudy.pageUrl} target="_blank" rel="noreferrer" />}><ExternalLink />Open official study page</Button> : null}
          </CardContent>
        </Card>
      </div>

      <Card className="min-w-0">
        <CardHeader>
          <CardTitle id="vcaa-year-detail">Year-by-year detail</CardTitle>
          <CardDescription className="md:hidden">Scroll sideways for more statistics and the source PDF.</CardDescription>
        </CardHeader>
        <CardContent>
          <div role="region" aria-labelledby="vcaa-year-detail" tabIndex={0} className="overflow-x-auto overscroll-x-contain focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring [&>div]:overflow-visible">
            <Table>
              <TableHeader><TableRow><TableHead className="max-md:sticky max-md:left-0 max-md:z-10 max-md:border-r max-md:bg-secondary">Year</TableHead><TableHead className="text-right">Cohort</TableHead><TableHead className="text-right">A+ cutoff</TableHead><TableHead className="text-right">Est. mean</TableHead><TableHead className="text-right">Est. median</TableHead><TableHead>Your result</TableHead><TableHead className="text-right">Source</TableHead></TableRow></TableHeader>
              <TableBody>{insights.toReversed().map((insight) => (
                <TableRow key={insight.year}>
                  <th scope="row" className="px-3 py-3 text-left font-medium tabular-nums max-md:sticky max-md:left-0 max-md:z-10 max-md:border-r max-md:bg-card">{insight.year}</th>
                  <TableCell className="text-right tabular-nums">{insight.cohortSize?.toLocaleString("en-AU") ?? "—"}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatPercent(insight.aPlusCutoffPercentage)}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatPercent(insight.meanPercentage)}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatPercent(insight.medianPercentage)}</TableCell>
                  <TableCell><span className="font-medium">{insight.grade ?? "—"}</span>{insight.percentile !== null ? <span className="text-xs text-muted-foreground tabular-nums"> · {formatOrdinal(insight.percentile)} percentile</span> : null}</TableCell>
                  <TableCell className="text-right"><Button nativeButton={false} variant="ghost" size="sm" render={<a href={insight.sourceUrl} target="_blank" rel="noreferrer" />}><ExternalLink />PDF<span className="sr-only"> for {insight.year}</span></Button></TableCell>
                </TableRow>
              ))}</TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>

      {bandReference ? (
        <Card className="min-w-0">
          <CardHeader>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-1">
                <CardTitle>Official grade bands</CardTitle>
                <CardDescription>
                  Published mark ranges out of {bandReference.maxScore} and the share of students in each band.
                </CardDescription>
              </div>
              <div className="flex items-center gap-2">
                <Label htmlFor="vcaa-band-year">Year</Label>
                <Select value={bandReference.year} onValueChange={setBandYear}>
                  <SelectTrigger id="vcaa-band-year"><SelectValue>{bandReference.year}</SelectValue></SelectTrigger>
                  <SelectContent>{bandReferences.map(({ year }) => <SelectItem key={year} value={year}>{year}</SelectItem>)}</SelectContent>
                </Select>
              </div>
            </div>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader><TableRow><TableHead>Grade</TableHead><TableHead className="text-right">Mark range</TableHead><TableHead className="text-right">Cohort share</TableHead></TableRow></TableHeader>
              <TableBody>{bandReference.gradeBands.toReversed().map((band) => (
                <TableRow key={band.grade}>
                  <TableCell className="font-medium">{band.grade}{band.grade === estimatedGrade ? <Badge variant="secondary" className="ml-2">{example ? "Example estimate" : "Your estimate"}</Badge> : null}</TableCell>
                  <TableCell className="text-right tabular-nums">{band.minScore === null || band.maxScore === null ? "—" : `${band.minScore}–${band.maxScore}`}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatPercent(band.percentage)}</TableCell>
                </TableRow>
              ))}</TableBody>
            </Table>
          </CardContent>
        </Card>
      ) : null}
    </div>
  )
}
