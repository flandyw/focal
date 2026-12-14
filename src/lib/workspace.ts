import type { User } from "@supabase/supabase-js"

// A document keeps one owner for its entire lifetime. Even delayed writes from
// a closing tab use that owner's keys. The original snapshot stays in place.
export let workspaceUser: User | null = null
let originalOwner: string | null = null

export function openWorkspace(user: User | null, owner: string | null) {
  workspaceUser = user
  originalOwner = owner
}

export function workspaceKey(key: string, account = workspaceUser?.id ?? null) {
  return account === originalOwner ? key : `${key}:${account ?? "guest"}`
}
