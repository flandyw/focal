import { useEffect, useState } from "react"
import { toast } from "sonner"
import type { AppData } from "../lib/exam-data"
import { deleteRecovery, downloadRecovery, listRecovery, recoveryCounts, recoverySessionCandidates, restoreMissing, validateRecovery, type RecoveryEntry } from "../lib/recovery"
import type { CanonicalStudySession } from "../lib/sync/sessionContract"
import { Button } from "./ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./ui/dialog"
import { FieldError } from "./ui/field"
import { Label } from "./ui/label"
import { NativeSelect, NativeSelectOption } from "./ui/native-select"

const created = (entry: RecoveryEntry) => new Date(entry.createdAt).toLocaleString("en-AU")

export function RecoveryPanel({ owner, data, sessions, error, onBackup, onRestore }: { owner: string | null; data: AppData; sessions: CanonicalStudySession[]; error: string | null; onBackup: () => Promise<void>; onRestore: (entry: RecoveryEntry, replace: boolean) => Promise<void> }) {
  const [entries, setEntries] = useState<RecoveryEntry[]>([])
  const [loadError, setLoadError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [selected, setSelected] = useState<RecoveryEntry | null>(null)
  const [replace, setReplace] = useState(false)
  const [forgetting, setForgetting] = useState<RecoveryEntry | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [revision, setRevision] = useState(0)
  useEffect(() => {
    const refresh = () => setRevision((value) => value + 1)
    window.addEventListener("focal:recovery-changed", refresh)
    return () => window.removeEventListener("focal:recovery-changed", refresh)
  }, [])
  useEffect(() => {
    if (!owner) return
    let active = true
    void listRecovery(owner).then((entries) => { if (active) { setEntries(entries); setLoadError(null); setLoading(false) } }).catch((error: unknown) => { if (active) { setLoadError(error instanceof Error ? error.message : "Could not load recovery history."); setLoading(false) } })
    return () => { active = false }
  }, [owner, revision])
  async function run(action: () => Promise<void>) {
    setBusy(true); setActionError(null)
    try { await action(); setRevision((value) => value + 1) }
    catch (error) { setActionError(error instanceof Error ? error.message : "Could not complete that action.") }
    finally { setBusy(false) }
  }
  const current = recoveryCounts(data)
  const restored = selected ? recoveryCounts(replace ? selected.data : restoreMissing(data, selected.data)) : null
  const changes = restored && Object.entries(restored).filter(([key, value]) => value > current[key as keyof typeof current])
  const sessionCount = selected ? recoverySessionCandidates(selected, sessions).length : 0
  return <div className="grid gap-4 border-t py-5">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0 flex-1 basis-full sm:basis-80">
        <h3 className="font-medium">Recovery history</h3>
        <p className="mt-1 max-w-[65ch] text-sm text-muted-foreground">Focal keeps up to 14 backups on this device. It also keeps up to 100 groups of deleted records for 30 days.</p>
      </div>
      <Button variant="secondary" disabled={!owner || busy} onClick={() => void run(async () => { await onBackup(); toast.success("Dated backup saved") })}>Back up now</Button>
    </div>
    <FieldError>{error ?? loadError ?? actionError}</FieldError>
    {!owner ? <p className="text-sm text-muted-foreground">Sign in to view recovery history for your account.</p> : loading ? <p role="status" className="text-sm text-muted-foreground">Loading recovery history…</p> : <>
      {loadError ? <Button className="w-fit" size="sm" variant="outline" onClick={() => { setLoading(true); setLoadError(null); setRevision((value) => value + 1) }}>Try again</Button> : null}
      {/* Until a load succeeds, an empty list doesn't mean there is nothing to recover. */}
      {loadError && !entries.length ? null : (["deleted", "backup"] as const).map((kind) => <section key={kind} className="grid min-w-0 gap-2 border-t pt-4" aria-label={kind === "deleted" ? "Recently deleted" : "Dated backups"}>
        <h4 className="text-sm font-medium">{kind === "deleted" ? "Recently deleted" : "Dated backups"}</h4>
        {!entries.some((entry) => entry.kind === kind) ? <p className="rounded-md bg-muted px-3 py-2 text-sm text-muted-foreground">{kind === "deleted" ? "No deleted records to recover." : "No dated backups yet. Select Back up now to save the first one."}</p> : <ul className="divide-y">
          {entries.filter((entry) => entry.kind === kind).map((entry) => <li key={entry.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-2">
            <div className="min-w-0 flex-1 basis-full wrap-anywhere xl:basis-48">
              <p className="text-sm font-medium">{entry.label}</p>
              <time dateTime={entry.createdAt} className="block text-xs text-muted-foreground">{created(entry)}</time>
              {kind === "deleted" ? <p className="mt-1 text-xs text-muted-foreground">{[entry.data.attempts[0]?.title, entry.data.mistakes[0]?.question, entry.data.sacRecords[0]?.title, entry.data.events[0]?.title, entry.data.learning.tasks[0]?.title, entry.data.learning.curriculumAreas[0]?.name, entry.data.learning.goals[0] && "Score goal", entry.sessions[0]?.title].filter(Boolean).join(" · ")}</p> : null}
            </div>
            <div className="flex flex-wrap items-center gap-1">
              <Button size="sm" variant="secondary" disabled={busy} aria-label={`Preview restore of ${entry.label} from ${created(entry)}`} onClick={() => { try { setSelected(validateRecovery(entry)); setReplace(false); setActionError(null) } catch (error) { setActionError(error instanceof Error ? error.message : "Could not read this copy.") } }}>Preview restore</Button>
              {kind === "backup" ? <Button size="sm" variant="ghost" disabled={busy} aria-label={`Export ${entry.label} from ${created(entry)}`} onClick={() => void run(async () => { if (await downloadRecovery(validateRecovery(entry))) toast.success("Backup exported") })}>Export</Button> : null}
              <Button size="sm" variant="ghost" disabled={busy} aria-label={`Permanently remove ${entry.label} from ${created(entry)}`} onClick={() => setForgetting(entry)}>Remove copy</Button>
            </div>
          </li>)}
        </ul>}
      </section>)}
    </>}
    <Dialog open={!!selected} onOpenChange={(open) => { if (!open && !busy) setSelected(null) }}>
      <DialogContent><DialogHeader><DialogTitle>{replace ? "Restore this backup?" : "Restore missing records?"}</DialogTitle><DialogDescription>{replace ? "This replaces app records, results, subjects and preferences with this backup. Existing study sessions are kept." : "Existing records and settings stay as they are."} A safety backup is saved first. Timers are not restarted; saved time blocks are recovered as regular study sessions with new IDs.</DialogDescription></DialogHeader>
        {selected?.kind === "backup" ? <div className="grid gap-2"><Label htmlFor="recovery-mode">Restore mode</Label><NativeSelect id="recovery-mode" disabled={busy} value={replace ? "replace" : "missing"} onChange={(event) => setReplace(event.target.value === "replace")}><NativeSelectOption value="missing">Restore missing records</NativeSelectOption><NativeSelectOption value="replace">Replace app data with this backup</NativeSelectOption></NativeSelect></div> : null}
        {replace && restored ? <table className="w-full text-left text-sm tabular-nums"><thead><tr><th className="py-1 font-medium">Records</th><th className="py-1 font-medium">Now</th><th className="py-1 font-medium">After restore</th></tr></thead><tbody>{Object.entries(restored).map(([key, value]) => <tr key={key}><th className="py-1 font-normal">{key}</th><td>{current[key as keyof typeof current]}</td><td>{value}</td></tr>)}</tbody></table> : <ul className="grid gap-2 text-sm">{changes?.map(([key, value]) => <li key={key}>{value - current[key as keyof typeof current]} {value - current[key as keyof typeof current] === 1 ? key.replace(/s$/, "") : key}</li>)}</ul>}
        {sessionCount ? <p className="text-sm">{sessionCount} study session{sessionCount === 1 ? "" : "s"} to recover</p> : null}
        {!replace && !changes?.length && !sessionCount ? <p className="text-sm text-muted-foreground">All records in this copy are already present.</p> : null}
        <FieldError>{actionError}</FieldError>
        <DialogFooter><Button variant="ghost" disabled={busy} onClick={() => setSelected(null)}>Cancel</Button><Button disabled={busy || !selected || (!replace && !changes?.length && !sessionCount)} onClick={() => void run(async () => { await onRestore(selected!, replace); setSelected(null); toast.success(replace ? "Backup restored" : "Missing records restored") })}>{busy ? "Restoring…" : replace ? "Back up and replace" : "Restore missing records"}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
    <Dialog open={!!forgetting} onOpenChange={(open) => { if (!open && !busy) setForgetting(null) }}><DialogContent><DialogHeader><DialogTitle>Permanently remove this recovery copy?</DialogTitle><DialogDescription>Your current data stays as it is. This copy will no longer be available for recovery.</DialogDescription></DialogHeader><FieldError>{actionError}</FieldError><DialogFooter><Button variant="ghost" disabled={busy} onClick={() => setForgetting(null)}>Keep copy</Button><Button variant="destructive" disabled={busy} onClick={() => void run(async () => { await deleteRecovery(owner!, forgetting!.id); setForgetting(null) })}>Remove copy</Button></DialogFooter></DialogContent></Dialog>
  </div>
}
