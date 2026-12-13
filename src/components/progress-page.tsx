import { useEffect, useMemo, useState } from "react"
import type { StudySession } from "../lib/types"
import { isDeleted, studySessionSubjects, type CanonicalStudySession } from "../lib/sync/sessionContract"
import { analyticsSessions } from "../lib/progress-utils"
import { toast } from "sonner"
import { examHost } from "../lib/host"
import { AnalyticsView } from "./analytics/AnalyticsView"
import type { AppData } from "../lib/exam-data"
import type { TaskDraft } from "../lib/learning-workspace"
import { WeeklyReview } from "./weekly-review"
import { AIOverview } from "./ai-overview"
import { sameStudySubject } from "../lib/studySubjects"
import { isCurrentSubject } from "../lib/subject-completion"

const NO_PROJECTS: import("../lib/types").Project[] = []

export function ProgressPage({ sessions, data, activeSubjects, subject, onPlan, onNewSession, onLogExam }: { sessions: CanonicalStudySession[]; data: AppData; activeSubjects: string[]; subject?: string; onPlan: (tasks: TaskDraft[]) => void; onNewSession: () => void; onLogExam: () => void }) {
  const [localSessions, setLocalSessions] = useState<StudySession[]>([])
  useEffect(() => {
    let active = true
    void examHost.studySessions?.().then((history) => { if (active) setLocalSessions(history) }).catch((error: unknown) => {
      if (active) toast.error(error instanceof Error ? error.message : "Could not load desktop study history.")
    })
    return () => { active = false }
  }, [])
  const studySessions = useMemo(() => analyticsSessions(sessions), [sessions])

  const history = new Map(localSessions.map((session) => [session.id, session]))
  for (const session of studySessions) history.set(session.id, session)
  // A cancelled canonical session also supersedes its old local snapshot.
  for (const session of sessions) if (isDeleted(session)) history.delete(session.id)
  // Filter after merging so an archived session cannot reappear from the desktop snapshot.
  const visible = (id: string) => subject ? sameStudySubject(id, subject) : isCurrentSubject(data, id)
  const include = (ids: string[]) => ids.length ? ids.some(visible) : !subject
  const visibleHistory = [...history.values()].filter((session) => include(session.subjectIds))
  const reviewSessions = sessions.filter((session) => include(studySessionSubjects(session)))
  return <AnalyticsView sessions={visibleHistory} attempts={data.attempts} activeSubjects={activeSubjects.filter(visible)} completedSubjects={data.completedSubjects} subject={subject} projects={NO_PROJECTS} onNewSession={onNewSession} onLogExam={onLogExam} weeklyReview={<><AIOverview area="progress" fingerprint={`${visibleHistory.length}:${data.attempts.length}`} /><WeeklyReview data={data} sessions={reviewSessions} onPlan={onPlan} /></>} />
}
