import { z } from "zod"

import { computeDistributionStats, normaliseComparisonName } from "../../src/lib/exam-data.js"
import { isCurrentSubject } from "../../src/lib/subject-completion.js"
import { daysUntil, formatExamLabel, formatExamTime, isUpcoming } from "../../src/lib/timetable.js"
import {
  getCachedVcaaExams,
  isExamDone,
  getVcaaExamCompanions,
  isVcaaExamLogged,
} from "../../src/lib/vcaa-resources.js"
import { examResources, gradeReferences, readAll, vceTimetable } from "./store.js"
import type { Define } from "./tools"
import { day, limit } from "./util.js"

const contains = (haystack: string, needle: string) =>
  normaliseComparisonName(haystack).includes(normaliseComparisonName(needle))

export function resourceTools(define: Define) {
  define(
    "vcaa_grade_distribution",
    "Official VCAA grade distributions for a study: mark ranges per grade, share of students, and the mean. Use it to see what a mark means statewide.",
    { study: z.string().min(1), year: z.number().int().optional(), limit: z.number().int().min(1).max(30).default(10) },
    "read",
    async ({ study, year, limit }) => {
      const references = (await gradeReferences())
        .filter((r) => contains(r.studyName, study) && (year === undefined || r.year === year))
        .toSorted((a, b) => b.year - a.year || a.name.localeCompare(b.name))
      return {
        total: references.length,
        distributions: references.slice(0, limit).map((r) => ({
          id: r.id,
          study: r.studyName,
          year: r.year,
          assessment: r.name,
          maxScore: r.maxScore,
          sourceUrl: r.sourceUrl,
          stats: computeDistributionStats(r),
          gradeBands: r.gradeBands,
        })),
      }
    },
  )

  define(
    "vcaa_exam_resources",
    "Official VCAA past exams for a study with their reports, and whether each is logged or marked completed in your account.",
    { study: z.string().min(1), year: z.number().int().optional(), limit },
    "read",
    async ({ study, year, limit }) => {
      const [{ data }, studies] = await Promise.all([readAll(), examResources()])
      const matched = studies.filter((s) => contains(s.studyName, study))
      const exams = getCachedVcaaExams(matched)
        .filter((e) => year === undefined || e.year === year)
        .toSorted((a, b) => (b.year ?? 0) - (a.year ?? 0))
      return exams.slice(0, limit).map((exam) => ({
        study: exam.studyName,
        label: exam.label,
        year: exam.year,
        url: exam.url,
        logged: isVcaaExamLogged(exam, data.attempts),
        completed: isExamDone(exam.url, { ...data, exam }),
        reports: getVcaaExamCompanions(
          exam,
          matched.find((s) => s.studyName === exam.studyName),
        ).reports.map((r) => ({ label: r.label, url: r.url })),
      }))
    },
  )

  define(
    "vce_exam_timetable",
    "The official VCE exam timetable (dates, times, reading time) with which exams you track. Track one with set_exam_flag.",
    { subject: z.string().optional(), upcomingOnly: z.boolean().default(true), from: day.optional() },
    "read",
    async ({ subject, upcomingOnly, from }) => {
      const [{ data }, timetable] = await Promise.all([readAll(), vceTimetable()])
      if (!timetable) return { year: null, exams: [] }
      const now = new Date()
      return {
        year: timetable.year,
        source: timetable.sourceUrl,
        exams: timetable.exams
          .filter(
            (e) =>
              (isCurrentSubject(data, e.subject) || !upcomingOnly) &&
              (!subject || contains(e.subject, subject)) &&
              (!upcomingOnly || isUpcoming(e, now)) &&
              (!from || e.date >= from),
          )
          .map((e) => ({
            id: e.id,
            exam: formatExamLabel(e),
            date: e.date,
            dateEnd: e.dateEnd,
            time: formatExamTime(e),
            readingMinutes: e.readingMinutes,
            component: e.component,
            daysUntil: daysUntil(e, now),
            tracked: data.trackedExamIds.includes(e.id),
          })),
      }
    },
  )
}
