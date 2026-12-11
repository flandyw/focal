import { projectRows } from "../../src/lib/app-rows.js"
import { type AppData } from "../../src/lib/exam-data.js"
import { parseCanonicalStudySession, type CanonicalStudySession } from "../../src/lib/sync/sessionContract.js"
import { currentUserId, rpc } from "./identity.js"

export const DEVICE_ID = crypto.randomUUID()
const SNAPSHOT_TTL_MS = 5000
const snapshots = new Map<string, { at: number; rows: Promise<Map<string, Row>> }>()
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

export type Row = { entity: string; rowId: string; operation: "put" | "delete"; payload: unknown; seq: number }
export const rowKey = (entity: string, rowId: string) => `${entity}\u0000${rowId}`

/** The current state of every row, from one snapshot read (a negative cursor means "state, not changes"). */
export async function snapshot(fresh = false): Promise<Map<string, Row>> {
  // The query is heavy and clients call tools in parallel: share one read per user for a few seconds.
  // Writes drop it, and a stale-write retry (`fresh`) always re-reads.
  const userId = currentUserId()
  const now = Date.now()
  for (const [id, cached] of snapshots) if (now - cached.at >= SNAPSHOT_TTL_MS) snapshots.delete(id)
  const cached = snapshots.get(userId)
  if (!fresh && cached) return cached.rows
  const rows = readSnapshot()
  snapshots.set(userId, { at: Date.now(), rows })
  rows.catch(() => {
    if (snapshots.get(userId)?.rows === rows) snapshots.delete(userId)
  })
  return rows
}

async function readSnapshot(): Promise<Map<string, Row>> {
  const data = await rpc("sync_read_changes", (userId) => ({ p_after: -1, p_limit: 1000, p_expected_user_id: userId }))
  if (!isRecord(data) || data.mode !== "snapshot" || !Array.isArray(data.rows))
    throw new Error("Malformed sync_read_changes response")
  const rows = new Map<string, Row>()
  for (const raw of data.rows) {
    if (
      !isRecord(raw) ||
      typeof raw.entity !== "string" ||
      typeof raw.row_id !== "string" ||
      (raw.operation !== "put" && raw.operation !== "delete") ||
      !Number.isSafeInteger(raw.seq)
    )
      continue
    rows.set(rowKey(raw.entity, raw.row_id), {
      entity: raw.entity,
      rowId: raw.row_id,
      operation: raw.operation,
      payload: raw.payload ?? null,
      seq: raw.seq as number,
    })
  }
  return rows
}

const live = (rows: Map<string, Row>, entity: string) =>
  [...rows.values()].filter((row) => row.entity === entity && row.operation === "put")

/** The shared projection the apps use, minus the local outbox. */
export function project(rows: Map<string, Row>): AppData {
  const { data, omitted } = projectRows(rows.values())
  // shortcut: invalid rows are hidden, not repaired; they stay on the server until fixed in the app.
  if (omitted.length) console.warn(`mcp projection omitted ${omitted.length} rows ${JSON.stringify(omitted)}`)
  return data
}

/** App data and study sessions from one snapshot, so the two are consistent with each other. Deleted sessions are dropped. */
export async function readAll(): Promise<{ data: AppData; sessions: CanonicalStudySession[] }> {
  const rows = await snapshot()
  const sessions = live(rows, "study_sessions").flatMap((row) => parseCanonicalStudySession(row.payload) ?? [])
  return { data: project(rows), sessions: sessions.filter((session) => session.cancelled_at === null) }
}

// Drop cached reads even if the connection fails after the server commits.
export async function mutate(fn: string, args: (userId: string) => object) {
  const userId = currentUserId()
  try {
    return await rpc(fn, args)
  } finally {
    snapshots.delete(userId)
  }
}
