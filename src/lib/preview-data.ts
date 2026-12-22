import { addDays } from "date-fns"
import { addTask, setTaskColumn, setTaskStatus } from "./day-plan"
import { EMPTY_APP_DATA, type AppData } from "./exam-data"
import { localDate } from "./local-date"
import { studySubjectId } from "./studySubjects"
import type { CanonicalStudySession } from "./sync/sessionContract"

export function previewData() {
  const now = new Date()
  const stamp = now.toISOString()
  const date = (offset: number) => localDate(addDays(now, offset))
  const methods = "Mathematical Methods"
  const subjects = [methods, "Chemistry", "English", "Biology", "Physics"]
  const topics = ["Integration by substitution", "Redox reactions", "Comparative essay", "Gene expression", "Circular motion"]

  let learning = addTask(EMPTY_APP_DATA.learning, { title: "Annotate two key passages", subject: "English", date: date(0), minutes: 35 })
  learning = setTaskStatus(learning, learning.tasks[0].id, "completed")
  learning = addTask(learning, { title: "Finish exam 1 · Questions 6–9", subject: methods, date: date(0), minutes: 30 })
  learning = addTask(learning, { title: "Balance redox equations", subject: "Chemistry", date: date(0), minutes: 25 })
  learning = setTaskColumn(learning, learning.tasks[2].id, "doing")
  learning = addTask(learning, { title: "Draw the stages of translation", subject: "Biology", date: date(1), minutes: 20 })

  const attempts = [35, 33, 30, 31, 27].map((rawScore, index) => {
    const examYear = now.getFullYear() - index - 1
    const completion = addDays(now, -2 - index * 5)
    return {
      id: crypto.randomUUID(), subject: methods, provider: "VCAA", title: `VCAA ${examYear} Exam 1`,
      examYear, paper: "Exam 1", completedAt: localDate(completion), rawScore, rawMax: 40, referenceId: null,
      createdAt: completion.toISOString(), updatedAt: completion.toISOString(),
    }
  })
  const data: AppData = {
    ...EMPTY_APP_DATA, subjects, subjectsUpdatedAt: stamp, attempts,
    learning: { ...learning, preferences: { studyDays: [0, 1, 2, 3, 4, 5, 6], dailyMinutes: 90 } },
    sacRecords: [
      { id: crypto.randomUUID(), subject: "Chemistry", provider: "School", title: "Electrochemical cells",
        unit: 3, scheduledAt: date(2) + "T10:00", durationMinutes: 60, createdAt: stamp, updatedAt: stamp },
      { id: crypto.randomUUID(), subject: "English", provider: "School", title: "Analysing argument",
        unit: 4, scheduledAt: date(5) + "T09:00", durationMinutes: 90, createdAt: stamp, updatedAt: stamp },
    ],
    sacRecordsUpdatedAt: stamp,
    mistakes: [
      { id: crypto.randomUUID(), attemptId: attempts[0].id, question: "Q6b", category: "Process or technique",
        questionText: "Find an antiderivative of 2x cos(x²).", explanation: "I missed the inner derivative.",
        correction: "Set u = x², so du = 2x dx. The integral is sin(x²) + C.",
        resolved: false, dueAt: stamp, createdAt: stamp, updatedAt: stamp },
      { id: crypto.randomUUID(), attemptId: "", subject: "Chemistry", question: "Redox reactions", category: "Concept",
        questionText: "What happens to the oxidising agent in a redox reaction?", explanation: "I mixed up the two agents.",
        correction: "The oxidising agent gains electrons and is reduced.",
        resolved: false, dueAt: stamp, createdAt: stamp, updatedAt: stamp },
    ],
  }

  const sessions = [75, 105, 45, 90, 60, 120, 85, 65, 105, 50, 75, 30, 95, 45].map((minutes, index): CanonicalStudySession => {
    const id = crypto.randomUUID()
    const topic = index % subjects.length
    const start = addDays(now, -1 - index)
    start.setHours(16, 0, 0, 0)
    const from = start.toISOString()
    const to = new Date(start.getTime() + minutes * 60_000).toISOString()
    return {
      id, kind: "focus", phase: "focus", completed: true, revision: 1, title: topics[topic],
      subject_id: studySubjectId(subjects[topic]), originating_app: "examtrack",
      created_at: from, updated_at: to, started_at: from, completed_at: to,
      paused_at: null, cancelled_at: null, segment_started_at: null,
      accumulated_active_ms: minutes * 60_000, metadata: {},
      segments: [{ id: crypto.randomUUID(), session_id: id, started_at: from, ended_at: to, phase: "focus", source_device_id: null }],
    }
  })
  return { data, sessions }
}
