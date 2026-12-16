import { useMemo, useState, type CSSProperties } from "react"
import { Check, ChevronDown, Clock3, LockKeyhole, Trophy } from "lucide-react"
import { toast } from "sonner"
import { normalizeMistakeReviewPreferences, type Mistake, type MistakeReviewPreferences } from "../lib/exam-data"
import { count } from "../lib/utils"
import { type getPracticeProgress, nextPracticeWindow, practiceMissionCards, PRACTICE_FINISHES } from "../lib/mistake-practice"
import { Button } from "./ui/button"
import { Checkbox } from "./ui/checkbox"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "./ui/collapsible"
import { Input } from "./ui/input"
import { Label } from "./ui/label"
import { Progress } from "./ui/progress"

export function PracticeCelebration({ event, enabled, finish }: { event: number; enabled: boolean; finish?: string }) {
  const color = PRACTICE_FINISHES.find((value) => value.id === finish)?.color ?? PRACTICE_FINISHES[0].color
  return event > 0 && enabled ? <div key={event} aria-hidden="true" className="practice-confetti pointer-events-none absolute inset-0 z-20 overflow-hidden">{Array.from({ length: 22 }, (_, i) => <i key={i} style={{ "--particle-x": `${(i * 37 % 101)}%`, "--particle-drift": `${(i % 2 ? 1 : -1) * (20 + i * 3)}px`, "--particle-turn": `${i * 43}deg`, backgroundColor: i % 3 ? color : "var(--foreground)", animationDelay: `${i % 5 * 25}ms` } as CSSProperties} />)}</div> : null
}

type Props = { progress: ReturnType<typeof getPracticeProgress>; allMistakes: Mistake[]; mistakes: Mistake[]; preferences?: MistakeReviewPreferences; now: Date; onSave: (preferences: MistakeReviewPreferences) => void; onStart: (cards: Mistake[], weekly?: boolean) => void }

export function ReviewEffects({ preferences, onSave }: Pick<Props, "preferences" | "onSave">) {
  const settings = normalizeMistakeReviewPreferences(preferences)
  return <div className="flex flex-wrap gap-5 text-sm">
    <Label><Checkbox checked={settings.practiceEffects} onCheckedChange={(practiceEffects) => onSave({ ...settings, practiceEffects })} />Subtle effects & confetti</Label>
    <Label><Checkbox checked={settings.practiceSound} onCheckedChange={(practiceSound) => onSave({ ...settings, practiceSound })} />Quiet sound effects</Label>
  </div>
}

export function ReviewRoutine({ preferences, onSave }: Pick<Props, "preferences" | "onSave">) {
  const settings = normalizeMistakeReviewPreferences(preferences)
  const [time, setTime] = useState(settings.practiceTime!)
  const [days, setDays] = useState(settings.practiceDays!)
  const [target, setTarget] = useState(settings.practiceTarget!)
  return <div className="mt-3 grid min-w-0 gap-3">
    <p className="text-xs text-muted-foreground">Choose when to practise and how many cards to study. This routine leaves due dates unchanged. Your routine syncs with Folio when signed in.</p>
    <div className="flex flex-wrap gap-2" role="group" aria-label="Practice days">
      {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((label, i) => <Button key={label} size="sm" variant={days.includes(i + 1) ? "secondary" : "outline"} aria-pressed={days.includes(i + 1)} onClick={() => setDays(days.includes(i + 1) ? days.filter((day) => day !== i + 1) : [...days, i + 1])}>{label}</Button>)}
    </div>
    <div className="flex flex-wrap items-end gap-3">
      <Label className="grid gap-1">Practice time<Input type="time" value={time} onChange={(event) => setTime(event.target.value)} /></Label>
      <Label className="grid gap-1">Cards per session<Input type="number" min="1" max="20" value={target} onChange={(event) => setTarget(Number(event.target.value))} className="w-24" /></Label>
      <Button variant="outline" disabled={!/^([01]\d|2[0-3]):[0-5]\d$/.test(time) || target < 1 || target > 20 || !Number.isInteger(target)} onClick={() => {
        onSave({ ...settings, practiceTime: time, practiceDays: days, practiceTarget: target, practiceSnoozedUntil: undefined })
        toast.success("Weekly routine saved")
      }}>Save routine</Button>
    </div>
  </div>
}

export function MistakePracticeHub({ progress, allMistakes, mistakes, preferences, now, onSave, onStart }: Props) {
  const missions = useMemo(() => progress.quests.map((quest) => ({ ...quest, cards: practiceMissionCards(mistakes, quest.id, now) })), [progress.quests, mistakes, now])
  const settings = normalizeMistakeReviewPreferences(preferences)
  const slot = nextPracticeWindow(preferences, now)
  const finish = PRACTICE_FINISHES.find((value) => value.id === settings.practiceFinish && progress.xp >= value.xp) ?? PRACTICE_FINISHES[0]
  const save = (value: Partial<MistakeReviewPreferences>) => onSave({ ...settings, ...value, updatedAt: new Date().toISOString() })
  return <section className="grid grid-cols-1 gap-5 rounded-xl border bg-card p-4 sm:p-6" aria-label="Practice progress" style={{ "--practice-finish": finish.color } as CSSProperties}>
    <div className="flex flex-wrap items-center justify-between gap-3"><div><p className="text-xs font-medium text-muted-foreground ">Your practice</p><p className="mt-1 text-xl font-semibold">Level {progress.level} <span className="ml-2 text-sm font-normal text-muted-foreground">{progress.xp} XP</span></p></div><span className="rounded-full border px-3 py-1 text-xs" style={{ borderColor: finish.color }}>{finish.label} finish</span></div>
    <Progress style={{ "--primary": finish.color } as CSSProperties} value={progress.xp % 100} aria-label={`${100 - progress.xp % 100} XP to the next level`} className="practice-level" />
    <p className="text-xs text-muted-foreground">10 XP per different card each day, whatever your rating. Each daily mission earns 20 extra. {count(progress.established, "card")} established through spaced recall.</p>
    <div className="grid gap-3 sm:grid-cols-3">{missions.map((quest) => <Button key={quest.id} variant="outline" className="grid h-auto justify-items-stretch gap-2 rounded-lg p-3 text-left font-normal whitespace-normal" disabled={quest.done >= quest.target || !quest.cards.length} onClick={() => onStart(quest.cards.slice(0, Math.max(1, quest.target - quest.done)))}><div className="flex items-center justify-between gap-2"><span className="text-sm font-medium">{quest.label}</span>{quest.done >= quest.target ? <Check className="size-4" aria-label="Complete" /> : <span className="text-xs tabular-nums">{Math.min(quest.done, quest.target)}/{quest.target}</span>}</div><span className="text-xs text-muted-foreground">{quest.detail}</span><Progress value={Math.min(100, quest.done / quest.target * 100)} aria-label={`${quest.label}: ${Math.min(quest.done, quest.target)} of ${quest.target}`} /></Button>)}</div>
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-muted/40 p-4"><div className="flex items-center gap-3"><Trophy className="size-5 text-muted-foreground" /><div><p className="text-sm font-medium">Weekly challenge <span className="font-normal text-muted-foreground">· 75 XP</span></p><p className="text-xs text-muted-foreground">{progress.weeklyComplete ? "Complete. Your finish is earned." : progress.challenge.length ? `${progress.weeklyCount}/${progress.weeklyTarget} cards · your shakiest earlier cards, spread across topics` : "Opens next week after you've practised some cards."}</p></div></div><Button size="sm" variant="outline" disabled={!progress.challenge.length || progress.weeklyComplete} onClick={() => {
      const completed = new Set(allMistakes.filter((mistake) => mistake.reviewHistory?.some((review) => review.challengeWeek === progress.week)).map((mistake) => mistake.id))
      onStart(progress.challenge.filter((mistake) => !completed.has(mistake.id)), true)
    }}>{progress.weeklyComplete ? "Completed" : "Take the challenge"}</Button></div>
    <div className="flex flex-wrap items-center gap-3 text-sm"><Clock3 className="size-4 text-muted-foreground" /><span>{slot ? `${slot <= now ? "Practice window open" : "Next practice"} · ${slot.toLocaleDateString("en-AU", { weekday: "short" })} ${slot.toLocaleTimeString("en-AU", { hour: "2-digit", minute: "2-digit" })}` : "Practice whenever it suits you"}</span>{slot && <Button size="sm" variant="ghost" onClick={() => { const tomorrow = new Date(slot); tomorrow.setDate(tomorrow.getDate() + 1); tomorrow.setHours(0, 0, 0, 0); save({ practiceSnoozedUntil: tomorrow.toISOString() }) }}>Skip this window</Button>}</div>
    {progress.predictions > 0 && <p className="text-xs text-muted-foreground">Confidence matched recall on {progress.calibration}% of {progress.predictions} predictions. Guessing → Again, unsure → Hard, confident → Good/Easy.</p>}
    <Collapsible className="border-t pt-4">
      <CollapsibleTrigger className="group/trigger flex w-full items-center justify-between text-sm font-medium">Weekly routine<ChevronDown className="size-4 transition-transform group-data-[panel-open]/trigger:rotate-180" /></CollapsibleTrigger>
      <CollapsibleContent keepMounted><ReviewRoutine preferences={settings} onSave={onSave} /></CollapsibleContent>
    </Collapsible>
    <Collapsible className="border-t pt-4">
      <CollapsibleTrigger className="group/trigger flex w-full items-center justify-between text-sm font-medium">Review effects & collection<ChevronDown className="size-4 transition-transform group-data-[panel-open]/trigger:rotate-180" /></CollapsibleTrigger>
      <CollapsibleContent keepMounted><div className="mt-4 grid gap-5">
      <ReviewEffects preferences={settings} onSave={onSave} />
      <div><p className="mb-2 text-sm font-medium">Finish collection</p><div className="flex flex-wrap gap-2">{PRACTICE_FINISHES.map((value) => <Button key={value.id} variant={finish.id === value.id ? "secondary" : "outline"} size="sm" disabled={progress.xp < value.xp} aria-pressed={finish.id === value.id} onClick={() => save({ practiceFinish: value.id })}><span className="size-2 rounded-full" style={{ backgroundColor: value.color }} />{value.label}{progress.xp < value.xp ? <><LockKeyhole className="size-3" />{value.xp} XP</> : finish.id === value.id ? <Check className="size-3" /> : null}</Button>)}</div><p className="mt-2 text-xs text-muted-foreground">Earned finishes colour your progress and celebrations. Your collection stays earned when you take a day off.</p></div>
    </div></CollapsibleContent></Collapsible>
  </section>
}
