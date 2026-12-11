import { useEffect, useRef, useState } from "react"
import { Check, ClipboardCheck, ClipboardCopy, Upload } from "lucide-react"
import { toast } from "sonner"

import { Button } from "./ui/button"
import { Checkbox } from "./ui/checkbox"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./ui/dialog"
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "./ui/field"
import { Label } from "./ui/label"
import { Textarea } from "./ui/textarea"
import { DiscardChangesDialog } from "./discard-changes-dialog"
import { buildChatbotImportPrompt, parseIcsEvents, parseTextEventResponse, type TextEventDraft } from "../lib/calendarImport"
import { localDate } from "../lib/local-date"
import { VCE_SUBJECTS } from "../lib/types"

/** Events become calendar events; study sessions become dated study tasks. */
export function CalendarChatbotImportDialog({ open, subjects, onOpenChange, onImport }: {
  open: boolean
  subjects: string[]
  onOpenChange: (open: boolean) => void
  onImport: (drafts: TextEventDraft[]) => Promise<void>
}) {
  const [text, setText] = useState("")
  const [drafts, setDrafts] = useState<TextEventDraft[] | null>(null)
  const [counts, setCounts] = useState({ rejectedCount: 0, duplicateCount: 0, recurringCount: 0, expandedCount: 0, pastRecurringCount: 0 })
  const [skipped, setSkipped] = useState<Set<number>>(new Set())
  const [error, setError] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const copiedTimer = useRef<number | null>(null)
  const [saving, setSaving] = useState(false)
  const savingRef = useRef(false)
  const [manualPrompt, setManualPrompt] = useState<string | null>(null)
  const copyingRef = useRef(false)
  // Bumped on close so a clipboard result that lands afterwards is ignored.
  const copyAttempt = useRef(0)
  const [copying, setCopying] = useState(false)
  const [confirming, setConfirming] = useState<"close" | "back" | null>(null)
  const [imported, setImported] = useState<Set<number>>(new Set())
  const fileInput = useRef<HTMLInputElement>(null)
  const [fromFile, setFromFile] = useState(false)
  const [readingFile, setReadingFile] = useState(false)
  const [fileError, setFileError] = useState<string | null>(null)
  useEffect(() => () => { if (copiedTimer.current) window.clearTimeout(copiedTimer.current) }, [])
  const importSubjects = subjects.map((name) => ({ id: name, name, shortCode: name }))
  const prompt = buildChatbotImportPrompt(importSubjects, [])
  const chosen = drafts?.map((draft, index) => ({ draft, index })).filter(({ index }) => !skipped.has(index) && !imported.has(index)) ?? []

  function close() {
    if (saving || readingFile) return
    // An unsaved preview (including an .ics file with no typed text) is worth confirming too.
    if (text.trim() || drafts) setConfirming("close")
    else {
      setDrafts(null)
      setFromFile(false)
      setFileError(null)
      setError(null)
      closeDialog()
    }
  }

  function closeDialog() {
    copyAttempt.current++
    if (copiedTimer.current) window.clearTimeout(copiedTimer.current)
    copyingRef.current = false
    setCopying(false)
    setCopied(false)
    setManualPrompt(null)
    onOpenChange(false)
  }

  async function copyPrompt() {
    if (copyingRef.current) return
    copyingRef.current = true
    const attempt = ++copyAttempt.current
    setCopying(true)
    if (copiedTimer.current) window.clearTimeout(copiedTimer.current)
    setCopied(false)
    try {
      await navigator.clipboard.writeText(prompt)
      if (attempt !== copyAttempt.current) return
      setCopied(true)
      setManualPrompt(null)
      copiedTimer.current = window.setTimeout(() => setCopied(false), 2000)
    } catch {
      if (attempt !== copyAttempt.current) return
      setManualPrompt(prompt)
      toast.error("Couldn’t copy automatically. Select the prompt below and copy it manually.")
    } finally {
      if (attempt === copyAttempt.current) {
        copyingRef.current = false
        setCopying(false)
      }
    }
  }
  /** Formats both endpoints, with the year on each when either falls outside this year (e.g. a range crossing New Year). */
  const days = (start: string, end = start) => {
    const year = ![start, end].every((date) => date.startsWith(String(new Date().getFullYear())))
    return [start, end].map((date) => new Date(`${date}T00:00:00`).toLocaleDateString("en-AU", { weekday: "short", day: "numeric", month: "short", year: year ? "numeric" : undefined }))
  }

  function previewTime(draft: TextEventDraft) {
    if (draft.allDay && draft.endDate) {
      const last = localDate(new Date(new Date(`${draft.endDate}T00:00:00`).getTime() - 1))
      const [from, to] = days(draft.date, last)
      return `${from}${last === draft.date ? "" : ` – ${to}`} · All day`
    }
    if (draft.startTimestamp !== undefined) {
      // Same end instant the calendar saves: start + duration, shown in local time.
      const end = new Date(draft.startTimestamp + draft.durationMinutes * 60_000)
      const endDate = localDate(end)
      const [from, to] = days(draft.date, endDate)
      return `${from} ${draft.startTime} – ${endDate === draft.date ? "" : `${to} `}${end.toTimeString().slice(0, 5)}`
    }
    const [from, to] = days(draft.date, draft.endDate)
    return draft.endDate ? `${from} ${draft.startTime} – ${to} ${draft.startTime}` : `${from} · ${draft.startTime} · ${draft.durationMinutes}m`
  }

  function showPreview({ drafts: parsed, rejectedCount, duplicateCount, recurringCount = 0, expandedCount = 0, pastRecurringCount = 0 }: ReturnType<typeof parseTextEventResponse> & Partial<Pick<ReturnType<typeof parseIcsEvents>, "recurringCount" | "expandedCount" | "pastRecurringCount">>, fromFile: boolean) {
    setDrafts(parsed)
    setCounts({ rejectedCount, duplicateCount, recurringCount, expandedCount, pastRecurringCount })
    setSkipped(new Set())
    setImported(new Set())
    setError(null)
    setFileError(null)
    setFromFile(fromFile)
  }

  async function readFile(file: File) {
    setReadingFile(true)
    setFileError(null)
    try {
      const parsed = parseIcsEvents(await file.text(), importSubjects.map((subject) => ({ ...subject, shortCode: VCE_SUBJECTS.find(({ name }) => name === subject.name)?.shortCode ?? subject.shortCode })))
      if (parsed.drafts.length) showPreview(parsed, true)
      else setFileError(parsed.rejectedCount
        ? `Skipped ${parsed.rejectedCount} invalid event${parsed.rejectedCount === 1 ? "" : "s"}, so there's nothing to import. Each event needs a title and a start date.`
        : parsed.pastRecurringCount
          ? "This file’s repeating events have no dates from today onward, so there’s nothing to import."
          : "This .ics file has no events to import.")
    } catch {
      setFileError("Couldn’t read this calendar file. Try choosing the .ics file again.")
    } finally {
      setReadingFile(false)
    }
  }

  function review() {
    try {
      const parsed = parseTextEventResponse(text, importSubjects, [])
      if (!parsed.drafts.length) throw new Error("none")
      showPreview(parsed, false)
    } catch {
      setDrafts(null)
      setError("Couldn’t find any valid items in that reply. Paste the chatbot’s full JSON. Each item needs a title, a YYYY-MM-DD date, and an HH:mm start time.")
    }
  }

  async function add() {
    if (savingRef.current || !chosen.length) return
    savingRef.current = true
    setSaving(true)
    setError(null)
    try {
      if (fromFile) await onImport(chosen.map(({ draft }) => draft))
      else {
        for (const { draft, index } of chosen) {
          await onImport([draft])
          setImported((current) => new Set(current).add(index))
        }
      }
      toast(`${chosen.length} item${chosen.length === 1 ? "" : "s"} added to your calendar`)
      setText("")
      setDrafts(null)
      setFromFile(false)
      setImported(new Set())
      closeDialog()
    } catch (error) {
      const message = error instanceof Error ? error.message : "Couldn’t save one of the items."
      setError(fromFile ? message : `${message} Anything already marked Added won’t be duplicated.`)
    } finally {
      savingRef.current = false
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) close(); else onOpenChange(true) }}>
      <DialogContent className="sm:max-w-lg lg:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Import events</DialogTitle>
          <DialogDescription>Choose a calendar file (.ics) or use a chatbot for a timetable or school notice. Review the events before adding them.</DialogDescription>
        </DialogHeader>
        <FieldGroup>
          {fromFile ? (
            <div><Button type="button" variant="outline" disabled={saving} onClick={() => setConfirming("back")}>Back to import options</Button></div>
          ) : (
            <>
              <Field>
                <div>
                  <input ref={fileInput} hidden type="file" accept=".ics,text/calendar" aria-label="Calendar file" onChange={(event) => {
                    const file = event.currentTarget.files?.[0]
                    event.currentTarget.value = ""
                    if (file) void readFile(file)
                  }} />
                  <Button type="button" variant="outline" disabled={readingFile || saving || imported.size > 0} aria-describedby={fileError ? "calendar-import-file-error" : undefined} onClick={() => fileInput.current?.click()}>
                    <Upload />{readingFile ? "Reading file…" : "Choose .ics file"}
                  </Button>
                </div>
                {fileError ? <FieldError id="calendar-import-file-error">{fileError}</FieldError> : <FieldDescription>For calendars exported from Compass, Google Calendar or Outlook. Repeating events are listed for each date over the next 12 months.</FieldDescription>}
              </Field>
              <Field>
                <div className="flex items-center justify-between gap-3">
                  <FieldLabel>1. Copy the prompt</FieldLabel>
                  <Button type="button" size="sm" variant="outline" disabled={copying || readingFile} onClick={() => void copyPrompt()}>
                    {copied ? <ClipboardCheck /> : <ClipboardCopy />}{copying ? "Copying…" : copied ? "Copied" : "Copy prompt"}
                  </Button>
                </div>
                <FieldDescription>Paste this prompt into a chatbot along with your timetable or school notice.</FieldDescription>
              </Field>
              {manualPrompt ? <Textarea readOnly aria-label="Prompt to copy manually" className="max-h-64 overflow-y-auto font-mono text-xs" value={manualPrompt} /> : null}
              <Field data-invalid={error && !drafts ? true : undefined}>
                <FieldLabel htmlFor="calendar-import-json">2. Paste the chatbot's reply</FieldLabel>
                <Textarea
                  id="calendar-import-json"
                  rows={5}
                  disabled={saving || readingFile || imported.size > 0}
                  className="font-mono text-xs"
                  placeholder='{"events":[{"title":"Maths SAC", ...}]}'
                  value={text}
                  onChange={(event) => { setText(event.target.value); setDrafts(null); setError(null) }}
                  aria-invalid={error && !drafts ? true : undefined}
                  aria-describedby={error ? "calendar-import-json-error" : undefined}
                />
                {error ? <FieldError id="calendar-import-json-error">{error}</FieldError> : <FieldDescription>Nothing gets added until you check the preview below and confirm.</FieldDescription>}
              </Field>
            </>
          )}
          {fromFile && error ? <FieldError id="calendar-import-add-error">{error}</FieldError> : null}
          {drafts && counts.rejectedCount > 0 ? <p role="status" className="text-sm text-destructive">We skipped {counts.rejectedCount} invalid item{counts.rejectedCount === 1 ? "" : "s"}. {fromFile ? "Check the file for missing titles, bad dates or times." : "Check the reply for missing titles, bad dates or times, or study sessions without a matching subject."}</p> : null}
          {drafts && counts.duplicateCount > 0 ? <p role="status" className="text-sm text-muted-foreground">We skipped {counts.duplicateCount} duplicate{counts.duplicateCount === 1 ? "" : "s"} {fromFile ? "within this file (same event ID)." : "within this reply (same title, date and start time)."}</p> : null}
          {drafts && fromFile && counts.expandedCount > 0 ? <p role="status" className="text-sm text-muted-foreground">{counts.expandedCount === 1 ? "1 repeating event is" : `${counts.expandedCount} repeating events are`} listed for each date from today to {days(localDate(new Date(Date.now() + 365 * 86_400_000)))[0]}. Earlier dates aren’t imported.</p> : null}
          {drafts && fromFile && counts.pastRecurringCount > 0 ? <p role="status" className="text-sm text-muted-foreground">We skipped {counts.pastRecurringCount} repeating event{counts.pastRecurringCount === 1 ? "" : "s"} with no dates from today onward.</p> : null}
          {drafts && fromFile && counts.recurringCount > 0 ? <p role="status" className="text-sm text-muted-foreground">{counts.recurringCount === 1 ? "1 repeating event uses a pattern that is" : `${counts.recurringCount} repeating events use patterns that are`} only included once, on {counts.recurringCount === 1 ? "its" : "their"} first date, if selected. Later repeats aren’t imported.</p> : null}
          {drafts ? (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm text-muted-foreground tabular-nums" aria-live="polite">{chosen.length} of {drafts.length - imported.size} selected</p>
              <div className="flex gap-1">
                <Button type="button" size="sm" variant="ghost" disabled={saving || readingFile || chosen.length === drafts.length - imported.size} onClick={() => setSkipped(new Set())}>Select all</Button>
                <Button type="button" size="sm" variant="ghost" disabled={saving || readingFile || !chosen.length} onClick={() => setSkipped(new Set(drafts.map((_, index) => index)))}>Deselect all</Button>
              </div>
            </div>
          ) : null}
          {drafts ? (
            <ul className="divide-y rounded-lg border" aria-label="Items to import">
              {drafts.map((draft, index) => (
                <li key={index}>
                  <Label className="flex flex-wrap cursor-pointer gap-3 px-3 py-2 font-normal">
                    <Checkbox
                      checked={imported.has(index) || !skipped.has(index)}
                      disabled={saving || readingFile || imported.has(index)}
                      onCheckedChange={() => setSkipped((current) => { const next = new Set(current); if (!next.delete(index)) next.add(index); return next })}
                    />
                    <span className="min-w-0 flex-1 basis-32 break-words font-medium">{draft.title}<span className="block text-xs font-normal text-muted-foreground">{[draft.kind === "session" ? "Study session" : "Event", ...draft.subjectIds, draft.location].filter(Boolean).join(" · ")}</span></span>
                    <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{imported.has(index) ? "Added" : previewTime(draft)}</span>
                  </Label>
                </li>
              ))}
            </ul>
          ) : null}
        </FieldGroup>
        <DialogFooter>
          <Button type="button" variant="outline" disabled={saving || readingFile} onClick={close}>Cancel</Button>
          {drafts
            ? <Button type="button" disabled={saving || readingFile || !chosen.length} aria-describedby={error ? fromFile ? "calendar-import-add-error" : "calendar-import-json-error" : undefined} onClick={() => void add()}><Check />{saving ? "Adding…" : `Add ${chosen.length} item${chosen.length === 1 ? "" : "s"}`}</Button>
            : <Button type="button" disabled={readingFile || !text.trim()} onClick={review}>Review items</Button>}
        </DialogFooter>
      </DialogContent>
      <DiscardChangesDialog open={confirming !== null} onKeep={() => setConfirming(null)} onDiscard={() => {
        // Back discards only the file preview; any pasted reply stays for the chatbot path.
        if (confirming === "close") { setText(""); closeDialog() }
        setConfirming(null); setDrafts(null); setFromFile(false); setSkipped(new Set()); setImported(new Set()); setError(null); setFileError(null)
      }} />
    </Dialog>
  )
}
