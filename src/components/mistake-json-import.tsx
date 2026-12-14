import { useEffect, useRef, useState } from "react"
import { Check, ClipboardCheck, ClipboardCopy } from "lucide-react"
import { toast } from "sonner"

import { DiscardChangesDialog } from "./discard-changes-dialog"
import { Badge } from "./ui/badge"
import { Button } from "./ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "./ui/card"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "./ui/dialog"
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "./ui/field"
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from "./ui/combobox"
import { Textarea } from "./ui/textarea"
import type { ExamAttempt, Mistake } from "../lib/exam-data"
import { buildMistakeImportPrompt, createMistakesFromImport, parseMistakeImport, type ParsedMistakeDraft } from "../lib/mistake-json"

type MistakeJsonImportDialogProps = {
  open: boolean
  attempts: ExamAttempt[]
  initialAttemptId?: string | null
  onOpenChange: (open: boolean) => void
  onSaveMistakes: (mistakes: Mistake[], attempt?: ExamAttempt) => void
}

export function MistakeJsonImportDialog({ open, attempts, initialAttemptId, onOpenChange, onSaveMistakes }: MistakeJsonImportDialogProps) {
  const [jsonText, setJsonText] = useState("")
  const [drafts, setDrafts] = useState<ParsedMistakeDraft[] | null>(null)
  const [exam, setExam] = useState<ExamAttempt | null>(null)
  const [attemptId, setAttemptId] = useState(initialAttemptId ?? "")
  const [error, setError] = useState<string | null>(null)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const copiedTimer = useRef<number | null>(null)
  const [confirmingClose, setConfirmingClose] = useState(false)
  useEffect(() => () => { if (copiedTimer.current) window.clearTimeout(copiedTimer.current) }, [])
  function close() {
    if (jsonText.trim()) setConfirmingClose(true)
    else onOpenChange(false)
  }
  function reset() {
    setJsonText(""); setDrafts(null); setExam(null); setError(null); setSaveError(null); setAttemptId(initialAttemptId ?? "")
  }
  const prompt = buildMistakeImportPrompt()
  const attemptOptions = [{ value: "", label: "Uncategorised (no exam)" }, ...attempts.toSorted((first, second) => second.completedAt.localeCompare(first.completedAt)).map((attempt) => ({
    value: attempt.id,
    label: `${attempt.title} · ${attempt.paper}`,
  }))]
  const selectedAttemptOption = attemptOptions.find((attempt) => attempt.value === attemptId) ?? null
  // The linked exam can be deleted elsewhere while this dialog is open; never save against its stale id.
  const missingAttempt = !exam && !selectedAttemptOption

  async function copyPrompt() {
    try {
      await navigator.clipboard.writeText(prompt)
      setCopied(true)
      if (copiedTimer.current) window.clearTimeout(copiedTimer.current)
      copiedTimer.current = window.setTimeout(() => setCopied(false), 2000)
    } catch {
      toast.error("Could not copy the prompt. Select the text and copy it manually.")
    }
  }

  function review() {
    try {
      const parsed = parseMistakeImport(jsonText)
      setDrafts(parsed.drafts)
      setExam(parsed.exam)
      setError(null)
    } catch (reviewError) {
      setDrafts(null)
      setError(reviewError instanceof Error ? reviewError.message : "Could not read this JSON.")
    }
  }

  function importMistakes() {
    if (!drafts || (!drafts.length && !exam) || missingAttempt) return
    try {
      onSaveMistakes(createMistakesFromImport(drafts, exam?.id ?? attemptId), exam ?? undefined)
      reset()
      onOpenChange(false)
    } catch (failure) {
      setSaveError(failure instanceof Error ? failure.message : "Could not import. Your JSON is still here; try again.")
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) close(); else onOpenChange(true) }}>
      <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-lg lg:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Bulk import mistakes</DialogTitle>
          <DialogDescription>
            Paste existing JSON, or copy the template to a chatbot with the marked work you choose to share. Copying sends nothing. Preview the mistakes and any exam before saving.
          </DialogDescription>
        </DialogHeader>
        <FieldGroup>
          <details>
            <summary className="cursor-pointer text-sm font-medium">Create with a chatbot</summary>
            <div className="my-2 flex items-center justify-between gap-3">
              <FieldLabel htmlFor="mistake-import-prompt">Copy the prompt</FieldLabel>
              <Button type="button" size="sm" variant="outline" onClick={() => void copyPrompt()}>
                {copied ? <ClipboardCheck /> : <ClipboardCopy />}{copied ? "Copied" : "Copy prompt"}
              </Button>
            </div>
            <Textarea id="mistake-import-prompt" readOnly className="max-h-64 overflow-y-auto bg-muted/30 font-mono text-xs" value={prompt} />
            <FieldDescription>Send it with photos, transcripts, or a description of your marked work. Any chatbot that can return JSON works.</FieldDescription>
          </details>

          <Field>
            <FieldLabel htmlFor="mistake-import-json">Paste JSON</FieldLabel>
            <Textarea
              autoFocus
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? "mistake-import-json-error" : undefined}
              id="mistake-import-json"
              rows={6}
              className="font-mono text-xs"
              value={jsonText}
              onChange={(event) => {
                setJsonText(event.target.value)
                setDrafts(null)
                setExam(null)
                setError(null)
                setSaveError(null)
              }}
              placeholder='[{"question": "Section B, Question 4", ...}]'
              spellCheck={false}
            />
          </Field>

          <Field>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
              <div className="min-w-0 flex-1">
                <FieldLabel htmlFor="mistake-import-exam">3. Choose an exam (optional)</FieldLabel>
                {exam ? <p id="mistake-import-exam" className="rounded-lg border bg-muted/30 px-3 py-2 text-sm">New exam: {exam.title} · {exam.paper} · <span className="tabular-nums">{exam.rawScore}/{exam.rawMax}</span> · {exam.completedAt}</p> : <Combobox items={attemptOptions} value={selectedAttemptOption} onValueChange={(value) => { setAttemptId(value?.value ?? ""); setSaveError(null) }} autoHighlight>
                  <ComboboxInput id="mistake-import-exam" className="w-full" placeholder="Search practice exams" />
                  <ComboboxContent>
                    <ComboboxEmpty>No matching practice exams.</ComboboxEmpty>
                    <ComboboxList>{(item) => <ComboboxItem key={item.value} value={item}>{item.label}</ComboboxItem>}</ComboboxList>
                  </ComboboxContent>
                </Combobox>}
              </div>
              {!drafts ? (
                <Button type="button" variant="secondary" disabled={!jsonText.trim()} onClick={review}>Review JSON</Button>
              ) : (
                <Button type="button" variant="outline" onClick={() => { setDrafts(null); setExam(null); setError(null); setSaveError(null) }}>Edit JSON</Button>
              )}
            </div>
            {missingAttempt ? <FieldError>That practice exam no longer exists. Choose another exam or Uncategorised.</FieldError> : null}
            <FieldDescription>{exam ? "The chatbot logged this exam, so the mistakes are saved against it." : "Choose Uncategorised to save these mistakes without an exam."}</FieldDescription>
          </Field>

          <Field className={drafts ? undefined : "sr-only"}>
            <p role="status" className="text-sm font-medium">{drafts ? `${drafts.length} mistake${drafts.length === 1 ? "" : "s"} ready to import` : ""}</p>
            {drafts ? (
              <div className="grid gap-3 sm:grid-cols-2">
                {drafts.map((draft, index) => (
                  <Card key={`${index}-${draft.question}`} size="sm">
                    <CardHeader className="gap-2">
                      <div className="flex items-start justify-between gap-2">
                        <CardTitle className="min-w-0">{draft.question}</CardTitle>
                        <Badge variant="outline">{index + 1}</Badge>
                      </div>
                      <CardDescription className="line-clamp-2">{draft.questionText}</CardDescription>
                    </CardHeader>
                    <CardContent className="grid gap-2">
                      <div className="flex flex-wrap gap-1.5">
                        <Badge variant="secondary">{draft.category}</Badge>
                        {draft.difficulty !== undefined ? <Badge variant="outline">Difficulty {draft.difficulty}/5</Badge> : null}
                        <Badge variant="outline">{draft.marksLost}/{draft.totalMarks} marks lost</Badge>
                        {draft.areaOfStudy ? <Badge variant="outline">{draft.areaOfStudy}</Badge> : null}
                      </div>
                      <p className="line-clamp-3 text-sm text-muted-foreground">{draft.explanation}</p>
                    </CardContent>
                  </Card>
                ))}
              </div>
            ) : null}
          </Field>
          <FieldError id="mistake-import-json-error">{error}</FieldError>
          <FieldError>{saveError}</FieldError>
        </FieldGroup>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={close}>Cancel</Button>
          <Button
            type="button"
            disabled={!drafts || (!drafts.length && !exam) || missingAttempt}
            onClick={importMistakes}
          >
            <Check />
            Import {exam ? "exam" + (drafts?.length ? " and " : "") : ""}{drafts?.length ? `${drafts.length} mistake${drafts.length === 1 ? "" : "s"}` : exam ? "" : "mistakes"}
          </Button>
        </DialogFooter>
      </DialogContent>
      <DiscardChangesDialog open={confirmingClose} onKeep={() => setConfirmingClose(false)} onDiscard={() => { setConfirmingClose(false); reset(); onOpenChange(false) }} />
    </Dialog>
  )
}
