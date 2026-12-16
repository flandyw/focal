import { localDate } from "../../lib/local-date"
import type { StudyGoal } from "../../lib/learning-workspace"
import { useState } from "react"
import { Check, Target } from "lucide-react"
import { Button } from "../ui/button"
import { Input } from "../ui/input"
import { Label } from "../ui/label"
import { Popover, PopoverContent, PopoverTrigger } from "../ui/popover"
import { isEnglishStudy } from "../../lib/atar"
import type { AtarModel } from "../../lib/atar-model"
import { ConversionChart } from "./atar-charts"

export function AtarSummary({ model, blanks, onTargetChange, onTryPath, goal, onMakeGoal }: {
  goal?: StudyGoal
  onMakeGoal: (target: number, deadline: string) => void
  model: AtarModel
  blanks: AtarModel["rows"]
  onTargetChange: (target: number | null) => void
  onTryPath: (scores: Map<string, number>) => void
}) {
  const { estimate, results, range, target, targetAggregate, gap, aggregateGap } = model
  const [deadline, setDeadline] = useState(() => {
    const today = localDate(new Date())
    return `${Number(today.slice(0, 4)) + Number(today.slice(5) > "12-15")}-12-15`
  })
  const hasEnglish = results.some((result) => isEnglishStudy(result.code))
  const first = model.rows.find((item) => item.issue && item.source !== "final") ?? model.rows.find((item) => item.source !== "final")
  const missing = Math.max(hasEnglish ? 0 : 1, 4 - results.length)
  return (
    <section aria-label="Estimated ATAR" className="grid min-w-0 items-center gap-5 rounded-lg border bg-card p-4 tabular-nums @xl/atar:grid-cols-2 @xl/atar:p-5 @[54rem]/atar:grid-cols-[1fr_1.6fr_1.15fr]">
      <div className="grid min-w-0 gap-1">
        <h2 className="text-sm font-medium text-muted-foreground">Estimated ATAR</h2>
        {estimate ? (
          <>
            <p className="font-heading text-5xl leading-tight tracking-tight text-primary @4xl/atar:text-6xl" aria-live="polite">{estimate.atarLabel}</p>
            <p className="text-sm text-muted-foreground"><strong className="font-semibold text-foreground">{estimate.aggregate.toFixed(2)}</strong> aggregate points</p>
            {range ? <p className="text-xs text-muted-foreground">With Focal score ranges: <strong className="font-medium text-foreground">{range.low}–{range.high}</strong></p> : null}
          </>
        ) : (
          <>
            <p className="flex items-baseline gap-1.5 text-sm text-muted-foreground"><strong className="focal-stat-value text-primary">{results.length}</strong> {results.length === 1 ? "study" : "studies"} scored</p>
            <div aria-hidden className="my-1 flex gap-1">{[1, 2, 3, 4].map((n) => <span key={n} className={`h-1.5 flex-1 rounded-full ${n <= results.length ? "bg-primary" : "bg-muted"}`} />)}</div>
            <p className="text-sm text-muted-foreground text-pretty">
              {missing ? `Score ${missing} more ${missing === 1 ? "study" : "studies"}${hasEnglish ? "" : missing === 1 ? " from the English group" : ", including an English study"}.`
                : "Add a study from another area for an eligible combination."}
            </p>
          </>
        )}
        <div className="flex flex-wrap gap-1 pt-1">
          {first && <Button size="sm" variant="outline" onClick={() => document.getElementById(`atar-${first.study ? "score" : "study"}-${first.row.id}`)?.focus()}>Edit scores</Button>}
          {blanks.length > 0 && <Button size="sm" variant="ghost" onClick={() => onTryPath(new Map(blanks.map(({ row }) => [row.id, 35])))}>Set {blanks.length} blank {blanks.length === 1 ? "score" : "scores"} to 35</Button>}
        </div>
      </div>
      <div className="grid min-w-0 gap-2 border-t pt-4 @xl/atar:col-start-2 @xl/atar:row-start-1 @xl/atar:border-t-0 @xl/atar:pt-0 @[54rem]/atar:col-start-3 @[54rem]/atar:border-l @[54rem]/atar:pl-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Label htmlFor="atar-target" className="inline-flex items-center gap-1.5"><Target aria-hidden className="size-4 text-primary" />Target ATAR</Label>
          <AtarTargetInput key={String(target)} id="atar-target" target={target} onTargetChange={onTargetChange} />
        </div>
        {target === null ? (
          <>
            <div className="flex flex-wrap gap-1.5">
              {[80, 90, 95, 99].map((value) => (
                <Button
                  key={value}
                  size="sm"
                  variant="outline"
                  className="flex-1"
                  // Keep the input's blur handler from saving a draft and unmounting this preset before click.
                  onPointerDown={(event) => event.preventDefault()}
                  onClick={() => onTargetChange(value)}
                >
                  {value}
                </Button>
              ))}
            </div>
            <p className="text-xs text-muted-foreground">Try a target here. {goal ? `Your goal stays at ${goal.target}.` : "Add it to Goals when you’re ready."}</p>
          </>
        ) : (
          <div className="grid gap-1 text-sm text-muted-foreground">
            {gap !== null && gap <= 0 ? (
              <p className="flex items-center gap-1 font-medium text-success"><Check className="size-4" />{gap === 0 ? "Target reached" : `${Math.abs(gap).toFixed(2)} above target`}</p>
            ) : gap !== null ? <p className="font-medium text-foreground">{gap.toFixed(2)} below target</p> : null}
            {targetAggregate !== null && target >= 30 ? (
              <p className="text-xs">{aggregateGap !== null && aggregateGap > 0 ? `${aggregateGap.toFixed(2)} more aggregate points to reach ` : "Target aggregate "}{targetAggregate.toFixed(2)}</p>
            ) : <p className="text-xs">The conversion table starts at ATAR 30.</p>}
            {aggregateGap !== null && aggregateGap > 0 && target >= 30 ? (
              <Popover>
                <PopoverTrigger render={<Button size="sm" className="mt-1 h-auto w-fit max-w-full py-1.5 whitespace-normal" variant="secondary" />}>See scores to reach target</PopoverTrigger>
                <PopoverContent align="end" className="max-w-[calc(100vw-2rem)] p-4">
                  <TargetScores model={model} onTryPath={onTryPath} />
                </PopoverContent>
              </Popover>
            ) : null}
            {goal?.target === target ? <p className="mt-2 text-xs">Goal set for {goal.deadline}</p> :
              <div className="mt-2 grid gap-2">
                <Label htmlFor="atar-deadline">Goal deadline</Label>
                <Input id="atar-deadline" type="date" value={goal?.deadline ?? deadline} readOnly={!!goal} onChange={(event) => setDeadline(event.target.value)} />
                <Button size="sm" variant="outline" disabled={!(goal?.deadline ?? deadline)} onClick={() => onMakeGoal(target, goal?.deadline ?? deadline)}>
                  {goal ? `Update goal from ${goal.target} to ${target}` : "Make this a goal"}
                </Button>
              </div>}
          </div>
        )}
      </div>
      <ConversionChart year={model.year} aggregate={estimate?.aggregate} atar={estimate?.atar} target={target} />
    </section>
  )
}

function TargetScores({ model, onTryPath }: {
  model: AtarModel
  onTryPath: (scores: Map<string, number>) => void
}) {
  const { targetPath, target } = model
  if (!targetPath?.reachable) return <p>No combination found for this target with the studies scored so far.</p>
  const { steps } = targetPath
  return (
    <>
      <p className="font-medium">One way to reach {target?.toFixed(2)}</p>
      <ul className="grid max-h-52 gap-2 overflow-auto">
        {steps.map((step) => (
          <li className="flex justify-between gap-2" key={step.id}>
            <span>{step.name}</span>
            <span className="shrink-0 font-medium text-primary tabular-nums">{step.score} (+{step.points})</span>
          </li>
        ))}
      </ul>
      <Button size="sm" onClick={() => onTryPath(new Map(steps.map((step) => [step.id, step.score])))}>
        Try as manual scores
      </Button>
    </>
  )
}

function AtarTargetInput({ id, target, onTargetChange }: { id: string; target: number | null; onTargetChange: (target: number | null) => void }) {
  const [invalid, setInvalid] = useState(false)
  function commit(input: HTMLInputElement) {
    const next = input.validity.badInput ? Number.NaN : input.value.trim() === "" ? null : Number(input.value)
    const valid = next === null || (Number.isFinite(next) && next >= 1 && next <= 99.95)
    setInvalid(!valid)
    if (valid && next !== target) onTargetChange(next)
  }
  return (
    <>
      <Input
        id={id}
        className="w-26 px-2 text-center tabular-nums [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
        type="number"
        inputMode="decimal"
        min="1"
        max="99.95"
        step="0.05"
        placeholder="None"
        defaultValue={target ?? ""}
        aria-invalid={invalid || undefined}
        aria-describedby={invalid ? `${id}-error` : undefined}
        onBlur={(event) => commit(event.target)}
        onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur() }}
      />
      {invalid ? <p id={`${id}-error`} role="alert" className="basis-full text-xs text-destructive">Enter a target from 1 to 99.95, or clear it. {target === null ? "No trial target is set." : `Your target ${target.toFixed(2)} is unchanged.`}</p> : null}
    </>
  )
}
