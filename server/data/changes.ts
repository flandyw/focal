import { diffAppData, projectRows, rowsFromAppData, sameValue, type AppRow } from "../../src/lib/app-rows.js"
import { migrateAppData, type AppData } from "../../src/lib/exam-data.js"
import { withStoplightProgress } from "../../src/lib/stoplight.js"
import { type Row, snapshot, project, isRecord, DEVICE_ID, mutate, rowKey } from "./snapshot.js"

const MAX_PASSES = 5

/** Both bulk and single edits use the same optimistic concurrency protocol. */
async function applyChanges(changes: AppRow[], rows: ReadonlyMap<string, Row>) {
  const keys = new Map<string, string>()
  const payload = changes.map((change) => {
    const id = crypto.randomUUID()
    const key = rowKey(change.entity, change.rowId)
    keys.set(id, key)
    return {
      change_id: id,
      client_id: DEVICE_ID,
      entity: change.entity,
      row_id: change.rowId,
      operation: change.operation,
      payload: change.payload,
      expected_seq: rows.get(key)?.seq ?? 0,
    }
  })
  const result = await mutate("sync_apply_changes", (userId) => ({ p_expected_user_id: userId, p_changes: payload }))
  if (!isRecord(result) || !Array.isArray(result.stale)) throw new Error("Malformed sync_apply_changes response")
  const stale = new Set<string>()
  for (const item of result.stale) {
    const key = isRecord(item) && typeof item.change_id === "string" ? keys.get(item.change_id) : undefined
    if (!key) throw new Error("Could not confirm the write. Read the records before retrying.")
    stale.add(key)
  }
  return stale
}

/**
 * Read, edit, validate, write. Each row is written only if it is still at the version that was
 * read (`expected_seq`), so an edit made in the app in between is never overwritten: the stale rows
 * are re-read and the edit is applied to them again. `edit` must therefore be a pure function of the
 * data it is given, and ids it creates must be made by the caller, not inside it.
 */
export async function updateApp(edit: (data: AppData) => AppData): Promise<AppData> {
  let only: Set<string> | null = null
  for (let pass = 0; pass < MAX_PASSES; pass++) {
    const rows = await snapshot(pass > 0)
    const before = project(rows)
    // Evidence from the edit (a review, a new mistake) moves the stoplight in the same write, as in the app.
    const after = withStoplightProgress(edit(before))
    // The apps run this same check on every synced row; an invalid one would break them all.
    if (!migrateAppData(after)) throw new Error("That change would leave Focal data invalid, so nothing was saved.")
    const changes = diffAppData(before, after).filter(
      (change) => !only || only.has(rowKey(change.entity, change.rowId)),
    )
    if (!changes.length) return after
    only = await applyChanges(changes, rows)
    if (!only.size) return after
  }
  throw new Error("Focal data kept changing while saving. Try again.")
}

/** Raw rows retain their sequence so advanced clients can make one conditional edit without replacing an account. */
export async function readAppRecords() {
  return [...(await snapshot()).values()].filter(
    (row) =>
      row.operation === "put" &&
      ["attempts", "mistakes", "events", "user_state", "timetable_config"].includes(row.entity),
  )
}

export async function editAppRecord(change: AppRow & { expectedSeq: number; dryRun: boolean }) {
  const rows = await snapshot(true)
  const key = rowKey(change.entity, change.rowId)
  const previous = rows.get(key)
  if ((previous?.seq ?? 0) !== change.expectedSeq)
    throw new Error("Record changed. Read list_app_records again before editing.")
  const candidate = new Map(rows)
  candidate.set(key, { ...change, seq: change.expectedSeq })
  const projected = projectRows(candidate.values())
  if (projected.omitted.length > projectRows(rows.values()).omitted.length)
    throw new Error("Invalid app record. Nothing was saved.")
  // Reject unknown setting keys, mismatched ids and values that projection would silently discard or normalise.
  const canonical = rowsFromAppData(projected.data).find(
    (row) => row.entity === change.entity && row.rowId === change.rowId,
  )
  if (
    change.operation === "put" &&
    (!canonical || !sameValue(JSON.parse(JSON.stringify(canonical.payload)), change.payload))
  )
    throw new Error("Payload must match the app's canonical row format. Read list_app_records for examples.")
  if (change.dryRun) return { dryRun: true, before: previous ?? null, after: change }
  const stale = await applyChanges([change], rows)
  if (stale.size) throw new Error("Record changed. Read list_app_records again before editing.")
  return { applied: true }
}
