import { migrateTimetableConfig, type AppData } from "./exam-data"
import { parseLocalDate } from "./class-timetable-core"
import type { SchoolHoliday, TimetableConfig } from "./types"
import { projectRows, rowsFromAppData, type AppRow, type Entity } from "./app-rows"
import { mergeLearningWorkspace } from "./learning-workspace"
import { announce, classifyFailure, openIndexedDb, requestResult, transactionDone, withFlushLock } from "./outbox"
import { FEED_PAGE_SIZE, readSyncPage, supabase, withSupabaseSession } from "./supabase"

const DB_NAME = "examtrack-app-sync"
const DB_VERSION = 1
const OUTBOX = "outbox"
const ROWS = "rows"
const META = "meta"
const APP_ENTITIES = new Set(["attempts", "mistakes", "user_state", "events", "timetable_config"])
const OWNER_META_KEY = "owner"
const TOMBSTONE_KEY = "examtrack:sync:tombstones:v1"
// A change the server refuses for good is almost always a deployment gap (a migration not
// applied yet), so it is parked and retried rather than dropped.
const PARK_MS = 5 * 60_000

type Operation = "put" | "delete"
type AppliedRow = AppRow & { key: string; accountId: string; seq: number; lamport: number; clientId: string; updatedAt: string }
type PendingRow = AppRow & {
  changeId: string
  accountId: string
  expectedSeq: number
  basePayload: unknown
  lamport: number
  attempted: boolean
  queuedAt: number
  /** The server refused this change outright; it is held (never dropped) until then. */
  retryAt?: number
}
type AccountMeta = { key: string; accountId: string; cursor: number; head: number; lamport: number; bootstrapped: boolean; feedVersion?: number; projectionVersion?: number; practiceVersion?: number }
// Bump when APP_ENTITIES grows: rows of a newly understood entity were skipped by earlier cursors.
const FEED_VERSION = 3
type OwnerMeta = { key: string; accountId: string }
type VersionedChange = {
  seq: number; change_id: string; client_id: string; entity: string; row_id: string
  operation: Operation; payload: unknown; lamport: number; updated_at: string
}

export { diffAppData, sameValue } from "./app-rows"
import { sameValue } from "./app-rows"

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function appSyncDeviceId(): string {
  const key = "examtrack:study-session-device:v1"
  let value = localStorage.getItem(key)
  if (!value) {
    value = crypto.randomUUID()
    localStorage.setItem(key, value)
  }
  return value
}

const openDatabase = () => openIndexedDb(DB_NAME, DB_VERSION, { [OUTBOX]: { keyPath: "changeId" }, [ROWS]: { keyPath: "key" }, [META]: { keyPath: "key" } })

const accountMetaKey = (accountId: string) => `account:${accountId}`

/** IDB survives localStorage clearing, so an account switch cannot expose the prior app snapshot. */
export async function associateAppSyncAccount(accountId: string, legacyOwner: string | null): Promise<string | null> {
  const db = await openDatabase()
  const transaction = db.transaction(META, "readwrite")
  const store = transaction.objectStore(META)
  const saved = await requestResult(store.get(OWNER_META_KEY) as IDBRequest<OwnerMeta | undefined>)
  const previous = saved?.accountId ?? legacyOwner
  store.put({ key: OWNER_META_KEY, accountId } satisfies OwnerMeta)
  await transactionDone(transaction)
  return previous
}

const rowKey = (accountId: string, entity: string, rowId: string) => `${accountId}\u0000${entity}\u0000${rowId}`
const logicalKey = (entity: string, rowId: string) => `${entity}:${rowId}`

function defaultMeta(accountId: string): AccountMeta {
  return { key: accountMetaKey(accountId), accountId, cursor: 0, head: 0, lamport: 0, bootstrapped: false, feedVersion: FEED_VERSION }
}

// The prefix ends in NUL, so the next prefix bounds every key for this owner.
const rowRange = (prefix: string) => IDBKeyRange.bound(`${prefix}\u0000`, `${prefix}\u0001`, false, true)

const practiceRow = (row: { entity: string }) => row.entity === "attempts" || row.entity === "mistakes"

function invalidateProjection(meta: AccountMeta, practice: boolean) {
  meta.projectionVersion = (meta.projectionVersion ?? 0) + 1
  if (practice) meta.practiceVersion = meta.projectionVersion
}

async function readApplied(store: IDBObjectStore, keys: Iterable<string>) {
  const rows = await Promise.all(Array.from(keys, (key) => requestResult(store.get(key) as IDBRequest<AppliedRow | undefined>)))
  const found = new Map<string, AppliedRow>()
  for (const row of rows) if (row) found.set(row.key, row)
  return found
}

function latestPending(accountId: string, allPending: PendingRow[]) {
  const pending = new Map<string, PendingRow>()
  for (const entry of allPending) {
    if (entry.accountId !== accountId) continue
    const key = logicalKey(entry.entity, entry.rowId)
    if ((pending.get(key)?.lamport ?? -1) < entry.lamport) pending.set(key, entry)
  }
  return pending
}

async function queueAppChanges(accountId: string, changes: readonly AppRow[], bootstrap = false): Promise<void> {
  if (!changes.length && !bootstrap) return
  const db = await openDatabase()
  const transaction = db.transaction([OUTBOX, ROWS, META], "readwrite")
  const outbox = transaction.objectStore(OUTBOX)
  const applied = transaction.objectStore(ROWS)
  const metadata = transaction.objectStore(META)
  const [allPending, appliedRows, savedMeta] = await Promise.all([
    requestResult(outbox.getAll() as IDBRequest<PendingRow[]>),
    readApplied(applied, changes.map((change) => rowKey(accountId, change.entity, change.rowId))),
    requestResult(metadata.get(accountMetaKey(accountId)) as IDBRequest<AccountMeta | undefined>),
  ])
  const meta = savedMeta ?? defaultMeta(accountId)
  if (bootstrap && meta.bootstrapped) return
  const pending = latestPending(accountId, allPending)
  for (const change of changes) {
    const key = rowKey(accountId, change.entity, change.rowId)
    const base = pending.get(logicalKey(change.entity, change.rowId))
    // A local edit made during the initial pull supersedes the startup snapshot.
    if (bootstrap && base) continue
    const canonical = appliedRows.get(key)
    const queued: PendingRow = {
      ...change,
      changeId: crypto.randomUUID(),
      accountId,
      expectedSeq: base?.expectedSeq ?? canonical?.seq ?? 0,
      basePayload: base?.basePayload ?? (canonical?.operation === "put" ? canonical.payload : null),
      lamport: ++meta.lamport,
      attempted: false,
      queuedAt: Date.now(),
    }
    if (base && !base.attempted) outbox.delete(base.changeId)
    outbox.put(queued)
    pending.set(logicalKey(change.entity, change.rowId), queued)
  }
  if (bootstrap) meta.bootstrapped = true
  invalidateProjection(meta, changes.some(practiceRow))
  metadata.put(meta)
  await transactionDone(transaction)
}

export async function appSyncHealth(accountId: string): Promise<{ cursor: number; head: number; pending: number; oldestPendingAt: number | null }> {
  const db = await openDatabase()
  const transaction = db.transaction([OUTBOX, META], "readonly")
  const [outbox, meta] = await Promise.all([
    requestResult(transaction.objectStore(OUTBOX).getAll() as IDBRequest<PendingRow[]>),
    requestResult(transaction.objectStore(META).get(accountMetaKey(accountId)) as IDBRequest<AccountMeta | undefined>),
  ])
  await transactionDone(transaction)
  const pending = outbox.filter((entry) => entry.accountId === accountId)
  return { cursor: meta?.cursor ?? 0, head: meta?.head ?? 0, pending: pending.length,
    oldestPendingAt: pending.length ? Math.min(...pending.map((item) => item.queuedAt)) : null }
}

export async function syncAppData(data: AppData, userId: string, deviceId = appSyncDeviceId()): Promise<AppData> {
  if (!supabase || !userId) return data
  const meta = await readMeta(userId)
  // Bootstrap against current state, without replaying every historical edit.
  if (!meta.bootstrapped) {
    await pull(userId, -1)
    await bootstrap(data, userId)
  }
  const sent = await flushAppOutbox(userId, deviceId)
  if (sent) announce("app")
  if (meta.bootstrapped || sent) {
    const cursor = meta.bootstrapped ? meta.cursor : (await readMeta(userId)).cursor
    await pull(userId, meta.bootstrapped && meta.feedVersion !== FEED_VERSION ? -1 : cursor)
  }
  return projectAppRows(data, userId)
}

async function pull(userId: string, cursor: number): Promise<void> {
  for (let pageNumber = 0; pageNumber < 100; pageNumber++) {
    const data = await readSyncPage(userId, cursor)
    if (!isRecord(data) || !Array.isArray(data.rows) || typeof data.head !== "number" || (data.mode !== "changes" && data.mode !== "snapshot"))
      throw new Error("Malformed sync_read_changes response")
    const rows = data.rows.flatMap(parseChange)
    if (rows.length !== data.rows.length) throw new Error("Malformed sync feed row")
    if (!rows.length && data.mode === "changes" && cursor === data.head) break
    cursor = data.mode === "snapshot" ? data.head : rows.reduce((value, row) => Math.max(value, row.seq), cursor)
    await persistFeedPage(userId, rows, cursor, data.head, data.mode === "snapshot")
    if (data.mode === "snapshot" || cursor >= data.head || rows.length < FEED_PAGE_SIZE) break
  }
}

function parseChange(raw: unknown): VersionedChange[] {
  // The cursor tails the shared feed, including Folio notebooks. Filter entities only when storing rows.
  if (!isRecord(raw) || typeof raw.entity !== "string" ||
    (raw.operation !== "put" && raw.operation !== "delete") ||
    typeof raw.row_id !== "string" || !raw.row_id || !Number.isSafeInteger(raw.seq) ||
    !Number.isSafeInteger(raw.lamport) || typeof raw.client_id !== "string") return []
  if (raw.operation === "put" && raw.payload == null) return []
  return [{ seq: raw.seq as number, change_id: typeof raw.change_id === "string" ? raw.change_id : "",
    client_id: raw.client_id, entity: raw.entity, row_id: raw.row_id, operation: raw.operation,
    payload: raw.payload ?? null, lamport: raw.lamport as number,
    updated_at: typeof raw.updated_at === "string" ? raw.updated_at : typeof raw.created_at === "string" ? raw.created_at : "" }]
}

async function persistFeedPage(accountId: string, changes: VersionedChange[], cursor: number, head: number, replace: boolean): Promise<void> {
  const db = await openDatabase()
  const transaction = db.transaction([ROWS, META], "readwrite")
  const rows = transaction.objectStore(ROWS)
  const metadata = transaction.objectStore(META)
  const latest = new Map<string, VersionedChange>()
  for (const change of changes) {
    if (!APP_ENTITIES.has(change.entity)) continue
    const key = rowKey(accountId, change.entity, change.row_id)
    const previous = latest.get(key)
    if (!previous || compareVersion({ lamport: previous.lamport, clientId: previous.client_id }, change) < 0) latest.set(key, change)
  }
  const [existing, savedMeta] = await Promise.all([
    replace ? undefined : readApplied(rows, latest.keys()),
    requestResult(metadata.get(accountMetaKey(accountId)) as IDBRequest<AccountMeta | undefined>),
  ])
  const meta = savedMeta ?? defaultMeta(accountId)
  // A different tab may already have processed a newer page.
  if (meta.feedVersion === FEED_VERSION && meta.cursor > cursor) return
  if (replace) rows.delete(rowRange(accountId))
  let changed = replace
  for (const [key, change] of latest) {
    const current = existing?.get(key)
    if (current && (current.seq > change.seq || compareVersion(current, change) >= 0)) continue
    rows.put({ key, accountId, entity: change.entity as Entity, rowId: change.row_id,
      operation: change.operation, payload: change.payload, seq: change.seq, lamport: change.lamport,
      clientId: change.client_id, updatedAt: change.updated_at } satisfies AppliedRow)
    changed = true
  }
  const lamport = changes.reduce((highest, change) => Math.max(highest, change.lamport), meta.lamport)
  if (changed) invalidateProjection(meta, replace || changes.some(practiceRow))
  metadata.put({ ...meta, cursor, head, feedVersion: FEED_VERSION, lamport })
  await transactionDone(transaction)
}

function compareVersion(left: Pick<AppliedRow, "lamport" | "clientId">, right: Pick<VersionedChange, "lamport" | "client_id">): number {
  if (left.lamport !== right.lamport) return left.lamport < right.lamport ? -1 : 1
  if (left.clientId === right.client_id) return 0
  return left.clientId < right.client_id ? -1 : 1
}

async function bootstrap(data: AppData, accountId: string): Promise<void> {
  const local = rowsFromAppData(data)
  const tombstones = readLegacyTombstones()
  const db = await openDatabase()
  const read = db.transaction(ROWS, "readonly")
  const rows = local.length || Object.keys(tombstones).length
    ? await requestResult(read.objectStore(ROWS).getAll(rowRange(accountId)) as IDBRequest<AppliedRow[]>)
    : []
  await transactionDone(read)
  const canonical = new Map(rows.map((row) => [logicalKey(row.entity, row.rowId), row]))
  const toQueue: AppRow[] = []
  for (const row of local) {
    const remote = canonical.get(logicalKey(row.entity, row.rowId))
    if (!remote) { toQueue.push(row); continue }
    if (legacyStamp(row) > remote.updatedAt) toQueue.push(row)
  }
  for (const [kind, entries] of Object.entries(tombstones)) {
    if (kind !== "attempts" && kind !== "mistakes" && kind !== "events") continue
    for (const [id, deletedAt] of Object.entries(entries)) {
      const remote = canonical.get(logicalKey(kind, id))
      if (!remote || remote.operation !== "delete") {
        const remoteStamp = remote?.updatedAt ?? ""
        if (!remote || deletedAt > remoteStamp) toQueue.push({ entity: kind, rowId: id, operation: "delete", payload: null })
      }
    }
  }
  await queueAppChanges(accountId, toQueue, true)
}

function readLegacyTombstones(): Record<string, Record<string, string>> {
  try {
    const value = JSON.parse(localStorage.getItem(TOMBSTONE_KEY) ?? "{}") as unknown
    return isRecord(value) ? value as Record<string, Record<string, string>> : {}
  } catch { return {} }
}

/**
 * Retention: a local tombstone only exists to hide, and bootstrap-delete, an older live copy of the row.
 * Once this bootstrapped, fully pulled account has no such copy (the server holds the delete, a newer
 * put, or never had the row), the entry can do nothing more. The server keeps its own delete rows
 * forever, so dropping the local entry cannot let a stale device resurrect the item.
 */
function pruneLegacyTombstones(tombstones: Record<string, Record<string, string>>, rows: AppliedRow[]): void {
  if (!Object.keys(tombstones).length) return
  const live = new Map(rows.filter((row) => row.operation === "put").map((row) => [logicalKey(row.entity, row.rowId), row.updatedAt]))
  let changed = false
  for (const [entity, entries] of Object.entries(tombstones)) {
    for (const [id, deletedAt] of Object.entries(entries)) {
      const updatedAt = live.get(logicalKey(entity, id))
      if (updatedAt !== undefined && deletedAt > updatedAt) continue
      delete entries[id]
      changed = true
    }
    if (!Object.keys(entries).length) {
      delete tombstones[entity]
      changed = true
    }
  }
  if (!changed) return
  try { localStorage.setItem(TOMBSTONE_KEY, JSON.stringify(tombstones)) } catch { /* the next projection retries */ }
}

/**
 * A delete is final until something newer than it lands. The projection drops any row the
 * user deleted on this device, so no stale server copy or late sync page can bring it back;
 * an undo elsewhere (a remote write stamped after the delete) still wins.
 */
function isTombstoned(entity: Entity, rowId: string, rowUpdatedAt: string, tombstones: Record<string, Record<string, string>>): boolean {
  const deletedAt = tombstones[entity]?.[rowId]
  return typeof deletedAt === "string" && deletedAt > rowUpdatedAt
}

/** Only local persistence belongs on the edit queue. Delivery runs on the sync queue. */
export async function pushAppChanges(accountId: string, changes: readonly AppRow[]): Promise<void> {
  await queueAppChanges(accountId, changes)
  announce("app")
}

/**
 * Sends everything that is due, one flusher at a time across tabs. A stale answer rebases the
 * entry into a new one, so a few passes settle a burst of concurrent edits from other devices.
 */
function flushAppOutbox(accountId: string, deviceId: string): Promise<boolean> {
  return withFlushLock(`focal-app-outbox:${accountId}`, async () => {
    for (let pass = 0; pass < 4; pass++) {
      const now = Date.now()
      const seen = new Set<string>()
      const due = (await readOutbox(accountId)).filter((entry) => {
        const key = logicalKey(entry.entity, entry.rowId)
        if (seen.has(key)) return false
        seen.add(key)
        return (entry.retryAt ?? 0) <= now
      })
      if (!due.length) return pass > 0
      await flush(due, accountId, deviceId)
    }
    return true
  })
}

function legacyStamp(row: AppRow | AppliedRow): string {
  if (row.entity === "user_state") {
    return isRecord(row.payload) && typeof row.payload.updated_at === "string" ? row.payload.updated_at : ""
  }
  if (row.entity === "events") return isRecord(row.payload) && typeof row.payload.updated_at === "string" ? row.payload.updated_at : ""
  return isRecord(row.payload) && typeof row.payload.updatedAt === "string" ? row.payload.updatedAt : ""
}

async function flush(changes: PendingRow[], accountId: string, deviceId: string): Promise<void> {
  if (!supabase) return
  const db = await openDatabase()
  const transaction = db.transaction([OUTBOX], "readwrite")
  const store = transaction.objectStore(OUTBOX)
  // An unsent edit may have been replaced since the drain read it. Never resurrect that old copy.
  changes = (await Promise.all(changes.map((change) => requestResult(store.get(change.changeId) as IDBRequest<PendingRow | undefined>))))
    .filter((change): change is PendingRow => change !== undefined)
  for (const change of changes) if (!change.attempted) store.put({ ...change, attempted: true })
  await transactionDone(transaction)
  if (!changes.length) return
  const { data, error, status } = await withSupabaseSession(accountId, () => supabase!.rpc("sync_apply_changes", {
    p_expected_user_id: accountId,
    p_changes: changes.map((change) => ({
      change_id: change.changeId, client_id: deviceId, entity: change.entity, row_id: change.rowId,
      operation: change.operation, payload: change.payload, expected_seq: change.expectedSeq,
    })),
  }))
  if (error) {
    // Network, server or auth trouble: nothing is wrong with the changes, so all of them wait.
    if (classifyFailure(status, error) !== "reject") throw error
    // The server refused something. A batch fails as a whole, so bisect it to isolate the offender; one bad row must not hold the rest of the account's edits hostage.
    if (changes.length > 1) {
      const middle = Math.floor(changes.length / 2)
      await flush(changes.slice(0, middle), accountId, deviceId)
      await flush(changes.slice(middle), accountId, deviceId)
      return
    }
    console.error("The server refused a sync change; it is held and retried later:", changes[0], error)
    const transaction = db.transaction([OUTBOX], "readwrite")
    transaction.objectStore(OUTBOX).put({ ...changes[0], attempted: true, retryAt: Date.now() + PARK_MS })
    await transactionDone(transaction)
    return
  }
  if (!isRecord(data) || !Array.isArray(data.receipts) || !Array.isArray(data.stale)) throw new Error("Malformed sync_apply_changes response")
  const acknowledged = new Map<string, number>()
  for (const item of data.receipts) {
    if (isRecord(item) && typeof item.change_id === "string") acknowledged.set(item.change_id, Number(item.seq) || 0)
  }
  await settleAcknowledged(accountId, deviceId, changes.flatMap((change) =>
    acknowledged.has(change.changeId) ? [{ change, seq: acknowledged.get(change.changeId)! }] : []))
  if (!data.stale.length) return
  const byId = new Map(changes.map((change) => [change.changeId, change]))
  for (const item of data.stale) {
    if (!isRecord(item) || typeof item.change_id !== "string") throw new Error("Malformed stale sync result")
    const stale = byId.get(item.change_id)
    if (!stale) continue
    const current = isRecord(item.current) ? parseAppliedRow(accountId, item.current) : null
    await rebaseOutbox(stale, current)
  }
}

/**
 * Receipts remove the entries and record each row at the seq the server gave it, in one
 * transaction. Without the second half, the next edit to the same row would be queued against
 * the seq before this one and come back stale from the server for no real conflict.
 */
async function settleAcknowledged(accountId: string, deviceId: string, acknowledged: Array<{ change: PendingRow; seq: number }>): Promise<void> {
  if (!acknowledged.length) return
  const db = await openDatabase()
  const transaction = db.transaction([OUTBOX, ROWS, META], "readwrite")
  const outbox = transaction.objectStore(OUTBOX)
  const rows = transaction.objectStore(ROWS)
  const metadata = transaction.objectStore(META)
  const [queued, applied, savedMeta] = await Promise.all([
    requestResult(outbox.getAll() as IDBRequest<PendingRow[]>),
    readApplied(rows, acknowledged.map(({ change }) => rowKey(accountId, change.entity, change.rowId))),
    requestResult(metadata.get(accountMetaKey(accountId)) as IDBRequest<AccountMeta | undefined>),
  ])
  const meta = savedMeta ?? defaultMeta(accountId)
  invalidateProjection(meta, acknowledged.some(({ change }) => practiceRow(change)))
  metadata.put(meta)
  const unsent = new Map(queued.filter((item) => item.accountId === accountId && !item.attempted)
    .map((item) => [rowKey(accountId, item.entity, item.rowId), item]))
  for (const { change, seq } of acknowledged) {
    outbox.delete(change.changeId)
    if (seq <= 0) continue // The feed pull will record it.
    const payload = change.operation === "put" ? change.payload : null
    const key = rowKey(accountId, change.entity, change.rowId)
    const current = applied.get(key)
    // A receipt supplies a sequence, not the server Lamport clock. The local
    // counter can be ahead after folding edits. Let the feed fill it in.
    if (!current || current.seq < seq) rows.put({ key, accountId, entity: change.entity, rowId: change.rowId,
      operation: change.operation, payload, seq, lamport: 0, clientId: deviceId,
      updatedAt: new Date().toISOString() } satisfies AppliedRow)
    // Later unsent edits to this row were made on top of this one: they build on it, not on its predecessor.
    const later = unsent.get(key)
    if (later) outbox.put({ ...later, expectedSeq: seq, basePayload: payload })
  }
  await transactionDone(transaction)
}

function parseAppliedRow(accountId: string, raw: Record<string, unknown>): AppliedRow | null {
  if (!APP_ENTITIES.has(String(raw.entity)) || (raw.operation !== "put" && raw.operation !== "delete") ||
    typeof raw.row_id !== "string" || !Number.isSafeInteger(raw.seq) || !Number.isSafeInteger(raw.lamport) || typeof raw.client_id !== "string") return null
  return { key: rowKey(accountId, String(raw.entity), raw.row_id), accountId, entity: raw.entity as Entity,
    rowId: raw.row_id, operation: raw.operation, payload: raw.payload ?? null, seq: raw.seq as number,
    lamport: raw.lamport as number, clientId: raw.client_id,
    updatedAt: typeof raw.updated_at === "string" ? raw.updated_at : "" }
}

async function rebaseOutbox(change: PendingRow, remote: AppliedRow | null): Promise<void> {
  const db = await openDatabase()
  const transaction = db.transaction([OUTBOX, ROWS, META], "readwrite")
  const outbox = transaction.objectStore(OUTBOX)
  const rows = transaction.objectStore(ROWS)
  const metadata = transaction.objectStore(META)
  const [allOutbox, metaValue] = await Promise.all([
    requestResult(outbox.getAll() as IDBRequest<PendingRow[]>),
    requestResult(metadata.get(accountMetaKey(change.accountId)) as IDBRequest<AccountMeta | undefined>),
  ])
  const unsent = allOutbox.filter((entry) => entry.changeId !== change.changeId && !entry.attempted &&
    entry.accountId === change.accountId && entry.entity === change.entity && entry.rowId === change.rowId)
    .toSorted((a, b) => a.lamport - b.lamport)
  const latest = unsent.at(-1) ?? change
  // App edits replace values: fold later unsent edits into this rebase, once, in the same transaction.
  // Recursing through the same row's entries kept recreating them indefinitely.
  outbox.delete(change.changeId)
  for (const entry of unsent) outbox.delete(entry.changeId)
  if (remote) {
    const current = await requestResult(rows.get(remote.key) as IDBRequest<AppliedRow | undefined>)
    if (!current || current.seq < remote.seq) rows.put(remote)
  }
  const meta = metaValue ?? defaultMeta(change.accountId)
  invalidateProjection(meta, practiceRow(change))
  metadata.put(meta)
  const currentPayload = remote?.operation === "put" ? remote.payload : null
  const remoteDeleted = remote?.operation === "delete"
  if (latest.operation === "delete" && remoteDeleted) {
    await transactionDone(transaction)
    return
  }
  const merged = latest.operation === "delete" ? null : mergeConcurrentValue(latest.entity, latest.rowId, latest.basePayload, latest.payload, currentPayload)
  if (latest.operation === "put" && sameValue(merged, currentPayload)) {
    await transactionDone(transaction)
    return
  }
  const rebased: PendingRow = {
    ...latest, changeId: crypto.randomUUID(), expectedSeq: remote?.seq ?? 0,
    basePayload: currentPayload, payload: merged, lamport: ++meta.lamport, attempted: false, queuedAt: Date.now(), retryAt: undefined,
  }
  outbox.put(rebased)
  metadata.put(meta)
  await transactionDone(transaction)
}

export function mergeConcurrentValue(entity: Entity, rowId: string, base: unknown, local: unknown, remote: unknown): unknown {
  if (entity === "timetable_config" && isRecord(local) && isRecord(remote)) {
    const left = migrateTimetableConfig(local)
    const right = migrateTimetableConfig(remote)
    if (left && right) {
      const holidays = mergeHolidays(migrateTimetableConfig(base)?.holidays ?? [], left.holidays, right.holidays)
      const config = isRecord(base) ? mergeObject(base, local, remote) : firstTimetable(left, right)
      return { ...config, holidays }
    }
  }
  if (entity === "user_state" && isRecord(local) && isRecord(remote)) {
    const before = isRecord(base) ? base.value : undefined
    if (["subjects", "completedSubjects", "trackedExamIds", "completedExamIds"].includes(rowId) &&
      Array.isArray(local.value) && Array.isArray(remote.value) &&
      [...(Array.isArray(before) ? before : []), ...local.value, ...remote.value].every((item) => typeof item === "string")) {
      const original = new Set(Array.isArray(before) ? before : [])
      const left = new Set(local.value)
      const right = new Set(remote.value)
      return { ...remote, value: [...new Set([...left, ...right])].filter((item) => !original.has(item) || left.has(item) && right.has(item)) }
    }
    if ((rowId === "subjectCompletionYears" || rowId === "subjectStudyScores") && isRecord(local.value) && isRecord(remote.value)) {
      return { ...remote, value: mergeObject(isRecord(before) ? before : {}, local.value, remote.value) }
    }
  }
  if (entity === "user_state" && rowId === "learning" &&
    isRecord(base) && isRecord(local) && isRecord(remote) &&
    isRecord(base.value) && isRecord(local.value) && isRecord(remote.value)) {
    return { ...remote, value: mergeLearningWorkspace(local.value as never, remote.value as never) }
  }
  if (entity === "mistakes" && isRecord(base) && isRecord(local) && isRecord(remote)) {
    const merged = mergeObject(base, local, remote)
    if (Array.isArray(local.reviewHistory) && Array.isArray(remote.reviewHistory)) {
      const reviews = new Map<string, Record<string, unknown>>()
      for (const entry of [...remote.reviewHistory, ...local.reviewHistory]) {
        if (isRecord(entry) && typeof entry.id === "string") reviews.set(entry.id, entry)
      }
      merged.reviewHistory = [...reviews.values()].sort((a, b) => Date.parse(String(a.completedAt)) - Date.parse(String(b.completedAt)) || String(a.id).localeCompare(String(b.id)))
      // ponytail: keep the newest rating's schedule; replay would require versioned scheduling rules.
      const schedule = (Date.parse(String(local.lastReviewedAt)) || 0) >= (Date.parse(String(remote.lastReviewedAt)) || 0) ? local : remote
      for (const key of ["reviewState", "intervalDays", "easeFactor", "repetitions", "lapses", "lastReviewedAt", "resolved", "dueAt"]) {
        if (key in schedule) merged[key] = schedule[key]
      }
      merged.updatedAt = (Date.parse(String(local.updatedAt)) || 0) >= (Date.parse(String(remote.updatedAt)) || 0) ? local.updatedAt : remote.updatedAt
    }
    return merged
  }
  if (entity === "user_state" && (rowId === "sacRecords" || rowId === "atarEstimates") &&
    isRecord(local) && isRecord(remote) && Array.isArray(local.value) && Array.isArray(remote.value)) {
    const merged = mergeById(isRecord(base) && Array.isArray(base.value) ? base.value : [], local.value, remote.value, rowId === "atarEstimates")
    if (merged) return { ...remote, value: merged, updated_at: String(local.updated_at) > String(remote.updated_at) ? String(local.updated_at) : String(remote.updated_at) }
  }
  if (isRecord(base) && isRecord(local) && isRecord(remote)) return mergeObject(base, local, remote)
  return sameValue(remote, base) ? local : remote
}

function firstTimetable(local: TimetableConfig, remote: TimetableConfig) {
  // Competing imports must keep the winning periods, cycle and anchor together.
  if (local.entries.length && remote.entries.length) return remote
  const timetable = local.entries.length ? local : remote
  const other = timetable === local ? remote : local
  // ponytail: a holiday alone creates a ten-day cycle anchored to that week's
  // Monday. An explicit Monday with the same defaults is indistinguishable.
  function defaultCycle(config: TimetableConfig) {
    return (config.cycleLength ?? 10) === 10 && !config.weekendTimetables && !config.dayToWeekday &&
      !config.currentDayOverride && parseLocalDate(config.day1Starts)?.getDay() === 1
  }
  if (!defaultCycle(timetable) || defaultCycle(other)) return timetable
  if (timetable.entries.some((entry) => entry?.dayLabel > (other.cycleLength ?? 10))) return timetable
  return { ...other, entries: timetable.entries }
}

function mergeHolidays(base: SchoolHoliday[], local: SchoolHoliday[], remote: SchoolHoliday[]) {
  const includes = (list: SchoolHoliday[], item: SchoolHoliday) => list.some((other) => sameValue(item, other))
  const kept = base.filter((item) => includes(local, item) && includes(remote, item))
  const removedByBoth = base.filter((item) => !includes(local, item) && !includes(remote, item))
  const localAdds = local.filter((item) => !includes(base, item))
  const remoteAdds = remote.filter((item) => !includes(base, item))
  // ponytail: holidays have no IDs. One same-name replacement on both sides
  // is a reschedule; keep the saved dates. Ambiguous edits need stable IDs.
  const independent = localAdds.filter((item) => {
    if (includes(remoteAdds, item)) return false
    const sameName = (other: SchoolHoliday) => other.name === item.name
    return ![removedByBoth, localAdds, remoteAdds].every((list) => list.filter(sameName).length === 1)
  })
  return [...kept, ...remoteAdds, ...independent].sort((a, b) => a.startDate.localeCompare(b.startDate))
}

function mergeById(base: unknown[], local: unknown[], remote: unknown[], prepend: boolean): unknown[] | undefined {
  if (![...base, ...local, ...remote].every((item) => isRecord(item) && typeof item.id === "string")) return
  const baseById = new Map(base.map((item) => [(item as Record<string, unknown>).id, item]))
  const localById = new Map(local.map((item) => [(item as Record<string, unknown>).id, item]))
  const merged = remote.flatMap((item) => {
    const id = (item as Record<string, unknown>).id
    if (!baseById.has(id) || !sameValue(item, baseById.get(id))) return [item]
    return localById.has(id) ? [localById.get(id)] : []
  })
  const remoteIds = new Set(remote.map((item) => (item as Record<string, unknown>).id))
  const added = local.filter((item) => {
    const id = (item as Record<string, unknown>).id
    return !baseById.has(id) && !remoteIds.has(id)
  })
  return prepend ? [...added, ...merged] : [...merged, ...added]
}

function mergeObject(base: Record<string, unknown>, local: Record<string, unknown>, remote: Record<string, unknown>): Record<string, unknown> {
  const merged: Record<string, unknown> = {}
  for (const key of new Set([...Object.keys(base), ...Object.keys(local), ...Object.keys(remote)])) {
    const before = base[key]
    const localValue = local[key]
    const remoteValue = remote[key]
    if (sameValue(localValue, before)) {
      if (remoteValue !== undefined) merged[key] = remoteValue
    } else if (sameValue(remoteValue, before)) {
      if (localValue !== undefined) merged[key] = localValue
    } else if (remoteValue !== undefined) merged[key] = remoteValue
  }
  return merged
}

async function readOutbox(accountId: string): Promise<PendingRow[]> {
  const db = await openDatabase()
  const transaction = db.transaction([OUTBOX], "readonly")
  const entries = await requestResult(transaction.objectStore(OUTBOX).getAll() as IDBRequest<PendingRow[]>)
  await transactionDone(transaction)
  return entries.filter((entry) => entry.accountId === accountId).toSorted((a, b) => a.lamport - b.lamport || a.queuedAt - b.queuedAt)
}

async function readMeta(accountId: string): Promise<AccountMeta> {
  const db = await openDatabase()
  const transaction = db.transaction([META], "readonly")
  const meta = await requestResult(transaction.objectStore(META).get(accountMetaKey(accountId)) as IDBRequest<AccountMeta | undefined>)
  await transactionDone(transaction)
  return meta ?? defaultMeta(accountId)
}

// Never skip the first projection in a tab. Other tabs advance this version
// atomically with row and outbox edits, even if they consumed the feed first.
const projectedVersions = new WeakMap<AppData, { accountId: string; version: number }>()

// Non-practice edits (e.g. scheduling an event) can reuse both validated collections.
const projectedPractice = new WeakMap<AppData["attempts"], { accountId: string; version: number; mistakes: AppData["mistakes"] }>()

async function projectAppRows(data: AppData, accountId: string): Promise<AppData> {
  const db = await openDatabase()
  const transaction = db.transaction([ROWS, OUTBOX, META], "readonly")
  const meta = await requestResult(transaction.objectStore(META).get(accountMetaKey(accountId)) as IDBRequest<AccountMeta>)
  const last = projectedVersions.get(data)
  const version = meta.projectionVersion ?? 0
  if (last?.accountId === accountId && last.version === version) return data
  const tombstones = readLegacyTombstones()
  const practice = projectedPractice.get(data.attempts)
  const reusePractice = practice?.accountId === accountId && practice.version === (meta.practiceVersion ?? 0) &&
    practice.mistakes === data.mistakes && !Object.keys(tombstones).length
  const rows = transaction.objectStore(ROWS)
  const [allRows, allPending] = await Promise.all([
    reusePractice
      ? Promise.all(["events", "timetable_config", "user_state"].map((entity) => {
          const range = rowRange(`${accountId}\u0000${entity}`)
          return requestResult(rows.getAll(range) as IDBRequest<AppliedRow[]>)
        })).then((groups) => groups.flat())
      : requestResult(rows.getAll(rowRange(accountId)) as IDBRequest<AppliedRow[]>),
    requestResult(transaction.objectStore(OUTBOX).getAll() as IDBRequest<PendingRow[]>),
  ])
  await transactionDone(transaction)
  // A restart can lose the debounced localStorage save. The durable outbox has
  // the newest pending value (including deletes), even with an empty snapshot.
  const pending = latestPending(accountId, allPending)
  if (meta.bootstrapped && meta.cursor >= meta.head) pruneLegacyTombstones(tombstones, allRows)
  const remote = allRows.filter((row) => !pending.has(logicalKey(row.entity, row.rowId)) &&
    !(row.operation === "put" && isTombstoned(row.entity, row.rowId, row.updatedAt, tombstones)))
  const local = Array.from(pending.values(), (row) => ({ ...row, seq: Number.MAX_SAFE_INTEGER }))
  const { data: projected, omitted } = projectRows([...remote, ...local], data, reusePractice ? data : undefined)
  if (omitted.length) console.warn("Skipped invalid synced rows:", omitted)
  // Preserve unchanged collections so remote edits don't invalidate unrelated views.
  if (sameValue(data.attempts, projected.attempts)) projected.attempts = data.attempts
  if (sameValue(data.mistakes, projected.mistakes)) projected.mistakes = data.mistakes
  if (sameValue(data.learning, projected.learning)) projected.learning = data.learning
  const result = sameValue(data, projected) ? data : projected
  projectedVersions.set(result, { accountId, version })
  if (!pending.size && !omitted.length && !Object.keys(tombstones).length) {
    projectedPractice.set(result.attempts, { accountId, version: meta.practiceVersion ?? 0, mistakes: result.mistakes })
  }
  return result
}

export function recordLocalChanges(previous: AppData, next: AppData, now = new Date().toISOString()): void {
  const changed = (["attempts", "mistakes", "events"] as const).filter((entity) => previous[entity] !== next[entity])
  if (!changed.length) return
  try {
    const raw = localStorage.getItem(TOMBSTONE_KEY)
    const tombstones = (raw ? JSON.parse(raw) : {}) as Record<string, Record<string, string>>
    for (const entity of changed) {
      tombstones[entity] ??= {}
      const previousIds = new Set(previous[entity].map((item) => item.id))
      const nextIds = new Set(next[entity].map((item) => item.id))
      for (const id of previousIds) if (!nextIds.has(id)) tombstones[entity][id] = now
      for (const id of nextIds) if (!previousIds.has(id)) delete tombstones[entity][id]
      if (!Object.keys(tombstones[entity]).length) delete tombstones[entity]
    }
    localStorage.setItem(TOMBSTONE_KEY, JSON.stringify(tombstones))
  } catch {
    // ponytail: localStorage tombstones are only a bootstrap bridge; IndexedDB is authoritative after sign-in.
  }
}
