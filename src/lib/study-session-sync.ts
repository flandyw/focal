import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react"
import type { AppData } from "./exam-data"
import { toast } from "sonner"
import { groupBy } from "./stoplight"
import { workspaceKey, workspaceUser } from "./workspace"
import { saveAppData } from "./storage"
import { FEED_PAGE_SIZE, readSyncPage, supabase, withSupabaseSession } from "./supabase"
import type { ExamTimerSession, FocusTimerSession, SacTimerSession } from "./ongoing-timers"
import { announce, backoffMs, classifyFailure, coalesced, onAnnounce, openIndexedDb, requestResult, transactionDone, withFlushLock } from "./outbox"
import type { PastStudyLog } from "./pastStudy"
import { adoptRemoteFocusSession, loadFocusSession, saveFocusSession } from "./study-timer"
import { sessionBlocks } from "./day-plan"
import {
  canContinue,
  estimateServerNow,
  isDeleted,
  isPaused,
  isPlanned,
  isRunning,
  observeServerClock,
  parseCanonicalStudySession,
  parseStudySessionMutationResult,
  studySessionActiveMilliseconds,
  studySessionSwitches,
  type SubjectSwitch,
  type CanonicalStudySession,
  type StudySessionAction,
  type StudySessionCommand,
  type StudySessionEdit,
} from "./sync/sessionContract"

const OUTBOX_DB = "examtrack-sync"
const META_STORE = "sync-meta"
const TIMING_STORE = "session-timing"
const SESSION_OUTBOX = "session-outbox"
const DEVICE_KEY = "examtrack:study-session-device:v1"
const CURSOR_KEY = "examtrack:study-session-cursor:v1"

function guestPastStudy(): CanonicalStudySession[] {
  const value: unknown = JSON.parse(localStorage.getItem("examtrack:past-study:guest") ?? "[]")
  if (!Array.isArray(value)) throw new Error("Saved study data is unreadable; export it before resetting browser storage.")
  return value.map((item) => {
    const session = parseCanonicalStudySession(item)
    if (!session) throw new Error("Saved study data is unreadable; export it before resetting browser storage.")
    return session
  })
}

const GUEST_KEY = "examtrack:past-study:guest"
const CONTINUED_KEY = "examtrack:continued-session:v1"
type Block = { start: string; end: string }

function savedContinue(): { id: string; revision: number; blocks: Block[] } | null {
  try { return JSON.parse(localStorage.getItem(workspaceKey(CONTINUED_KEY)) ?? "null") } catch { return null }
}
/** The blocks a session held before Continue was pressed on this device, so discarding can put them back.
 *  shortcut: known only on the device that continued it; elsewhere Discard still deletes the whole session. Store it on the row if that matters. */
export function continuedBlocks(id: string): Block[] | undefined {
  const saved = savedContinue()
  return saved?.id === id && Array.isArray(saved.blocks) && saved.blocks.length ? saved.blocks : undefined
}

function saveGuest(sessions: CanonicalStudySession[]) {
  localStorage.setItem(GUEST_KEY, JSON.stringify(sessions))
}

const blocksOf = (session: CanonicalStudySession): Block[] =>
  session.segments.flatMap((segment) => segment.ended_at ? [{ start: segment.started_at, end: segment.ended_at }] : [])

/** Mirrors the server's block and completed bookkeeping for sessions that only exist in this browser. */
function guestApply(session: CanonicalStudySession, patch: StudySessionEdit): CanonicalStudySession {
  // Like the server: a live timer can be renamed or change subject, but its times are the timer's.
  const live = isRunning(session) || isPaused(session)
  if (isDeleted(session) || (live && (patch.blocks || patch.completed !== undefined))) throw new Error("Stop the timer before editing this session.")
  if (patch.title !== undefined && (!patch.title.trim() || patch.title.length > 512)) throw new Error("Enter a title of 1–512 characters.")
  if (patch.metadata && new TextEncoder().encode(JSON.stringify(patch.metadata)).length > 60_000) throw new Error("Plan details are too long. Shorten the notes or topics.")
  if (live) return { ...session, title: patch.title ?? session.title,
    subject_id: patch.subject_id === undefined ? session.subject_id : patch.subject_id,
    metadata: patch.metadata ?? session.metadata, revision: session.revision + 1, updated_at: new Date().toISOString() }
  const blocks = (patch.blocks ?? blocksOf(session)).toSorted((a, b) => Date.parse(a.start) - Date.parse(b.start))
  const completed = patch.completed ?? session.completed
  if (blocks.length > 100) throw new Error("Enter up to 100 study blocks.")
  if (blocks.some((block, index) => Date.parse(block.end) - Date.parse(block.start) > 86_400_000 || !(Date.parse(block.end) > Date.parse(block.start)) || (index > 0 && Date.parse(block.start) < Date.parse(blocks[index - 1].end)))) {
    throw new Error("Study blocks must end after they start and must not overlap.")
  }
  if (completed && (!blocks.length || blocks.some((block) => Date.parse(block.end) > Date.now()))) {
    throw new Error("Study that has not finished yet cannot be marked done.")
  }
  return {
    ...session, title: patch.title ?? session.title,
    subject_id: patch.subject_id === undefined ? session.subject_id : patch.subject_id,
    metadata: patch.metadata ?? session.metadata,
    completed, revision: session.revision + 1, updated_at: new Date().toISOString(),
    started_at: completed ? blocks[0].start : null, completed_at: completed ? blocks.at(-1)!.end : null,
    accumulated_active_ms: completed ? blocks.reduce((sum, block) => sum + Date.parse(block.end) - Date.parse(block.start), 0) : 0,
    segments: patch.blocks ? blocks.map((block) => ({ id: crypto.randomUUID(), session_id: session.id, started_at: block.start, ended_at: block.end, phase: "focus" as const, source_device_id: deviceId() })) : session.segments,
  }
}

/** Local projection of lifecycle commands. Planned segments are replaced at Start. */
function controlProjection(session: CanonicalStudySession, action: StudySessionAction, at: number): CanonicalStudySession {
  if (isDeleted(session)) throw new Error("This session was deleted.")
  if (action === "start" && !isPlanned(session)) throw new Error("This session has already started.")
  if (action === "resume" && !isPaused(session) && !canContinue(session)) throw new Error("This session is not paused.")
  if (action === "pause" && !isRunning(session)) throw new Error("This session is not running.")
  if (action === "complete" && !isRunning(session) && !isPaused(session)) throw new Error("Start the session before finishing it.")
  const stamp = new Date(at).toISOString()
  let segments = action === "start" ? [] : [...session.segments]
  if (action === "start" || action === "resume") {
    segments.push({ id: `local:${session.id}:${stamp}`, session_id: session.id, started_at: stamp,
      ended_at: null, phase: session.phase ?? "focus", source_device_id: deviceId() })
  } else segments = segments.map((segment) => segment.ended_at === null
    ? { ...segment, ended_at: new Date(Math.max(at, Date.parse(segment.started_at) + 1)).toISOString() } : segment)
  const accumulated = segments.reduce((sum, segment) => sum + (segment.ended_at ? Math.max(0, Date.parse(segment.ended_at) - Date.parse(segment.started_at)) : 0), 0)
  const metadata = { ...session.metadata }
  if (action === "start" && !metadata.schedule) metadata.schedule = { blocks: blocksOf(session) }
  if (action === "resume" && canContinue(session)) metadata.continued = true
  return { ...session, metadata, segments, revision: session.revision + 1, updated_at: stamp,
    started_at: action === "start" ? stamp : session.started_at,
    segment_started_at: action === "start" || action === "resume" ? stamp : null,
    paused_at: action === "pause" ? stamp : null,
    // Resuming finished study continues it: the session is open again, its earlier time kept.
    completed: action === "complete" || (session.completed && action !== "resume"),
    completed_at: action === "complete" ? stamp : action === "resume" ? null : session.completed_at,
    cancelled_at: action === "cancel" ? stamp : null,
    accumulated_active_ms: accumulated, timing_at: stamp }
}

function guestSession(id: string, fields: { title: string; subjectId?: string; blocks: Block[]; completed: boolean; metadata: Record<string, unknown> }): CanonicalStudySession {
  const now = new Date().toISOString()
  return guestApply({
    id, kind: "focus", completed: false, phase: "focus", revision: 0, title: fields.title, subject_id: fields.subjectId ?? null,
    originating_app: "examtrack", created_at: now, updated_at: now, started_at: null, paused_at: null, completed_at: null, cancelled_at: null,
    accumulated_active_ms: 0, segment_started_at: null, metadata: fields.metadata, segments: [],
  }, { blocks: fields.blocks, completed: fields.completed })
}

type TimerKind = "exam" | "sac" | "focus"
type TimerSession = ExamTimerSession | SacTimerSession | FocusTimerSession

let clockAnchor: ReturnType<typeof observeServerClock> = null

export function canonicalNow(): Date {
  const time = clockAnchor && typeof performance !== "undefined"
    ? estimateServerNow(clockAnchor, performance.now())
    : Date.now()
  return new Date(time)
}

export function saveTimerSessionChange(
  previous: ExamTimerSession | undefined,
  next: ExamTimerSession | undefined,
  kind: "exam",
  terminalAction?: "cancel" | "complete",
): Promise<ExamTimerSession | undefined>
export function saveTimerSessionChange(
  previous: SacTimerSession | undefined,
  next: SacTimerSession | undefined,
  kind: "sac",
  terminalAction?: "cancel" | "complete",
): Promise<SacTimerSession | undefined>
export function saveTimerSessionChange(
  previous: FocusTimerSession | undefined,
  next: FocusTimerSession | undefined,
  kind: "focus",
  terminalAction?: "cancel" | "complete",
): Promise<FocusTimerSession | undefined>
/**
 * One lifecycle action. The command is committed to the durable outbox first and the local timer
 * moves at once; delivery, retries and conflicts with other devices are the outbox's problem
 * (see `drainSessionQueue`). Signed out means local-only: the timer is the whole truth.
 *
 * The returned timer is the one the user asked for, with the revision the caller already had.
 * The server's row is adopted by the hook once every command queued for the session has been
 * answered, so a pending local move is never overwritten by an older server state.
 */
export async function saveTimerSessionChange(
  previous: TimerSession | undefined,
  next: TimerSession | undefined,
  kind: TimerKind,
  terminalAction?: "cancel" | "complete",
): Promise<TimerSession | undefined> {
  const session = next ?? previous
  if (!session) return undefined
  const id = session.id ?? crypto.randomUUID()
  const current = next ? { ...next, id } : session
  const accountId = await queueAccountId()
  if (!supabase || accountId === "guest") return next ? current : undefined
  const action = terminalAction ?? actionFor(previous, next, kind)
  await queueCommand(accountId, await buildCommand(previous, current, kind, action, id, accountId))
  return next ? current : undefined
}

/**
 * Rebuilds the local timer from the canonical row. The server owns the boundary times,
 * the revision and the running state; the metadata carries the fields only this client
 * knows about, so the two are merged rather than one overwriting the other.
 */
function projectTimerSession<T extends TimerSession>(canonical: CanonicalStudySession, current: T, kind: TimerKind): T {
  const stored = isRecord(canonical.metadata.examtrack) ? canonical.metadata.examtrack : {}
  const now = estimateNow()
  const subject = canonical.subject_id ?? (typeof stored.subject === "string" ? stored.subject : current.subject)
  const phase = kind === "exam" && canonical.phase ? { phase: canonical.phase === "writing" ? "writing" : "reading" } : {}
  return {
    ...current,
    ...(stored as object),
    ...phase,
    id: canonical.id,
    revision: canonical.revision,
    subject,
    title: canonical.title,
    startedAt: now - studySessionActiveMilliseconds(canonical, now),
    pausedAt: isPaused(canonical) ? now : undefined,
  } as T
}

/** The command did not apply, but the session is already where it would have put it. */
function alreadyDone(session: CanonicalStudySession, command: StudySessionCommand): boolean {
  switch (command.action) {
    case "start": case "resume": return isRunning(session)
    case "pause": return isPaused(session)
    case "complete": return session.completed
    case "cancel": return isDeleted(session)
    case "phase_change": return session.phase === command.phase
    // The row exists: a replay after its receipt was pruned, not a conflict.
    case "create": case "log": return true
    // An edit that did not apply is a conflict, never a success.
    case "save_progress": return false
  }
}

/** Pause, resume, complete or delete a session another device (or an earlier visit) started. */
export async function controlSession(
  session: CanonicalStudySession,
  action: Extract<StudySessionAction, "start" | "pause" | "resume" | "complete" | "cancel">,
  expectedAccountId?: string,
): Promise<void> {
  const accountId = await queueAccountId()
  if (!supabase || accountId === "guest") throw new Error("Sign in to control a shared study session.")
  if (expectedAccountId && accountId !== expectedAccountId) throw new Error("Your account changed. Reopen this session before continuing.")
  // Old log entries need a clock anchor only if the user acts on one.
  if (session.completed || isPlanned(session)) await rememberCanonicalTiming(accountId, [session])
  await queueCommand(accountId, {
    mutation_id: crypto.randomUUID(), session_id: session.id, expected_revision: session.revision,
    action, device_id: deviceId(), app: "examtrack", kind: session.kind, phase: session.phase ?? "focus",
    title: session.title, subject_id: session.subject_id ?? undefined, metadata: session.metadata,
    ...await captureCommandTiming(accountId, session.id, action),
  })
}

async function buildCommand(
  previous: TimerSession | undefined,
  current: TimerSession,
  kind: TimerKind,
  action: StudySessionAction,
  id: string,
  accountId: string,
): Promise<StudySessionCommand> {
  return {
    mutation_id: crypto.randomUUID(),
    session_id: id,
    // The same timer ID through start → pause → resume → complete. This is only the floor: the
    // outbox raises it to the newest revision it knows and counts the commands queued ahead.
    expected_revision: current.revision ?? previous?.revision ?? 0,
    action,
    device_id: deviceId(),
    app: "examtrack",
    kind,
    phase: phaseFor(current, kind),
    title: current.title,
    subject_id: current.subject || undefined,
    metadata: timerMetadata(current, kind, id),
    ...await captureCommandTiming(accountId, id, action),
  }
}

/* ------------------------------------------------------------------ */
/* the durable outbox                                                  */
/* ------------------------------------------------------------------ */

/**
 * Every session write is a command in IndexedDB before anything else happens to it, and leaves
 * only when the server has answered it. That makes four promises:
 *
 *  - Nothing is lost. A closed tab, a crash or a dead network leaves the command on disk; the
 *    next run sends it. Only a definite answer from the server removes it.
 *  - Nothing applies twice. The `mutation_id` is minted once and a command that may have
 *    reached the server is frozen (`sent`), so every retry is byte-identical and the server
 *    replays its stored answer instead of acting again.
 *  - Order holds per session. A session's commands go one at a time, oldest first, each
 *    expecting the revision the one before it produced. Different sessions never wait on each other.
 *  - Other devices win fairly. If the server's row moved on first, a lifecycle command (a
 *    transition) is retried against the new row under a fresh mutation and the server decides
 *    whether it still makes sense; an edit of values (blocks, completed) is never silently laid
 *    over another device's change, it is reported.
 */
interface Queued {
  seq?: number
  accountId: string
  sessionId: string
  command: StudySessionCommand
  /** An attempt may have reached the server, so the command must not change until it answers. */
  sent: boolean
  attempts: number
  /** Epoch ms; the command is not tried before this. */
  retryAt: number
  rebases: number
  queuedAt: number
}

const MAX_REBASES = 5
const LIFECYCLE_ACTIONS = new Set<StudySessionAction>(["start", "pause", "resume", "phase_change", "complete", "cancel"])

/** The signed-in account the mounted hook serves. Offline, auth.getSession() cannot be trusted to answer. */
let signedInAccount: string | null = null
let heldForAuth = false
/** Newest revision seen per session, from answers and from the feed. */
const knownRevisions = new Map<string, number>()
const revisionKey = (accountId: string, sessionId: string) => `${accountId}\u0000${sessionId}`

function noteRevisions(accountId: string, sessions: readonly CanonicalStudySession[]) {
  for (const session of sessions) {
    const key = revisionKey(accountId, session.id)
    if ((knownRevisions.get(key) ?? 0) < session.revision) knownRevisions.set(key, session.revision)
  }
}

async function queueAccountId(): Promise<string> {
  return signedInAccount ?? commandAccountId()
}

/** Queues a copy of this browser's guest study for an account just created here. It is sent when that account
 *  is first signed in on this device, even if its email is confirmed much later. */
export async function copyGuestSessions(accountId: string): Promise<void> {
  const device = deviceId()
  await enqueueCommands(accountId, guestPastStudy().flatMap((session) => {
    const blocks = sessionBlocks(session).flatMap(({ start, end }) => Date.parse(end) > Date.parse(start) ? [{ start, end }] : [])
    if (!blocks.length) return []
    // `create`, not `log`: guests can study without a subject, which `log` refuses. An open timer arrives as finished study.
    return [{ mutation_id: session.id, session_id: session.id, expected_revision: 0, action: "create" as const,
      app: "examtrack" as const, kind: "focus" as const, phase: "focus" as const, device_id: device,
      title: session.title, subject_id: session.subject_id, metadata: session.metadata, blocks, completed: !isPlanned(session) }]
  }))
}

/** What the mounted hook does with the outbox's news. */
interface QueueSink {
  accountId: string
  /** Rows the server returned for answered commands (applied or refused). */
  delivered(rows: CanonicalStudySession[]): Promise<void>
  rejected(message: string): void
}
let queueSink: QueueSink | null = null

async function queueStore(mode: IDBTransactionMode) {
  const transaction = (await openOutboxDatabase()).transaction(SESSION_OUTBOX, mode)
  return { transaction, store: transaction.objectStore(SESSION_OUTBOX) }
}

async function readQueue(accountId: string): Promise<Queued[]> {
  const { transaction, store } = await queueStore("readonly")
  const all = await requestResult(store.getAll() as IDBRequest<Queued[]>)
  await transactionDone(transaction)
  return all.filter((entry) => entry.accountId === accountId)
}

async function writeEntry(entry: Queued): Promise<void> {
  const { transaction, store } = await queueStore("readwrite")
  store.put(entry)
  await transactionDone(transaction)
}

/**
 * Freeze the entry before it is sent. Read-modify-write in one transaction: an edit that was
 * folded into this still-unsent entry a moment ago is in the copy returned here, not overwritten
 * by the older copy the drain scanned. Undefined when the entry is already gone.
 */
async function claimEntry(seq: number): Promise<Queued | undefined> {
  const { transaction, store } = await queueStore("readwrite")
  const fresh = await requestResult(store.get(seq) as IDBRequest<Queued | undefined>)
  if (fresh && !fresh.sent) store.put({ ...fresh, sent: true })
  await transactionDone(transaction)
  return fresh
}

async function deleteEntry(seq: number): Promise<void> {
  const { transaction, store } = await queueStore("readwrite")
  store.delete(seq)
  await transactionDone(transaction)
}

/** Write-ahead: resolves once the command is on disk, not once the server has seen it. */
async function enqueueCommands(accountId: string, commands: StudySessionCommand[]): Promise<void> {
  const { transaction, store } = await queueStore("readwrite")
  const queued = (await requestResult(store.getAll() as IDBRequest<Queued[]>)).filter((entry) => entry.accountId === accountId)
  const mutations = new Set(queued.map((entry) => entry.command.mutation_id))
  const bySession = groupBy(queued, (entry) => entry.sessionId)
  for (const command of commands) {
    // The same command twice (a retried log or create) is one command.
    if (mutations.has(command.mutation_id)) continue
    mutations.add(command.mutation_id)
    const ahead = bySession.get(command.session_id) ?? []
    const last = ahead.at(-1)
    if (last && !last.sent && last.command.action === "save_progress" && command.action === "save_progress") {
      // Two unsent edits of one session are one edit; the later fields win. Identity and position are the earlier command's.
      const updated = { ...last, command: { ...last.command, ...command, mutation_id: last.command.mutation_id, expected_revision: last.command.expected_revision } }
      ahead[ahead.length - 1] = updated
      store.put(updated)
    } else {
      // A command applied by the server raises the revision by exactly one, so a chain of n queued
      // commands expects the newest known revision plus n.
      const base = Math.max(knownRevisions.get(revisionKey(accountId, command.session_id)) ?? 0, command.expected_revision)
      const entry = { accountId, sessionId: command.session_id, command: { ...command, expected_revision: base + ahead.length },
        sent: false, attempts: 0, retryAt: 0, rebases: 0, queuedAt: Date.now() } satisfies Queued
      ahead.push(entry)
      bySession.set(command.session_id, ahead)
      store.put(entry)
    }
  }
  await transactionDone(transaction)
}

/** The boundary happened now, whether or not the server has heard of it; the next command measures from here. */
async function queueCommand(accountId: string, command: StudySessionCommand): Promise<void> {
  await enqueueCommands(accountId, [command])
  await commitCommandTiming(accountId, command.session_id, command.action)
  await notifyQueued(accountId)
}

async function notifyQueued(accountId: string) {
  announce("sessions")
  if (queueSink?.accountId === accountId) await queueSink.delivered([])
  void requestFlush()
}

const flushSessionQueue = coalesced(async () => {
  const accountId = signedInAccount
  if (!accountId || !supabase) return
  const wake = await withFlushLock(`focal-session-outbox:${accountId}`, () => drainSessionQueue(accountId))
  if (signedInAccount === accountId) scheduleWake(wake)
})

let wakeTimer: ReturnType<typeof setTimeout> | undefined
function scheduleWake(at: number | null) {
  clearTimeout(wakeTimer)
  if (at !== null) wakeTimer = setTimeout(requestFlush, Math.max(250, Math.min(60_000, at - Date.now())))
}

/** Start delivery. Safe to call from anywhere, any number of times. */
function requestFlush(): Promise<void> {
  return flushSessionQueue().catch((error: unknown) => console.error("Could not flush the study-session outbox:", error))
}

/**
 * Sends every due command, oldest first. Returns when nothing more can go now, with the time
 * the earliest held command becomes due (null when nothing is waiting).
 */
async function drainSessionQueue(accountId: string): Promise<number | null> {
  heldForAuth = false
  let wake: number | null = null
  const soonest = (at: number) => { wake = wake === null ? at : Math.min(wake, at) }
  for (;;) {
    if (signedInAccount !== accountId) return wake
    const now = Date.now()
    const waiting = new Set<string>()
    const sent = new Set<string>()
    wake = null
    for (const candidate of await readQueue(accountId)) {
      if (signedInAccount !== accountId) return wake
      // Keep global order. Re-read before advancing the same session, since
      // its preceding command might have been held or rebased.
      if (sent.has(candidate.sessionId)) break
      if (waiting.has(candidate.sessionId)) continue
      if (candidate.retryAt > now) { waiting.add(candidate.sessionId); soonest(candidate.retryAt); continue }
      if (!await deliver(accountId, candidate, soonest)) return wake
      sent.add(candidate.sessionId)
    }
    if (!sent.size) return wake
  }
}

/** Sends one command and files the answer. False means stop draining: the network or the account is down. */
async function deliver(accountId: string, scanned: Queued, soonest: (at: number) => void): Promise<boolean> {
  const entry = await claimEntry(scanned.seq!)
  if (!entry) return true
  const { command } = entry
  let data: unknown = null
  let error: { message: string; code?: string } | null = null
  let status = 0
  try {
    ({ data, error, status } = await withSupabaseSession(accountId, () => supabase!.rpc("study_session_mutate", { p_command: { ...command, expected_user_id: accountId } })))
  } catch (thrown) {
    error = { message: String(thrown), code: isRecord(thrown) && typeof thrown.code === "string" ? thrown.code : undefined }
  }
  const result = error ? null : parseStudySessionMutationResult(data)
  if (error || !result) {
    const failure = error ? classifyFailure(status, error) : "retry"
    if (failure === "hold") {
      heldForAuth = true
      soonest(Date.now() + 15_000)
      return false
    }
    if (failure === "retry") {
      const attempts = entry.attempts + 1
      const retryAt = Date.now() + backoffMs(attempts)
      await writeEntry({ ...entry, sent: true, attempts, retryAt })
      soonest(retryAt)
      return status !== 0
    }
    // A sleeping device stops the monotonic clock and a drifting one skews the server-clock estimate, so
    // the server can refuse a valid pause or finish over its timing alone. Dropping it would leave the
    // session running there forever: resend with less timing, the monotonic delta first, then receipt time.
    // The refused attempt rolled back without a receipt, so the retry is a new mutation.
    if (error?.message.startsWith("timing_invalid") && (command.occurred_at != null || command.elapsed_since_previous_ms !== undefined)) {
      const { occurred_at: occurredAt, elapsed_since_previous_ms: elapsed, ...untimed } = command
      await writeEntry({ ...entry, sent: false, retryAt: 0, command: { ...untimed, mutation_id: crypto.randomUUID(),
        ...(occurredAt != null && elapsed !== undefined ? { elapsed_since_previous_ms: elapsed } : {}) } })
      return true
    }
    // The server read the command and refused it for good (invalid blocks, bad timing...). Retrying cannot change that.
    console.error("The server refused a study-session command:", command, error)
    await deleteEntry(entry.seq!)
    if (queueSink?.accountId === accountId) {
      queueSink.rejected(`A change to "${command.title || "a study session"}" was refused: ${error!.message}`)
      await queueSink.delivered([])
    }
    announce("sessions")
    return true
  }
  clockAnchor = observeServerClock(result.server_now, performance.now())
  const session = result.session
  if (session) noteRevisions(accountId, [session])
  if (result.applied || (session && alreadyDone(session, command))) {
    await deleteEntry(entry.seq!)
  } else if (session && result.reason === "stale_revision" && LIFECYCLE_ACTIONS.has(command.action) && entry.rebases < MAX_REBASES &&
      command.occurred_at == null && command.elapsed_since_previous_ms === undefined) {
    // Another device moved the session on first. The user's move is a transition, not a value, so try
    // it on the row the server holds; the server judges whether it still makes sense. It is a new
    // request, so a new mutation. Timed boundaries belong to their original timeline and
    // must never be replayed at receipt time after another device has advanced it.
    await writeEntry({ ...entry, sent: false, retryAt: 0, rebases: entry.rebases + 1,
      command: { ...command, mutation_id: crypto.randomUUID(), expected_revision: session.revision,
        occurred_at: undefined, elapsed_since_previous_ms: undefined } })
  } else {
    await deleteEntry(entry.seq!)
    if (queueSink?.accountId === accountId) queueSink.rejected(refusalMessage(result.reason, command, session))
  }
  if (queueSink?.accountId === accountId) await queueSink.delivered(session ? [session] : [])
  announce("sessions")
  return true
}

function refusalMessage(reason: string | null, command: StudySessionCommand, session: CanonicalStudySession | null): string {
  const name = `"${command.title || session?.title || "A study session"}"`
  if (reason === "session_terminal") return `${name} was deleted on another device.`
  if (reason === "not_found") return `${name} no longer exists.`
  return `${name} was changed on another device, so this change was not applied.`
}

/** What the screen shows: the server's sessions with this device's unanswered commands laid on top. */
function overlaySessions(canonical: ReadonlyMap<string, CanonicalStudySession>, queue: readonly Queued[]): CanonicalStudySession[] {
  const byCreated = (left: CanonicalStudySession, right: CanonicalStudySession) => left.created_at.localeCompare(right.created_at)
  if (!queue.length) return [...canonical.values()].sort(byCreated)
  const view = new Map(canonical)
  for (const { command, queuedAt } of queue) {
    const base = view.get(command.session_id)
    try {
      if (command.action === "create" || command.action === "log") {
        if (!base) view.set(command.session_id, guestSession(command.session_id, { title: command.title ?? "", subjectId: command.subject_id ?? undefined,
          blocks: command.blocks ?? [], completed: command.completed ?? command.action === "log", metadata: command.metadata ?? {} }))
      } else if (base && command.action === "save_progress") {
        view.set(base.id, guestApply(base, command))
      } else if (base && ["start", "pause", "resume", "complete", "cancel"].includes(command.action)) {
        view.set(base.id, controlProjection(base, command.action, command.occurred_at ? Date.parse(command.occurred_at) : queuedAt))
      }
    } catch {
      // A command the overlay cannot build is still sent; the server's answer is what counts.
    }
  }
  return [...view.values()].sort(byCreated)
}

function actionFor(previous: TimerSession | undefined, next: TimerSession | undefined, kind: TimerKind): StudySessionAction {
  if (!previous && next) return "start"
  if (previous && next) {
    if (previous.pausedAt === undefined && next.pausedAt !== undefined) return "pause"
    if (previous.pausedAt !== undefined && next.pausedAt === undefined) return "resume"
    if (phaseFor(previous, kind) !== phaseFor(next, kind)) return "phase_change"
  }
  return "save_progress"
}

function phaseFor(session: TimerSession, kind: TimerKind): "focus" | "reading" | "writing" {
  if (kind === "exam") return (session as ExamTimerSession).phase ?? "reading"
  return "focus"
}
function timerMetadata(session: TimerSession, kind: TimerKind, id: string): Record<string, unknown> {
  const details: Record<string, unknown> = { ...session }
  for (const key of ["id", "revision", "startedAt", "pausedAt", "pausedSeconds", "phase"]) delete details[key]
  const integrations = {
    examtrack: {
      type: "examtrack",
      id,
      kind,
      subject: session.subject,
      phase: phaseFor(session, kind),
    },
  }
  return {
    ...details,
    createdVia: "examtrack",
    description: `Logged by the Focal ${kind} timer.`,
    topics: [kind === "exam" ? "Exam practice" : kind === "sac" ? "SAC practice" : "Study block"],
    integrations,
    examtrack: details,
  }
}

function deviceId(): string {
  let id = localStorage.getItem(DEVICE_KEY)
  if (!id) {
    id = crypto.randomUUID()
    localStorage.setItem(DEVICE_KEY, id)
  }
  return id
}

type AccountSyncMeta = { key: string; accountId: string; cursor: number; hasSnapshot?: boolean; sessions?: CanonicalStudySession[] }
type SessionTiming = { key: string; accountId: string; sessionId: string; monotonicAt: number; timeOrigin: number; elapsedMs: number }
const metadataKey = (accountId: string) => `account:${accountId}`
const timingKey = (accountId: string, sessionId: string) => `${accountId}\u0000${sessionId}`

// Compound keys share the existing store with the string-keyed cursor. Read
// history once on mount and commit only changed rows alongside each new cursor.
const sessionRange = (accountId: string) => IDBKeyRange.bound([accountId], [accountId, []], false, true)

async function readSyncMeta(accountId: string): Promise<AccountSyncMeta> {
  const database = await openOutboxDatabase()
  const transaction = database.transaction(META_STORE, "readwrite")
  const store = transaction.objectStore(META_STORE)
  const key = metadataKey(accountId)
  const saved = await requestResult(store.get(key) as IDBRequest<AccountSyncMeta | undefined>)
  let cursor = saved?.cursor ?? 0
  if (!saved) {
    try {
      cursor = Math.max(0, Number(localStorage.getItem(`${CURSOR_KEY}:${accountId}`) ?? 0) || 0)
    } catch { /* A corrupt legacy cursor starts from a full snapshot. */ }
  }
  let sessions = saved?.sessions
  if (sessions) {
    // Migrate the old embedded array and cursor atomically, including offline.
    store.delete(sessionRange(accountId))
    for (const session of sessions) store.put({ key: [accountId, session.id], session })
  } else {
    const cached = await requestResult(store.getAll(sessionRange(accountId)) as IDBRequest<{ session: CanonicalStudySession }[]>)
    sessions = cached.map((row) => row.session)
  }
  if (!saved || saved.sessions) store.put({ key, accountId, cursor })
  await transactionDone(transaction)
  if (!saved) localStorage.removeItem(`${CURSOR_KEY}:${accountId}`)
  return { key, accountId, cursor, sessions, hasSnapshot: saved?.hasSnapshot }
}

async function cacheSessions(accountId: string, sessions: readonly CanonicalStudySession[], cursor?: number, replace = false): Promise<void> {
  const database = await openOutboxDatabase()
  const transaction = database.transaction(META_STORE, "readwrite")
  const store = transaction.objectStore(META_STORE)
  const key = metadataKey(accountId)
  const previous = await requestResult(store.get(key) as IDBRequest<AccountSyncMeta | undefined>)
  if (cursor !== undefined && (previous?.cursor ?? 0) > cursor) return
  if (replace) {
    store.delete(sessionRange(accountId))
    for (const session of sessions) store.put({ key: [accountId, session.id], session })
  } else {
    await Promise.all(sessions.map(async (session) => {
      const rowKey = [accountId, session.id]
      const cached = await requestResult(store.get(rowKey) as IDBRequest<{ session: CanonicalStudySession } | undefined>)
      if (!cached || cached.session.revision < session.revision) store.put({ key: rowKey, session })
    }))
  }
  if (cursor !== undefined) store.put({ key, accountId, cursor, hasSnapshot: replace || previous?.hasSnapshot })
  await transactionDone(transaction)
}

async function commandAccountId(): Promise<string> {
  if (!supabase) return "guest"
  const { data, error } = await supabase.auth.getSession()
  if (error) throw error
  // The last account that used this browser is not ownership proof for a new command.
  if (data.session?.user.id !== workspaceUser?.id) throw new Error("The account changed. Reopen the timer before continuing.")
  return data.session?.user.id ?? "guest"
}

/** Elapsed milliseconds since the last accepted boundary, capped at seven days. */
function elapsedSinceBoundary(
  prior: Pick<SessionTiming, "elapsedMs" | "monotonicAt" | "timeOrigin"> | undefined,
  monotonicAt: number,
  timeOrigin: number,
): number {
  const continuous = prior !== undefined && prior.timeOrigin === timeOrigin
  return Math.max(0, Math.min(604_800_000, Math.round((prior?.elapsedMs ?? 0) +
    (continuous ? Math.max(0, monotonicAt - prior!.monotonicAt) : 0))))
}

/**
 * Measure the boundary. This only reads the anchor: it is committed by `commitCommandTiming`
 * once the server has accepted the command, because a command that never left the device must
 * not move the anchor -- otherwise a retry five seconds later would report five seconds of a
 * thirty-minute run.
 */
async function captureCommandTiming(accountId: string, sessionId: string, action: StudySessionAction): Promise<Pick<StudySessionCommand, "occurred_at" | "elapsed_since_previous_ms">> {
  if (!( ["start", "pause", "resume", "phase_change", "complete", "cancel"] as StudySessionAction[]).includes(action)) return {}
  if (typeof performance === "undefined" || typeof indexedDB === "undefined") return {}
  const prior = await readCommandTiming(accountId, sessionId)
  const monotonicAt = performance.now()
  const timeOrigin = performance.timeOrigin
  // After a reload (new timeOrigin) or with no anchor the monotonic clock can't measure the gap; claiming 0 ms
  // makes the server reject the server-clock estimate as timing_invalid. Send no timing: it lands at receipt time.
  if (action !== "start" && prior?.timeOrigin !== timeOrigin) return {}
  const elapsed = action === "start" ? 0 : elapsedSinceBoundary(prior, monotonicAt, timeOrigin)
  const occurredAt = clockAnchor ? new Date(estimateServerNow(clockAnchor, monotonicAt)).toISOString() : null
  return { occurred_at: occurredAt, elapsed_since_previous_ms: elapsed }
}

/** Called only after study_session_mutate accepted the command. */
async function commitCommandTiming(accountId: string, sessionId: string, action: StudySessionAction): Promise<void> {
  if (!( ["start", "pause", "resume", "phase_change", "complete", "cancel"] as StudySessionAction[]).includes(action)) return
  if (typeof performance === "undefined" || typeof indexedDB === "undefined") return
  const key = timingKey(accountId, sessionId)
  const database = await openOutboxDatabase()
  const transaction = database.transaction(TIMING_STORE, "readwrite")
  transaction.objectStore(TIMING_STORE).put({ key, accountId, sessionId, monotonicAt: performance.now(),
    timeOrigin: performance.timeOrigin, elapsedMs: 0 } satisfies SessionTiming)
  await transactionDone(transaction)
}

async function readCommandTiming(accountId: string, sessionId: string): Promise<SessionTiming | undefined> {
  if (typeof indexedDB === "undefined") return undefined
  const database = await openOutboxDatabase()
  const transaction = database.transaction(TIMING_STORE, "readonly")
  const stored = await requestResult(transaction.objectStore(TIMING_STORE).get(timingKey(accountId, sessionId)) as IDBRequest<SessionTiming | undefined>)
  await transactionDone(transaction)
  return stored
}

async function checkpointSessionTiming(accountId: string, sessionId: string): Promise<void> {
  if (typeof performance === "undefined") return
  const monotonicAt = performance.now()
  const timeOrigin = performance.timeOrigin
  const key = timingKey(accountId, sessionId)
  const database = await openOutboxDatabase()
  const transaction = database.transaction(TIMING_STORE, "readwrite")
  const store = transaction.objectStore(TIMING_STORE)
  const prior = await requestResult(store.get(key) as IDBRequest<SessionTiming | undefined>)
  if (prior) store.put({ ...prior, monotonicAt, timeOrigin,
    elapsedMs: Math.min(604_800_000, prior.elapsedMs + (prior.timeOrigin === timeOrigin ? Math.max(0, monotonicAt - prior.monotonicAt) : 0)) })
  await transactionDone(transaction)
}

/** Anchors the local clock to the server's boundary. Returns true when it wrote one. */
async function rememberCanonicalTiming(accountId: string, sessions: readonly CanonicalStudySession[]): Promise<boolean> {
  if (!clockAnchor || typeof performance === "undefined" || sessions.length === 0) return false
  const nowMono = performance.now()
  const timeOrigin = performance.timeOrigin
  const database = await openOutboxDatabase()
  const transaction = database.transaction(TIMING_STORE, "readwrite")
  const store = transaction.objectStore(TIMING_STORE)
  for (const session of sessions) {
    const boundary = session.timing_at ?? (isRunning(session) ? session.segment_started_at : session.paused_at)
    const elapsed = boundary ? Math.max(0, estimateServerNow(clockAnchor, nowMono) - Date.parse(boundary)) : 0
    store.put({ key: timingKey(accountId, session.id), accountId, sessionId: session.id,
      monotonicAt: nowMono - elapsed, timeOrigin, elapsedMs: 0 } satisfies SessionTiming)
  }
  await transactionDone(transaction)
  return true
}

export const openOutboxDatabase = () => openIndexedDb(OUTBOX_DB, 3, {
  [META_STORE]: { keyPath: "key" }, [TIMING_STORE]: { keyPath: "key" }, [SESSION_OUTBOX]: { keyPath: "seq", autoIncrement: true },
})

/**
 * The sync feed only carries sittings *forward* from a cursor, so a cursor that was ever
 * advanced past a sitting loses it for good: the calendar then shows an empty history and no
 * amount of polling brings the sittings back. With nothing in hand there is no tail to page
 * from, so read the whole state once. Only once: after that an empty history is a real one,
 * and re-snapshotting every poll would be a full-table read every poll.
 *
 * ponytail: -1 asks the server for its materialized state instead of a log range. Upgrade
 * path if the server ever needs a cheaper "do you have any?" probe: add it there, not here.
 */
function readCursorFor(cursor: number, knownSessions: number, readWholeState: boolean) {
  return knownSessions === 0 && !readWholeState ? -1 : cursor
}

export function useStudySessionSync(
  userId: string | undefined,
  data: AppData,
  setData: Dispatch<SetStateAction<AppData>>,
): { sessions: CanonicalStudySession[]; queued: number; saveGuestFocus: (previous?: FocusTimerSession, next?: FocusTimerSession, terminal?: "complete" | "cancel") => void; plan: (entries: Array<{ title: string; subjectId?: string; subjectSwitches?: SubjectSwitch[]; start: string; end: string; description?: string; topics?: string[]; blocks?: Block[] }>) => Promise<number>; control: (session: CanonicalStudySession, action: Parameters<typeof controlSession>[1]) => Promise<void>; undoContinue: (session: CanonicalStudySession, blocks: Block[]) => Promise<void>; log: (entry: PastStudyLog, id: string) => Promise<void>; edit: (session: CanonicalStudySession, patch: StudySessionEdit) => Promise<void>; remove: (session: CanonicalStudySession) => Promise<void>; restore: (source: CanonicalStudySession, id: string, savedAt: string) => Promise<void>; merge: (sessions: CanonicalStudySession[]) => Promise<void> } {
  const dataRef = useRef(data)
  useEffect(() => { dataRef.current = data }, [data])
  const runningIds = useRef<string[]>([])
  const canonicalSessions = useRef(new Map<string, CanonicalStudySession>())
  /** This account's unanswered commands. A session in here belongs to this device until they are answered. */
  const queue = useRef<Queued[]>([])
  const [sessions, setSessions] = useState<CanonicalStudySession[]>([])
  const [queued, setQueued] = useState(0)

  const render = useCallback(() => {
    const visible = overlaySessions(canonicalSessions.current, queue.current)
    runningIds.current = visible.filter(isRunning).map((session) => session.id)
    setSessions(visible)
    setQueued(queue.current.length)
  }, [])

  const acceptSessions = useCallback((incoming: readonly CanonicalStudySession[], replace = false, pending?: Queued[]) => {
    const next = replace ? new Map<string, CanonicalStudySession>() : canonicalSessions.current
    const saved = incoming.length ? savedContinue() : null
    let changed = replace
    if (pending && (pending.length || queue.current.length)) {
      queue.current = pending
      changed = true
    }
    for (const session of incoming) {
      const previous = next.get(session.id)
      if (!previous || previous.revision < session.revision || !userId) {
        next.set(session.id, session)
        changed = true
      }
      // Finished again since the continue: those blocks are no longer what a discard should restore.
      if (saved?.id === session.id && session.completed && session.revision > saved.revision) localStorage.removeItem(workspaceKey(CONTINUED_KEY))
    }
    canonicalSessions.current = next
    if (userId) noteRevisions(userId, incoming)
    if (changed) render()
  }, [userId, render])

  // Publish the canonical answer and remove its optimistic overlay in one render.
  const refreshQueue = useCallback(async (rows: readonly CanonicalStudySession[] = [], replace = false) => {
    const pending = userId ? await readQueue(userId) : []
    if ((signedInAccount ?? undefined) !== userId) return
    acceptSessions(rows, replace, pending)
  }, [userId, acceptSessions])

  useEffect(() => {
    if (!userId || !supabase) {
      canonicalSessions.current = new Map()
      queue.current = []
      try { acceptSessions(guestPastStudy(), true) }
      // A failed external-storage read must clear the previous account's sessions.
      // oxlint-disable-next-line react/set-state-in-effect
      catch (error) { console.error("Could not load past study:", error); setSessions([]) }
      return
    }
    canonicalSessions.current = new Map()
    queue.current = []
    runningIds.current = []
    let readWholeState = false
    setSessions([])
    signedInAccount = userId
    let cancelled = false
    /** Server rows whose session has no unanswered local command become the local timer. */
    const adopt = async (rows: readonly CanonicalStudySession[]) => {
      if (cancelled) return
      const owned = new Set(queue.current.map((entry) => entry.sessionId))
      const settled = rows.filter((row) => !owned.has(row.id))
      if (settled.length === 0) return
      await rememberCanonicalTiming(userId, settled.filter((row) => isRunning(row) || isPaused(row)))
      if (cancelled) return
      const projected = applyCanonicalSessions(settled, estimateNow(), dataRef.current)
      if (projected !== dataRef.current) {
        dataRef.current = projected
        saveAppData(projected)
        setData(projected)
      }
    }
    queueSink = {
      accountId: userId,
      delivered: async (rows) => {
        if (cancelled) return
        await refreshQueue(rows)
        if (cancelled) return
        if (rows.length) await cacheSessions(userId, rows)
        if (cancelled) return
        // The newest row the feed or an answer has brought, not the one this answer carried: the feed
        // may have delivered a later revision while the session was held back.
        await adopt(rows.flatMap((row) => canonicalSessions.current.get(row.id) ?? []))
      },
      rejected: (message) => toast.error("A study change was not applied", { description: message }),
    }
    /** A timer that predates the outbox (or was started signed out) is not on the server: queue its start once. */
    const publishLocalTimer = async () => {
      if (cancelled) return
      const known = (id: string) => canonicalSessions.current.has(id) || queue.current.some((entry) => entry.sessionId === id)
      const exam = dataRef.current.activeExamTimer
      const sac = dataRef.current.activeSacTimer
      try {
        if (exam?.id && !known(exam.id)) await saveTimerSessionChange(undefined, exam, "exam")
      } catch (error) { console.warn("Could not publish the running exam to Focal:", error) }
      try {
        if (sac?.id && !known(sac.id)) await saveTimerSessionChange(undefined, sac, "sac")
      } catch (error) { console.warn("Could not publish the running SAC to Focal:", error) }
    }
    // A peer tab can advance the durable cursor before this tab has seen its rows.
    // Tail from the cursor corresponding to this tab's in-memory sessions.
    let cursor = 0
    const ready = readSyncMeta(userId).then((cached) => {
      if (cancelled) return
      cursor = cached.cursor
      readWholeState = cached.hasSnapshot ?? false
      if (cached.sessions?.length) acceptSessions(cached.sessions.flatMap((row) => parseCanonicalStudySession(row) ?? []))
    }).catch((error: unknown) => {
      // Retry from the server snapshot even if the local cache could not open.
      console.error("Could not read the study history cache:", error)
    })
    // A wakeup that lands mid-pull earns one more pass: the page in flight may predate its change.
    const pull = coalesced(async () => {
      if (cancelled) return
      try {
        await ready
        if (cancelled) return
        for (;;) {
          const raw = await readSyncPage(userId, readCursorFor(cursor, canonicalSessions.current.size, readWholeState))
          if (cancelled) return
          if (!isRecord(raw) || typeof raw.head !== "number" || typeof raw.server_now !== "string") throw new Error("Malformed sync_read_changes response")
          if (raw.mode !== "snapshot" && raw.mode !== "changes") throw new Error("Malformed sync_read_changes mode")
          if (!Array.isArray(raw.rows)) throw new Error("Malformed sync_read_changes rows")
          clockAnchor = observeServerClock(raw.server_now, performance.now())
          const snapshot = raw.mode === "snapshot"
          const page = raw.rows
          if (!snapshot && !page.length) break
          let nextCursor = snapshot ? raw.head : cursor
          const incoming = new Map<string, CanonicalStudySession>()
          for (const item of page) {
            if (!isRecord(item) || typeof item.seq !== "number") throw new Error("Malformed sync feed row")
            if (!snapshot) nextCursor = Math.max(nextCursor, item.seq)
            if (item.entity !== "study_sessions") continue
            const session = parseCanonicalStudySession(item.payload)
            if (session && (incoming.get(session.id)?.revision ?? 0) < session.revision) incoming.set(session.id, session)
          }
          if (!snapshot && nextCursor <= cursor) throw new Error("Session feed cursor did not advance")
          if (snapshot || incoming.size) {
            await refreshQueue([...incoming.values()], snapshot)
            if (cancelled) return
            await adopt([...incoming.keys()].flatMap((id) => canonicalSessions.current.get(id) ?? []))
            if (cancelled) return
          }
          await cacheSessions(userId, [...incoming.values()], nextCursor, snapshot)
          cursor = nextCursor
          if (snapshot) readWholeState = true
          if (raw.mode === "snapshot" || cursor >= raw.head || page.length < FEED_PAGE_SIZE) break
        }
      } catch (error) {
        if (!cancelled) console.error("Could not pull shared study sessions:", error)
      }
    })

    const start = async () => {
      await ready
      if (cancelled) return
      // Commands left on disk by a closed tab or a dead connection go before anything else.
      await refreshQueue()
      void requestFlush()
      await pull()
      if (cancelled) return
      await publishLocalTimer()
    }
    void start().catch((error: unknown) => console.error("Could not restore shared study sessions:", error))

    // A bulk write emits one insert per row. Wake both consumers once per burst.
    let wakeup: number | undefined
    const channel = supabase.channel(`focal-study-sessions-${userId}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "sync_log", filter: `user_id=eq.${userId}` }, () => {
        if (wakeup !== undefined || cancelled) return
        wakeup = window.setTimeout(() => {
          wakeup = undefined
          window.dispatchEvent(new Event("examtrack:sync-wakeup"))
          void pull()
        }, 75)
      })
      .subscribe()
    const onOnline = () => { void requestFlush(); void pull().then(() => publishLocalTimer()) }
    const onFocus = () => { void requestFlush(); void pull() }
    const checkpoint = () => {
      const current = dataRef.current
      if (!runningIds.current.length && !current.activeExamTimer && !current.activeSacTimer) return
      const ids = new Set(runningIds.current)
      for (const timer of [current.activeExamTimer, current.activeSacTimer]) {
        if (timer?.id && timer.pausedAt === undefined) ids.add(timer.id)
      }
      for (const id of ids) void checkpointSessionTiming(userId, id)
    }
    const onVisibility = () => {
      if (document.visibilityState === "visible") { checkpoint(); onFocus() }
    }
    // Another tab queued, sent or settled something: look again.
    const stopAnnounce = onAnnounce("sessions", () => { void refreshQueue(); void pull(); void requestFlush() })
    // Resume a held queue, but don't let a running command's own refresh
    // immediately enqueue another pass if the retry also fails.
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event) => {
      if (heldForAuth && (event === "TOKEN_REFRESHED" || event === "SIGNED_IN")) void requestFlush()
    })
    const timer = window.setInterval(() => { if (!document.hidden) onFocus() }, 30_000)
    const timingTimer = window.setInterval(checkpoint, 1_000)
    window.addEventListener("online", onOnline)
    window.addEventListener("focus", onFocus)
    window.addEventListener("focal:study-sessions-changed", onFocus)
    document.addEventListener("visibilitychange", onVisibility)
    return () => {
      cancelled = true
      queueSink = null
      signedInAccount = null
      scheduleWake(null)
      stopAnnounce()
      subscription.unsubscribe()
      clearTimeout(wakeup)
      clearInterval(timer)
      clearInterval(timingTimer)
      window.removeEventListener("online", onOnline)
      window.removeEventListener("focus", onFocus)
      window.removeEventListener("focal:study-sessions-changed", onFocus)
      document.removeEventListener("visibilitychange", onVisibility)
      void supabase?.removeChannel(channel)
    }
  }, [userId, setData, acceptSessions, refreshQueue])

  /** Commit the command, show its effect, start delivery. Resolves when it is safe on disk. */
  async function submit(command: StudySessionCommand) {
    await queueCommand(userId!, command)
  }

  async function log(entry: PastStudyLog, id: string) {
    const metadata = { subjectIds: [entry.subjectId], reflection: { notes: entry.notes }, createdVia: "manual", schedule: { blocks: entry.blocks }, subjectSwitches: entry.subjectSwitches }
    if (userId && supabase) {
      // The checks the server will make, made here first so a bad entry is a readable error now, not a rejection later.
      guestSession(id, { title: entry.title, subjectId: entry.subjectId, blocks: entry.blocks, completed: true, metadata })
      await submit({ mutation_id: id, session_id: id, expected_revision: 0,
        action: "log", app: "examtrack", kind: "focus", phase: "focus", device_id: deviceId(),
        title: entry.title, subject_id: entry.subjectId, metadata, blocks: entry.blocks })
    } else {
      const session = guestSession(id, { title: entry.title, subjectId: entry.subjectId, blocks: entry.blocks, completed: true, metadata })
      saveGuest([...guestPastStudy().filter((item) => item.id !== id), session])
      acceptSessions([session])
    }
  }

  /** Schedule study that has not happened yet: a session with times and `completed` false. */
  async function plan(entries: Array<{ title: string; subjectId?: string; subjectSwitches?: SubjectSwitch[]; start: string; end: string; description?: string; topics?: string[]; blocks?: Block[] }>) {
    const planned = entries.map((entry) => {
      const id = crypto.randomUUID()
      const blocks = entry.blocks ?? [{ start: entry.start, end: entry.end }]
      const metadata = {
        subjectIds: entry.subjectId ? [entry.subjectId] : [], createdVia: "manual",
        description: entry.description, topics: entry.topics, schedule: { blocks }, subjectSwitches: entry.subjectSwitches,
      }
      return { entry, id, blocks, metadata, session: guestSession(id, { title: entry.title, subjectId: entry.subjectId, blocks, completed: false, metadata }) }
    })
    if (!planned.length) return 0
    if (userId && supabase) {
      const device = deviceId()
      await enqueueCommands(userId, planned.map(({ entry, id, blocks, metadata }) => ({
        mutation_id: id, session_id: id, expected_revision: 0,
        action: "create", app: "examtrack", kind: "focus", phase: "focus", device_id: device,
        title: entry.title, subject_id: entry.subjectId ?? null, metadata, blocks,
      })))
      await notifyQueued(userId)
    } else {
      const created = planned.map(({ session }) => session)
      saveGuest([...guestPastStudy(), ...created])
      acceptSessions(created)
    }
    return planned.length
  }

  function visibleSession(id: string) {
    const base = canonicalSessions.current.get(id)
    const pending = queue.current.filter((entry) => entry.sessionId === id)
    if (!pending.length) return base
    return overlaySessions(new Map(base ? [[id, base]] : []), pending)[0]
  }

  /** Move or resize a session's blocks, or mark it done or not done. Any session that is not running. */
  async function edit(session: CanonicalStudySession, patch: StudySessionEdit) {
    const current = visibleSession(session.id) ?? session
    if (current.revision !== session.revision) throw new Error("This session changed. Reopen it before saving your changes.")
    const next = guestApply(current, patch)
    if (!userId || !supabase) {
      saveGuest(guestPastStudy().map((item) => item.id === session.id ? next : item))
      return acceptSessions([next])
    }
    await submit({ mutation_id: crypto.randomUUID(), session_id: session.id,
      expected_revision: canonicalSessions.current.get(session.id)?.revision ?? session.revision,
      action: "save_progress", app: "examtrack", device_id: deviceId(), ...patch })
  }

  /** Delete a session: cancel it on the server (a tombstone every device sees), or drop it from this browser when signed out. */
  async function remove(session: CanonicalStudySession) {
    if (!userId || !supabase) {
      saveGuest(guestPastStudy().filter((item) => item.id !== session.id))
      return acceptSessions(guestPastStudy(), true)
    }
    // No timing fields: a boundary estimate has no meaning for a session that finished days ago.
    await submit({ mutation_id: crypto.randomUUID(), session_id: session.id,
      expected_revision: canonicalSessions.current.get(session.id)?.revision ?? session.revision,
      action: "cancel", app: "examtrack", device_id: deviceId() })
  }

  async function restore(source: CanonicalStudySession, id: string, savedAt: string) {
    const existing = visibleSession(id)
    if (existing && !isDeleted(existing)) return
    const blocks = sessionBlocks(source, Date.parse(savedAt)).map(({ start, end }) => ({ start, end }))
    if (!blocks.length) throw new Error(`“${source.title}” has no saved time blocks to restore.`)
    const completed = source.completed || source.started_at !== null
    const metadata = { ...source.metadata, recoveredFrom: source.id, recoveredKind: source.kind, recoveredAt: new Date().toISOString() }
    const next = guestSession(id, { title: source.title, subjectId: source.subject_id ?? undefined, blocks, completed, metadata })
    if (!userId || !supabase) {
      saveGuest([...guestPastStudy().filter((session) => session.id !== id), next])
      return acceptSessions([next])
    }
    await submit({ mutation_id: id, session_id: id, expected_revision: 0, action: completed ? "log" : "create",
      app: "examtrack", kind: "focus", phase: "focus", device_id: deviceId(),
      title: source.title, subject_id: source.subject_id, metadata, blocks })
  }

  async function merge(chosen: CanonicalStudySession[]) {
    const first = chosen[0]
    const ids = new Set(chosen.map((session) => session.id))
    if (chosen.length < 2 || chosen.length > 100 || ids.size !== chosen.length) throw new Error("Select 2–100 different sessions.")
    if (chosen.some((session) => session.kind !== "focus" || isDeleted(session) || isRunning(session) || isPaused(session) ||
      session.subject_id !== first.subject_id || session.completed !== first.completed)) {
      throw new Error("Select stopped study sessions with the same subject and done/planned status.")
    }
    const current = userId && supabase ? [...canonicalSessions.current.values()] : guestPastStudy()
    if (chosen.some((session) => current.find((row) => row.id === session.id)?.revision !== session.revision)) {
      throw new Error("A selected session changed. Select your sessions again.")
    }
    const blocks: Block[] = []
    for (const block of chosen.flatMap((session) => sessionBlocks(session)).toSorted((a, b) => Date.parse(a.start) - Date.parse(b.start))) {
      if (!Number.isFinite(Date.parse(block.start)) || !Number.isFinite(Date.parse(block.end)) || Date.parse(block.end) <= Date.parse(block.start)) {
        throw new Error("A selected session has invalid study times.")
      }
      const last = blocks.at(-1)
      if (last && Date.parse(block.start) <= Date.parse(last.end)) {
        if (Date.parse(block.end) > Date.parse(last.end)) last.end = block.end
      } else blocks.push({ start: block.start, end: block.end })
    }
    const details = chosen.map((session) => ({ ...(isRecord(session.metadata.legacy_metadata) ? session.metadata.legacy_metadata : {}), ...session.metadata }))
    const descriptions = details.flatMap((metadata) => typeof metadata.description === "string" && metadata.description.trim() ? [metadata.description.trim()] : [])
    const notes = details.flatMap((metadata) => isRecord(metadata.reflection) && typeof metadata.reflection.notes === "string" && metadata.reflection.notes.trim() ? [metadata.reflection.notes.trim()] : [])
    const metadata = {
      ...first.metadata,
      description: [...new Set(descriptions)].join("\n\n"),
      topics: [...new Set(details.flatMap((metadata) => Array.isArray(metadata.topics) ? metadata.topics.filter((topic): topic is string => typeof topic === "string") : []))],
      reflection: { ...(isRecord(details[0].reflection) ? details[0].reflection : {}), notes: [...new Set(notes)].join("\n\n") },
      schedule: first.completed ? first.metadata.schedule : { blocks },
      // Each source keeps its own subjects: its switches, or its one subject from its first block.
      subjectSwitches: chosen.flatMap((session) => {
        const own = studySessionSwitches(session)
        const start = sessionBlocks(session)[0]?.start
        return own.length ? own : start && session.subject_id ? [{ at: start, subjectId: session.subject_id }] : []
      }).toSorted((a, b) => Date.parse(a.at) - Date.parse(b.at)).reduce<SubjectSwitch[]>((list, item) => list.at(-1)?.subjectId === item.subjectId ? list : [...list, item], []),
      // ponytail: retain source details within the existing 60 KiB metadata ceiling; use separate history storage for larger groups.
      merge_sources: chosen.map((session) => ({ id: session.id, title: session.title, metadata: session.metadata })),
    }
    const patch = { blocks, metadata }
    const next = guestApply(first, patch)
    if (!userId || !supabase) {
      const merged = current.flatMap((session) => session.id === first.id ? [next] : ids.has(session.id) ? [] : [session])
      saveGuest(merged)
      acceptSessions(merged, true)
      return
    }
    // ponytail: merging needs an online transaction; add a compound outbox command if offline merging becomes necessary.
    if ((await readQueue(userId)).some((entry) => ids.has(entry.sessionId))) {
      throw new Error("Wait for the selected sessions to sync before merging.")
    }
    const params = {
      p_command: { mutation_id: crypto.randomUUID(), session_id: first.id, expected_revision: first.revision,
        expected_user_id: userId, action: "save_progress", app: "examtrack", device_id: deviceId(), ...patch },
      p_sources: chosen.map((session) => ({ id: session.id, revision: session.revision })),
    }
    const { data: result, error } = await withSupabaseSession(userId, () => supabase!.rpc("study_session_merge", params))
    if (error) throw new Error(error.message)
    if (signedInAccount !== userId) return
    if (!isRecord(result) || !Array.isArray(result.sessions) || typeof result.server_now !== "string") throw new Error("Could not confirm the merge. Refresh before trying again.")
    const merged = result.sessions.map(parseCanonicalStudySession)
    if (merged.length !== chosen.length || merged.some((session) => !session)) throw new Error("Could not confirm the merge. Refresh before trying again.")
    clockAnchor = observeServerClock(result.server_now, performance.now())
    acceptSessions(merged as CanonicalStudySession[])
    await cacheSessions(userId, merged as CanonicalStudySession[])
    announce("sessions")
  }

  const control = async (session: CanonicalStudySession, action: Parameters<typeof controlSession>[1]) => {
    const current = visibleSession(session.id)
    if (!current) throw new Error("This session no longer exists. Refresh and try again.")
    if (action === "resume" && canContinue(current)) localStorage.setItem(workspaceKey(CONTINUED_KEY), JSON.stringify({ id: current.id, revision: current.revision, blocks: blocksOf(current) }))
    if ((action === "start" || action === "resume") && current.kind === "focus" &&
        (dataRef.current.activeExamTimer || dataRef.current.activeSacTimer)) {
      throw new Error("Stop the exam or SAC timer before starting regular study.")
    }
    if ((action === "start" || action === "resume") && sessions.some((row) => row.id !== current.id && isRunning(row))) {
      throw new Error("Pause or finish your running session before starting another.")
    }
    const next = controlProjection(current, action, estimateNow())
    if (!userId || !supabase) {
      saveGuest(guestPastStudy().map((row) => row.id === current.id ? next : row))
      acceptSessions([next])
      return
    }
    await controlSession({ ...current, metadata: next.metadata, revision: canonicalSessions.current.get(current.id)?.revision ?? 0 }, action, userId)
    // Hold the caller's spinner until the server has answered, as long as it answers promptly.
    await requestFlush()
    if (userId && (await readQueue(userId)).some((entry) => entry.sessionId === session.id)) {
      toast("Saved on this device", { description: "It will sync when the connection is back." })
    }
  }
  /** Undo a continue: finish the session, then restore the blocks it had before. If the second step fails the time is kept, not lost. */
  async function undoContinue(session: CanonicalStudySession, blocks: Block[]) {
    await control(session, "complete")
    const finished = visibleSession(session.id)
    if (!finished || !finished.completed) throw new Error("The session was finished, but its continued time could not be removed. Edit it from the calendar.")
    await edit(finished, { blocks })
  }
  // Keep guest clock segments in the same local log as planned study. Pauses
  // stay distinct, and reopening the timer keeps the original id.
  function saveGuestFocus(previous?: FocusTimerSession, next?: FocusTimerSession, terminal?: "complete" | "cancel") {
    const timer = next ?? previous
    if (userId || !timer?.id) return
    const action = terminal ?? actionFor(previous, next, "focus")
    const rows = guestPastStudy()
    const id = timer.id
    const metadata = timerMetadata(timer, "focus", id)
    const saved = rows.find((row) => row.id === id)
    if (saved?.completed || saved?.cancelled_at) return
    const base = saved ?? controlProjection(guestSession(id, { title: timer.title, blocks: [], completed: false, metadata }), "start", timer.startedAt)
    const moved = action === "start" || action === "save_progress" ? base : controlProjection(base, action, timer.pausedAt ?? estimateNow())
    const updated = { ...moved, title: timer.title, subject_id: timer.subject || null, metadata }
    saveGuest([...rows.filter((row) => row.id !== id), updated])
    // Claim the session before publishing its row, or the timer takes it for another device's and stops itself.
    saveFocusSession(next)
    acceptSessions([updated])
  }

  return { sessions, queued, plan, edit, remove, restore, merge, log, control, undoContinue, saveGuestFocus }
}

function estimateNow(): number {
  return clockAnchor && typeof performance !== "undefined"
    ? estimateServerNow(clockAnchor, performance.now())
    : Date.now()
}

/** The server row is the timer. No pending window to reconcile: a local edit that has not
 * been accepted by the server is simply not the timer's state yet. */
function applyCanonicalSessions(sessions: readonly CanonicalStudySession[], nowMs: number, current: AppData): AppData {
  if (sessions.length === 0) return current
  let changed = false
  let next = current
  const focus = loadFocusSession()
  for (const session of sessions) {
    if (session.kind === "focus") {
      if (focus?.id === session.id) adoptRemoteFocusSessionChange(session, focus, nowMs)
      continue
    }
    const sameExam = next.activeExamTimer?.id === session.id
    const sameSac = next.activeSacTimer?.id === session.id
    if (session.completed || isDeleted(session)) {
      if (sameExam) { next = { ...next, activeExamTimer: undefined }; changed = true }
      if (sameSac) { next = { ...next, activeSacTimer: undefined }; changed = true }
      continue
    }
    if (session.originating_app !== "examtrack" || (session.kind !== "exam" && session.kind !== "sac")) continue
    const elapsedMs = studySessionActiveMilliseconds(session, nowMs)
    const metadata = session.metadata
    const legacy = isRecord(metadata.legacy_metadata) ? metadata.legacy_metadata : metadata
    const examMetadata = isRecord(metadata.examtrack) ? metadata.examtrack : isRecord(legacy.examtrack) ? legacy.examtrack : legacy
    const prior = session.kind === "exam" ? next.activeExamTimer : next.activeSacTimer
    const priorSame = prior?.id === session.id ? prior : undefined
    if (session.kind === "exam") {
      const merged = { ...priorSame, ...examMetadata } as Partial<ExamTimerSession>
      if (typeof merged.examYear !== "number" || typeof merged.paper !== "string" || typeof merged.readingMinutes !== "number" || typeof merged.writingMinutes !== "number" || typeof merged.marks !== "number") continue
      const timer: ExamTimerSession = {
        ...(merged as ExamTimerSession), id: session.id, revision: session.revision,
        subject: session.subject_id ?? merged.subject ?? "", title: session.title,
        startedAt: nowMs - elapsedMs, pausedAt: isPaused(session) ? nowMs : undefined,
        pausedSeconds: merged.pausedSeconds ?? 0, phase: session.phase === "writing" ? "writing" : "reading",
      }
      if (!sameTimer(next.activeExamTimer, timer)) { next = { ...next, activeExamTimer: timer }; changed = true }
    } else {
      const merged = { ...priorSame, ...examMetadata } as Partial<SacTimerSession>
      if (typeof merged.provider !== "string" || typeof merged.unit !== "string" || typeof merged.scheduledAt !== "string" || typeof merged.durationMinutes !== "number" || typeof merged.maxScore !== "number") continue
      const timer: SacTimerSession = {
        ...(merged as SacTimerSession), id: session.id, revision: session.revision,
        subject: session.subject_id ?? merged.subject ?? "", title: session.title,
        startedAt: nowMs - elapsedMs, pausedAt: isPaused(session) ? nowMs : undefined,
        pausedSeconds: merged.pausedSeconds ?? 0,
      }
      if (!sameTimer(next.activeSacTimer, timer)) { next = { ...next, activeSacTimer: timer }; changed = true }
    }
  }
  return changed ? next : current
}

/** A remote change to this device's open focus session. The server row is the timer:
 *  it is adopted into the store here so the change survives a closed timer page, and
 *  the event moves a mounted timer's countdown and session mirror with it. Rows for
 *  sessions this device never opened are somebody else's timer and are left alone. */
function adoptRemoteFocusSessionChange(session: CanonicalStudySession, local: FocusTimerSession, nowMs: number): void {
  const closed = session.completed || isDeleted(session)
  // A deleted or finished session is terminal, so it closes the timer even when this device's optimistic revision is ahead.
  if (!closed && (session.revision ?? 0) <= (local.revision ?? 0)) return
  const projected = closed ? undefined : projectTimerSession(session, local, "focus")
  adoptRemoteFocusSession(projected, nowMs)
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("focal-web:focus-session-remote", {
      detail: { id: session.id, session: projected },
    }))
  }
}

function sameTimer(first: TimerSession | undefined, second: TimerSession): boolean {
  if (!first) return false
  const firstPhase = "phase" in first ? first.phase : undefined
  const secondPhase = "phase" in second ? second.phase : undefined
  return first.id === second.id && first.revision === second.revision && first.startedAt === second.startedAt && first.pausedAt === second.pausedAt && firstPhase === secondPhase
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}
