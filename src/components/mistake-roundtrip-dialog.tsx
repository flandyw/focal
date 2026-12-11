import { useMemo, useRef, useState } from "react"
import { count } from "../lib/utils"
import { Check, FileDown, FileUp } from "lucide-react"

import type { Mistake } from "../lib/exam-data"
import { parseMistakeRoundTrip } from "../lib/mistake-json"
import { getMistakeEditChanges, MISTAKE_FIELD_LABELS, type MistakeEdit } from "../lib/mistake-autofill"
import { DiscardChangesDialog } from "./discard-changes-dialog"
import { Button } from "./ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./ui/dialog"
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "./ui/field"
import { Textarea } from "./ui/textarea"
import { Checkbox } from "./ui/checkbox"
import { Label } from "./ui/label"

/** Second half of Export → JSON: paste (or load) the chatbot's edited file and replace fields by mistake id. */
export function MistakeRoundTripDialog({ mistakes, singleMistake = false, onExport, onOpenChange, onApply }: {
  mistakes: Mistake[]
  singleMistake?: boolean
  onExport: () => void
  onOpenChange: (open: boolean) => void
  onApply: (edits: MistakeEdit[]) => void
}) {
  const [text, setText] = useState("")
  const [confirming, setConfirming] = useState<"close" | "export" | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const reads = useRef(0)
  const fileInput = useRef<HTMLInputElement>(null)
  const [loading, setLoading] = useState(false)
  const [skipped, setSkipped] = useState<Set<string>>(new Set())
  const [result, setResult] = useState<ReturnType<typeof parseMistakeRoundTrip> | null>(null)
  const changes = useMemo(() => {
    const byId = new Map(mistakes.map((mistake) => [mistake.id, mistake]))
    return (result?.edits ?? []).flatMap((edit) => {
      const mistake = byId.get(edit.id)
      const list = mistake ? getMistakeEditChanges(mistake, edit) : []
      return mistake && list.length ? [{ mistake, list }] : []
    })
  }, [result, mistakes])
  const accepted = changes.filter(({ mistake }) => !skipped.has(mistake.id))

  function close() { if (text.trim() || loading) setConfirming("close"); else onOpenChange(false) }
  // Bulk export replaces this dialog, so pasted JSON would be lost; single export just downloads.
  function exportJson() { if ((text.trim() || loading) && !singleMistake) setConfirming("export"); else onExport() }

  function review() {
    setFailure(null)
    try {
      setResult(parseMistakeRoundTrip(text, mistakes))
      setSkipped(new Set())
      setError(null)
    } catch (reviewError) {
      setResult(null)
      setError(reviewError instanceof Error ? reviewError.message : "Could not read this JSON.")
    }
  }

  function apply() {
    try { onApply(accepted.map(({ mistake, list }) => ({ id: mistake.id, ...Object.fromEntries(list.map(({ field, after }) => [field, after])) }))) } catch (applyError) {
      setFailure(applyError instanceof Error ? applyError.message : "Could not save. Your preview is still here; try again.")
      return
    }
    onOpenChange(false)
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open) close() }}>
      <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{singleMistake ? "Reimport with changes" : "Re-import edited mistakes"}</DialogTitle>
          <DialogDescription>{singleMistake
            ? `Export “${mistakes[0]?.question ?? "this mistake"}” as JSON, ask a chatbot to fix it, then load its reply here. Only this mistake's matching id is accepted, and you review every change before it's saved.`
            : "Export mistakes as JSON, ask a chatbot to fix them, then load its reply here. Mistakes are matched by id and you review every change before it's saved."}</DialogDescription>
        </DialogHeader>
        <FieldGroup>
          <Field data-invalid={error ? true : undefined}>
            <div className="flex items-center justify-between gap-3">
              <FieldLabel htmlFor="mistake-roundtrip-json">Edited JSON</FieldLabel>
              <Button type="button" size="sm" variant="outline" onClick={() => fileInput.current?.click()}><FileUp />Load file</Button>
              <input ref={fileInput} hidden type="file" accept=".json,application/json,.txt" aria-label="JSON file" onChange={(event) => {
                  const file = event.target.files?.[0]
                  if (!file) return
                  // Only the latest read or paste wins; a failed read keeps the current text editable; a slow older file must not overwrite it.
                  const request = ++reads.current
                  // Drop the old preview now so it can't be applied while the new file loads.
                  setResult(null); setError(null); setFailure(null); setLoading(true)
                  void file.text().then((content) => { if (request === reads.current) { setText(content); setLoading(false) } }, () => { if (request === reads.current) { setError("Could not read that file. Try again or paste its contents."); setLoading(false) } })
                  event.target.value = ""
                }} />
            </div>
            <Textarea id="mistake-roundtrip-json" rows={6} className="font-mono text-xs" spellCheck={false} placeholder='{"mistakes":[{"id":"…","correction":"…"}]}'
              value={text} onChange={(event) => { reads.current++; setText(event.target.value); setResult(null); setError(null); setFailure(null); setLoading(false) }} aria-invalid={error ? true : undefined} aria-describedby={error ? "mistake-roundtrip-json-error" : undefined} />
            <p role="status" className="sr-only">{loading ? "Loading file…" : ""}</p>
            {error ? <FieldError id="mistake-roundtrip-json-error">{error}</FieldError> : <FieldDescription>Only question label, question text, what went wrong, improved response and topic are replaced. Blank fields are ignored.</FieldDescription>}
          </Field>
          {result ? (
            <div className="grid gap-3" aria-live="polite">
              <p className="text-sm text-muted-foreground tabular-nums">
                {changes.length ? `${changes.length} of ${count(result.edits.length, "record")} would change something.` : `No changes found in ${count(result.edits.length, "record")}.`}{result.unmatched ? ` ${result.unmatched} had no matching id and were ignored.` : ""}{changes.length ? " Untick any you want to keep as they are." : ""}
              </p>
              {changes.length ? (
                <div className="max-h-96 overflow-y-auto rounded-lg border">
                  {changes.map(({ mistake, list }) => (
                    <div key={mistake.id} className="grid gap-2 border-b p-3 text-sm last:border-b-0">
                      <Label className="flex items-center gap-2 font-medium"><Checkbox checked={!skipped.has(mistake.id)} onCheckedChange={() => setSkipped((value) => { const next = new Set(value); if (!next.delete(mistake.id)) next.add(mistake.id); return next })} />{mistake.question}</Label>
                      {list.map(({ field, before, after }) => (
                        <div key={field} className="grid gap-2 sm:grid-cols-2">
                          <div className="min-w-0"><p className="mb-1 text-xs text-muted-foreground">{MISTAKE_FIELD_LABELS[field]} · before</p><pre className="max-h-40 overflow-auto rounded bg-muted/40 p-2 text-xs break-words whitespace-pre-wrap">{before || "(empty)"}</pre></div>
                          <div className="min-w-0"><p className="mb-1 text-xs text-muted-foreground">after</p><pre className="max-h-40 overflow-auto rounded bg-primary/5 p-2 text-xs break-words whitespace-pre-wrap">{after}</pre></div>
                        </div>
                      ))}
                    </div>
                  ))}
                </div>
              ) : null}
              {failure ? <FieldError>{failure}</FieldError> : null}
            </div>
          ) : null}
        </FieldGroup>
        <DialogFooter>
          <Button type="button" variant="outline" className="sm:mr-auto" onClick={exportJson}><FileDown />Export JSON…</Button>
          <Button type="button" variant="outline" onClick={close}>Cancel</Button>
          {result
            ? <Button type="button" disabled={!accepted.length} onClick={apply}><Check />Apply {accepted.length} {accepted.length === 1 ? "edit" : "edits"}</Button>
            : <Button type="button" disabled={loading || !text.trim()} onClick={review}>{loading ? "Loading file…" : "Review changes"}</Button>}
        </DialogFooter>
      </DialogContent>
      <DiscardChangesDialog open={confirming !== null} onKeep={() => setConfirming(null)} onDiscard={() => { reads.current++; if (confirming === "export") onExport(); else onOpenChange(false) }} />
    </Dialog>
  )
}
