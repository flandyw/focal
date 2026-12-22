import { z } from "zod"

import { addTask, archiveTask, buildTaskBoard, moveTask, setTaskColumn, setTaskStatus, TASK_COLUMNS } from "../../src/lib/day-plan.js"
import { getGoalProgress, type StudyGoal } from "../../src/lib/learning-workspace.js"
import { localDate } from "../../src/lib/local-date.js"
import { currentSubjectWork } from "../../src/lib/subject-completion.js"
import { gradeReferences, readAll, scalingReferences, updateApp } from "./store.js"
import type { Define } from "./tools"
import { day, limit, nowIso, required, text } from "./util.js"

export function planningTools(define: Define) {
  const goalView = async () => {
    const [{ data }, references, scaling] = await Promise.all([readAll(), gradeReferences(), scalingReferences()])
    return { data, references, scaling }
  }

  define(
    "list_goals",
    "Score goals (study score, exam average, ATAR) with current progress and the gap to the target.",
    { includeArchived: z.boolean().default(false) },
    "read",
    async ({ includeArchived }) => {
      const { data, references, scaling } = await goalView()
      return currentSubjectWork(data)
        .learning.goals.filter((g) => includeArchived || !g.archivedAt)
        .map((goal) => ({ ...goal, progress: getGoalProgress(goal, data, references, scaling) }))
    },
  )

  define(
    "save_goal",
    "Create a goal, or update one when `id` is given. study-score: raw study score 1-50 for a subject. exam-percentage: average exam result 1-100%, optionally for a subject. atar: 1-99.95.",
    {
      id: z.string().optional(),
      kind: z.enum(["study-score", "exam-percentage", "atar"]),
      subject: z.string().optional(),
      target: z.number().positive().max(100),
      deadline: day,
    },
    "write",
    async ({ id, kind, subject, target, deadline }) => {
      if (kind === "study-score" && (!subject || target > 50))
        throw new Error("A study-score goal needs a subject and a target of at most 50.")
      if (kind === "atar" && target > 99.95) throw new Error("An ATAR goal can be at most 99.95.")
      const goalId = id ?? crypto.randomUUID()
      const stamp = nowIso()
      await updateApp((data) => {
        const old = data.learning.goals.find((g) => g.id === goalId)
        if (id && !old) throw new Error("No goal with that id.")
        const goal: StudyGoal = {
          ...old,
          id: goalId,
          kind,
          subject: text(subject),
          target,
          deadline,
          createdAt: old?.createdAt ?? stamp,
          updatedAt: stamp,
        }
        const goals = old
          ? data.learning.goals.map((g) => (g.id === goalId ? goal : g))
          : [...data.learning.goals, goal]
        return { ...data, learning: { ...data.learning, goals, updatedAt: stamp } }
      })
      return { id: goalId }
    },
  )

  define(
    "archive_goal",
    "Archive a goal (or restore it with archived false).",
    { id: z.string(), archived: z.boolean().default(true) },
    "write",
    async ({ id, archived }) => {
      const stamp = nowIso()
      await updateApp((data) => {
        required(
          data.learning.goals.find((g) => g.id === id),
          "goal",
        )
        return {
          ...data,
          learning: {
            ...data.learning,
            updatedAt: stamp,
            goals: data.learning.goals.map((g) =>
              g.id === id ? { ...g, archivedAt: archived ? stamp : undefined, updatedAt: stamp } : g,
            ),
          },
        }
      })
    },
  )

  define(
    "list_tasks",
    "List study tasks (the checklist items planned onto calendar days).",
    {
      from: day.optional(),
      to: day.optional(),
      status: z.enum(["planned", "completed", "skipped", "all"]).default("all"),
      includeArchived: z.boolean().default(false),
      limit,
    },
    "read",
    async ({ from, to, status, includeArchived, limit }) => {
      const { data } = await readAll()
      return currentSubjectWork(data)
        .learning.tasks.filter(
          (t) =>
            (includeArchived || !t.archivedAt) &&
            (status === "all" || t.status === status) &&
            (!from || t.plannedFor >= from) &&
            (!to || t.plannedFor <= to),
        )
        .toSorted((a, b) => a.plannedFor.localeCompare(b.plannedFor))
        .slice(0, limit)
    },
  )

  define(
    "add_task",
    "Add a study task to a calendar day.",
    {
      title: z.string().min(1).max(200),
      date: day,
      minutes: z.number().int().min(5).max(360),
      subject: z.string().optional(),
      detail: z.string().max(200).optional(),
    },
    "write",
    async ({ title, date, minutes, subject, detail }) => {
      let id = ""
      await updateApp((data) => {
        const known = new Set(data.learning.tasks.map((t) => t.id))
        const learning = addTask(data.learning, { title, date, minutes, subject, detail })
        id = learning.tasks.find((t) => !known.has(t.id))?.id ?? ""
        return { ...data, learning }
      })
      return { id }
    },
  )

  define(
    "update_task",
    "Mark a task completed/skipped/planned, move it to another day (a completed task moved becomes planned again), or archive it.",
    {
      id: z.string(),
      status: z.enum(["planned", "completed", "skipped"]).optional(),
      date: day.optional(),
      archive: z.boolean().optional(),
    },
    "write",
    async ({ id, status, date, archive }) => {
      await updateApp((data) => {
        required(
          data.learning.tasks.find((t) => t.id === id),
          "task",
        )
        let learning = data.learning
        if (date) learning = moveTask(learning, id, date)
        if (status) learning = setTaskStatus(learning, id, status)
        if (archive) learning = archiveTask(learning, id)
        return { ...data, learning }
      })
    },
  )

  define(
    "get_task_board",
    "The to-do board on Today: tasks in todo, doing (in progress) and done columns. Shows unfinished tasks due today or earlier, and tasks finished today. Use list_tasks for later days and add_task to add a card.",
    {},
    "read",
    async () => {
      const { data } = await readAll()
      return buildTaskBoard(currentSubjectWork(data).learning.tasks, localDate(new Date()))
    },
  )

  define(
    "move_task_card",
    "Move a task to another column of the to-do board. Moving a task from another day to doing or done also changes its date to today.",
    { id: z.string(), column: z.enum(TASK_COLUMNS) },
    "write",
    async ({ id, column }) => {
      await updateApp((data) => {
        required(
          data.learning.tasks.find((t) => t.id === id && !t.archivedAt),
          "unarchived task",
        )
        return { ...data, learning: setTaskColumn(data.learning, id, column) }
      })
    },
  )
}
