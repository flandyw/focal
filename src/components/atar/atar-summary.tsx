import { useState } from "react"
import { Check, Circle, Target } from "lucide-react"
import { Meter } from "../workspace-layout"
import { Input } from "../ui/input"
import { Label } from "../ui/label"
import { isEnglishStudy } from "../../lib/atar"
import type { AtarModel } from "../../lib/atar-model"

/** The answer first: the estimate, how sure it is, and the distance to the target. */
export function AtarSummary({ model, onTargetChange }: { model: AtarModel; onTargetChange: (target: number | null) => void }) {
  const { estimate, results, year } = model
  const hasEnglish = results.some((result) => isEnglishStudy(result.code))
  const missingScores = Math.max(hasEnglish ? 0 : 1, 4 - results.length)
  const emptyGuidance = missingScores
    ? `Score ${missingScores} more ${missingScores === 1 ? "study" : "studies"}${hasEnglish ? "" : " including English"} below to get an estimate.`
    : "These studies do not form an eligible VTAC combination. Add a study from another study area."
  const requirements = [
    { label: "Four or more studies with a score", met: results.length >= 4 },
    { label: "An English-group study", met: hasEnglish },
  ]

  return (
    <section aria-label="Estimated ATAR" className="grid min-w-0 items-center gap-5 rounded-xl border border-primary/15 bg-linear-to-br from-primary/10 to-primary/[0.025] p-5 sm:p-7 xl:grid-cols-[minmax(0,1fr)_minmax(16rem,21rem)]">
      <div className="min-w-0">
        <p className="font-heading text-base font-semibold text-primary">Estimated ATAR</p>
        {estimate
          ? <p className="mt-1 font-heading text-6xl leading-none font-semibold tracking-tight tabular-nums sm:text-7xl">{estimate.atarLabel}</p>
          : <p className="mt-2 focal-section-title tracking-tight">Build your estimate</p>}
        <p className="mt-3 text-sm text-muted-foreground tabular-nums text-pretty">
          {estimate ? `Aggregate ${estimate.aggregate.toFixed(2)} · ${year} conversion${model.range ? ` · likely ${model.range.low}–${model.range.high}` : ""}` : emptyGuidance}
        </p>
        {estimate ? null : (
          <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm">
            {requirements.map((item) => (
              <li key={item.label} className={`flex items-center gap-2 ${item.met ? "" : "text-muted-foreground"}`}>
                {item.met ? <Check className="size-4 text-primary" aria-hidden /> : <Circle className="size-4" aria-hidden />}
                {item.label}<span className="sr-only">{item.met ? " (met)" : " (not yet met)"}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="grid min-w-0 gap-3 rounded-lg border bg-card p-4">
        {estimate && model.target !== null ? (
          <div className="grid w-full gap-1 max-w-full" role="img" aria-label={`Estimate ${estimate.atarLabel} against a target of ${model.target.toFixed(2)}`}>
            {/* A censored estimate ("<30.00") has no number to draw. */}
            {estimate.atar !== null ? <Meter value={estimate.atar} max={model.target} className="h-2" barClassName={model.gap !== null && model.gap <= 0 ? "bg-success" : undefined} /> : null}
            <span className="flex justify-between text-xs text-muted-foreground tabular-nums"><span>{estimate.atarLabel}</span><span>Target {model.target.toFixed(2)}</span></span>
          </div>
        ) : null}
        <div className="flex flex-wrap items-center gap-3 justify-between">
          <Label htmlFor="atar-target" className="inline-flex items-center gap-1.5"><Target aria-hidden className="size-4 text-muted-foreground" />Target ATAR</Label>
          <AtarTargetInput key={String(model.target)} id="atar-target" target={model.target} onTargetChange={onTargetChange} />
        </div>
        <p className="max-w-xs text-sm text-muted-foreground tabular-nums text-pretty" aria-live="polite">
          {model.target === null ? "Your target also appears in Goals."
            : model.gap === null ? `Target ${model.target.toFixed(2)}${model.targetAggregate !== null ? ` needs an aggregate of ${model.targetAggregate.toFixed(2)}` : ""}.`
            : model.gap > 0 ? <><span className="font-medium text-foreground">{model.gap.toFixed(2)} below target.</span>{model.aggregateGap !== null ? ` ${model.aggregateGap.toFixed(2)} more aggregate needed (${model.targetAggregate!.toFixed(2)}).` : ""}</>
            : model.gap === 0 ? <span className="font-medium text-foreground">Target reached.</span>
            : <span className="font-medium text-foreground">Above target by {Math.abs(model.gap).toFixed(2)}.</span>}
          {model.targetPath ? <span className="mt-1 block">
            {model.targetPath.reachable
              ? `Reachable with ${new Intl.ListFormat("en", { style: "long", type: "conjunction" }).format(model.targetPath.steps.map((step) => `+${step.points} in ${step.name}`))}.`
              : "The target isn't reachable with the studies scored so far, even with study scores of 50."}
          </span> : null}
        </p>
      </div>
    </section>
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
        className="w-24 text-right tabular-nums"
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
      {invalid ? <p id={`${id}-error`} role="alert" className="basis-full text-xs text-destructive">Enter a target from 1 to 99.95, or clear it. {target === null ? "No target is saved." : `Your saved target ${target.toFixed(2)} is unchanged.`}</p> : null}
    </>
  )
}
