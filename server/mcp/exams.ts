import { z } from "zod"

import { recordAttemptResult, setExamFlag } from "../../src/lib/app-operations.js"
import {
  analyseAttempt,
  findAttemptReference,
  formatExamTitle,
  removeAttempt,
  validateAttempt,
  validateQuestionResults,
  type ExamAttempt,
  type QuestionResult,
} from "../../src/lib/exam-data.js"
import { examWarnings, PAPER_TYPES, type PaperType } from "../../src/lib/paper-types.js"
import { isCurrentSubject } from "../../src/lib/subject-completion.js"
import { validateTopic } from "../../src/lib/topics.js"
import { confidence, topicHelp } from "./question-fields.js"
import { gradeReferences, readAll, updateApp } from "./store.js"
import type { Define } from "./tools"
import { day, limit, nowIso, required, round, text } from "./util.js"

export function examTools(define: Define) {
  define(
    "list_exams",
    "List logged practice exam attempts, newest first, with percentage and the VCAA grade/percentile when a matching official distribution exists.",
    { subject: z.string().optional(), limit },
    "read",
    async ({ subject, limit }) => {
      const [{ data }, references] = await Promise.all([readAll(), gradeReferences()])
      return data.attempts
        .filter(
          (a) => isCurrentSubject(data, a.subject) && (!subject || a.subject.toLowerCase() === subject.toLowerCase()),
        )
        .toSorted((a, b) => b.completedAt.localeCompare(a.completedAt))
        .slice(0, limit)
        .map((attempt) => {
          const analysis = analyseAttempt(attempt, findAttemptReference(attempt, references))
          return {
            id: attempt.id,
            title: attempt.title,
            subject: attempt.subject,
            provider: attempt.provider,
            examYear: attempt.examYear,
            paper: attempt.paper,
            completedAt: attempt.completedAt,
            rawScore: attempt.rawScore,
            rawMax: attempt.rawMax,
            percentage: round(analysis.percentage),
            grade: analysis.grade,
            percentile: analysis.percentile === null ? null : round(analysis.percentile),
            questions: attempt.questionResults?.length ?? 0,
            comment: attempt.comment,
          }
        })
    },
  )

  define(
    "get_exam",
    "One exam attempt in full: question-by-question marks, timing, performance context, and the mistakes logged against it.",
    { id: z.string() },
    "read",
    async ({ id }) => {
      const { data } = await readAll()
      const attempt = required(
        data.attempts.find((a) => a.id === id),
        "exam",
      )
      return {
        attempt,
        mistakes: data.mistakes
          .filter((m) => m.attemptId === id)
          .map((m) => ({
            id: m.id,
            question: m.question,
            category: m.category,
            difficulty: m.difficulty ?? null,
            resolved: m.resolved,
          })),
      }
    },
  )

  define(
    "save_exam",
    "Log a new practice exam, or update one when `id` is given. With an `id`, every field you omit is kept, so `{ id, questionResults }` alone attaches (replaces) the question results of an existing exam in one call; without an `id`, subject, provider, examYear, paper, completedAt, rawScore and rawMax are required. Question results are optional but power the topic analytics. For Methods and Specialist the total is checked against the paper (Exam 1 = 40, Exam 2 = 80, combined = 120 or 160): a mismatch still saves but comes back in `warnings`, so read them and correct the paper or rawMax with another save_exam call using the same id.",
    {
      id: z.string().optional(),
      subject: z.string().min(1).optional(),
      provider: z.string().min(1).optional().describe("e.g. VCAA, Neap, Insight, or a school"),
      examYear: z.number().int().min(1990).max(2100).optional(),
      paper: z.string().min(1).optional().describe("e.g. Exam 1"),
      paperType: z
        .enum(PAPER_TYPES as [string, ...string[]])
        .optional()
        .describe(
          "exam1, exam2 or combined (one sitting marked out of 120/160). Optional: read from `paper` when omitted. Set combined for papers covering both exams.",
        ),
      completedAt: day.optional(),
      rawScore: z.number().min(0).optional(),
      rawMax: z.number().positive().optional(),
      comment: z.string().optional(),
      questionResults: z
        .array(
          z.object({
            label: z.string().min(1),
            marksAwarded: z.number().min(0),
            maxMarks: z.number().positive(),
            areaOfStudy: z.string().optional(),
            topic: z.string().optional().describe(topicHelp),
            confidence: confidence.optional(),
            examinerNote: z.string().optional(),
          }),
        )
        .max(200)
        .optional()
        .describe(
          "Replaces the exam's whole list (results with the same label keep their id); omit to leave them as they are",
        ),
    },
    "write",
    async (a) => {
      const id = a.id ?? crypto.randomUUID()
      const fresh = (a.questionResults ?? []).map(() => crypto.randomUUID())
      const timestamp = nowIso()
      const paperType = a.paperType as PaperType | undefined
      let warnings: string[] = []
      await updateApp((data) => {
        const old = data.attempts.find((item) => item.id === id)
        if (a.id && !old) throw new Error("No exam with that id.")
        const fields = {
          subject: a.subject ?? old?.subject,
          provider: a.provider ?? old?.provider,
          examYear: a.examYear ?? old?.examYear,
          paper: a.paper ?? old?.paper,
          completedAt: a.completedAt ?? old?.completedAt,
          rawScore: a.rawScore ?? old?.rawScore,
          rawMax: a.rawMax ?? old?.rawMax,
        }
        const missing = Object.entries(fields)
          .filter(([, value]) => value === undefined)
          .map(([key]) => key)
        if (missing.length)
          throw new Error(
            `Give ${missing.join(", ")}; they are only optional when updating an existing exam with \`id\`.`,
          )
        const m = fields as {
          subject: string
          provider: string
          examYear: number
          paper: string
          completedAt: string
          rawScore: number
          rawMax: number
        }
        const error =
          validateAttempt(m) ??
          validateQuestionResults(
            (a.questionResults ?? []).map((r, i) => ({ ...r, id: fresh[i], confidence: r.confidence ?? "medium" })),
          )
        if (error) throw new Error(error)
        const results: QuestionResult[] | undefined = a.questionResults?.map((r, i) => {
          const checked = r.topic === undefined ? undefined : validateTopic(m.subject, r.topic)
          if (checked && "error" in checked) throw new Error(`${r.label}: ${checked.error}`)
          const match = old?.questionResults?.find((q) => q.label === r.label)
          return {
            ...match,
            id: match?.id ?? fresh[i],
            label: r.label.trim(),
            marksAwarded: r.marksAwarded,
            maxMarks: r.maxMarks,
            areaOfStudy: text(r.areaOfStudy),
            topic: checked?.topic ?? match?.topic,
            confidence: r.confidence ?? match?.confidence ?? "medium",
            examinerNote: text(r.examinerNote),
          }
        })
        const paper = m.paper.trim()
        const next: ExamAttempt = {
          ...old,
          id,
          subject: m.subject.trim(),
          provider: m.provider.trim(),
          title:
            old && old.subject === m.subject.trim() && old.provider === m.provider.trim() && old.examYear === m.examYear
              ? old.title
              : formatExamTitle(m.provider, m.examYear, m.subject),
          examYear: m.examYear,
          paper,
          paperType: paperType ?? (paper === old?.paper ? old.paperType : undefined),
          completedAt: m.completedAt,
          rawScore: m.rawScore,
          rawMax: m.rawMax,
          comment: a.comment === undefined ? old?.comment : text(a.comment),
          questionResults: results ?? old?.questionResults,
          referenceId: old?.referenceId ?? null,
          createdAt: old?.createdAt ?? timestamp,
          updatedAt: timestamp,
        }
        warnings = examWarnings(next)
        return recordAttemptResult(data, next)
      })
      return { id, warnings }
    },
  )

  define(
    "delete_exam",
    "Delete an exam attempt AND every mistake logged against it. DRY RUN BY DEFAULT: it lists the exam and the mistakes that would go; call again with dryRun false to delete.",
    { id: z.string(), dryRun: z.boolean().default(true) },
    "delete",
    async ({ id, dryRun }) => {
      const { data } = await readAll()
      const exam = required(
        data.attempts.find((a) => a.id === id),
        "exam",
      )
      const mistakes = data.mistakes
        .filter((m) => m.attemptId === id)
        .map((m) => ({ id: m.id, question: m.question, resolved: m.resolved, reviews: m.reviewHistory?.length ?? 0 }))
      if (dryRun)
        return {
          dryRun: true,
          exam: { id, title: exam.title, paper: exam.paper, completedAt: exam.completedAt },
          mistakes,
        }
      await updateApp((data) => removeAttempt(data, id))
      return { deleted: id, mistakesDeleted: mistakes.length }
    },
  )

  define(
    "set_exam_flag",
    "Tick or untick an exam in the VCAA library. `tracked`: id is a VCE exam-timetable entry id (see vce_exam_timetable) and adds it to the calendar/day plan. `completed`: id is a VCAA resource URL (see vcaa_exam_resources) marked done without logging a mark.",
    { list: z.enum(["tracked", "completed"]), id: z.string().min(1), on: z.boolean() },
    "write",
    async ({ list, id, on }) => {
      const stamp = nowIso()
      await updateApp((data) => setExamFlag(data, list, id, on, stamp))
    },
  )
}
