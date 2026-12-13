import { parseISO } from "date-fns"
import { Bar, BarChart, CartesianGrid, LabelList, Line, LineChart, ReferenceDot, ReferenceLine, XAxis, YAxis } from "recharts"
import { isCompletedSac, sacPercentage, type SacRecord } from "../lib/sac"
import type { ScalingReference } from "../lib/scaling"
import { ChartContainer, ChartTooltip, ChartTooltipContent } from "./ui/chart"
import { Panel } from "./workspace-layout"

export function ScalingChart({ report, score, scaled }: {
  report: ScalingReference
  score?: number
  scaled: number | null
}) {
  const points = [...report.points]
  if (score != null && scaled != null && !points.some((point) => point.rawScore === score)) {
    points.push({ rawScore: score, scaledScore: scaled })
  }
  points.sort((a, b) => a.rawScore - b.rawScore)
  const result = scaled == null ? undefined : `${score} raw → ${scaled.toFixed(1)} scaled`
  return (
    <Panel title={`VTAC scaling · ${report.year}`} action={result && <span className="text-sm font-medium tabular-nums">{result}</span>}>
      <ChartContainer config={{ scaledScore: { label: "Scaled score", color: "var(--primary)" } }}
        className="h-52 w-full aspect-auto" role="img" aria-label={`${report.year} ${report.studyName} estimated scaled score by raw score. ${result ?? ""}`}>
        <LineChart data={points} margin={{ top: 10, right: 12, bottom: 0, left: 0 }} accessibilityLayer>
          <CartesianGrid vertical={false} />
          <XAxis dataKey="rawScore" type="number" domain={[20, 50]} ticks={report.points.map((point) => point.rawScore)} axisLine={false} tickLine={false} tickMargin={8} />
          <YAxis domain={["auto", "auto"]} width={32} axisLine={false} tickLine={false} />
          <ChartTooltip content={<ChartTooltipContent labelFormatter={(value) => <>Raw score {value}</>} />} />
          <ReferenceLine segment={[{ x: 20, y: 20 }, { x: 50, y: 50 }]} ifOverflow="extendDomain" stroke="var(--muted-foreground)" strokeDasharray="4 4" />
          <Line type="linear" dataKey="scaledScore" stroke="var(--color-scaledScore)" strokeWidth={2} dot={{ r: 3, fill: "var(--card)" }} animationDuration={500} />
          {score != null && scaled != null && <ReferenceDot x={score} y={scaled} r={6} fill="var(--primary)" stroke="var(--card)" strokeWidth={2} />}
        </LineChart>
      </ChartContainer>
      <div className="mt-2 flex flex-wrap justify-center gap-x-5 gap-y-1 text-xs text-muted-foreground">
        <span className="flex items-center gap-2"><span className="w-5 border-t-2 border-primary" />Scaled score</span>
        <span className="flex items-center gap-2"><span className="w-5 border-t border-dashed border-current" />Raw score</span>
      </div>
    </Panel>
  )
}

export function SacResultsChart({ records }: { records: SacRecord[] }) {
  const results = records.filter(isCompletedSac)
    .map((record) => ({ record, date: record.completedAt ?? record.scheduledAt, mark: sacPercentage(record)! }))
    .sort((a, b) => a.date.localeCompare(b.date))
  const summary = results.map(({ record, mark }) => `${record.title} ${mark.toFixed(1)}%`).join(", ")
  return (
    <Panel title="SAC results" description="In completion order">
      <ChartContainer config={{ mark: { label: "SAC mark", color: "var(--chart-2)" } }}
        className="h-60 w-full aspect-auto" role="img" aria-label={summary}>
        <BarChart data={results} margin={{ top: 22, right: 8, bottom: 0, left: 0 }} accessibilityLayer>
          <CartesianGrid vertical={false} />
          <XAxis dataKey="date" tickLine={false} axisLine={false} tickMargin={8} minTickGap={12}
            tickFormatter={(date: string) => parseISO(date).toLocaleDateString("en-AU", { day: "numeric", month: "short" })} />
          <YAxis domain={[0, 100]} width={40} axisLine={false} tickLine={false} tickFormatter={(value) => `${value}%`} />
          <ChartTooltip content={({ active, payload }) => {
            if (!active || !payload?.length) return null
            const { record, date, mark } = payload[0].payload as (typeof results)[number]
            return <div className="max-w-56 rounded-lg border bg-popover p-3 text-xs text-popover-foreground shadow-md">
              <p className="font-medium wrap-anywhere">{record.title}</p>
              <p className="text-muted-foreground">{parseISO(date).toLocaleDateString("en-AU")} · {record.score}/{record.maxScore} · {mark.toFixed(1)}%</p>
            </div>
          }} />
          <Bar dataKey="mark" fill="var(--color-mark)" radius={[4, 4, 0, 0]} maxBarSize={52} animationDuration={500}>
            {results.length <= 6 && <LabelList dataKey="mark" position="top" fill="var(--muted-foreground)" formatter={(mark) => `${Math.round(Number(mark))}%`} />}
          </Bar>
        </BarChart>
      </ChartContainer>
    </Panel>
  )
}
