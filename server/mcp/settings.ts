import { z } from "zod"

import { normalizeMistakeReviewPreferences } from "../../src/lib/exam-data.js"
import { isExamDifficultySettings, resolveDifficultySettings } from "../../src/lib/exam-difficulty.js"
import { parseExamProgression, previewProgressionImport, progressionBySubject } from "../../src/lib/exam-progression.js"
import { setSubjects } from "../../src/lib/subject-completion.js"
import { readAll, updateApp } from "./store.js"
import type { Define } from "./tools"
import { clock, instant, nowIso } from "./util.js"

export function settingsTools(define: Define) {
  define(
    "get_settings",
    "Account settings: subjects, study preferences, review pacing, exam-difficulty weighting, and the exam progression plan with the next paper per subject.",
    {},
    "read",
    async () => {
      const { data } = await readAll()
      return {
        subjects: data.subjects,
        completedSubjects: data.completedSubjects,
        subjectCompletionYears: data.subjectCompletionYears,
        subjectStudyScores: data.subjectStudyScores,
        studyPreferences: data.learning.preferences,
        reviewPreferences: normalizeMistakeReviewPreferences(data.mistakeReviewPreferences),
        examDifficulty: resolveDifficultySettings(data.examDifficulty),
        examProgression: data.examProgression && {
          ...data.examProgression,
          papers: data.examProgression.exams.length,
          bySubject: progressionBySubject(data.examProgression, data.attempts),
        },
        classTimetableConfigured: Boolean(data.classTimetable),
      }
    },
  )

  define(
    "update_settings",
    "Change settings; only the groups you pass are changed. Dates are weekdays 0 (Sun) to 6 (Sat). `lighterUntil` paces reviews at `lighterDailyTarget` a day until that time (null clears it).",
    {
      subjects: z.array(z.string().min(1)).max(40).optional().describe("Your subjects, in priority order"),
      studyPreferences: z
        .object({
          dailyMinutes: z.number().int().min(5).max(1440),
          studyDays: z.array(z.number().int().min(0).max(6)).max(7),
        })
        .partial()
        .optional(),
      reviewPreferences: z
        .object({
          spacingMultiplier: z.number().min(0.5).max(3),
          retryHours: z
            .number()
            .min(1 / 6)
            .max(168),
          maximumIntervalDays: z.number().int().min(7).max(365),
          practiceDays: z
            .array(z.number().int().min(1).max(7))
            .max(7)
            .describe("ISO weekdays: 1 Monday through 7 Sunday"),
          practiceTime: clock,
          practiceTarget: z.number().int().min(1).max(20),
          practiceSnoozedUntil: instant.nullable(),
          practiceEffects: z.boolean(),
          practiceSound: z.boolean(),
          practiceFinish: z.enum(["graphite", "moss", "cobalt", "amber"]),
          lighterUntil: instant.nullable(),
          lighterDailyTarget: z.number().int().min(0).max(100),
        })
        .partial()
        .optional(),
      examDifficulty: z
        .object({
          enabled: z.boolean(),
          providerOrder: z.array(z.string()),
          strength: z.enum(["light", "balanced", "strong"]),
        })
        .partial()
        .optional(),
    },
    "write",
    async ({ subjects, studyPreferences, reviewPreferences, examDifficulty }) => {
      const stamp = nowIso()
      await updateApp((data) => {
        let next = data
        if (subjects)
          next = setSubjects(
            next,
            subjects.map((s) => s.trim()),
            stamp,
          )
        if (studyPreferences) {
          const preferences = {
            ...next.learning.preferences,
            ...studyPreferences,
            studyDays: [...new Set(studyPreferences.studyDays ?? next.learning.preferences.studyDays)],
          }
          next = { ...next, learning: { ...next.learning, preferences, preferencesUpdatedAt: stamp, updatedAt: stamp } }
        }
        if (reviewPreferences) {
          const { lighterUntil, practiceSnoozedUntil, ...rest } = reviewPreferences
          next = {
            ...next,
            mistakeReviewPreferences: normalizeMistakeReviewPreferences({
              ...normalizeMistakeReviewPreferences(next.mistakeReviewPreferences),
              ...rest,
              ...(lighterUntil === undefined ? {} : { lighterUntil: lighterUntil ?? undefined }),
              ...(practiceSnoozedUntil === undefined
                ? {}
                : { practiceSnoozedUntil: practiceSnoozedUntil ?? undefined }),
              updatedAt: stamp,
            }),
          }
        }
        if (examDifficulty) {
          const settings = { ...resolveDifficultySettings(next.examDifficulty), ...examDifficulty, updatedAt: stamp }
          if (!isExamDifficultySettings(settings)) throw new Error("Invalid exam difficulty settings.")
          next = { ...next, examDifficulty: settings }
        }
        return next
      })
    },
  )

  define(
    "import_exam_progression",
    "Set the practice-exam progression plan (the order each subject's papers should be done in) from JSON; read focal://formats/progression for the format. mode append adds new papers, replace-subjects replaces the plan for the subjects included.",
    { json: z.string().min(2), mode: z.enum(["append", "replace-subjects"]).default("append") },
    "write",
    async ({ json, mode }) => {
      const stamp = nowIso()
      let summary = {}
      await updateApp((data) => {
        const incoming = parseExamProgression(json)
        const result = previewProgressionImport(
          data.examProgression ?? { name: incoming.name, exams: [] },
          incoming,
          mode,
        )
        summary = { added: result.added, removed: result.removed, skipped: result.skipped, subjects: result.subjects }
        return { ...data, examProgression: { version: 1, name: result.name, exams: result.exams, updatedAt: stamp } }
      })
      return summary
    },
  )
}
