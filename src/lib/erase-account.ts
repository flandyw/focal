import { legacyAppOwner, OWNER_KEY, openDatabase as openAppSync } from "./app-sync"
import { openDatabase as openChats } from "./chat-history"
import { PUSH_OWNER_KEY } from "./notification-preferences"
import { requestResult, transactionDone } from "./outbox"
import { openRecovery } from "./recovery"
import { openOutboxDatabase as openSessions } from "./study-session-sync"
import { ERASE_ACCOUNT_KEY } from "./workspace"

const OTHER_WORKSPACE = /:guest$|[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}/i

/**
 * Removes a deleted account's copy from this device, keeping guest work and other accounts.
 * Runs at startup, because a closing page still autosaves. A failure keeps the marker for next time.
 * shortcut: another tab closing after this has run can leave its last snapshot; rerun if that matters.
 */
export async function eraseDeletedAccount(id: string) {
  const legacy = await legacyAppOwner() === id
  // Without its owner marker, a guest would open the legacy keys instead of their own.
  if (legacy) localStorage.setItem(OWNER_KEY, id)
  const keep = [OWNER_KEY, ERASE_ACCOUNT_KEY, PUSH_OWNER_KEY]
  for (const key of Object.keys(localStorage)) {
    if (keep.includes(key)) continue
    // The original owner's keys have no account suffix.
    if (key.includes(id) || (legacy && /^(examtrack|focal)[:.]/.test(key) && !OTHER_WORKSPACE.test(key))) localStorage.removeItem(key)
  }
  for (const open of [openAppSync, openSessions, openRecovery, openChats]) {
    const db = await open()
    const transaction = db.transaction([...db.objectStoreNames], "readwrite")
    const done = transactionDone(transaction)
    await Promise.all([...db.objectStoreNames].map(async (name) => {
      const store = transaction.objectStore(name)
      const [keys, rows] = await Promise.all([requestResult(store.getAllKeys()), requestResult(store.getAll() as IDBRequest<{ accountId?: string; owner?: string }[]>)])
      keys.forEach((key, index) => {
        if (JSON.stringify([key, rows[index].accountId, rows[index].owner]).includes(id)) store.delete(key)
      })
    }))
    await done
  }
  localStorage.removeItem(ERASE_ACCOUNT_KEY)
}
