import { useMemo, useRef, useState } from "react"
import { count } from "../lib/utils"
import { PencilLine } from "lucide-react"
import { toast } from "sonner"

import type { ExamAttempt, Mistake } from "../lib/exam-data"
import { ChatGPTConnection } from "./chatgpt-connection"
import { useChatGPT } from "../lib/chatgpt-client"
import { formatChatGPTProgress, type ChatGPTProgress } from "../lib/mistake-ai-core"
import { getMistakeEditChanges, MISTAKE_EDIT_FIELDS, MISTAKE_FIELD_LABELS as FIELD_LABELS, type MistakeEdit, type MistakeEditField } from "../lib/mistake-autofill"
import { Button } from "./ui/button"
import { DiscardChangesDialog } from "./discard-changes-dialog"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./ui/dialog"
import { Field, FieldDescription, FieldGroup, FieldLabel } from "./ui/field"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./ui/select"
import { Textarea } from "./ui/textarea"
import { Checkbox } from "./ui/checkbox"
import { Label } from "./ui/label"

const PRESETS = [
  "Improve the formatting: clear Markdown structure, proper LaTeX for all maths, consistent punctuation.",
  "Fix spelling and grammar without changing the meaning.",
  "Make it more concise.",
]

type Scope = "selected" | "current" | "all"

export function MistakeBulkEditDialog({ mistakes, current, selected, attempts, onOpenChange, onApply }: {
  mistakes: Mistake[]
  current: Mistake[]
  selected: Mistake[]
  attempts: ExamAttempt[]
  onOpenChange: (open: boolean) => void
  onApply: (edits: MistakeEdit[]) => void
}) {
  const { isAuthenticated } = useChatGPT()
  const [scope, setScope] = useState<Scope>(selected.length ? "selected" : "current")
  const [fields, setFields] = useState<Set<MistakeEditField>>(new Set(["questionText"]))
  const [instruction, setInstruction] = useState("")
  const [running, setRunning] = useState(false)
  const runningRef = useRef(false)
  const [failure, setFailure] = useState<string | null>(null)
  const [progress, setProgress] = useState<ChatGPTProgress | null>(null)
  const [edits, setEdits] = useState<MistakeEdit[] | null>(null)
  const [skipped, setSkipped] = useState<Set<string>>(new Set())
  const [confirmingClose, setConfirmingClose] = useState(false)
  const targets = scope === "selected" ? selected : scope === "current" ? current : mistakes
  const scopeLabels: Record<Scope, string> = { selected: `Selected (${selected.length})`, current: `Current filtered view (${current.length})`, all: `Everything (${mistakes.length})` }
  const fieldList = MISTAKE_EDIT_FIELDS.filter((field) => fields.has(field))
  const blocked = !targets.length ? "No mistakes in this scope. Choose another scope above, or change the library filters or ticked rows." : !fields.size ? "Select at least one field ChatGPT may change." : !instruction.trim() ? "Enter an instruction, or pick one of the suggestions." : null
  const changes = useMemo(() => {
    const byId = new Map(mistakes.map((mistake) => [mistake.id, mistake]))
    return (edits ?? []).flatMap((edit) => {
      const mistake = byId.get(edit.id)
      const list = mistake ? getMistakeEditChanges(mistake, edit).filter(({ field }) => fields.has(field)) : []
      return mistake && list.length ? [{ mistake, edit, list }] : []
    })
  }, [edits, mistakes, fields])
  const accepted = changes.filter(({ mistake }) => !skipped.has(mistake.id))

  // A preview only exists after an instruction was typed, so the instruction alone marks unsaved work.
  function requestClose() {
    if (running) return
    if (instruction.trim()) setConfirmingClose(true)
    else onOpenChange(false)
  }

  function toggleField(field: MistakeEditField) {
    setFields((value) => { const next = new Set(value); if (next.has(field)) next.delete(field); else next.add(field); return next })
  }

  async function run() {
    if (runningRef.current || !targets.length || !fieldList.length || !instruction.trim()) return
    runningRef.current = true
    setFailure(null)
    setProgress(null)
    setRunning(true)
    setEdits([])
    setSkipped(new Set())
    try {
      const { editMistakesWithInstruction } = await import("../lib/mistake-ai")
      await editMistakesWithInstruction(targets, attempts, fieldList, instruction.trim(), setProgress, (batch) => setEdits((value) => [...(value ?? []), ...batch]))
    } catch (error) {
      setFailure(error instanceof Error ? error.message : "Could not edit these mistakes. Go back and try again.")
    } finally {
      runningRef.current = false
      setRunning(false)
    }
  }

  function apply() {
    // Only the reviewed fields are sent, so a field ChatGPT touched but the student never selected can't slip in.
    try { onApply(accepted.map(({ edit, list }) => ({ id: edit.id, ...Object.fromEntries(list.map(({ field, after }) => [field, after])) }))) } catch (error) {
      setFailure(error instanceof Error ? error.message : "Could not save. Your preview is still here; try again.")
      return
    }
    toast.success(`Updated ${accepted.length} ${accepted.length === 1 ? "mistake" : "mistakes"}`)
    onOpenChange(false)
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open) requestClose() }}>
      <DialogContent className="sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Edit mistakes with ChatGPT</DialogTitle>
          <DialogDescription>Preview sends your instruction, the chosen mistakes and related exam details to ChatGPT. Review each edit before saving.</DialogDescription>
        </DialogHeader>
        {!isAuthenticated && edits === null && <ChatGPTConnection />}
        {edits === null ? (
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="mistake-bulk-scope">Mistakes to edit</FieldLabel>
              <Select value={scope} onValueChange={(value) => setScope((value ?? "current") as Scope)}>
                <SelectTrigger id="mistake-bulk-scope" className="w-full"><SelectValue>{scopeLabels[scope]}</SelectValue></SelectTrigger>
                <SelectContent>{(Object.keys(scopeLabels) as Scope[]).map((key) => <SelectItem key={key} value={key} disabled={key === "selected" && !selected.length}>{scopeLabels[key]}</SelectItem>)}</SelectContent>
              </Select>
              <FieldDescription>Filter or tick rows in the library first to narrow this down.</FieldDescription>
            </Field>
            <Field>
              <FieldLabel id="mistake-bulk-fields">Fields ChatGPT may change</FieldLabel>
              <div role="group" aria-labelledby="mistake-bulk-fields" className="flex flex-wrap gap-x-4 gap-y-2">
                {MISTAKE_EDIT_FIELDS.map((field) => <Label key={field} className="flex items-center gap-2 text-sm"><Checkbox checked={fields.has(field)} onCheckedChange={() => toggleField(field)} />{FIELD_LABELS[field]}</Label>)}
              </div>
            </Field>
            <Field>
              <FieldLabel htmlFor="mistake-bulk-instruction">Instruction</FieldLabel>
              <Textarea id="mistake-bulk-instruction" rows={4} value={instruction} onChange={(event) => setInstruction(event.target.value)} placeholder="e.g. Improve the formatting of every question" />
              <div className="flex flex-wrap gap-1.5">{PRESETS.map((preset) => <Button key={preset} type="button" size="sm" variant={instruction === preset ? "secondary" : "outline"} aria-pressed={instruction === preset} title={preset} onClick={() => setInstruction(preset)}>{preset.split(/[:.]/)[0]}</Button>)}</div>
            </Field>
            {blocked ? <FieldDescription id="mistake-bulk-blocked">{blocked}</FieldDescription> : null}
          </FieldGroup>
        ) : (
          <div className="grid gap-3" aria-live="polite">
            {running ? <p role="status" className="text-sm text-muted-foreground tabular-nums">{progress ? formatChatGPTProgress(progress) : "Preparing edit preview…"}</p> : null}
            {failure ? <p role="alert" className="text-sm text-destructive">{failure}</p> : null}
            <p className="text-sm text-muted-foreground tabular-nums">{changes.length} of {count(targets.length, "mistake")} would change{running ? " so far" : ""}. Untick any you want to keep as they are.</p>
            <div className="max-h-96 overflow-y-auto rounded-lg border">
              {changes.map(({ mistake, list }) => (
                <div key={mistake.id} className="grid gap-2 border-b p-3 text-sm last:border-b-0">
                  <Label className="flex items-center gap-2 font-medium"><Checkbox checked={!skipped.has(mistake.id)} onCheckedChange={() => setSkipped((value) => { const next = new Set(value); if (next.has(mistake.id)) next.delete(mistake.id); else next.add(mistake.id); return next })} /><span className="line-clamp-2 min-w-0">{mistake.question}</span></Label>
                  {list.map(({ field, before, after }) => (
                    <div key={field} className="grid gap-2 sm:grid-cols-2">
                      <div className="min-w-0"><p className="mb-1 text-xs text-muted-foreground">{FIELD_LABELS[field]} · before</p><pre className="max-h-40 overflow-auto rounded bg-muted/40 p-2 text-xs break-words whitespace-pre-wrap">{before || <span className="text-muted-foreground italic">empty</span>}</pre></div>
                      <div className="min-w-0"><p className="mb-1 text-xs text-muted-foreground">{FIELD_LABELS[field]} · after</p><pre className="max-h-40 overflow-auto rounded bg-primary/5 p-2 text-xs break-words whitespace-pre-wrap">{after}</pre></div>
                    </div>
                  ))}
                </div>
              ))}
              {!changes.length && !running && !failure ? <p className="p-3 text-sm text-muted-foreground">ChatGPT found nothing to change.</p> : null}
            </div>
          </div>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" disabled={running} onClick={requestClose}>Cancel</Button>
          {edits === null ? (
            <Button type="button" disabled={!isAuthenticated || !!blocked} aria-describedby={blocked ? "mistake-bulk-blocked" : undefined} onClick={() => void run()}><PencilLine />Preview edits for {count(targets.length, "mistake")}</Button>
          ) : (
            <>
              <Button type="button" variant="outline" disabled={running} onClick={() => { setEdits(null); setFailure(null) }}>Change instruction</Button>
              <Button type="button" disabled={running || !accepted.length} onClick={apply}>Apply {accepted.length} {accepted.length === 1 ? "edit" : "edits"}</Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
      <DiscardChangesDialog open={confirmingClose} onKeep={() => setConfirmingClose(false)} onDiscard={() => onOpenChange(false)} />
    </Dialog>
  )
}
