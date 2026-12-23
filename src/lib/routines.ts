import { createContext, useContext } from "react"
import { z } from "zod"
import { workspaceKey } from "./workspace"
import { IS_PREVIEW } from "./host"

// Only reusable controls belong here. No answers, task details, clock state or sync records.
const text = z.string().max(1000)
const minutes = z.int().min(1).max(180)
const options = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("timer"), subject: text, mode: z.enum(["free", "work"]),
    workMinutes: minutes, breakMinutes: minutes, longBreakMinutes: minutes, longBreakEvery: z.int().min(2).max(12),
  }),
  z.object({
    kind: z.literal("paper"), subject: text.min(1), provider: text.min(1), examYear: z.int().min(1990).max(2100), paper: text,
    readingMinutes: z.int().min(0).max(180), writingMinutes: z.int().min(1).max(360), marks: z.number().min(1).max(500),
  }),
  z.object({
    kind: z.literal("library"), subject: text, mine: z.boolean().optional(), query: text, savedOnly: z.boolean(),
    session: z.enum(["all", "VCAA", "VCAA NHT"]), completion: z.enum(["all", "todo", "completed"]), sort: z.enum(["newest", "oldest"]),
  }),
  z.object({
    kind: z.literal("exams"), subject: text, query: text, comparisonYear: z.int().min(1990).max(2100),
    sort: z.object({ key: z.enum(["examYear", "completedAt", "mark", "result", "comparison"]), direction: z.enum(["asc", "desc"]) }),
    hidden: z.array(z.enum(["completedAt", "mark", "comparison"])).max(3),
  }),
  z.object({
    kind: z.literal("mistakes"), subject: text, tab: z.enum(["study", "browse", "schedule", "insights"]),
    scope: z.enum(["due", "all"]), mathsExamFilter: z.enum(["all", "exam-1", "exam-2"]),
    browserFilter: z.enum(["all", "due", "new", "learning", "review", "mature", "suspended"]),
    search: text, category: text, topic: text, examId: text, provider: text,
    resolution: z.enum(["all", "unresolved", "resolved"]), sort: z.enum(["due", "newest", "oldest", "marks", "question"]),
  }),
  z.object({
    kind: z.literal("progress"), subject: text, section: z.enum(["results", "habits"]),
    range: z.literal([0, 7, 30, 90, 365]), picked: z.object({ day: z.iso.date(), calendar: z.boolean() }).nullable(),
    selected: z.array(text).nullable(),
  }),
])
const routine = z.object({
  id: z.uuid(), name: text.trim().min(1).max(60), launch: z.boolean(), bySubject: z.boolean(), options,
})
export type ViewOptions = z.infer<typeof options>
export type Routine = z.infer<typeof routine>
export const routineLabels = { timer: "Study timer", paper: "Timed paper", library: "Paper library", exams: "All exams", mistakes: "Mistakes", progress: "Progress" }

export function routineRoute({ id, options: { kind } }: Routine) {
  return {
    view: kind === "timer" || kind === "paper" ? "focus" as const : kind,
    search: `?routine=${id}${kind === "paper" ? "&timer=exam" : ""}`,
  }
}

const KEY = "focal:routines:v1"
export function loadRoutines(): Routine[] {
  if (IS_PREVIEW) return []
  try {
    const list: unknown = JSON.parse(localStorage.getItem(workspaceKey(KEY)) ?? "[]")
    if (Array.isArray(list)) return list.flatMap((row) => {
      const parsed = routine.safeParse(row)
      return parsed.success ? [parsed.data] : []
    })
  } catch { /* Unavailable storage leaves the normal page and timer defaults in place. */ }
  return []
}

export function saveRoutines(rows: Routine[]) {
  if (!z.array(routine).safeParse(rows).success) throw new Error("Check the settings and name before saving.")
  localStorage.setItem(workspaceKey(KEY), JSON.stringify(rows))
}

export const RoutineContext = createContext<{
  rows: Routine[]
  current?: Routine
  open: (item: Routine) => void
  save: (rows: Routine[]) => boolean
}>({ rows: [], open: () => {}, save: () => false })

export function useRoutine<T extends ViewOptions["kind"]>(kind: T) {
  const { current } = useContext(RoutineContext)
  const data = current?.options
  return data?.kind === kind ? data as Extract<ViewOptions, { kind: T }> : undefined
}
