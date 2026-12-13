import { localDate } from "./local-date.js"
import { getMistakeSchedule, normalizeMistakeReviewPreferences, type Mistake, type MistakeReviewPreferences, type PracticeContext, type ReviewRating } from "./exam-data.js"

export const PRACTICE_FINISHES = [
  { id: "graphite", label: "Graphite", xp: 0, color: "#687582" },
  { id: "moss", label: "Moss", xp: 100, color: "#59846c" },
  { id: "cobalt", label: "Cobalt", xp: 300, color: "#668bd0" },
  { id: "amber", label: "Amber", xp: 600, color: "#c89a49" },
] as const

function practiceWeek(now: Date): string {
  const monday = new Date(now)
  monday.setDate(monday.getDate() - (monday.getDay() + 6) % 7)
  return localDate(monday)
}

const recalled = (result: string) => result === "good" || result === "easy" || result === "correct"
const shaky = (result: string) => result === "again" || result === "hard" || result === "incorrect" || result === "assisted"
// Rating a card replaces its history. Reuse the ordering of all the other cards.
type History = NonNullable<Mistake["reviewHistory"]>
const orderedHistory = new WeakMap<History, History>()
function practiceHistory(mistake: Mistake) {
  const history = mistake.reviewHistory
  if (!history || history.length < 2) return history ?? []
  const cached = orderedHistory.get(history)
  if (cached) return cached
  const ordered = [...new Map(history.map((review) => [review.id, review])).values()]
    .sort((a, b) => Date.parse(a.completedAt) - Date.parse(b.completedAt) || a.id.localeCompare(b.id))
  orderedHistory.set(history, ordered)
  return ordered
}
export function isRematch(mistake: Mistake): boolean {
  const last = practiceHistory(mistake).at(-1)
  return !!last && shaky(last.result)
}
export function recallStrength(mistake: Mistake): number {
  const days = new Set<string>()
  for (const review of practiceHistory(mistake)) {
    if (recalled(review.result)) days.add(localDate(new Date(review.completedAt)))
    if (days.size === 3) break
  }
  return days.size
}

export function practiceMissionCards(mistakes: Mistake[], mission: string, now: Date): Mistake[] {
  const today = localDate(now)
  return mistakes.flatMap((mistake) => {
    if (mistake.suspended) return []
    const history = practiceHistory(mistake)
    if (mission === "rematch" && !shaky(history.at(-1)?.result ?? "")) return []
    if (history.some((review, i) => localDate(new Date(review.completedAt)) === today && (mission === "confidence" ? !!review.confidence : mission === "rematch" ? i > 0 && shaky(history[i - 1].result) : true))) return []
    return [{ mistake, due: Date.parse(mistake.dueAt || getMistakeSchedule(mistake).dueAt) }]
  }).sort((a, b) => a.due - b.due || a.mistake.id.localeCompare(b.mistake.id)).map(({ mistake }) => mistake)
}

export function practiceFeedback(mistake: Mistake, rating: ReviewRating, context: PracticeContext): string {
  if (recalled(rating) && context.confidence === "low") return "Recalled it, even with low confidence."
  if (recalled(rating) && isRematch(mistake)) return "Rematch recovered."
  if (context.confidence === "high" && shaky(rating)) return "Blind spot spotted. Added to your rematches."
  return recalled(rating) ? "Recall strengthened." : "Attempt saved. A rematch is ready when you are."
}

export function getPracticeProgress(mistakes: Mistake[], now = new Date()) {
  const today = localDate(now)
  const week = practiceWeek(now)
  const timestamp = now.getTime()
  const days = new Map<string, { cards: Set<string>; rematches: Set<string>; predictions: Set<string> }>()
  const weeks = new Map<string, { cards: Set<string>; target: number }>()
  const practiced: { mistake: Mistake; weakness: number }[] = []
  let calibrated = 0, predictions = 0, established = 0
  for (const mistake of mistakes) {
    const history = practiceHistory(mistake)
    if (!history.length) continue
    const recallDays = new Set<string>()
    const recallDaysBefore = new Set<string>()
    let practicedBefore = false
    let lastBefore = ""
    let previous = ""
    for (const review of history) {
      const date = new Date(review.completedAt)
      const day = localDate(date)
      if (!mistake.suspended) {
        if (day < week) {
          practicedBefore = true
          lastBefore = review.result
          if (recalled(review.result)) recallDaysBefore.add(day)
        }
        if (recallDays.size < 3 && recalled(review.result)) recallDays.add(day)
      }
      if (date.getTime() > timestamp) continue
      const entry = days.get(day) ?? { cards: new Set<string>(), rematches: new Set<string>(), predictions: new Set<string>() }
      entry.cards.add(mistake.id)
      if (shaky(previous)) entry.rematches.add(mistake.id)
      if (review.confidence) {
        entry.predictions.add(mistake.id)
        predictions++
        if (review.confidence === "high" && recalled(review.result) || review.confidence === "medium" && ["hard", "assisted"].includes(review.result) || review.confidence === "low" && ["again", "incorrect"].includes(review.result)) calibrated++
      }
      days.set(day, entry)
      if (review.challengeWeek && review.challengeSize && practiceWeek(date) === review.challengeWeek) {
        const challenge = weeks.get(review.challengeWeek) ?? { cards: new Set<string>(), target: 0 }
        challenge.cards.add(mistake.id)
        challenge.target = Math.max(challenge.target, review.challengeSize)
        weeks.set(review.challengeWeek, challenge)
      }
      previous = review.result
    }
    // Weakness only reads reviews from before this week, so the challenge stays fixed while it is being worked through.
    if (practicedBefore) practiced.push({ mistake, weakness: (shaky(lastBefore) ? 2 : 0) + (recallDaysBefore.size < 3 ? 1 : 0) })
    if (recallDays.size >= 3 && !shaky(history.at(-1)?.result ?? "")) established++
  }
  // ponytail: rewards are derived from the shared review ledger, so retries and syncing cannot award XP twice.
  const dailyXP = (entry: NonNullable<ReturnType<typeof days.get>>) => entry.cards.size * 10 + (entry.cards.size >= 5 ? 20 : 0) + (entry.rematches.size >= 2 ? 20 : 0) + (entry.predictions.size >= 3 ? 20 : 0)
  const weeklyXP = [...weeks.values()].filter((entry) => entry.cards.size >= entry.target).length * 75
  const xp = [...days.values()].reduce((sum, entry) => sum + dailyXP(entry), 0) + weeklyXP
  const current = days.get(today)
  const quests = [
    { id: "daily", label: "Put in five", detail: "Review five different mistakes", done: current?.cards.size ?? 0, target: 5 },
    { id: "rematch", label: "Second look", detail: "Revisit two difficult mistakes", done: current?.rematches.size ?? 0, target: 2 },
    { id: "confidence", label: "Call your confidence", detail: "Predict your recall on three cards", done: current?.predictions.size ?? 0, target: 3 },
  ]
  const weekly = weeks.get(week)
  // ponytail: weakest pre-week cards first, one per topic per pass, with a weekly ID rotation breaking ties, so both clients pick the same five.
  const pool = practiced.sort((a, b) => a.mistake.id < b.mistake.id ? -1 : a.mistake.id > b.mistake.id ? 1 : 0)
  const offset = pool.length ? Math.floor(Date.parse(`${week}T00:00:00Z`) / 604800000) % pool.length || 0 : 0
  const ranked = pool.map((entry, index) => ({ ...entry, turn: (index - offset + pool.length) % pool.length }))
    .sort((a, b) => b.weakness - a.weakness || a.turn - b.turn).map(({ mistake }) => mistake)
  const topicOf = (mistake: Mistake) => (mistake.topic ?? mistake.areaOfStudy ?? mistake.subject ?? "").trim().toLowerCase()
  const challenge: Mistake[] = []
  while (challenge.length < Math.min(ranked.length, 5)) {
    const topics = new Set<string>()
    const before = challenge.length
    for (const mistake of ranked) {
      if (challenge.length === 5) break
      if (challenge.includes(mistake) || topics.has(topicOf(mistake))) continue
      challenge.push(mistake)
      topics.add(topicOf(mistake))
    }
    if (challenge.length === before) break
  }
  return { xp, level: Math.floor(xp / 100) + 1, todayXP: current ? dailyXP(current) : 0, todayCount: current?.cards.size ?? 0,
    quests, week, challenge, weeklyCount: weekly?.cards.size ?? 0, weeklyTarget: weekly?.target ?? challenge.length,
    weeklyComplete: !!weekly && weekly.cards.size >= weekly.target,
    calibration: predictions ? Math.round(calibrated / predictions * 100) : null, predictions,
    established }
}

export function nextPracticeWindow(preferences?: MistakeReviewPreferences, now = new Date()): Date | null {
  const settings = normalizeMistakeReviewPreferences(preferences)
  const [hours, minutes] = settings.practiceTime!.split(":").map(Number)
  const timestamp = now.getTime()
  const snoozedUntil = Date.parse(settings.practiceSnoozedUntil ?? "1970-01-01")
  for (let offset = 0; offset <= 7; offset++) {
    const slot = new Date(now)
    slot.setDate(slot.getDate() + offset)
    slot.setHours(hours, minutes, 0, 0)
    const start = slot.getTime()
    if (settings.practiceDays!.includes(slot.getDay() || 7) && start + 3600000 > timestamp && start >= snoozedUntil) return slot
  }
  return null
}

export function playPracticeSound() {
  try {
    const audio = new AudioContext()
    const oscillator = audio.createOscillator()
    const gain = audio.createGain()
    oscillator.connect(gain).connect(audio.destination)
    oscillator.frequency.setValueAtTime(660, audio.currentTime)
    oscillator.frequency.exponentialRampToValueAtTime(880, audio.currentTime + .09)
    gain.gain.setValueAtTime(.025, audio.currentTime)
    gain.gain.exponentialRampToValueAtTime(.001, audio.currentTime + .16)
    oscillator.start()
    oscillator.stop(audio.currentTime + .17)
    oscillator.onended = () => { void audio.close() }
  } catch { /* Sound is optional; a blocked audio context must never block a review. */ }
}
