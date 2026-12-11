import { z } from "zod"

import { buildDayPlan } from "../../src/lib/day-plan.js"
import {
  buildAttemptBenchmarks,
  buildCoverage,
  buildSubjectBenchmarks,
  normaliseComparisonName,
  type AppData,
  type AssessmentReference,
} from "../../src/lib/exam-data.js"
import { buildExamSuggestions } from "../../src/lib/exam-suggestions.js"
import { getGoalProgress } from "../../src/lib/learning-workspace.js"
import { localDate } from "../../src/lib/local-date.js"
import { getAttemptMathsPaper } from "../../src/lib/mistake-filters.js"
import { getMistakeProgress, getMistakeQueueCounts, buildRevisionPriorities } from "../../src/lib/mistake-review.js"
import {
  buildFocusPriorities,
  buildLostMarksAttribution,
  buildPaperDataQuality,
  buildPaperWeaknessMatrix,
  buildReviewForecast,
  buildSubjectOutlooks,
  type MatrixGrouping,
} from "../../src/lib/performance-insights.js"
import { getAnalyticsData } from "../../src/lib/progress-analytics.js"
import { analyticsSessions } from "../../src/lib/progress-utils.js"
import { getUpcomingSacs } from "../../src/lib/sac.js"
import { predictStudyScore } from "../../src/lib/study-score.js"
import { sameStudySubject } from "../../src/lib/studySubjects.js"
import { currentSubjectWork, isCurrentSubject } from "../../src/lib/subject-completion.js"
import { isPaused, isRunning, isPlanned } from "../../src/lib/sync/sessionContract.js"
import { daysUntil, formatExamLabel, isUpcoming } from "../../src/lib/timetable.js"
import { examResources, gradeReferences, readAll, scalingReferences, vceTimetable } from "./store.js"
import type { Define } from "./tools"
import { round } from "./util.js"

const same = (a: string, b: string) => normaliseComparisonName(a) === normaliseComparisonName(b)
function buildExamAnalytics(
  data: AppData,
  references: AssessmentReference[],
  { subject, groupBy = "topic", paper }: { subject?: string; groupBy?: MatrixGrouping; paper?: "Exam 1" | "Exam 2" },
) {
  const attempts = data.attempts.filter(
    (a) =>
      (!subject || same(a.subject, subject)) && (!paper || getAttemptMathsPaper(a) === (paper === "Exam 1" ? 1 : 2)),
  )
  const attemptIds = new Set(attempts.map((a) => a.id))
  const mistakes = subject || paper ? data.mistakes.filter((m) => attemptIds.has(m.attemptId)) : data.mistakes
  return {
    outlooks: buildSubjectOutlooks(attempts, data.examDifficulty),
    benchmarks: buildSubjectBenchmarks(attempts, references),
    papers: buildAttemptBenchmarks(attempts, references).map((b) => ({
      id: b.attempt.id,
      title: b.attempt.title,
      completedAt: b.attempt.completedAt,
      percentage: round(b.percentage),
      grade: b.grade,
      percentile: b.percentile === null ? null : round(b.percentile),
      vcaaMeanPercentage: round(b.vcaaMeanPercentage),
      gapToAPlus: b.gapToAPlus === null ? null : round(b.gapToAPlus),
    })),
    coverage: buildCoverage(attempts),
    focusPriorities: buildFocusPriorities(attempts, mistakes).slice(0, 10),
    reviewForecast: buildReviewForecast(mistakes),
    mistakeCategories: buildRevisionPriorities(mistakes),
    // The matrix filters on the exact stored name, so use the account's spelling rather than whatever case the caller typed.
    ...(subject &&
      (() => {
        const name = attempts[0]?.subject ?? subject
        return {
          paperWeakness: buildPaperWeaknessMatrix(
            attempts,
            mistakes,
            name,
            data.learning.curriculumAreas.filter((item) => !item.archivedAt),
            groupBy,
          ),
          lostMarks: buildLostMarksAttribution(attempts, mistakes, name),
          dataQuality: buildPaperDataQuality(attempts, mistakes, name),
        }
      })()),
  }
}

export function analyticsTools(define: Define) {
  define(
    "get_overview",
    "Start here. A snapshot of the whole account: queue and counts, today's plan, running timer, upcoming SACs, events and tracked VCE exams, goal progress and predicted study scores.",
    {},
    "read",
    async () => {
      const [{ data, sessions }, references, timetable, scaling] = await Promise.all([
        readAll(),
        gradeReferences(),
        vceTimetable(),
        scalingReferences(),
      ])
      const now = new Date()
      const today = localDate(now)
      const plan = buildDayPlan(
        today,
        {
          ...currentSubjectWork(data),
          sessions: sessions.filter(
            (session) =>
              !isPlanned(session) ||
              !data.completedSubjects.some((subject) => sameStudySubject(session.subject_id, subject)),
          ),
        },
        timetable && {
          ...timetable,
          exams: timetable.exams.filter(
            (exam) => !data.completedSubjects.some((subject) => sameStudySubject(exam.subject, subject)),
          ),
        },
      )
      const current = currentSubjectWork(data)
      const running = sessions.find((s) => isRunning(s) || isPaused(s))
      const tracked = new Set(data.trackedExamIds)
      return {
        today,
        counts: {
          exams: data.attempts.length,
          mistakes: data.mistakes.length,
          sacs: data.sacRecords.length,
          subjects: current.subjects,
        },
        mistakeQueue: getMistakeQueueCounts(current.mistakes),
        mistakeProgress: getMistakeProgress(data.mistakes),
        timer: running && { id: running.id, title: running.title, state: isRunning(running) ? "running" : "paused" },
        todayPlan: {
          plannedMinutes: plan.plannedMinutes,
          completedMinutes: plan.completedMinutes,
          dueMistakes: plan.dueMistakes,
          items: plan.items.map((i) => ({ kind: i.kind, title: i.title, minutes: i.minutes })),
        },
        upcomingSacs: getUpcomingSacs(current.sacRecords)
          .slice(0, 5)
          .map((r) => ({ id: r.id, title: r.title, subject: r.subject, scheduledAt: r.scheduledAt })),
        upcomingEvents: current.events
          .filter((e) => !e.isFinished && Date.parse(e.startTime) >= now.getTime())
          .toSorted((a, b) => Date.parse(a.startTime) - Date.parse(b.startTime))
          .slice(0, 5)
          .map((e) => ({ id: e.id, title: e.title, type: e.eventType, startTime: e.startTime })),
        trackedVceExams: (timetable?.exams ?? [])
          .filter((e) => isCurrentSubject(data, e.subject) && tracked.has(e.id) && isUpcoming(e, now))
          .slice(0, 10)
          .map((e) => ({ id: e.id, exam: formatExamLabel(e), date: e.date, daysUntil: daysUntil(e, now) })),
        goals: current.learning.goals
          .filter((g) => !g.archivedAt)
          .map((goal) => ({
            id: goal.id,
            kind: goal.kind,
            subject: goal.subject,
            deadline: goal.deadline,
            ...getGoalProgress(goal, data, references, scaling),
          })),
        studyScores: [
          ...new Set(data.attempts.filter((a) => isCurrentSubject(data, a.subject)).map((a) => a.subject)),
        ].flatMap((subject) => {
          const p = predictStudyScore({ subject, attempts: data.attempts, references })
          return p ? [{ subject, studyScore: p.studyScore, low: p.low, high: p.high, confidence: p.confidence }] : []
        }),
      }
    },
  )

  define(
    "get_progress",
    "Study-time analytics from your study sessions: time trends, subject breakdown, consistency/streaks, time of day, subject completion and efficiency. range is days back (7, 30, 90, 365) or 0 for all time.",
    { range: z.union([z.literal(7), z.literal(30), z.literal(90), z.literal(365), z.literal(0)]).default(30) },
    "read",
    async ({ range }) => {
      const { sessions } = await readAll()
      return getAnalyticsData(analyticsSessions(sessions), [], range)
    },
  )

  define(
    "get_exam_analytics",
    "Exam and mistake analytics: per-subject outlook (projected next mark), benchmarks against VCAA distributions, area-of-study coverage, focus priorities, the 14-day review forecast and mistake categories. With `subject` it adds `paperWeakness` (the Exam 1 vs Exam 2 matrix, one row per canonical topic, each cell with mistakeCount, repeatMistakes, marksLost, dominantCategory and lostByCategory; built from marked questions when there are any, else from logged mistakes), `lostMarks` (last 10 papers, by category) and `dataQuality` (what is missing: papers with no question results, rawMax that does not fit the paper type, cards with no topic, unattributedMarks per paper). Read `dataQuality.warnings` before trusting a diagnosis. Diagnoses: tech-free/tech-active fragile, general weakness, secure, stable (marked questions); exam-1-only gap, exam-2-only gap, shared weakness, mistake-only evidence (too little to call), no evidence (mistake cards). `groupBy` topic (default) groups matrix rows by canonical topic, areaOfStudy by the free-text label (the old behaviour; one row per label). `paper` limits everything to Exam 1 or Exam 2 papers of Methods/Specialist.",
    {
      subject: z.string().optional(),
      groupBy: z.enum(["topic", "areaOfStudy"]).default("topic"),
      paper: z.enum(["Exam 1", "Exam 2"]).optional(),
    },
    "read",
    async (args) => {
      const [{ data }, references] = await Promise.all([readAll(), gradeReferences()])
      return buildExamAnalytics(data, references, args)
    },
  )

  define(
    "suggest_exams",
    "Suggest which official/company practice papers to do next, based on what is logged and your subjects.",
    { limit: z.number().int().min(1).max(20).default(4) },
    "read",
    async ({ limit }) => {
      const [{ data }, references, studies] = await Promise.all([readAll(), gradeReferences(), examResources()])
      return buildExamSuggestions(
        data.attempts.filter((attempt) => isCurrentSubject(data, attempt.subject)),
        references.filter((reference) => isCurrentSubject(data, reference.studyName)),
        currentSubjectWork(data).subjects,
        limit,
        studies.filter((study) => isCurrentSubject(data, study.studyName)),
      )
    },
  )
}
