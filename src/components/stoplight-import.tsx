import { useEffect, useRef, useState } from "react"
import { Check, ClipboardCheck, ClipboardCopy } from "lucide-react"
import { toast } from "sonner"

import { Button } from "./ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./ui/dialog"
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "./ui/field"
import { Input } from "./ui/input"
import { Textarea } from "./ui/textarea"
import { SubjectCombobox } from "./subject-combobox"
import { DiscardChangesDialog } from "./discard-changes-dialog"
import { buildStoplightPrompt, groupBy, parseStoplightResponse, type ImportedItem } from "../lib/stoplight"

export function StoplightImportDialog({ open, subjects, preferredSubjects, defaultSubject, scopedSubject, onOpenChange, onImport }: {
  open: boolean
  subjects: string[]
  preferredSubjects: string[]
  defaultSubject: string
  scopedSubject?: string
  onOpenChange: (open: boolean) => void
  onImport: (subject: string, items: ImportedItem[]) => void
}) {
  const [subject, setSubject] = useState(scopedSubject ?? defaultSubject)
  const [text, setText] = useState("")
  const structured = /^\s*[[{`]|"(?:groups|items)"\s*:/.test(text)
  const [items, setItems] = useState<ImportedItem[] | null>(null)
  const [error, setError] = useState<{ message: string; target?: "subject" | "json" } | null>(null)
  const [copied, setCopied] = useState(false)
  const copiedTimer = useRef<number | null>(null)
  const [showPrompt, setShowPrompt] = useState(false)
  const [confirmingClose, setConfirmingClose] = useState(false)
  const copyingRef = useRef(false)
  const [copying, setCopying] = useState(false)
  const groups = items ? groupBy(items, (item) => item.group) : null
  useEffect(() => () => { if (copiedTimer.current) window.clearTimeout(copiedTimer.current) }, [])

  function close() {
    if (copyingRef.current) return
    if (text.trim()) setConfirmingClose(true)
    else onOpenChange(false)
  }

  async function copyPrompt() {
    if (copyingRef.current) return
    if (!subject.trim()) return setError({ message: "Choose a subject first.", target: "subject" })
    // Clipboard writes can't be cancelled; serialize them and hold the subject until this one settles.
    copyingRef.current = true
    setCopying(true)
    try {
      await navigator.clipboard.writeText(buildStoplightPrompt(subject.trim()))
      setCopied(true)
      if (copiedTimer.current) window.clearTimeout(copiedTimer.current)
      copiedTimer.current = window.setTimeout(() => setCopied(false), 2000)
    } catch {
      setShowPrompt(true)
      toast.error("Could not copy. Select the prompt below and copy it manually.")
    } finally {
      copyingRef.current = false
      setCopying(false)
    }
  }

  function review() {
    if (copyingRef.current) return
    if (!subject.trim()) return setError({ message: "Choose a subject first.", target: "subject" })
    try {
      const lines = text.split(/\r?\n/).map((line) => line.trim().replace(/^[-*•]\s+/, ""))
      if (!structured && lines.some((line) => line.length > 200)) return setError({ message: "Keep each topic to 200 characters or fewer.", target: "json" })
      const parsed = parseStoplightResponse(structured ? text : lines)
      if (!parsed.length) throw new Error("none")
      setItems(parsed)
      setError(null)
    } catch {
      setItems(null)
      setError({ message: "Paste one topic per line or a complete checklist in JSON. Each item needs a name.", target: "json" })
    }
  }

  function add() {
    if (copyingRef.current || !items || !subject.trim()) return
    try { onImport(subject.trim(), items) } catch (failure) {
      setError({ message: failure instanceof Error ? failure.message : "Could not save the checklist. Your reply is still here; try again." })
      return
    }
    setText("")
    setItems(null)
    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) close(); else onOpenChange(true) }}>
      <DialogContent className="overflow-hidden sm:max-w-lg lg:max-w-2xl">
        <div className="min-h-0 overflow-auto px-1 pb-2">
        <DialogHeader className="mb-4">
          <DialogTitle>Import a checklist</DialogTitle>
          <DialogDescription>Paste one topic per line, or use a shared JSON checklist. You can review the items before adding them.</DialogDescription>
        </DialogHeader>
        <FieldGroup>
          <Field>
            <FieldLabel htmlFor="stoplight-import-subject">1. Subject</FieldLabel>
            {scopedSubject ? <Input id="stoplight-import-subject" value={scopedSubject} readOnly /> : <SubjectCombobox id="stoplight-import-subject" subjects={subjects} preferredSubjects={preferredSubjects} value={subject} onValueChange={(value) => { setSubject(value); setCopied(false); setShowPrompt(false); setItems(null); setError(null) }} allowCustom required disabled={copying} aria-invalid={error?.target === "subject" || undefined} aria-describedby={error?.target === "subject" ? "stoplight-import-subject-error" : undefined} />}
            {error?.target === "subject" ? <FieldError id="stoplight-import-subject-error">{error.message}</FieldError> : null}
          </Field>
          <details className="grid gap-2">
            <summary className="cursor-pointer text-sm font-medium">Create with a chatbot</summary>
            <div className="mt-2 flex items-center justify-between gap-3">
              <FieldLabel>Copy the prompt and add your study design</FieldLabel>
              <Button type="button" size="sm" variant="outline" disabled={copying || !subject.trim()} onClick={() => void copyPrompt()}>
                {copied ? <ClipboardCheck /> : <ClipboardCopy />}{copying ? "Copying…" : copied ? "Copied" : "Copy prompt"}
              </Button>
            </div>
            {showPrompt && subject.trim() ? <Textarea readOnly aria-label="Prompt to copy manually" className="max-h-64 overflow-y-auto font-mono text-xs" value={buildStoplightPrompt(subject.trim())} /> : null}
          </details>
          <Field data-invalid={error?.target === "json" || undefined}>
            <FieldLabel htmlFor="stoplight-import-json">2. Topics or checklist</FieldLabel>
            <Textarea
              id="stoplight-import-json"
              rows={5}
              className={structured ? "font-mono text-xs" : ""}
              placeholder={"Photosynthesis\nCellular respiration\nEnzyme activity"}
              value={text}
              onChange={(event) => { setText(event.target.value); setItems(null); setError(null) }}
              aria-invalid={error?.target === "json" || undefined}
              aria-describedby={error?.target === "json" ? "stoplight-import-json-error" : undefined}
            />
            {error && error.target !== "subject" ? <FieldError id="stoplight-import-json-error">{error.message}</FieldError> : <FieldDescription>{text.trim() && (structured ? "JSON checklist. " : "One topic per line. ")}Existing ratings and links stay intact.</FieldDescription>}
          </Field>
          {groups ? (
            <ul ref={(node) => { node?.scrollIntoView({ block: "nearest" }) }} className="max-h-48 divide-y overflow-auto rounded-lg border" aria-label="Groups to import">
              {[...groups].map(([group, groupItems]) => (
                <li key={group} className="flex flex-wrap items-center justify-between gap-3 px-3 py-2 text-sm">
                  <span className="min-w-0 truncate font-medium">{group}</span>
                  <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{groupItems.length} item{groupItems.length === 1 ? "" : "s"}</span>
                  <ul className="w-full list-inside list-disc text-muted-foreground wrap-anywhere">{groupItems.map((item) => <li key={item.name}>{item.name}</li>)}</ul>
                </li>
              ))}
            </ul>
          ) : null}
        </FieldGroup>
        </div>
        <DialogFooter className="flex-row flex-wrap justify-end py-3">
          <Button type="button" variant="outline" disabled={copying} onClick={close}>Cancel</Button>
          {items
            ? <Button type="button" disabled={copying || !subject.trim()} onClick={add}><Check />Add {items.length} item{items.length === 1 ? "" : "s"}</Button>
            : <Button type="button" disabled={copying || !text.trim() || !subject.trim()} onClick={review}>Review items</Button>}
        </DialogFooter>
      </DialogContent>
      <DiscardChangesDialog open={confirmingClose} onKeep={() => setConfirmingClose(false)} onDiscard={() => { setConfirmingClose(false); setText(""); setItems(null); setError(null); onOpenChange(false) }} />
    </Dialog>
  )
}
