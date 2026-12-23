import { useState } from "react"
import { ExternalLink } from "lucide-react"
import { Area, AreaChart, CartesianGrid, Line, LineChart, ReferenceDot, ReferenceLine, XAxis, YAxis } from "recharts"
import { Button } from "../ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "../ui/card"
import { ChartContainer, ChartTooltip } from "../ui/chart"
import type { AtarHistoryPoint, AtarModel } from "../../lib/atar-model"
import { ATAR_AGGREGATE_REFERENCES } from "../../lib/atar-data"
import { interpolateScaledScore } from "../../lib/scaling"

const PRIMARY = "var(--primary)"
const tick = { fill: "var(--muted-foreground)" }

function Tip({ title, lines }: { title: string; lines: string[] }) {
  return (
    <div className="max-w-64 rounded-lg border bg-popover p-2.5 text-xs text-popover-foreground shadow-md">
      <p className="truncate font-medium">{title}</p>
      {lines.map((line) => <p key={line} className="text-muted-foreground tabular-nums">{line}</p>)}
    </div>
  )
}

const formatDay = (value: number) => new Date(value).toLocaleDateString("en-AU", { day: "numeric", month: "short" })

/** Saved scenarios and practice-driven re-estimates over time. */
export function AtarTrendCard({ history, target }: { history: AtarHistoryPoint[]; target: number | null }) {
  const data = history.filter((point) => point.atar !== null).map((point) => ({ ...point, [point.kind]: point.atar }))
  const first = data[0], last = data.at(-1)
  const change = last && first ? last.atar! - first.atar! : 0
  const summary = !last ? "Save a scenario or log practice to start tracking your ATAR."
    : data.length === 1 ? `${last.kind === "saved" ? "Saved" : "After practice"} on ${formatDay(last.timestamp)} · ATAR ${last.label} · Aggregate ${last.aggregate.toFixed(2)}`
    : Math.abs(change) < 0.005 ? `Estimate unchanged at ${last.label}.`
    : `${change > 0 ? "Up" : "Down"} ${Math.abs(change).toFixed(2)} from ${first!.label} to ${last.label}.`
  const values = data.map((point) => point.atar!).concat(target ?? [])
  // Estimates start at 30, but a lower target still needs room for its reference line.
  const floor = target !== null && target < 30 ? Math.max(0, Math.floor(target - 1)) : 30
  const domain = values.length ? [Math.max(floor, Math.floor(Math.min(...values) - 1)), Math.min(100, Math.ceil(Math.max(...values) + 1))] : [30, 100]
  return (
    <Card className="min-w-0">
      <CardHeader><CardTitle>Estimate over time</CardTitle><CardDescription>{summary}</CardDescription></CardHeader>
      {data.length > 1 ? (
        <CardContent className="min-w-0">
          <ChartContainer config={{ practice: { label: "After practice", color: PRIMARY }, saved: { label: "Saved scenario", color: "var(--muted-foreground)" } }} className="h-52 w-full min-w-0 aspect-auto" role="img" aria-label={summary}>
            <LineChart data={data} margin={{ left: 4, right: 12, top: 12, bottom: 4 }} accessibilityLayer>
              <CartesianGrid vertical={false} />
              <XAxis tick={tick} dataKey="timestamp" type="number" scale="time" domain={["dataMin - 43200000", "dataMax + 43200000"]} tickLine={false} axisLine={false} minTickGap={32} tickFormatter={formatDay} />
              <YAxis tick={tick} domain={domain} allowDecimals={false} width={40} tickLine={false} axisLine={false} />
              {target !== null ? <ReferenceLine y={target} stroke="var(--border)" strokeDasharray="4 4" label={{ value: `Target ${target.toFixed(2)}`, position: "insideTopRight", fontSize: 10, fill: "var(--muted-foreground)" }} /> : null}
              <ChartTooltip content={({ active, payload }) => {
                const point = active ? payload?.[0]?.payload as (typeof data)[number] | undefined : undefined
                return point ? <Tip title={point.name ? `${point.name} · ATAR ${point.label}` : `ATAR ${point.label}`} lines={[`${new Date(point.timestamp).toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric" })} · ${point.kind === "saved" ? "saved scenario" : "after practice"}`, `Aggregate ${point.aggregate.toFixed(2)}`]} /> : null
              }} />
              <Line dataKey="practice" stroke="var(--color-practice)" strokeWidth={2} connectNulls dot={{ r: 3, fill: "var(--color-practice)" }} isAnimationActive={false} />
              <Line dataKey="saved" stroke="none" dot={{ r: 4, fill: "var(--card)", stroke: "var(--color-saved)", strokeWidth: 2 }} activeDot={{ r: 5 }} isAnimationActive={false} />
            </LineChart>
          </ChartContainer>
          <div className="mt-2 flex flex-wrap justify-center gap-x-5 gap-y-2 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-2"><span className="h-0.5 w-4 bg-primary" />Current studies after practice</span>
            <span className="inline-flex items-center gap-2"><span className="size-2 rounded-full border-2 border-muted-foreground" />Saved scenarios</span>
          </div>
        </CardContent>
      ) : null}
    </Card>
  )
}

/** Published lower bounds, including the point where the maximum rank starts. */
export function ConversionChart({ year, aggregate, atar, target }: {
  year: number
  aggregate?: number
  atar?: number | null
  target: number | null
}) {
  const reference = ATAR_AGGREGATE_REFERENCES.find((item) => item.year === year)
  if (!reference) return null
  const points = reference.points
  const last = points.at(-1)!
  const curve = aggregate !== undefined && aggregate > last.aggregate ? [...points, { aggregate, atar: last.atar }] : points
  return (
    <figure className="min-w-0 rounded-md bg-muted/40 p-3 @xl/atar:col-span-2 @[54rem]/atar:col-span-1 @[54rem]/atar:col-start-2 @[54rem]/atar:row-start-1">
      <figcaption className="flex flex-wrap items-baseline justify-between gap-1 text-xs text-muted-foreground">
        <span className="font-medium text-foreground">ATAR conversion</span>
        <a className="inline-flex items-center gap-1 hover:underline" href={reference.fullTableUrl} target="_blank" rel="noreferrer">{year} VTAC table <ExternalLink className="size-3" /></a>
      </figcaption>
      <ChartContainer className="h-32 w-full min-w-0 aspect-auto" config={{}} role="img" aria-label={`ATAR by aggregate, ${year} VTAC. The first published aggregate is ${points[0].aggregate} for ATAR 30. The maximum ATAR starts at ${last.aggregate}.`}>
        <AreaChart data={curve} margin={{ left: 0, right: 22, top: 10, bottom: 0 }} accessibilityLayer>
          <CartesianGrid vertical={false} />
          <XAxis tick={tick} type="number" dataKey="aggregate" domain={["dataMin", "dataMax"]} ticks={[75, 100, 125, 150, 175, 200]} tickLine={false} axisLine={false} minTickGap={20} height={22} />
          <YAxis tick={tick} type="number" domain={[30, 100]} ticks={[30, 50, 75, 100]} tickLine={false} axisLine={false} width={34} />
          <Area type="stepAfter" dataKey="atar" stroke={PRIMARY} strokeWidth={2} fill={PRIMARY} fillOpacity={0.09} isAnimationActive={false} />
          {target !== null && target >= 30 ? <ReferenceLine y={target} stroke="var(--muted-foreground)" strokeDasharray="4 4" /> : null}
          {aggregate !== undefined && atar != null ? <>
            <ReferenceLine segment={[{ x: aggregate, y: 30 }, { x: aggregate, y: atar }]} stroke={PRIMARY} strokeDasharray="3 3" />
            <ReferenceDot x={aggregate} y={atar} r={5} stroke="var(--card)" strokeWidth={2} fill={PRIMARY} />
          </> : null}
          <ChartTooltip content={({ active, payload }) => {
            const point = active ? payload?.[0]?.payload as (typeof points)[number] | undefined : undefined
            return point ? <Tip title={`ATAR ${point.atar.toFixed(2)}`} lines={[`Aggregate ${point.aggregate.toFixed(2)}`]} /> : null
          }} />
        </AreaChart>
      </ChartContainer>
      <p className="text-center text-xs text-muted-foreground">Aggregate points</p>
    </figure>
  )
}

export function StudyBreakdown({ model, blanks, onFill }: { model: AtarModel; blanks: number; onFill: (score: number) => void }) {
  const [raw, setRaw] = useState(35)
  const [view, setView] = useState("points")
  const { rows, estimate } = model
  const mode = estimate ? view : "scaling"
  const gains = rows.flatMap(({ row, sensitivity, study }) => {
    if (!sensitivity || !study) return []
    return [{
      id: row.id,
      name: study.studyName,
      label: sensitivity.atar === null ? "Aggregate" : `ATAR +${sensitivity.atar.toFixed(2)}`,
      value: sensitivity.aggregate,
    }]
  }).toSorted((a, b) => b.value - a.value)
  const scaling = rows.flatMap((item) => {
    if (!item.scaling || !item.study) return []
    const value = interpolateScaledScore(raw, item.scaling.points)
    if (value === null) return []
    const delta = value - raw
    return [{ id: item.row.id, name: item.study.studyName, label: `${delta > 0 ? "+" : ""}${delta.toFixed(1)}`, value }]
  })
  const counted = estimate ? [...estimate.primaryFour, ...estimate.increments].map((item) => ({
    id: item.id,
    name: item.studyName,
    label: item.role === "Increment" ? "10% increment" : item.role === "English" ? "English group" : "Primary",
    value: item.contribution,
  })) : []
  const bars = mode === "scaling" ? scaling : mode === "gain" ? gains : counted
  const max = mode === "gain" ? Math.max(1, ...gains.map((item) => item.value)) : 55
  const primary = estimate?.primaryFour.reduce((sum, item) => sum + item.contribution, 0) ?? 0
  const increments = estimate?.increments.reduce((sum, item) => sum + item.contribution, 0) ?? 0

  return (
    <Card className="min-w-0 gap-3">
      <CardHeader>
        <CardTitle>{estimate ? "Study breakdown" : "Compare scaling"}</CardTitle>
        {estimate ? (
          <div role="group" aria-label="Study breakdown" className="flex flex-wrap gap-1">
            {[["points", "Aggregate"], ["gain", "+1 raw"], ["scaling", "Scaling"]].map(([value, label]) => (
              <Button key={value} size="sm" variant={mode === value ? "secondary" : "ghost"} aria-pressed={mode === value} onClick={() => setView(value)}>{label}</Button>
            ))}
          </div>
        ) : null}
      </CardHeader>
      <CardContent className="grid min-w-0 gap-4 tabular-nums">
        {mode === "scaling" ? (
          <div>
            <label className="flex items-baseline justify-between gap-2 text-muted-foreground" htmlFor="scaling-raw">Compare at raw score <strong className="text-lg font-semibold text-foreground">{raw}</strong></label>
            <input type="range" id="scaling-raw" min={20} max={50} value={raw} className="block h-9 w-full cursor-pointer accent-primary pointer-coarse:min-h-11" onChange={(event) => setRaw(event.target.valueAsNumber)} />
          </div>
        ) : mode === "gain" ? <p className="text-xs text-muted-foreground">Extra aggregate and ATAR from one more raw point in each study, including changes to the primary four.</p> : null}
        {bars.length ? (
          <ul className="grid min-w-0 gap-3.5">
            {bars.map(({ id, name, value, label }) => (
              <li className="grid gap-1.5" key={id}>
                <div className="flex flex-wrap items-baseline gap-x-2">
                  <span className="mr-auto">{name}</span>
                  <span className="text-xs text-muted-foreground">{label}</span>
                  <span className="min-w-10 text-right font-semibold">{mode === "gain" ? "+" : ""}{value.toFixed(mode === "scaling" ? 1 : 2)}</span>
                </div>
                <div className="relative h-1.5 rounded-full bg-muted" aria-hidden>
                  <div className="h-full rounded-full bg-primary transition-[width] duration-150" style={{ width: `${value / max * 100}%` }} />
                  {mode === "scaling" ? <span className="absolute -top-0.5 h-2.5 w-0.5 bg-foreground ring-1 ring-card" style={{ left: `${raw / max * 100}%` }} /> : null}
                </div>
              </li>
            ))}
          </ul>
        ) : <p className="text-sm text-muted-foreground">{mode === "gain" ? "All scored studies are locked or at 50." : "Choose a study to see its scaled score."}</p>}
        {mode === "scaling" && blanks ? <Button variant="outline" size="sm" className="h-auto min-h-9 py-1 whitespace-normal" onClick={() => onFill(raw)}>Set {blanks} unscored {blanks === 1 ? "study" : "studies"} to {raw}</Button> : null}
        {mode === "points" && estimate ? (
          <div className="grid gap-1.5 border-t pt-3 text-muted-foreground">
            <p className="flex justify-between">Primary four <span>{primary.toFixed(2)}</span></p>
            <p className="flex justify-between">Increments <span>+{increments.toFixed(2)}</span></p>
            <p className="flex justify-between font-semibold text-foreground">Aggregate <span>{estimate.aggregate.toFixed(2)}</span></p>
            {estimate.excluded.length ? <p className="text-xs">Excluded under VTAC rules: {estimate.excluded.map((item) => item.studyName).join(", ")}.</p> : null}
          </div>
        ) : null}
      </CardContent>
    </Card>
  )
}
