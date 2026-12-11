import { z } from "zod"

import {
  getMistakeSchedule,
  MISTAKE_CATEGORIES,
  validateMistakeMarks,
  type AppData,
  type ExamAttempt,
  type Mistake,
} from "../../src/lib/exam-data.js"
import { demoteGreens } from "../../src/lib/stoplight.js"
import { currentSubjectWork } from "../../src/lib/subject-completion.js"
import {
  applyMistakeChanges,
  diffMistake,
  planTopicBackfill,
  revertMistakes,
  validateTopic,
  type MistakeChange,
} from "../../src/lib/topics.js"
import { difficulty, topicHelp } from "./question-fields.js"
import { readAll, updateApp } from "./store.js"
import type { Define } from "./tools"
import { limit, logWrite, nowIso, required, text } from "./util.js"

const category = z.enum(MISTAKE_CATEGORIES)
/** The canonical spelling of `topic` for the subject of `attemptId`; subjects without a topic list (or no exam) keep it as written. */
function checkedTopic(data: AppData, attemptId: string, topic: string | undefined) {
  if (topic === undefined) return undefined
  const subject = data.attempts.find((attempt) => attempt.id === attemptId)?.subject
  const result = subject ? validateTopic(subject, topic) : { topic: topic.trim() }
  if ("error" in result) throw new Error(result.error)
  return result.topic
}

export function mistakeTools(define: Define) {
  const mistakeView = (mistake: Mistake, attempts: Map<string, ExamAttempt>) => {
    const schedule = getMistakeSchedule(mistake)
    const attempt = attempts.get(mistake.attemptId)
    return {
      id: mistake.id,
      attemptId: mistake.attemptId || null,
      subject: attempt?.subject ?? mistake.subject,
      paper: attempt?.paper,
      question: mistake.question,
      questionText: mistake.questionText,
      category: mistake.category,
      explanation: mistake.explanation,
      correction: mistake.correction,
      difficulty: mistake.difficulty ?? null,
      totalMarks: mistake.totalMarks,
      marksLost: mistake.marksLost,
      areaOfStudy: mistake.areaOfStudy,
      topic: mistake.topic,
      itemIds: mistake.itemIds,
      state: schedule.state,
      dueAt: schedule.dueAt,
      intervalDays: schedule.intervalDays,
      lapses: schedule.lapses,
      reviews: mistake.reviewHistory?.length ?? 0,
      resolved: schedule.resolved,
      suspended: mistake.suspended ?? false,
      attachments: mistake.attachments?.length ?? 0,
    }
  }

  const stripSvg = (value: string) => value.replace(/<svg[\s\S]*?<\/svg>/gi, "[svg]")
  const MISTAKE_FIELDS = [
    "attemptId",
    "subject",
    "paper",
    "question",
    "questionText",
    "category",
    "explanation",
    "correction",
    "totalMarks",
    "marksLost",
    "areaOfStudy",
    "topic",
    "difficulty",
    "itemIds",
    "state",
    "dueAt",
    "intervalDays",
    "lapses",
    "reviews",
    "resolved",
    "suspended",
    "attachments",
  ] as const

  define(
    "list_mistakes",
    'List mistake cards (the spaced-repetition revision queue), 50 at a time. status: due = due for review now, open = not yet mastered, resolved, suspended, all. By default the list is COMPACT: no questionText or correction and no inline SVG, which keeps a whole subject small enough to read; pass compact false (with a small limit) when you need the full text, e.g. to quiz a card. `fields` picks columns (id is always included). If `nextCursor` is not null, pass it back as `cursor` for the next page. `topic` filters by canonical topic; "none" finds cards with no stored topic (see backfill_topics / update_mistakes).',
    {
      status: z.enum(["due", "open", "resolved", "suspended", "all"]).default("all"),
      subject: z.string().optional(),
      category: category.optional(),
      attemptId: z.string().optional(),
      topic: z.string().optional(),
      search: z.string().optional(),
      limit,
      ids: z.array(z.string()).max(200).optional().describe("Only these mistake ids"),
      compact: z
        .boolean()
        .default(true)
        .describe("Omit questionText and correction and strip inline SVG (default). false returns everything."),
      fields: z.array(z.enum(MISTAKE_FIELDS)).min(1).optional().describe("Only these columns, plus id"),
      cursor: z.string().optional().describe("nextCursor from the previous page"),
    },
    "read",
    async ({ status, subject, category, attemptId, topic, search, limit, compact, fields, cursor, ids }) => {
      const { data } = await readAll()
      const now = Date.now()
      const needle = search?.toLowerCase()
      const attempts = new Map(data.attempts.map((attempt) => [attempt.id, attempt]))
      const schedules = new Map(data.mistakes.map((mistake) => [mistake.id, getMistakeSchedule(mistake)]))
      const rows = currentSubjectWork(data).mistakes.filter((mistake) => {
        if (ids && !ids.includes(mistake.id)) return false
        const schedule = schedules.get(mistake.id)!
        if (status === "suspended" ? !mistake.suspended : status !== "all" && mistake.suspended) return false
        if (status === "due" && Date.parse(schedule.dueAt) > now) return false
        if (status === "open" && schedule.resolved) return false
        if (status === "resolved" && !schedule.resolved) return false
        if (category && mistake.category !== category) return false
        if (attemptId !== undefined && mistake.attemptId !== attemptId) return false
        if (
          topic &&
          (topic.toLowerCase() === "none" ? mistake.topic : mistake.topic?.toLowerCase() !== topic.toLowerCase())
        )
          return false
        if (
          subject &&
          (attempts.get(mistake.attemptId)?.subject ?? mistake.subject)?.toLowerCase() !== subject.toLowerCase()
        )
          return false
        return (
          !needle ||
          [
            mistake.question,
            mistake.questionText,
            mistake.explanation,
            mistake.correction,
            mistake.areaOfStudy,
            mistake.topic,
          ].some((field) => field?.toLowerCase().includes(needle))
        )
      })
      const due = (m: Mistake) => schedules.get(m.id)!.dueAt
      // The id tie-break keeps pages stable when many cards share a due time or creation time.
      rows.sort(
        status === "due" || status === "open"
          ? (a, b) => due(a).localeCompare(due(b)) || a.id.localeCompare(b.id)
          : (a, b) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id),
      )
      // ponytail: the cursor is the last id returned, found again by scan; O(n) per page, fine for a few thousand cards.
      const start = cursor === undefined ? 0 : rows.findIndex((m) => m.id === cursor) + 1
      if (cursor !== undefined && start === 0)
        throw new Error(
          "That cursor no longer matches a card in this list (it was deleted or no longer fits the filters). Start again without cursor.",
        )
      const page = rows.slice(start, start + limit)
      const shape = (mistake: Mistake) => {
        const view: Record<string, unknown> = { ...mistakeView(mistake, attempts) }
        if (fields)
          for (const key of Object.keys(view))
            if (key !== "id" && !(fields as readonly string[]).includes(key)) delete view[key]
        if (compact) {
          if (!fields) {
            delete view.questionText
            delete view.correction
          }
          for (const [key, value] of Object.entries(view)) if (typeof value === "string") view[key] = stripSvg(value)
        }
        return view
      }
      return {
        total: rows.length,
        count: page.length,
        nextCursor: start + limit < rows.length ? page.at(-1)!.id : null,
        compact,
        mistakes: page.map(shape),
      }
    },
  )

  const newMistake = z.object({
    attemptId: z.string().default("").describe("The exam attempt id, or empty for an uncategorised mistake"),
    question: z.string().min(1).describe("Short label, e.g. 'Q4b'"),
    questionText: z.string().min(1).describe("The question itself"),
    category,
    explanation: z.string().min(1).describe("What went wrong"),
    correction: z.string().min(1).describe("The improved response"),
    difficulty: difficulty.optional(),
    totalMarks: z.number().positive().optional(),
    marksLost: z.number().min(0).optional(),
    areaOfStudy: z.string().optional(),
    topic: z.string().optional().describe(topicHelp),
    itemIds: z.array(z.string()).max(3).optional().describe("Stoplight item ids this mistake tests"),
  })

  define(
    "add_mistakes",
    "Record one or more mistake cards, optionally with difficulty from 1 (easy) to 5 (very hard). Each becomes due for review immediately. Marks must be given together or not at all. Linking a green stoplight item drops it to amber.",
    { mistakes: z.array(newMistake).min(1).max(50) },
    "write",
    async ({ mistakes }) => {
      const ids = mistakes.map(() => crypto.randomUUID())
      const timestamp = nowIso()
      for (const m of mistakes) {
        if ((m.totalMarks === undefined) !== (m.marksLost === undefined))
          throw new Error("Give both totalMarks and marksLost, or neither.")
        const error = m.totalMarks === undefined ? null : validateMistakeMarks(m.totalMarks, m.marksLost!)
        if (error) throw new Error(error)
      }
      await updateApp((data) => {
        const added: Mistake[] = mistakes.map((m, i) => ({
          id: ids[i],
          attemptId: m.attemptId,
          question: m.question.trim(),
          questionText: m.questionText.trim(),
          category: m.category,
          explanation: m.explanation.trim(),
          correction: m.correction.trim(),
          totalMarks: m.totalMarks,
          marksLost: m.marksLost,
          difficulty: m.difficulty,
          areaOfStudy: text(m.areaOfStudy),
          topic: checkedTopic(data, m.attemptId, m.topic),
          itemIds: m.itemIds?.length ? m.itemIds : undefined,
          itemsBy: m.itemIds?.length ? "user" : undefined,
          dueAt: timestamp,
          resolved: false,
          createdAt: timestamp,
          updatedAt: timestamp,
        }))
        return {
          ...data,
          mistakes: [...data.mistakes, ...added],
          learning: demoteGreens(data.learning, added).learning,
        }
      })
      return { ids }
    },
  )

  define(
    "update_mistake",
    "Edit a mistake card; omitted fields are kept. Set difficulty to 1–5, or null to clear the rating. Use `resolved` to mark it mastered or reopen it.",
    {
      id: z.string(),
      attemptId: z.string().optional(),
      question: z.string().min(1).optional(),
      questionText: z.string().optional(),
      category: category.optional(),
      explanation: z.string().min(1).optional(),
      correction: z.string().min(1).optional(),
      totalMarks: z.number().positive().optional(),
      difficulty: difficulty.nullable().optional(),
      marksLost: z.number().min(0).optional(),
      areaOfStudy: z.string().optional(),
      topic: z.string().optional().describe(topicHelp),
      itemIds: z.array(z.string()).max(3).optional(),
      resolved: z.boolean().optional(),
    },
    "write",
    async ({ id, ...patch }) => {
      const timestamp = nowIso()
      await updateApp((data) => {
        const old = required(
          data.mistakes.find((m) => m.id === id),
          "mistake",
        )
        const next: Mistake = { ...old, updatedAt: timestamp }
        for (const [key, value] of Object.entries(patch))
          if (value !== undefined)
            (next as Record<string, unknown>)[key] = typeof value === "string" ? value.trim() : value
        if (patch.difficulty === null) delete next.difficulty
        if (patch.itemIds) {
          next.itemIds = patch.itemIds.length ? patch.itemIds : undefined
          next.itemsBy = patch.itemIds.length ? "user" : undefined
        }
        if (patch.topic !== undefined) next.topic = checkedTopic(data, next.attemptId, patch.topic)
        const error =
          next.totalMarks === undefined && next.marksLost === undefined
            ? null
            : validateMistakeMarks(next.totalMarks ?? 0, next.marksLost ?? 0)
        if (error) throw new Error(error)
        const relinked = patch.itemIds && patch.itemIds.join() !== (old.itemIds ?? []).join() ? [next] : []
        return {
          ...data,
          mistakes: data.mistakes.map((m) => (m.id === id ? next : m)),
          learning: demoteGreens(data.learning, relinked).learning,
        }
      })
    },
  )

  define(
    "backfill_topics",
    'Give mistake cards that have no `topic` one, by keyword rules on their areaOfStudy (then their text). DRY RUN BY DEFAULT: it only reports what it would change, the cards it could not place (they go to "Other" and are listed in `unmatched`) and the ambiguous guesses. Read the preview, then call again with dryRun false to write. Safe to re-run; cards that already have a topic are never touched, and update_mistakes with revert undoes a run.',
    {
      subject: z
        .string()
        .optional()
        .describe("Only cards of this subject; omit for every subject that has a topic list"),
      dryRun: z.boolean().default(true),
    },
    "write",
    async ({ subject, dryRun }) => {
      let plan = planTopicBackfill([], [], subject)
      if (dryRun) {
        const { data } = await readAll()
        plan = planTopicBackfill(data.attempts, data.mistakes, subject)
      } else {
        const at = nowIso()
        await updateApp((data) => {
          plan = planTopicBackfill(data.attempts, data.mistakes, subject)
          return { ...data, mistakes: applyMistakeChanges(data.mistakes, plan.changes, at) }
        })
        logWrite("backfill_topics", {
          subject,
          changes: plan.changes.map((c) => ({ id: c.id, topic: [c.before.topic, c.after.topic] })),
        })
      }
      const byTopic: Record<string, number> = {}
      for (const change of plan.changes) byTopic[change.after.topic!] = (byTopic[change.after.topic!] ?? 0) + 1
      return {
        dryRun,
        applied: !dryRun,
        willChange: plan.changes.length,
        byTopic,
        alreadyTopical: plan.alreadyTopical,
        skipped: plan.skipped,
        changes: plan.changes.map((c) => ({
          id: c.id,
          question: c.question,
          areaOfStudy: c.before.areaOfStudy,
          from: c.before.topic,
          to: c.after.topic,
          basis: c.basis,
          ambiguous: c.ambiguous,
        })),
        unmatched: plan.unmatched,
      }
    },
  )

  define(
    "update_mistakes",
    'Edit topic, areaOfStudy and/or category on many mistake cards in one call (up to 200); other fields are untouched. Use it to classify cards: list_mistakes with topic "none", then send {id, topic} for each. Topics are checked against the card\'s subject (Methods list is in the `topic` description of add_mistakes). Run with dryRun true first for a preview of every before/after and any errors; nothing is written. Each applied card remembers its previous values, and `revert` true with just the ids restores them (one level: the last bulk edit of that card). The whole batch is rejected if any item is invalid.',
    {
      updates: z
        .array(
          z.object({
            id: z.string(),
            topic: z.string().optional().describe(topicHelp),
            areaOfStudy: z.string().optional(),
            category: category.optional(),
          }),
        )
        .min(1)
        .max(200),
      dryRun: z.boolean().default(false).describe("Preview only: return the diff and errors, write nothing"),
      revert: z
        .boolean()
        .default(false)
        .describe("Restore the values saved before each card's last bulk edit; only the ids are used"),
    },
    "write",
    async ({ updates, dryRun, revert }) => {
      type Plan = {
        changes: MistakeChange[]
        unchanged: number
        errors: Array<{ id: string; error: string }>
        mistakes: Mistake[]
      }
      const at = nowIso()
      const plan = (data: AppData): Plan => {
        const errors: Plan["errors"] = []
        const seen = new Set<string>()
        if (revert) {
          const ids = new Set(updates.map((update) => update.id))
          const { mistakes, reverted } = revertMistakes(data.mistakes, ids, at)
          const done = new Set(reverted)
          for (const id of ids)
            if (!done.has(id))
              errors.push({
                id,
                error: data.mistakes.some((m) => m.id === id)
                  ? "Nothing to revert for this card."
                  : "No mistake with that id.",
              })
          const changes = data.mistakes
            .filter((m) => done.has(m.id))
            .map((m): MistakeChange => ({
              id: m.id,
              question: m.question,
              before: { topic: m.topic ?? null, areaOfStudy: m.areaOfStudy ?? null, category: m.category },
              after: { topic: m.previous!.topic, areaOfStudy: m.previous!.areaOfStudy, category: m.previous!.category },
            }))
          return { changes, unchanged: 0, errors, mistakes }
        }
        const changes: MistakeChange[] = []
        let unchanged = 0
        for (const update of updates) {
          const old = data.mistakes.find((m) => m.id === update.id)
          if (!old) {
            errors.push({ id: update.id, error: "No mistake with that id." })
            continue
          }
          if (seen.has(update.id)) {
            errors.push({ id: update.id, error: "Listed twice." })
            continue
          }
          seen.add(update.id)
          try {
            const change = diffMistake(old, {
              topic: checkedTopic(data, old.attemptId, update.topic),
              areaOfStudy: update.areaOfStudy,
              category: update.category,
            })
            if (change) changes.push(change)
            else unchanged += 1
          } catch (error) {
            errors.push({ id: update.id, error: error instanceof Error ? error.message : String(error) })
          }
        }
        return { changes, unchanged, errors, mistakes: applyMistakeChanges(data.mistakes, changes, at) }
      }
      let result: Plan
      if (dryRun) {
        result = plan((await readAll()).data)
      } else {
        result = { changes: [], unchanged: 0, errors: [], mistakes: [] }
        await updateApp((data) => {
          result = plan(data)
          if (result.errors.length)
            throw new Error(`Nothing was changed. ${result.errors.map((e) => `${e.id}: ${e.error}`).join(" ")}`)
          return { ...data, mistakes: result.mistakes }
        })
        logWrite(revert ? "update_mistakes:revert" : "update_mistakes", { changes: result.changes })
      }
      return {
        dryRun,
        applied: !dryRun && result.changes.length > 0,
        reverted: revert,
        changed: result.changes.length,
        unchanged: result.unchanged,
        errors: result.errors,
        changes: result.changes,
      }
    },
  )

  define(
    "delete_mistakes",
    "Delete mistake cards.",
    { ids: z.array(z.string()).min(1).max(100) },
    "delete",
    async ({ ids }) => {
      const gone = new Set(ids)
      await updateApp((data) => ({ ...data, mistakes: data.mistakes.filter((m) => !gone.has(m.id)) }))
    },
  )
}
