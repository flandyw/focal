import { createChatGPTProvider, useChatGPT } from "../lib/chatgpt-client"
import { ChatGPTConnection } from "./chatgpt-connection"
import { useEffect, useState } from "react"
import { CalendarPlus } from "lucide-react"
import { toast } from "sonner"

import { Button } from "./ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "./ui/card"
import { Field, FieldDescription, FieldLabel } from "./ui/field"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./ui/select"
import { Textarea } from "./ui/textarea"
import { isCheapestModel, loadPlannerModel, pickPlannerModel, savePlannerModel, supportsStreamedAnalysis } from "../lib/ai-settings"
import { canonicalNow } from "../lib/study-session-sync"
import { describeStudyPlan, formatPlannerError, planStudySession, type StudyPlan } from "../lib/study-plan"
import type { TimerSettings } from "../lib/study-timer"

export function StudyPlanCard({
  blocksToday,
  canStartNow,
  onApply,
  running,
  settings,
  subjects,
  timerMode,
  minutesLeft,
  className,
}: {
  className?: string
  blocksToday: number
  /** True only when a fresh focus block is one keystroke away: never mid break
   *  or overtime, where starting would run the wrong phase. */
  canStartNow: boolean
  onApply: (plan: StudyPlan) => void
  running: boolean
  settings: TimerSettings
  subjects: string[]
  timerMode: string
  minutesLeft: number
}) {
  const auth = useChatGPT()
  const [request, setRequest] = useState("")
  const [models, setModels] = useState<string[]>([])
  const [model, setModel] = useState(loadPlannerModel)
  const [plan, setPlan] = useState<StudyPlan | null>(null)
  const [usedModel, setUsedModel] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const options = auth.isAuthenticated ? models.filter(supportsStreamedAnalysis) : []

  useEffect(() => {
    if (!auth.isAuthenticated) return
    let cancelled = false
    createChatGPTProvider().listModels()
      .then((available) => { if (!cancelled) setModels(available.filter(supportsStreamedAnalysis)) })
      .catch(() => { if (!cancelled) setModels([]) })
    return () => { cancelled = true }
  }, [auth.isAuthenticated])

  // A preview only answers the request and model it was made from.
  function chooseModel(next: string) {
    setPlan(null)
    setModel(next)
    savePlannerModel(next)
  }

  async function requestPlan() {
    if (!request.trim() || busy || !auth.isAuthenticated) return
    setBusy(true)
    setError(null)
    setPlan(null) // An older preview must not be applied while its replacement is generating.
    try {
      const result = await planStudySession(request, {
        now: canonicalNow(),
        subjects,
        settings,
        blocksToday,
        timer: { running, mode: timerMode, minutesLeft },
      }, model)
      setPlan(result.plan)
      setUsedModel(result.model)
    } catch (failure) {
      // Planning is an extra, never a gate: the timer keeps running untouched.
      setPlan(null)
      setError(formatPlannerError(failure))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card className={className}>
      <CardHeader>
        <CardTitle>Draft with ChatGPT</CardTitle>
        <CardDescription className="max-w-[68ch]">
          Connect ChatGPT to draft focus blocks from your request, subjects, current time, timer settings and blocks completed today. Review the draft before applying it.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        <Field>
          <FieldLabel htmlFor="study-plan-request">What do you want to get done?</FieldLabel>
          <Textarea
            id="study-plan-request"
            maxLength={400}
            onChange={(event) => { setRequest(event.target.value); setPlan(null) }}
            readOnly={busy}
            onKeyDown={(event) => { if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) { event.preventDefault(); void requestPlan() } }}
            aria-keyshortcuts="Meta+Enter Control+Enter"
            placeholder="An hour of chemistry organic reactions before dinner, starting now"
            value={request}
          />
          <FieldDescription>We share the current time, your subjects, and today’s progress so the plan fits your actual day.</FieldDescription>
        </Field>

        <div className="flex flex-wrap items-end gap-2 max-sm:[&>button]:w-full">
          <Field className="w-full sm:w-56">
            <FieldLabel htmlFor="study-plan-model">Planning model</FieldLabel>
            <Select
              items={options.map((option) => ({ value: option, label: `${option}${isCheapestModel(option) ? " · cheapest" : ""}` }))}
              disabled={busy || !options.length}
              onValueChange={(value) => value && chooseModel(value)}
              value={pickPlannerModel(options, model) ?? undefined}
            >
              <SelectTrigger id="study-plan-model" size="sm">
                <SelectValue placeholder="Cheapest available" />
              </SelectTrigger>
              <SelectContent>
                {options.map((option) => (
                  <SelectItem key={option} value={option}>
                    {option}{isCheapestModel(option) ? " · cheapest" : ""}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Button disabled={busy || !request.trim() || !auth.isAuthenticated} onClick={() => void requestPlan()}>
            <CalendarPlus className={busy ? "animate-pulse" : ""} />{busy ? "Planning…" : "Plan it"}
          </Button>
        </div>

        {!auth.isAuthenticated ? (
          <div className="grid gap-3">
            <p className="text-sm text-muted-foreground">Connect here to keep your draft open. Use Plan study to schedule by hand.</p>
            <ChatGPTConnection />
          </div>
        ) : null}
        {error ? <p className="text-sm text-destructive" role="alert">{error}</p> : null}

        {plan ? (
          <div className="grid gap-3 rounded-lg border p-4" aria-live="polite">
            <div className="min-w-0 space-y-0.5">
              <p className="font-medium truncate">{[plan.subject, plan.intent].filter(Boolean).join(" · ") || "Focus session"}</p>
              <p className="text-sm text-muted-foreground">{describeStudyPlan(plan, canonicalNow())}</p>
              {plan.summary ? <p className="text-sm text-pretty text-muted-foreground">{plan.summary}</p> : null}
              <p className="text-xs text-muted-foreground">Planned with {usedModel}{plan.startNow && canStartNow ? " · will start on apply" : ""}</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                onClick={() => {
                  const starts = plan.startNow && canStartNow
                  onApply({ ...plan, startNow: starts })
                  setPlan(null)
                  toast(starts ? "Session applied and started" : "Session applied")
                }}
                size="sm"
              >
                <CalendarPlus />{plan.startNow && canStartNow ? "Apply and start" : "Apply to timer"}
              </Button>
              <Button onClick={() => setPlan(null)} size="sm" variant="outline">Discard</Button>
            </div>
          </div>
        ) : null}
      </CardContent>
    </Card>
  )
}
