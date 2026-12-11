import { z } from "zod"

import { postponeReviews, setMistakesSuspended } from "../../src/lib/app-operations.js"
import { getMistakeSchedule, recordMistakeReview, type AppData, type Mistake } from "../../src/lib/exam-data.js"
import { getPracticeProgress, practiceFeedback, practiceMissionCards } from "../../src/lib/mistake-practice.js"
import { buildMistakePatterns } from "../../src/lib/mistake-review.js"
import { planPatternRevision } from "../../src/lib/stoplight.js"
import { currentSubjectWork } from "../../src/lib/subject-completion.js"
import { confidence } from "./question-fields.js"
import { readAll, updateApp } from "./store.js"
import type { Define } from "./tools"
import { limit, nowIso, required, text } from "./util.js"

const rating = z.enum(["again", "hard", "good", "easy"])

export function reviewTools(define: Define) {
  define(
    "review_mistake",
    "Record a spaced-repetition review of a mistake card (again/hard/good/easy) and get its new schedule. Ask the student how confident they are BEFORE revealing the answer and pass it as `confidence` (feeds calibration, like the app's practice hub). Set `challenge` when the card is in this week's challenge (get_practice_progress).",
    { id: z.string(), rating, confidence: confidence.optional(), challenge: z.boolean().default(false) },
    "write",
    async ({ id, rating, confidence, challenge }) => {
      const completedAt = nowIso()
      let reviewed: Mistake | undefined
      let feedback = ""
      await updateApp((data) => {
        const old = required(
          data.mistakes.find((m) => m.id === id),
          "mistake",
        )
        const progress = challenge ? getPracticeProgress(data.mistakes) : undefined
        const context = {
          confidence,
          ...(progress && { challengeWeek: progress.week, challengeSize: progress.challenge.length }),
        }
        reviewed = recordMistakeReview(old, rating, completedAt, data.mistakeReviewPreferences, data.mistakes, context)
        feedback = practiceFeedback(old, rating, context)
        return { ...data, mistakes: data.mistakes.map((m) => (m.id === id ? reviewed! : m)) }
      })
      const schedule = getMistakeSchedule(reviewed!)
      return {
        state: schedule.state,
        dueAt: schedule.dueAt,
        intervalDays: schedule.intervalDays,
        resolved: schedule.resolved,
        feedback,
      }
    },
  )

  define(
    "get_practice_progress",
    "The practice hub: XP and level, today's quests, this week's challenge cards, confidence calibration (% of predictions that matched the result), established cards, and the rematch list (cards whose last review was again/hard).",
    { subject: z.string().optional() },
    "read",
    async ({ subject }) => {
      const { data } = await readAll()
      const subjectOf = (m: Mistake) => m.subject ?? data.attempts.find((a) => a.id === m.attemptId)?.subject
      const mistakes = subject ? data.mistakes.filter((m) => subjectOf(m) === subject) : data.mistakes
      const brief = (m: Mistake) => ({ id: m.id, subject: subjectOf(m), question: m.question, topic: m.topic })
      const { challenge, ...progress } = getPracticeProgress(mistakes)
      return {
        ...progress,
        challenge: challenge.map(brief),
        rematches: practiceMissionCards(mistakes, "rematch", new Date()).map(brief),
      }
    },
  )

  define(
    "get_mistake_patterns",
    "Recurring mistake patterns, ranked by open cards, papers, lapses and recency, with source mistake ids.",
    { subject: z.string().optional(), limit },
    "read",
    async ({ subject, limit }) => {
      const { data } = await readAll()
      const current = currentSubjectWork(data)
      return buildMistakePatterns(current.mistakes, data.attempts)
        .filter((pattern) => !subject || pattern.subject.toLowerCase() === subject.toLowerCase())
        .slice(0, limit)
    },
  )

  define(
    "schedule_pattern_revision",
    "Plan follow-up tasks for recurring mistake patterns. Preview by default; existing planned follow-ups are skipped.",
    {
      subject: z.string().optional(),
      maxPatterns: z.number().int().min(1).max(20).default(3),
      dryRun: z.boolean().default(true),
    },
    "write",
    async ({ subject, maxPatterns, dryRun }) => {
      const plan = (data: AppData) =>
        planPatternRevision(
          data.learning,
          { ...data, mistakes: currentSubjectWork(data).mistakes },
          subject,
          maxPatterns,
        )
      if (dryRun) {
        const { data } = await readAll()
        const result = plan(data)
        return { dryRun, count: result.count, tasks: result.learning.tasks.slice(data.learning.tasks.length) }
      }
      let tasks: AppData["learning"]["tasks"] = []
      await updateApp((data) => {
        const result = plan(data)
        tasks = result.learning.tasks.slice(data.learning.tasks.length)
        return { ...data, learning: result.learning }
      })
      return { dryRun, count: tasks.length, tasks }
    },
  )

  define(
    "get_mistake_insights",
    "The saved mistake analysis (summary, biggest errors, next step, practice questions) and the alternative-question deck, as shown in the app.",
    {},
    "read",
    async () => {
      const { data } = await readAll()
      return { insights: data.mistakeInsights ?? null, alternativeDeck: data.alternativeMistakeDeck ?? null }
    },
  )

  define(
    "save_mistake_insights",
    "Save a mistake analysis that the app shows on the Mistakes page (replaces the previous one). Base it on list_mistakes / get_exam_analytics; every biggest error needs evidence from real cards.",
    {
      subject: z.string().optional(),
      summary: z.string().min(1),
      biggestErrors: z
        .array(z.object({ title: z.string().min(1), evidence: z.string().min(1), action: z.string().min(1) }))
        .min(1)
        .max(5),
      otherInsights: z.array(z.string().min(1)).max(10).default([]),
      nextStep: z.string().min(1),
      practiceQuestions: z.string().optional().describe("Markdown practice set targeting the biggest errors"),
    },
    "write",
    async ({ practiceQuestions, subject, ...rest }) => {
      const generatedAt = nowIso()
      await updateApp((data) => ({
        ...data,
        mistakeInsights: {
          ...rest,
          subject: text(subject),
          practiceQuestions: text(practiceQuestions),
          generatedAt,
          questionsGeneratedAt: practiceQuestions ? generatedAt : undefined,
        },
      }))
    },
  )

  define(
    "save_alternative_cards",
    "Add original alternative questions to the alternative deck: each tests the same skill as its source mistake with new values/wording (never copy exam text). A new card replaces the existing card for the same source mistake; `replace` true clears the deck first.",
    {
      cards: z
        .array(
          z.object({
            sourceMistakeId: z.string(),
            skill: z.string().min(1),
            question: z.string().min(1),
            answer: z.string().min(1).describe("Model answer or worked solution"),
            marks: z.number().int().min(1).max(20),
          }),
        )
        .min(1)
        .max(100),
      replace: z.boolean().default(false),
    },
    "write",
    async ({ cards, replace }) => {
      const generatedAt = nowIso()
      await updateApp((data) => {
        for (const card of cards)
          required(
            data.mistakes.find((m) => m.id === card.sourceMistakeId),
            `mistake ${card.sourceMistakeId}`,
          )
        const incoming = new Set(cards.map((c) => c.sourceMistakeId))
        const kept = replace
          ? []
          : (data.alternativeMistakeDeck?.cards ?? []).filter((c) => !incoming.has(c.sourceMistakeId))
        return {
          ...data,
          alternativeMistakeDeck: {
            cards: [...kept, ...cards.map((c) => ({ ...c, generatedAt }))],
            updatedAt: generatedAt,
          },
        }
      })
      return { saved: cards.length }
    },
  )

  define(
    "set_mistakes_suspended",
    "Pause cards (take them out of the review queue) or return them to it.",
    { ids: z.array(z.string()).min(1).max(200), suspended: z.boolean() },
    "write",
    async ({ ids, suspended }) => {
      const updatedAt = nowIso()
      await updateApp((data) => setMistakesSuspended(data, ids, suspended, updatedAt))
    },
  )

  define(
    "reduce_review_load",
    "Postpone reviews due in the next `days` days so no day exceeds `dailyTarget` cards (0 = push them all past the window). Reviews are only ever delayed.",
    { days: z.number().int().min(1).max(90), dailyTarget: z.number().int().min(0).max(100) },
    "write",
    async ({ days, dailyTarget }) => {
      const updatedAt = nowIso()
      let moved = 0
      await updateApp((data) => {
        const next = postponeReviews(data, days, dailyTarget, Date.parse(updatedAt))
        moved = next.mistakes.filter((m, i) => m !== data.mistakes[i]).length
        return next
      })
      return { postponed: moved }
    },
  )
}
