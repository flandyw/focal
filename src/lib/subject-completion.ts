import type { AppData } from "./exam-data.js"
import { resolveTimetableSubject } from "./class-timetable-core.js"
import { VCE_SUBJECTS } from "./types.js"
import { sameStudySubject, subjectKey } from "./studySubjects.js"

export const validCompletionYear = (year: unknown): year is number => typeof year === "number" && Number.isInteger(year) && year >= 1900 && year <= 9999
// VTAC publishes scaling only from 20, so a score below that cannot feed the ATAR estimate.
export const validStudyScore = (score: unknown): score is number => typeof score === "number" && Number.isInteger(score) && score >= 20 && score <= 50

/** Accept PR #8 arrays as well as the dated metadata. */
export function readSubjectCompletions(value: unknown, updatedAt: string) {
  const payload = value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined
  const subjects = (Array.isArray(value) ? value : Array.isArray(payload?.subjects) ? payload.subjects : []).filter((item): item is string => typeof item === "string")
  const years = payload?.years && typeof payload.years === "object" ? payload.years as Record<string, unknown> : {}
  const scores = payload?.scores && typeof payload.scores === "object" ? payload.scores as Record<string, unknown> : {}
  // ponytail: the old shared timestamp cannot reveal individual completion dates; users can correct the inferred year.
  const fallback = Number(updatedAt.slice(0, 4))
  return { completedSubjects: subjects, subjectCompletionYears: Object.fromEntries(subjects.map((subject) => [subject, validCompletionYear(years[subject]) ? years[subject] : fallback > 1970 && validCompletionYear(fallback) ? fallback : 2026])) as Record<string, number>,
    subjectStudyScores: Object.fromEntries(subjects.flatMap((subject) => validStudyScore(scores[subject]) ? [[subject, scores[subject]]] : [])) as Record<string, number> }
}

/** The final study score locked in for a completed subject. */
export function subjectStudyScore(data: Pick<AppData, "completedSubjects" | "subjectStudyScores">, subject: string): number | undefined {
  const name = data.completedSubjects.find((item) => sameStudySubject(item, subject))
  return name === undefined ? undefined : data.subjectStudyScores[name]
}

/** Lock in (or with null, unlock) a completed subject's final study score. */
export function setSubjectStudyScore(data: AppData, subject: string, score: number | null, at = new Date().toISOString()): AppData {
  const name = data.completedSubjects.find((item) => sameStudySubject(item, subject))
  if (name === undefined) throw new Error("Mark the subject completed before locking in its study score")
  if (score !== null && !validStudyScore(score)) throw new Error("Lock in a whole study score from 20 to 50")
  const subjectStudyScores = Object.fromEntries(Object.entries(data.subjectStudyScores).filter(([item]) => item !== name))
  if (score !== null) subjectStudyScores[name] = score
  return { ...data, subjectStudyScores, completedSubjectsUpdatedAt: at }
}

export function subjectCompletionYear(data: Pick<AppData, "completedSubjects" | "subjectCompletionYears">, subject: string): number | undefined {
  const name = data.completedSubjects.find((item) => sameStudySubject(item, subject))
  return name === undefined ? undefined : data.subjectCompletionYears[name]
}

/** null resumes a subject. This never removes records, estimates, or sessions. */
export function setSubjectCompletion(data: AppData, subject: string, year: number | null, at = new Date().toISOString()): AppData {
  if (!subject.trim() || year !== null && !validCompletionYear(year)) throw new Error("Choose a subject and a valid completion year")
  const completedSubjects = data.completedSubjects.filter((item) => !sameStudySubject(item, subject))
  const subjectCompletionYears = Object.fromEntries(Object.entries(data.subjectCompletionYears).filter(([item]) => !sameStudySubject(item, subject)))
  // Keep a locked score through a year change; resuming the subject drops it.
  const score = year === null ? undefined : subjectStudyScore(data, subject)
  const subjectStudyScores = Object.fromEntries(Object.entries(data.subjectStudyScores).filter(([item]) => !sameStudySubject(item, subject)))
  if (year !== null) { completedSubjects.push(subject); subjectCompletionYears[subject] = year }
  if (score !== undefined) subjectStudyScores[subject] = score
  return { ...data, completedSubjects, subjectCompletionYears, subjectStudyScores, completedSubjectsUpdatedAt: at }
}

export type SubjectResult = { subject: string; score: number | null }

/** Save the selection, completion year and final scores in one update, including prior studies. */
export function saveSubjectResults(data: AppData, year: number | null, results: SubjectResult[], at = new Date().toISOString()): AppData {
  const added = results.map(({ subject }) => subject).filter((name) => !data.subjects.some((item) => sameStudySubject(item, name)))
  const selected = added.length ? { ...data, subjects: [...data.subjects, ...added], subjectsUpdatedAt: at } : data
  return results.reduce((current, { subject, score }) => {
    const next = setSubjectCompletion(current, subject, year, at)
    return year === null || score === (subjectStudyScore(next, subject) ?? null) ? next : setSubjectStudyScore(next, subject, score, at)
  }, selected)
}

export function setSubjects(data: AppData, subjects: string[], at = new Date().toISOString()): AppData {
  subjects = [...new Map(subjects.map((subject) => [subjectKey(subject), subject])).values()]
  const selected = new Set(subjects.map(subjectKey))
  const completedSubjects = data.completedSubjects.filter((subject) => selected.has(subjectKey(subject)))
  const subjectCompletionYears = Object.fromEntries(Object.entries(data.subjectCompletionYears).filter(([subject]) => selected.has(subjectKey(subject))))
  const subjectStudyScores = Object.fromEntries(Object.entries(data.subjectStudyScores).filter(([subject]) => selected.has(subjectKey(subject))))
  return { ...data, subjects, completedSubjects, subjectCompletionYears, subjectStudyScores, subjectsUpdatedAt: at, completedSubjectsUpdatedAt: at }
}

export function isCurrentSubject(data: Pick<AppData, "completedSubjects">, subject?: string | null) {
  return !subject || !data.completedSubjects.some((completed) => sameStudySubject(completed, subject))
}

export function currentSubjectWork(data: AppData): AppData {
  if (!data.completedSubjects.length) return data
  const completed = new Set(data.completedSubjects.filter((name) => name.trim()).map(subjectKey))
  const active = (subject?: string | null) => !subject || !completed.has(subjectKey(subject))
  const attemptSubjects = new Map(data.attempts.map((attempt) => [attempt.id, attempt.subject]))
  return {
    ...data,
    subjects: data.subjects.filter(active),
    mistakes: data.mistakes.filter((mistake) => active(attemptSubjects.get(mistake.attemptId) ?? mistake.subject)),
    sacRecords: data.sacRecords.filter((record) => active(record.subject)),
    events: data.events.filter((event) => active(event.subjectId)),
    learning: { ...data.learning, curriculumAreas: data.learning.curriculumAreas.filter((item) => active(item.subject)), tasks: data.learning.tasks.filter((task) => active(task.subject)), goals: data.learning.goals.filter((goal) => active(goal.subject)) },
    classTimetable: data.classTimetable && { ...data.classTimetable, entries: data.classTimetable.entries.map((entry) => ({
      ...entry,
      periods: entry.periods.filter((period) => active(resolveTimetableSubject(period.subject, VCE_SUBJECTS)?.name ?? period.subject)),
    })) },
  }
}
