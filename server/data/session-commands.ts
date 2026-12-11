import {
  parseCanonicalStudySession,
  parseStudySessionMutationResult,
  type StudySessionCommand,
  type StudySessionMutationResult,
} from "../../src/lib/sync/sessionContract.js"
import { isRecord, DEVICE_ID, mutate } from "./snapshot.js"

type Command = Omit<StudySessionCommand, "mutation_id" | "device_id" | "app">

// Allocate once per operation so an authentication retry is idempotent.
function prepare(command: Command) {
  const mutation_id = crypto.randomUUID()
  return (userId: string) => ({
    ...command,
    mutation_id,
    device_id: DEVICE_ID,
    app: "examtrack",
    expected_user_id: userId,
  })
}

/** The app's atomic merge RPC preserves all sources if any revision changed. */
export async function mergeSessions(command: Command, sources: { id: string; revision: number }[]) {
  const payload = prepare(command)
  const result = await mutate("study_session_merge", (userId) => ({
    p_command: payload(userId),
    p_sources: sources,
  }))
  if (
    !isRecord(result) ||
    !Array.isArray(result.sessions) ||
    result.sessions.length !== sources.length ||
    result.sessions.some((session) => !parseCanonicalStudySession(session))
  )
    throw new Error("Could not confirm the merge. Read the sessions before retrying.")
  return result
}

/** One study-session command. Lifecycle commands carry no timing, so the server stamps them at receipt. */
export async function sessionCommand(command: Command): Promise<StudySessionMutationResult> {
  const payload = prepare(command)
  const data = await mutate("study_session_mutate", (userId) => ({
    p_command: payload(userId),
  }))
  const result = parseStudySessionMutationResult(data)
  if (!result) throw new Error("Malformed study_session_mutate response")
  if (!result.applied)
    throw new Error(`The server did not apply that session change (${result.reason ?? "unknown reason"}).`)
  return result
}
