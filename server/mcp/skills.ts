import { z } from "zod"

import { planAdaptive } from "../../src/lib/adaptive-plan.js"
import { classPeriodsOn } from "../../src/lib/class-timetable.js"
import { buildDayPlan } from "../../src/lib/day-plan.js"
import { localDate } from "../../src/lib/local-date.js"
import {
  applyItemLinks,
  buildItemEvidence,
  isRecheckDue,
  itemGroup,
  mergeStoplightItems,
  setRatings,
} from "../../src/lib/stoplight.js"
import { sameStudySubject } from "../../src/lib/studySubjects.js"
import { currentSubjectWork, isCurrentSubject } from "../../src/lib/subject-completion.js"
import { isPlanned } from "../../src/lib/sync/sessionContract.js"
import { readAll, updateApp, vceTimetable } from "./store.js"
import type { Define } from "./tools"
import { day, nowIso, text } from "./util.js"

export function skillTools(define: Define) {
  define(
    "get_day_plan",
    "Everything on for one day in one list: study tasks, SACs, exams, events, study sessions, logged papers and due mistake reviews, plus the school periods.",
    { date: day.optional().describe("Defaults to today") },
    "read",
    async ({ date }) => {
      const { data, sessions } = await readAll()
      const on = date ?? localDate(new Date())
      return {
        ...buildDayPlan(
          on,
          {
            ...currentSubjectWork(data),
            sessions: sessions.filter(
              (session) =>
                !isPlanned(session) ||
                !data.completedSubjects.some((subject) => sameStudySubject(session.subject_id, subject)),
            ),
          },
          await vceTimetable().then(
            (timetable) =>
              timetable && {
                ...timetable,
                exams: timetable.exams.filter((exam) => isCurrentSubject(data, exam.subject)),
              },
          ),
        ),
        classPeriods: classPeriodsOn(on, currentSubjectWork(data).classTimetable),
      }
    },
  )

  define(
    "list_stoplight",
    "The stoplight checklist: every skill rated red/amber/green, with the evidence from your mistakes and marked questions, practice progression and whether a re-check is due.",
    { subject: z.string().optional(), includeArchived: z.boolean().default(false) },
    "read",
    async ({ subject, includeArchived }) => {
      const { data } = await readAll()
      const current = currentSubjectWork(data)
      const evidence = buildItemEvidence(current)
      const items = current.learning.curriculumAreas.filter(
        (item) =>
          (includeArchived || !item.archivedAt) && (!subject || item.subject.toLowerCase() === subject.toLowerCase()),
      )
      return items.map((item) => ({
        id: item.id,
        subject: item.subject,
        group: itemGroup(item),
        name: item.name,
        rating: item.rating ?? "unrated",
        ratedAt: item.ratedAt,
        check: item.check,
        type: item.type,
        archived: Boolean(item.archivedAt),
        recheckDue: isRecheckDue(item),
        evidence: evidence.get(item.id),
      }))
    },
  )

  define(
    "add_stoplight_items",
    "Add skills to a subject's checklist. Existing items (same group and name) keep their id and rating and only refresh check/type. `check` is a one-line cold-and-timed test of the skill.",
    {
      subject: z.string().min(1),
      items: z
        .array(
          z.object({
            group: z.string().min(1).describe("Unit or area of study heading"),
            name: z.string().min(1),
            check: z.string().optional(),
            type: z.enum(["recall", "technique", "apply", "practical"]).optional(),
          }),
        )
        .min(1)
        .max(300),
    },
    "write",
    async ({ subject, items }) => {
      let added = 0
      await updateApp((data) => {
        const merged = mergeStoplightItems(
          data.learning,
          subject.trim(),
          items.map((i) => ({ group: i.group.trim(), name: i.name.trim(), check: text(i.check), type: i.type })),
        )
        added = merged.added
        return { ...data, learning: merged.learning }
      })
      return { added }
    },
  )

  define(
    "rate_stoplight_items",
    "Rate skills red (can't start the check without notes), amber (with notes, slowly, or with errors) or green (passes cold and timed).",
    {
      ratings: z
        .array(z.object({ id: z.string(), rating: z.enum(["red", "amber", "green"]) }))
        .min(1)
        .max(300),
    },
    "write",
    async ({ ratings }) => {
      await updateApp((data) => {
        const known = new Set(data.learning.curriculumAreas.map((item) => item.id))
        const missing = ratings.find((r) => !known.has(r.id))
        if (missing) throw new Error(`No stoplight item with id ${missing.id}.`)
        return { ...data, learning: setRatings(data.learning, new Map(ratings.map(({ id, rating }) => [id, rating]))) }
      })
    },
  )

  define(
    "archive_stoplight_items",
    "Archive (hide) or restore stoplight items.",
    { ids: z.array(z.string()).min(1).max(300), archived: z.boolean() },
    "write",
    async ({ ids, archived }) => {
      const chosen = new Set(ids)
      const stamp = nowIso()
      await updateApp((data) => ({
        ...data,
        learning: {
          ...data.learning,
          updatedAt: stamp,
          curriculumAreas: data.learning.curriculumAreas.map((item) =>
            chosen.has(item.id) ? { ...item, archivedAt: archived ? stamp : undefined, updatedAt: stamp } : item,
          ),
        },
      }))
    },
  )

  define(
    "link_to_stoplight",
    "Link mistakes and marked exam questions to the stoplight items they test (up to 3 each), so ratings are backed by evidence. Mistakes you linked by hand are never overwritten. Linking an open mistake to a green item drops it to amber.",
    {
      links: z
        .array(
          z.object({
            id: z.string().describe("A mistake id or an exam question-result id"),
            itemIds: z.array(z.string()).min(1).max(3),
          }),
        )
        .min(1)
        .max(300),
    },
    "write",
    async ({ links }) => {
      let result = { linked: 0, demoted: 0 }
      await updateApp((data) => {
        const known = new Set(data.learning.curriculumAreas.map((item) => item.id))
        const bad = links.flatMap((l) => l.itemIds).find((itemId) => !known.has(itemId))
        if (bad) throw new Error(`No stoplight item with id ${bad}.`)
        const applied = applyItemLinks(data, links)
        result = { linked: applied.linked, demoted: applied.demoted.length }
        return applied.data
      })
      return result
    },
  )

  define(
    "plan_revision",
    "Adaptively plan the next 14 days: prep sessions before upcoming SACs/tracked exams, then red, amber and re-check-due stoplight items before their subject's next assessment. Fits each day's study budget plus timetable free periods around existing work, balances subjects, and reschedules or archives earlier planner tasks.",
    { subject: z.string().optional() },
    "write",
    async ({ subject }) => {
      const [timetable, { sessions }] = await Promise.all([vceTimetable(), readAll()])
      let result: Omit<ReturnType<typeof planAdaptive>, "learning"> = { added: 0, moved: 0, dropped: 0, unplaced: 0 }
      await updateApp((data) => {
        const { learning, ...counts } = planAdaptive({ ...data, sessions }, timetable, { subject })
        result = counts
        return { ...data, learning }
      })
      return result
    },
  )
}
