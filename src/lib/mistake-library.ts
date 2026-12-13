import { getMistakeSchedule, type ExamAttempt, type Mistake } from "./exam-data"

export type BrowserFilter = "all" | "due" | "new" | "learning" | "review" | "mature" | "suspended"
export type LibrarySort = "due" | "newest" | "oldest" | "marks" | "question"
export type LibraryFilters = {
  browserFilter: BrowserFilter
  category: string
  topic: string
  sort: LibrarySort
  examId?: string
  provider?: string
  resolution?: "all" | "unresolved" | "resolved"
}

const questionCollator = new Intl.Collator(undefined, { numeric: true })

export function filterMistakeLibrary(mistakes: Mistake[], attemptMap: Map<string, ExamAttempt>, dueBefore: number, filters: LibraryFilters) {
  const { browserFilter, category, topic, sort, examId = "all", provider = "all", resolution = "all" } = filters
  return mistakes.map((mistake) => {
    const schedule = getMistakeSchedule(mistake)
    const due = sort === "due" || browserFilter === "due" ? Date.parse(schedule.dueAt) : 0
    const created = sort === "newest" || sort === "oldest" ? Date.parse(mistake.createdAt) : 0
    return { mistake, schedule, due, created }
  })
    .filter(({ mistake, schedule, due }) => {
      const attempt = attemptMap.get(mistake.attemptId)
      if (category !== "all" && mistake.category !== category) return false
      if (topic !== "all" && mistake.areaOfStudy !== topic) return false
      if (examId !== "all" && (examId === "unlinked" ? Boolean(attempt) : mistake.attemptId !== examId)) return false
      if (provider !== "all" && attempt?.provider !== provider) return false
      if (resolution !== "all" && schedule.resolved !== (resolution === "resolved")) return false
      if (browserFilter === "suspended" && !mistake.suspended) return false
      if (browserFilter !== "all" && browserFilter !== "suspended") {
        if (mistake.suspended) return false
        if (browserFilter === "due" && !(due <= dueBefore)) return false
        if (browserFilter === "mature" && !schedule.resolved) return false
        if (browserFilter === "learning" && schedule.state !== "learning" && schedule.state !== "relearning") return false
        if ((browserFilter === "new" || browserFilter === "review") && schedule.state !== browserFilter) return false
      }
      return true
    })
    .sort((first, second) => {
      let difference: number
      switch (sort) {
        case "newest": difference = second.created - first.created; break
        case "oldest": difference = first.created - second.created; break
        case "marks": difference = (second.mistake.marksLost ?? 0) - (first.mistake.marksLost ?? 0); break
        case "question": difference = questionCollator.compare(first.mistake.question, second.mistake.question); break
        default: difference = first.due - second.due
      }
      return difference || first.mistake.id.localeCompare(second.mistake.id)
    })
    .map(({ mistake }) => mistake)
}

// Search the already sorted list so typing never reruns scheduling or sorting.
export function searchMistakeLibrary(mistakes: Mistake[], attemptMap: Map<string, ExamAttempt>, search: string) {
  const terms = search.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean)
  if (!terms.length) return mistakes
  return mistakes.filter((mistake) => {
    const attempt = attemptMap.get(mistake.attemptId)
    const text = [mistake.question, mistake.questionText, mistake.explanation, mistake.correction, mistake.category, mistake.areaOfStudy, attempt?.title, attempt?.subject ?? mistake.subject, attempt?.provider, attempt?.paper].filter(Boolean).join(" ").toLocaleLowerCase()
    return terms.every((term) => text.includes(term))
  })
}
