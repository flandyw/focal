import { useEffect, useRef, useState } from "react"
import { CalendarPlus, Copy, MoreHorizontal, Play, Plus, Trash2 } from "lucide-react"
import { toast } from "sonner"
import { DiscardChangesDialog } from "./discard-changes-dialog"
import { Button } from "./ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "./ui/dropdown-menu"
import { formatStudyMinutes } from "../lib/utils"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./ui/dialog"
import { Field, FieldError, FieldGroup, FieldLabel } from "./ui/field"
import { Input } from "./ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./ui/select"
import { Textarea } from "./ui/textarea"
import { continuableToday, sessionBlocks } from "../lib/day-plan"
import { studySubjectId, studySubjectOptions } from "../lib/studySubjects"
import { isDeleted, isPaused, isRunning, studySessionSubjectSpans, type CanonicalStudySession, type StudySessionEdit, type SubjectSwitch } from "../lib/sync/sessionContract"
import { EVENT_TYPES, type CalendarEvent, type EventType } from "../lib/types"

function localTime(iso: string) {
  const date = new Date(iso)
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, -1).replace(/:00\.000$/, "").replace(/\.000$/, "")
}

export function StudySessionDialog({ session, subjects, onClose, onEdit, onDuplicate, onRemove, onConvert, onContinue, creating = false, onCreate, allowConvert = true }: {
  session: CanonicalStudySession
  creating?: boolean
  allowConvert?: boolean
  onCreate?: (patch: StudySessionEdit) => Promise<void>
  subjects: string[]
  onClose: () => void
  onEdit: (session: CanonicalStudySession, patch: StudySessionEdit) => Promise<void>
  onDuplicate: (patch: StudySessionEdit) => Promise<void>
  onRemove: (session: CanonicalStudySession) => Promise<void>
  onConvert: (session: CanonicalStudySession, events: CalendarEvent[]) => Promise<void>
  /** Pick finished study back up in the timer, keeping its time. Offered for study finished today. */
  onContinue?: (session: CanonicalStudySession) => void
}) {
  const legacy = session.metadata.legacy_metadata
  const metadata = { ...(legacy && typeof legacy === "object" && !Array.isArray(legacy) ? legacy as Record<string, unknown> : {}), ...session.metadata }
  delete metadata.legacy_metadata
  const [openedRevision] = useState(session.revision)
  const [title, setTitle] = useState(session.title)
  const [notes, setNotes] = useState(typeof metadata.description === "string" ? metadata.description : "")
  const [topics, setTopics] = useState(Array.isArray(metadata.topics) ? metadata.topics.filter((topic) => typeof topic === "string").join("\n") : "")
  // One subject at a time: a block where the subject switched is shown as one block per subject.
  const [blocks, setBlocks] = useState(() => studySessionSubjectSpans(session, sessionBlocks(session)).map((block) => ({ id: crypto.randomUUID(),
    start: localTime(block.start), end: localTime(block.end), subject: block.subjectId ? studySubjectId(block.subjectId) : "" })))
  const [action, setAction] = useState<"save" | "convert" | "duplicate">("save")
  const converting = action === "convert"
  const duplicating = action === "duplicate"
  const [eventType, setEventType] = useState<EventType>("event")
  const [location, setLocation] = useState("")
  const busyRef = useRef(false)
  const [busy, setBusy] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const actionsRef = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!confirmDelete && action === "save") return
    // The menu trigger unmounts when these actions replace the footer.
    const frame = requestAnimationFrame(() => actionsRef.current?.focus())
    return () => cancelAnimationFrame(frame)
  }, [action, confirmDelete])
  function backToEdit() {
    setConfirmDelete(false)
    setAction("save")
    setError(null)
    requestAnimationFrame(() => actionsRef.current?.focus())
  }
  const [error, setError] = useState<{ message: string; fields: string[] } | null>(null)
  const errorProps = (field: string) => error?.fields.includes(field) ? { "aria-invalid": true, "aria-describedby": "session-error" } : {}
  const [confirmingClose, setConfirmingClose] = useState(false)
  const [initial] = useState(() => JSON.stringify({ title, notes, topics, blocks, eventType, location }))
  const dirty = initial !== JSON.stringify({ title, notes, topics, blocks, eventType, location })
  function close() {
    if (busyRef.current) return
    if (dirty) setConfirmingClose(true)
    else onClose()
  }
  const options = studySubjectOptions([...subjects, ...blocks.map((block) => block.subject)])
  // Blocks are saved in time order, so a new one follows the latest end, not the last row.
  const latest = blocks.filter((block) => Number.isFinite(Date.parse(block.end))).reduce<typeof blocks[number] | undefined>((best, block) => !best || Date.parse(block.end) > Date.parse(best.end) ? block : best, undefined)
  const totalMinutes = blocks.reduce((sum, block) => sum + Math.max(0, (Date.parse(block.end) - Date.parse(block.start)) / 60_000 || 0), 0)

  function updateBlock(id: string, patch: Partial<{ start: string; end: string; subject: string }>) {
    setBlocks((current) => current.map((block) => {
      if (block.id !== id) return block
      if ((duplicating || session.started_at === null) && patch.start && Number.isFinite(Date.parse(patch.start))) {
        const duration = Date.parse(block.end) - Date.parse(block.start)
        if (duration > 0) return { ...block, ...patch, end: localTime(new Date(Date.parse(patch.start) + duration).toISOString()) }
      }
      return { ...block, ...patch }
    }))
    setError(null)
  }

  function movePlan(days: number | null) {
    const first = blocks.map((block) => Date.parse(block.start)).filter(Number.isFinite).sort((a, b) => a - b)[0]
    if (first === undefined) return
    const target = new Date()
    if (days !== null) {
      target.setDate(target.getDate() + days)
      const old = new Date(first)
      target.setHours(old.getHours(), old.getMinutes(), 0, 0)
    } else target.setSeconds(0, 0)
    const delta = target.getTime() - first
    setBlocks((current) => current.map((block) => ({ ...block,
      start: Number.isFinite(Date.parse(block.start)) ? localTime(new Date(Date.parse(block.start) + delta).toISOString()) : block.start,
      end: Number.isFinite(Date.parse(block.end)) ? localTime(new Date(Date.parse(block.end) + delta).toISOString()) : block.end })))
    setError(null)
  }

  // Validation errors carry the ids of the fields they reject so those fields can point at the message.
  const invalid = (message: string, fields: string[]) => Object.assign(new Error(message), { fields })

  function patch(): StudySessionEdit {
    if (!title.trim() || title.trim().length > 512) throw invalid("Add a title (up to 512 characters).", ["session-title"])
    if (!blocks.length || blocks.length > 100) throw new Error("Add between 1 and 100 time blocks.")
    const sorted = blocks.map((block) => {
      const start = new Date(block.start), end = new Date(block.end)
      if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) || end <= start || end.getTime() - start.getTime() > 86_400_000) {
        throw invalid("Each block needs a valid start and end, must end after it starts, and can be up to 24 hours long.", [`session-start-${block.id}`, `session-end-${block.id}`])
      }
      return { id: block.id, start: start.toISOString(), end: end.toISOString(), subject: block.subject }
    }).toSorted((a, b) => Date.parse(a.start) - Date.parse(b.start))
    const overlap = sorted.findIndex((block, index) => index > 0 && Date.parse(block.start) < Date.parse(sorted[index - 1].end))
    if (overlap > 0) throw invalid("Time blocks can’t overlap.", [`session-end-${sorted[overlap - 1].id}`, `session-start-${sorted[overlap].id}`])
    if (duplicating && sessionBlocks(session).some((original) => sorted.some((block) => Date.parse(block.start) < Date.parse(original.end) && Date.parse(block.end) > Date.parse(original.start)))) {
      throw new Error("Choose a time outside the original session.")
    }
    if (sorted.some((block) => !block.subject) && sorted.some((block) => block.subject)) throw invalid("Give every block a subject, or leave them all blank.", sorted.flatMap((block) => block.subject ? [] : [`session-subject-${block.id}`]))
    const subjectIds = [...new Set(sorted.flatMap((block) => block.subject ? [block.subject] : []))]
    const subjectSwitches = subjectIds.length > 1
      ? sorted.reduce<SubjectSwitch[]>((list, block) => list.at(-1)?.subjectId === block.subject ? list : [...list, { at: block.start, subjectId: block.subject }], [])
      : undefined
    // Touching blocks are one stretch of study; the switches already say where the subject changed.
    const merged = sorted.reduce<{ start: string; end: string }[]>((list, block) => {
      const last = list.at(-1)
      if (last && last.end === block.start) last.end = block.end
      else list.push({ start: block.start, end: block.end })
      return list
    }, [])
    const details = { ...metadata, subjectIds, subjectSwitches, description: notes.trim(), topics: [...new Set(topics.split("\n").map((topic) => topic.trim()).filter(Boolean))], schedule: duplicating || session.started_at === null ? { blocks: merged } : metadata.schedule ?? { blocks: merged } }
    return { title: title.trim(), subject_id: sorted.at(-1)?.subject || null, blocks: merged, metadata: legacy ? { ...session.metadata, ...details, legacy_metadata: details } : details }
  }

  async function submit(action: "save" | "duplicate" | "delete" | "convert") {
    if (busyRef.current) return
    busyRef.current = true
    setBusy(true)
    setError(null)
    try {
      if (!creating && session.revision !== openedRevision) throw new Error("This session was updated while you were editing. Close and reopen it before saving.")
      if (isDeleted(session) || isRunning(session) || isPaused(session)) throw new Error("This session is active or changed. Close the editor and stop its timer before editing.")
      if (action === "convert" && (session.completed || session.started_at !== null)) throw new Error("Only planned study sessions can be turned into calendar events.")
      if (action === "delete") await onRemove(session)
      else {
        const changes = patch()
        if (action === "save") {
          if (creating) {
            if (!onCreate) throw new Error("Planning is unavailable. Reopen the timer and try again.")
            await onCreate(changes)
          } else await onEdit(session, changes)
        }
        if (action === "duplicate") await onDuplicate(changes)
        if (action === "convert") {
          const now = new Date().toISOString()
          const description = [notes.trim(), topics.trim() ? `Topics:\n${topics.trim()}` : ""].filter(Boolean).join("\n\n")
          const spans = studySessionSubjectSpans({ ...session, ...changes }, changes.blocks!)
          const events = await Promise.all(spans.map(async (block, index) => {
            // ponytail: stable ids make retries safe even after reopening; one event per block preserves breaks.
            const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`focal:study-event:${session.id}:${index}`)))
            const hex = Array.from(hash.slice(0, 16), (byte) => byte.toString(16).padStart(2, "0")).join("")
            const id = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20)}`
            return {
              id,
              title: changes.title!, description: description || undefined, subjectId: block.subjectId || undefined,
              startTime: block.start, endTime: block.end, eventType, location: location.trim() || undefined,
              isFinished: false, created_at: now, updated_at: now,
            }
          }))
          await onConvert(session, events)
        }
      }
      toast({ save: creating ? "Study session planned" : "Study session updated", duplicate: "Study session duplicated", delete: "Study session deleted", convert: "Study session converted to event" }[action])
      onClose()
    } catch (e) {
      setError({ message: e instanceof Error ? e.message : "Couldn’t save that change.", fields: e instanceof Error && "fields" in e ? e.fields as string[] : [] })
    } finally { busyRef.current = false; setBusy(false) }
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open) close() }}>
      <DialogContent className="max-h-[min(90dvh,calc(100dvh-var(--keyboard-inset)-1rem))] gap-3 overflow-hidden sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{duplicating ? "Duplicate study session" : converting ? "Convert study to event" : creating ? "Plan study session" : "Edit study session"}</DialogTitle>
        </DialogHeader>
        <div className="-mx-1 min-h-0 overflow-y-auto overscroll-contain px-1 py-1">
          <DialogDescription className="mb-4">{duplicating ? "Choose a new time. The original session will stay as it is." : converting ? "Turn these details into calendar events and remove the planned study session. Each time block becomes its own event." : creating ? "Schedule one or more study blocks with breaks. You can start the same plan here or in Folio." : "Update the details, move your study to another time, or split it into blocks with breaks."}</DialogDescription>
          <fieldset disabled={busy || confirmDelete} className="min-w-0">
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="session-title">Title</FieldLabel>
              <Input autoFocus id="session-title" {...errorProps("session-title")} maxLength={512} placeholder="e.g. Organic chemistry revision" value={title} onChange={(e) => { setTitle(e.target.value); setError(null) }} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void submit(action) } }} />
            </Field>
            <div className="grid gap-3" role="group" aria-label="Time blocks">
              <p className="text-sm font-medium tabular-nums">Time blocks · {formatStudyMinutes(totalMinutes)} total</p>
              {duplicating || session.started_at === null ? <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="outline" onClick={() => movePlan(0)}>Move to today</Button>
                <Button size="sm" variant="outline" onClick={() => movePlan(1)}>Move to tomorrow</Button>
                <Button size="sm" variant="outline" onClick={() => movePlan(null)}>Move to now</Button>
              </div> : null}
              {blocks.map((block, index) => (
                <div key={block.id} className="grid gap-2 rounded-lg border p-3" role="group" aria-labelledby={`session-block-${block.id}`}>
                  <div className="flex min-h-6 items-center justify-between"><span id={`session-block-${block.id}`} className="text-xs font-medium tabular-nums">Block {index + 1}{Number.isFinite(Date.parse(block.end) - Date.parse(block.start)) && Date.parse(block.end) > Date.parse(block.start) ? <span className="font-normal text-muted-foreground"> · {formatStudyMinutes((Date.parse(block.end) - Date.parse(block.start)) / 60_000)}</span> : null}</span>{blocks.length > 1 ? <Button aria-label={`Remove block ${index + 1}`} size="icon-sm" variant="ghost" onClick={() => { setBlocks((current) => current.filter((item) => item.id !== block.id)); setError(null) }}><Trash2 /></Button> : null}</div>
                  <div className="grid min-w-0 gap-3 sm:grid-cols-2">
                    <Field className="min-w-0"><FieldLabel htmlFor={`session-start-${block.id}`}>Start</FieldLabel><Input className="min-w-0 w-full" id={`session-start-${block.id}`} {...errorProps(`session-start-${block.id}`)} type="datetime-local" step={session.started_at === null ? 60 : "0.001"} value={block.start} onChange={(e) => updateBlock(block.id, { start: e.target.value })} /></Field>
                    <Field className="min-w-0"><FieldLabel htmlFor={`session-end-${block.id}`}>End</FieldLabel><Input className="min-w-0 w-full" id={`session-end-${block.id}`} {...errorProps(`session-end-${block.id}`)} type="datetime-local" step={session.started_at === null ? 60 : "0.001"} value={block.end} onChange={(e) => updateBlock(block.id, { end: e.target.value })} /></Field>
                  </div>
                  <Field className="min-w-0">
                    <FieldLabel htmlFor={`session-subject-${block.id}`}>Subject</FieldLabel>
                    <Select items={[{ value: "__none", label: "No subject" }, ...options.map((option) => ({ value: option.id, label: option.name }))]} value={block.subject || "__none"} onValueChange={(value) => updateBlock(block.id, { subject: !value || value === "__none" ? "" : value })}>
                      <SelectTrigger id={`session-subject-${block.id}`} {...errorProps(`session-subject-${block.id}`)} className="w-full"><SelectValue /></SelectTrigger>
                      <SelectContent><SelectItem value="__none">No subject</SelectItem>{options.map((option) => <SelectItem key={option.id} value={option.id}>{option.name}</SelectItem>)}</SelectContent>
                    </Select>
                  </Field>
                  <div className="flex flex-wrap gap-1" role="group" aria-label={`Block ${index + 1} duration`}>
                    {[15, 25, 30, 45, 60, 90, 120, 180].map((minutes) => <Button key={minutes} size="sm" aria-pressed={Date.parse(block.end) - Date.parse(block.start) === minutes * 60_000} variant={Date.parse(block.end) - Date.parse(block.start) === minutes * 60_000 ? "secondary" : "outline"} disabled={!Number.isFinite(Date.parse(block.start))} onClick={() => updateBlock(block.id, { end: localTime(new Date(Date.parse(block.start) + minutes * 60_000).toISOString()) })}>{minutes}m</Button>)}
                  </div>
                </div>
              ))}
              <Button variant="outline" disabled={blocks.length >= 100 || !latest} onClick={() => {
                if (!latest) return
                const start = Date.parse(latest.end) + 15 * 60_000
                setBlocks((current) => [...current, { id: crypto.randomUUID(), start: localTime(new Date(start).toISOString()), end: localTime(new Date(start + 30 * 60_000).toISOString()), subject: latest.subject }])
              }}><Plus />Add time block</Button>
            </div>
            <details className="grid gap-3" open={Boolean(metadata.description || (Array.isArray(metadata.topics) && metadata.topics.length))}>
              <summary className="cursor-pointer py-2 text-sm font-medium">Notes and topics</summary>
            <Field><FieldLabel htmlFor="session-notes">Notes <span className="text-muted-foreground">(optional)</span></FieldLabel><Textarea id="session-notes" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
            <Field><FieldLabel htmlFor="session-topics">Topics <span className="text-muted-foreground">(one per line)</span></FieldLabel><Textarea id="session-topics" rows={3} value={topics} onChange={(e) => setTopics(e.target.value)} /></Field>
            </details>
            {converting ? <div className="grid gap-3 sm:grid-cols-2">
              <Field><FieldLabel htmlFor="session-event-type">Event type</FieldLabel><Select items={EVENT_TYPES} value={eventType} onValueChange={(value) => value && setEventType(value as EventType)}><SelectTrigger id="session-event-type" className="w-full"><SelectValue /></SelectTrigger><SelectContent>{EVENT_TYPES.map((item) => <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>)}</SelectContent></Select></Field>
              <Field><FieldLabel htmlFor="session-location">Location <span className="text-muted-foreground">(optional)</span></FieldLabel><Input id="session-location" autoComplete="off" value={location} onChange={(e) => setLocation(e.target.value)} /></Field>
            </div> : null}
          </FieldGroup>
        </fieldset>
        </div>
        {error ? <FieldError id="session-error">{error.message}</FieldError> : null}
        <DialogFooter className="shrink-0 flex-row flex-wrap items-center justify-end gap-1.5 border-t py-3 max-sm:gap-1 max-sm:px-3 max-sm:*:px-2">
          {confirmDelete ? <>
            <p className="w-full text-sm" role="alert">Delete this session and all its time blocks?</p>
            <Button ref={actionsRef} disabled={busy} variant="outline" onClick={backToEdit}>Keep session</Button>
            <Button disabled={busy} variant="destructive" onClick={() => void submit("delete")}><Trash2 />Delete</Button>
          </> : <>
            {creating ? null : converting || duplicating ? (
              <Button ref={actionsRef} className="mr-auto" disabled={busy} variant="ghost" onClick={backToEdit}><span>Back<span className="max-sm:sr-only"> to study</span></span></Button>
            ) : (
              <DropdownMenu>
                <DropdownMenuTrigger ref={actionsRef} render={<Button aria-label="More session actions" title="More session actions" className="mr-auto" disabled={busy} size="icon" variant="outline" />}><MoreHorizontal /></DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="w-auto">
                  {onContinue && continuableToday(session) ? <DropdownMenuItem onClick={() => dirty ? setError({ message: "Save your changes before continuing this session.", fields: [] }) : onContinue(session)}><Play />Continue</DropdownMenuItem> : null}
                  <DropdownMenuItem onClick={() => setAction("duplicate")}><Copy />Duplicate…</DropdownMenuItem>
                  {allowConvert && !session.completed && session.started_at === null ? <DropdownMenuItem onClick={() => setAction("convert")}><CalendarPlus />Convert to event</DropdownMenuItem> : null}
                  <DropdownMenuSeparator />
                  <DropdownMenuItem variant="destructive" onClick={() => setConfirmDelete(true)}><Trash2 />Delete session…</DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
            <Button disabled={busy} variant="outline" onClick={close}>Cancel</Button>
            <Button disabled={busy} onClick={() => void submit(action)}>{busy ? "Saving…" : duplicating ? "Plan copy" : converting ? <span>Convert<span className="max-sm:sr-only"> to event</span></span> : creating ? "Plan session" : <span>Save<span className="max-sm:sr-only"> changes</span></span>}</Button>
          </>}
        </DialogFooter>
      </DialogContent>
      <DiscardChangesDialog open={confirmingClose} onKeep={() => setConfirmingClose(false)} onDiscard={onClose} />
    </Dialog>
  )
}
