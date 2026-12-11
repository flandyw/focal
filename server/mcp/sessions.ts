import { z } from "zod"

import { subjectIdFor, subjectNameFor } from "../../src/lib/class-timetable.js"
import { sessionBlocks } from "../../src/lib/day-plan.js"
import { localDate } from "../../src/lib/local-date.js"
import { isExamTimerSession, isSacTimerSession } from "../../src/lib/ongoing-timers.js"
import { isCurrentSubject } from "../../src/lib/subject-completion.js"
import {
  isPaused,
  isPlanned,
  isRunning,
  studySessionActiveMilliseconds,
  studySessionPlan,
  studySessionSubjects,
  studySessionSwitches,
  studySessionSubjectSpans,
  type SubjectSwitch,
  type CanonicalStudySession,
} from "../../src/lib/sync/sessionContract.js"
import { mergeSessions, readAll, sessionCommand } from "./store.js"
import type { Define } from "./tools"
import { day, instant, limit, required, round, text } from "./util.js"

const blocks = z
  .array(
    z.object({
      start: instant,
      end: instant,
      subject: z
        .string()
        .optional()
        .describe("Subject of this block, when the session switched subject; defaults to `subject`"),
    }),
  )
  .min(1)
  .max(100)
  .describe("Time blocks. They must end after they start, not overlap, and last at most 24 hours each.")
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)
/** One subject at a time: per-block subjects become the session's subject switches, and `subject_id` is the last one. */
function subjectsFor(subject: string | undefined, list: { start: string; end: string; subject?: string }[]) {
  const sorted = list.toSorted((a, b) => Date.parse(a.start) - Date.parse(b.start))
  const ids = sorted.map((block) => block.subject ?? subject).map((name) => (name?.trim() ? subjectIdFor(name) : null))
  if (ids.some((id) => !id) && ids.some(Boolean)) throw new Error("Give every block a subject, or none of them.")
  const subjectIds = [...new Set(ids.filter((id): id is string => !!id))]
  const subjectSwitches =
    subjectIds.length > 1
      ? sorted.reduce<SubjectSwitch[]>(
          (switches, block, index) =>
            switches.at(-1)?.subjectId === ids[index]
              ? switches
              : [...switches, { at: block.start, subjectId: ids[index]! }],
          [],
        )
      : undefined
  return {
    subject_id: ids.at(-1) ?? null,
    blocks: sorted.map(({ start, end }) => ({ start, end })),
    subjectIds,
    subjectSwitches,
  }
}

function stateOf(session: CanonicalStudySession) {
  return isRunning(session)
    ? "running"
    : isPaused(session)
      ? "paused"
      : session.completed
        ? "completed"
        : isPlanned(session)
          ? "planned"
          : "stopped"
}

function sessionView(session: CanonicalStudySession, now = Date.now()) {
  const plan = studySessionPlan(session)
  const reflection = isRecord(session.metadata.reflection) ? session.metadata.reflection : {}
  return {
    id: session.id,
    title: session.title,
    subject: subjectNameFor(session.subject_id ?? undefined) || null,
    subjects: studySessionSubjects(session).map(subjectNameFor),
    kind: session.kind,
    state: stateOf(session),
    minutesStudied: round(studySessionActiveMilliseconds(session, now) / 60_000),
    blocks: studySessionSubjectSpans(session, sessionBlocks(session, now)).map(
      ({ start, end, done, live, subjectId }) => ({
        start,
        end,
        done,
        live,
        subject: subjectNameFor(subjectId ?? undefined) || null,
      }),
    ),
    description: plan.description || undefined,
    topics: plan.topics.length ? plan.topics : undefined,
    notes: typeof reflection.notes === "string" ? reflection.notes : undefined,
  }
}

export function sessionTools(define: Define) {
  define(
    "get_study_session",
    "Read a canonical session in full, including timing segments, revision, reflection and exam/SAC workspace metadata.",
    { id: z.string() },
    "read",
    async ({ id }) =>
      required(
        (await readAll()).sessions.find((session) => session.id === id),
        "study session",
      ),
  )

  define(
    "start_assessment_timer",
    "Start the app's live exam or SAC timer. details is a JSON object: exam requires subject, provider, title, examYear, paper, readingMinutes, writingMinutes, marks; SAC requires subject, provider, title, unit, scheduledAt, durationMinutes, maxScore. Optional fields use the same shapes as an existing timer's metadata.examtrack. Pause/resume/complete with study_timer. Completing a timer does not log marks; use save_exam or save_sac for results.",
    {
      kind: z.enum(["exam", "sac"]),
      details: z.string().min(2).max(60_000),
    },
    "write",
    async ({ kind, details }) => {
      const raw = JSON.parse(details)
      if (!isRecord(raw)) throw new Error("details must be a JSON object.")
      const timer = { ...raw, startedAt: Date.now(), pausedSeconds: 0 }
      if (!(kind === "exam" ? isExamTimerSession(timer) : isSacTimerSession(timer)))
        throw new Error("Invalid timer details.")
      if ((await readAll()).sessions.some((session) => isRunning(session) || isPaused(session)))
        throw new Error("Complete the current timer first.")
      const id = crypto.randomUUID()
      const phase = kind === "exam" ? "reading" : "focus"
      await sessionCommand({
        session_id: id,
        expected_revision: 0,
        action: "start",
        kind,
        phase,
        title: String(raw.title),
        subject_id: String(raw.subject),
        metadata: {
          ...raw,
          createdVia: "examtrack",
          examtrack: raw,
          integrations: { examtrack: { type: "examtrack", id, kind, subject: raw.subject, phase } },
        },
      })
      return { id }
    },
  )

  define(
    "update_session_metadata",
    "Edit session details such as timer conditions, question workspace or reflection. Supply the full metadata object as JSON plus the revision from get_study_session; stale revisions are rejected. Assessment details in metadata.examtrack must remain valid. Use edit_study_session for title, blocks and subject.",
    {
      id: z.string(),
      revision: z.number().int().positive(),
      json: z.string().min(2).max(60_000),
      phase: z.enum(["focus", "reading", "writing"]).optional(),
    },
    "write",
    async ({ id, revision, json, phase }) => {
      const session = required(
        (await readAll()).sessions.find((item) => item.id === id),
        "study session",
      )
      if (session.revision !== revision) throw new Error("Session changed. Read it again before editing.")
      const metadata = JSON.parse(json)
      if (!isRecord(metadata)) throw new Error("metadata must be an object.")
      if (session.kind !== "focus") {
        const details = isRecord(metadata.examtrack) ? metadata.examtrack : {}
        const timer = { ...details, startedAt: Date.now(), pausedSeconds: 0 }
        if (!(session.kind === "exam" ? isExamTimerSession(timer) : isSacTimerSession(timer)))
          throw new Error("Invalid assessment timer metadata.")
      }
      if (phase && (session.kind === "exam" ? phase === "focus" : phase !== "focus"))
        throw new Error("Phase does not match the session kind.")
      await sessionCommand({
        session_id: id,
        expected_revision: revision,
        action: phase ? "phase_change" : "save_progress",
        metadata,
        phase,
      })
    },
  )

  define(
    "merge_study_sessions",
    "Merge 2–100 stopped focus sessions with the same subject and completed/planned status. Keeps the first id and all source metadata, combines overlapping blocks, and deletes the other source sessions in one database transaction. Stale revisions reject the whole merge.",
    {
      ids: z.array(z.string()).min(2).max(100),
    },
    "delete",
    async ({ ids }) => {
      if (new Set(ids).size !== ids.length) throw new Error("Choose different sessions.")
      const { sessions } = await readAll()
      const chosen = ids.map((id) =>
        required(
          sessions.find((session) => session.id === id),
          "study session",
        ),
      )
      const first = chosen[0]
      if (
        chosen.some(
          (session) =>
            session.kind !== "focus" ||
            isRunning(session) ||
            isPaused(session) ||
            session.subject_id !== first.subject_id ||
            session.completed !== first.completed,
        )
      )
        throw new Error("Choose stopped focus sessions with the same subject and completion status.")
      const blocks: { start: string; end: string }[] = []
      for (const block of chosen
        .flatMap((session) => sessionBlocks(session))
        .toSorted((a, b) => Date.parse(a.start) - Date.parse(b.start))) {
        const last = blocks.at(-1)
        if (last && Date.parse(block.start) <= Date.parse(last.end)) {
          if (Date.parse(block.end) > Date.parse(last.end)) last.end = block.end
        } else blocks.push({ start: block.start, end: block.end })
      }
      const subjectSwitches = chosen
        .flatMap((session) => {
          const switches = studySessionSwitches(session)
          const start = sessionBlocks(session)[0]?.start
          return switches.length
            ? switches
            : start && session.subject_id
              ? [{ at: start, subjectId: session.subject_id }]
              : []
        })
        .toSorted((a, b) => Date.parse(a.at) - Date.parse(b.at))
        .reduce<SubjectSwitch[]>(
          (list, item) => (list.at(-1)?.subjectId === item.subjectId ? list : [...list, item]),
          [],
        )
      const metadata = {
        ...first.metadata,
        subjectSwitches,
        merge_sources: chosen.map(({ id, title, metadata }) => ({ id, title, metadata })),
        ...(first.completed ? {} : { schedule: { blocks } }),
      }
      return mergeSessions(
        { session_id: first.id, expected_revision: first.revision, action: "save_progress", blocks, metadata },
        chosen.map(({ id, revision }) => ({ id, revision })),
      )
    },
  )

  define(
    "list_study_sessions",
    "List study sessions: planned (scheduled), running or paused timers, and completed/logged study. Filter by the dates of their blocks.",
    {
      from: day.optional(),
      to: day.optional(),
      state: z.enum(["planned", "running", "paused", "completed", "all"]).default("all"),
      limit,
    },
    "read",
    async ({ from, to, state, limit }) => {
      const { data, sessions } = await readAll()
      const now = Date.now()
      return sessions
        .filter(
          (s) => (!isPlanned(s) || isCurrentSubject(data, s.subject_id)) && (state === "all" || stateOf(s) === state),
        )
        .map((s) => ({ view: sessionView(s, now) }))
        .filter(
          ({ view }) =>
            view.blocks.length === 0 ||
            view.blocks.some(
              (b) => (!from || localDate(new Date(b.start)) >= from) && (!to || localDate(new Date(b.start)) <= to),
            ),
        )
        .toSorted((a, b) => (b.view.blocks[0]?.start ?? "").localeCompare(a.view.blocks[0]?.start ?? ""))
        .slice(0, limit)
        .map(({ view }) => view)
    },
  )

  define(
    "plan_study_session",
    "Schedule future study on the calendar (a planned session that can later be started on the timer).",
    {
      title: z.string().min(1).max(512),
      subject: z.string().optional(),
      blocks,
      description: z.string().optional(),
      topics: z.array(z.string()).max(30).optional(),
    },
    "write",
    async ({ title, subject, blocks: given, description, topics }) => {
      const id = crypto.randomUUID()
      const { subject_id, blocks, subjectIds, subjectSwitches } = subjectsFor(subject, given)
      await sessionCommand({
        session_id: id,
        expected_revision: 0,
        action: "create",
        kind: "focus",
        phase: "focus",
        title: title.trim(),
        subject_id,
        blocks,
        metadata: {
          subjectIds,
          subjectSwitches,
          createdVia: "assistant",
          description: text(description),
          topics,
          schedule: { blocks },
        },
      })
      return { id }
    },
  )

  define(
    "log_study",
    "Record study that already happened (every block must have finished).",
    { title: z.string().min(1).max(512), subject: z.string().min(1), blocks, notes: z.string().optional() },
    "write",
    async ({ title, subject, blocks: given, notes }) => {
      const id = crypto.randomUUID()
      const { subject_id, blocks, subjectIds, subjectSwitches } = subjectsFor(subject, given)
      await sessionCommand({
        session_id: id,
        expected_revision: 0,
        action: "log",
        kind: "focus",
        phase: "focus",
        title: title.trim(),
        subject_id,
        blocks,
        metadata: {
          subjectIds,
          subjectSwitches,
          reflection: { notes: text(notes) },
          createdVia: "assistant",
          schedule: { blocks },
        },
      })
      return { id }
    },
  )

  define(
    "edit_study_session",
    "Change a session that is not running or paused: title, subject, notes, blocks (replace all of them; give each block a subject where the session switched subject), or mark it done/not done. Done blocks must have finished.",
    {
      id: z.string(),
      title: z.string().min(1).max(512).optional(),
      subject: z.string().optional(),
      blocks: blocks.optional(),
      completed: z.boolean().optional(),
      description: z.string().optional(),
      topics: z.array(z.string()).max(30).optional(),
      notes: z.string().optional(),
    },
    "write",
    async ({ id, title, subject, blocks: given, completed, description, topics, notes }) => {
      const session = required(
        (await readAll()).sessions.find((s) => s.id === id),
        "study session",
      )
      const metadata: Record<string, unknown> = { ...session.metadata }
      if (description !== undefined) metadata.description = text(description)
      if (topics !== undefined) metadata.topics = topics
      if (notes !== undefined)
        metadata.reflection = { ...(isRecord(metadata.reflection) ? metadata.reflection : {}), notes: text(notes) }
      // Blocks without subjects keep the session's subjects as they were; otherwise the subjects are rebuilt.
      const subjects =
        given && (subject !== undefined || given.some((block) => block.subject))
          ? subjectsFor(subject ?? session.subject_id ?? undefined, given)
          : subject !== undefined
            ? { subject_id: subject ? subjectIdFor(subject) : null, subjectSwitches: undefined }
            : undefined
      const blocks = given?.map(({ start, end }) => ({ start, end }))
      if (blocks && isRecord(metadata.schedule)) metadata.schedule = { ...metadata.schedule, blocks }
      if (subjects)
        Object.assign(metadata, {
          subjectIds: subjects.subject_id
            ? [...new Set(subjects.subjectSwitches?.map((item) => item.subjectId) ?? [subjects.subject_id])]
            : [],
          subjectSwitches: subjects.subjectSwitches,
        })
      await sessionCommand({
        session_id: id,
        expected_revision: session.revision,
        action: "save_progress",
        title: title?.trim(),
        subject_id: subjects?.subject_id,
        metadata,
        blocks,
        completed,
      })
    },
  )

  define(
    "delete_study_session",
    "Delete a study session (planned, logged, or finished).",
    { id: z.string() },
    "delete",
    async ({ id }) => {
      const session = required(
        (await readAll()).sessions.find((s) => s.id === id),
        "study session",
      )
      await sessionCommand({ session_id: id, expected_revision: session.revision, action: "cancel" })
    },
  )

  define(
    "study_timer",
    "Drive the live study timer shared with the app. start: begin a new focus session (give title and subject) or start a planned one (give id). pause/resume/complete act on the running or paused session, or on `id`. Only one session can run at a time.",
    {
      action: z.enum(["start", "pause", "resume", "complete"]),
      id: z.string().optional(),
      title: z.string().min(1).max(512).optional(),
      subject: z.string().optional(),
      workMinutes: z.number().int().min(1).max(240).default(25).describe("Planned length of a new focus block"),
    },
    "write",
    async ({ action, id, title, subject, workMinutes }) => {
      const { sessions } = await readAll()
      const running = sessions.filter(isRunning)
      if ((action === "start" || action === "resume") && running.some((s) => s.id !== id)) {
        throw new Error(`"${running[0].title}" is still running. Pause or complete it first.`)
      }
      if (action === "start" && !id) {
        if (!title || !subject) throw new Error("Give a title and subject to start a new focus session.")
        const sessionId = crypto.randomUUID()
        const details = { subject: subject.trim(), provider: "Focal", title: title.trim(), workMinutes }
        await sessionCommand({
          session_id: sessionId,
          expected_revision: 0,
          action: "start",
          kind: "focus",
          phase: "focus",
          title: details.title,
          subject_id: details.subject,
          metadata: {
            ...details,
            createdVia: "examtrack",
            description: "Logged by the Focal focus timer.",
            topics: ["Study block"],
            integrations: {
              examtrack: { type: "examtrack", id: sessionId, kind: "focus", subject: details.subject, phase: "focus" },
            },
            examtrack: details,
          },
        })
        return { id: sessionId, state: "running" }
      }
      const wanted =
        action === "resume" ? sessions.filter(isPaused) : sessions.filter((s) => isRunning(s) || isPaused(s))
      const session = id
        ? required(
            sessions.find((s) => s.id === id),
            "study session",
          )
        : wanted.length === 1
          ? wanted[0]
          : undefined
      if (!session)
        throw new Error(wanted.length ? "Several sessions match; pass the session id." : `No session to ${action}.`)
      await sessionCommand({
        session_id: session.id,
        expected_revision: session.revision,
        action,
        kind: session.kind,
        phase: session.phase ?? "focus",
        title: session.title,
        subject_id: session.subject_id ?? undefined,
        metadata: session.metadata,
      })
      return { id: session.id, state: action === "pause" ? "paused" : action === "complete" ? "completed" : "running" }
    },
  )
}
