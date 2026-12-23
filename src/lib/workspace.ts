import type { User } from "@supabase/supabase-js"

/** The id of a just-deleted account whose local copy the next startup must erase. */
export const ERASE_ACCOUNT_KEY = "focal:erase-account"

// A document keeps one owner for its entire lifetime. Even delayed writes from
// a closing tab use that owner's keys. The original snapshot stays in place.
// null is a confirmed guest. An unavailable session opens guest keys while auth reconnects.
export let workspaceUser: User | null | undefined = null
let originalOwner: string | null = null

export function openWorkspace(user: User | null | undefined, owner: string | null) {
  workspaceUser = user
  originalOwner = owner
}

export function workspaceKey(key: string, account = workspaceUser?.id ?? null) {
  return account === originalOwner ? key : `${key}:${account ?? "guest"}`
}
