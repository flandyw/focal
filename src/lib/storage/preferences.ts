import { openFocalDatabase } from "./database"

let writeLock: Promise<unknown> = Promise.resolve()

function withWriteLock<T>(operation: () => Promise<T>): Promise<T> {
  const result = writeLock.then(operation, operation)
  writeLock = result.catch((error: unknown) => {
    console.error("Failed to persist preference:", error)
  })
  return result
}

export async function readPreference(key: string): Promise<string | null> {
  const database = await openFocalDatabase()
  const [row] = await database.select<{ value: string }[]>("select value from preferences where key = $1", [key])
  if (!row) return null
  try {
    const parsed = JSON.parse(row.value) as unknown
    return typeof parsed === "string" ? parsed : null
  } catch {
    return null
  }
}

export function persistPreference(key: string, value: string, syncable: boolean): Promise<void> {
  return withWriteLock(async () => {
    const database = await openFocalDatabase()
    await database.execute(
      `insert into preferences (key, value, syncable, updated_at)
       values ($1, $2, $3, $4)
       on conflict (key) do update set
         value = excluded.value,
         syncable = excluded.syncable,
         updated_at = excluded.updated_at`,
      [key, JSON.stringify(value), syncable ? 1 : 0, new Date().toISOString()],
    )
  })
}

export function removePreference(key: string): Promise<void> {
  return withWriteLock(async () => {
    await (await openFocalDatabase()).execute("delete from preferences where key = $1", [key])
  })
}
