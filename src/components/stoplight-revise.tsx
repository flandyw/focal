import { useEffect, useRef, useState } from "react"
import { count } from "../lib/utils"
import { Check, ClipboardCheck, ClipboardCopy } from "lucide-react"
import { toast } from "sonner"

import { DiscardChangesDialog } from "./discard-changes-dialog"
import { Button } from "./ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./ui/dialog"
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "./ui/field"
import { Tabs, TabsList, TabsTrigger } from "./ui/tabs"
import { Textarea } from "./ui/textarea"
import template from "../lib/worksheet-template.tex?raw"
import type { CurriculumArea, StoplightRating } from "../lib/learning-workspace"
import { NativeSelect, NativeSelectOption } from "./ui/native-select"
import { RATINGS, buildRevisionPrompt, groupBy, itemGroup, parseRatingsResponse, type ItemEvidence } from "../lib/stoplight"
import { Checkbox } from "./ui/checkbox"
import { Label } from "./ui/label"

export function StoplightReviseDialog({ open, subject, items, evidence, onOpenChange, onApply }: {
  open: boolean
  subject: string
  items: CurriculumArea[]
  evidence: Map<string, ItemEvidence>
  onOpenChange: (open: boolean) => void
  onApply: (ratings: Map<string, StoplightRating>) => void
}) {
  const [text, setText] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const copiedTimer = useRef<number | null>(null)
  const [manualPrompt, setManualPrompt] = useState<string | null>(null)
  const [mode, setMode] = useState("self")
  const [skillId, setSkillId] = useState("")
  const current = items.find((item) => item.id === skillId) ?? items.find((item) => !item.rating) ?? items.find((item) => item.rating === "red") ?? items[0]
  const worksheet = mode === "worksheet"
  const [skipped, setSkipped] = useState<Set<string>>(new Set())
  const [promptItems, setPromptItems] = useState<CurriculumArea[] | null>(null)
  const [confirmingClose, setConfirmingClose] = useState(false)
  const copyingRef = useRef(false)
  const [copying, setCopying] = useState(false)
  useEffect(() => () => { if (copiedTimer.current) window.clearTimeout(copiedTimer.current) }, [])
  function close() {
    if (copyingRef.current) return
    if (text.trim()) setConfirmingClose(true)
    else onOpenChange(false)
  }
  const groups = groupBy(items, itemGroup)
  const selected = items.filter((item) => !skipped.has(itemGroup(item)))

  // The last copied or shown prompt's mapping stays until replaced.
  function invalidatePrompt() {
    setCopied(false)
    setManualPrompt(null)
  }

  function toggle(group: string) {
    setSkipped((current) => { const next = new Set(current); if (!next.delete(group)) next.add(group); return next })
    invalidatePrompt()
  }

  async function copyPrompt() {
    if (copyingRef.current) return
    const prompt = buildRevisionPrompt(subject, selected, evidence, worksheet ? template : undefined)
    // Clipboard writes can't be cancelled; serialize them and hold the selection until its mapping is saved.
    copyingRef.current = true
    setCopying(true)
    try {
      await navigator.clipboard.writeText(prompt)
      setManualPrompt(null)
      setCopied(true)
      if (copiedTimer.current) window.clearTimeout(copiedTimer.current)
      copiedTimer.current = window.setTimeout(() => setCopied(false), 2000)
    } catch {
      setManualPrompt(prompt)
      toast.error("Could not copy. Select the prompt below and copy it manually.")
    } finally {
      copyingRef.current = false
      setCopying(false)
    }
    // Ratings map by item number, so keep the items this exact prompt listed.
    setPromptItems(selected)
  }

  function apply() {
    if (copyingRef.current) return
    let ratings = new Map<string, StoplightRating>()
    try { ratings = parseRatingsResponse(text, promptItems ?? selected) } catch { /* reported below */ }
    if (!ratings.size) return setError("Couldn't find any ratings. Paste the chatbot's JSON reply after telling it you're done.")
    try { onApply(ratings) } catch (failure) {
      setSaveError(failure instanceof Error ? failure.message : "Could not save ratings. Your reply is still here; try again.")
      return
    }
    setText(""); setSaveError(null)
    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) close(); else onOpenChange(true) }}>
      <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-lg lg:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Revise {subject}</DialogTitle>
          <DialogDescription>{mode === "self" ? "Try the check without notes, then save your rating." : "Copy a prompt to your chatbot, then bring its suggested ratings back here."}</DialogDescription>
        </DialogHeader>
        <FieldGroup>
          <Tabs value={mode} onValueChange={(value) => { setMode(String(value)); invalidatePrompt(); setSaveError(null) }}>
            <TabsList className="flex-wrap overflow-visible">
              <TabsTrigger disabled={copying || !!text.trim()} value="self">Self-check</TabsTrigger>
              <TabsTrigger disabled={copying || !!text.trim()} value="chat">Quiz in chat</TabsTrigger>
              <TabsTrigger disabled={copying || !!text.trim()} value="worksheet">Worksheet</TabsTrigger>
            </TabsList>
          </Tabs>
          {mode === "self" ? current && <div className="grid min-w-0 gap-4">
            <Label htmlFor="self-check-skill">Skill</Label>
            <NativeSelect id="self-check-skill" className="w-full min-w-0" value={current.id} onChange={(event) => setSkillId(event.target.value)}>
              {items.map((item) => <NativeSelectOption key={item.id} value={item.id}>{itemGroup(item)} · {item.name}</NativeSelectOption>)}
            </NativeSelect>
            <div className="grid gap-2 rounded-lg border p-4 wrap-anywhere">
              <strong>{current.name}</strong>
              <p>{current.check || "Explain this skill in your own words and give an example without looking it up."}</p>
            </div>
            <p className="text-sm font-medium">Save your rating</p>
            {RATINGS.map(({ id, label, meaning }) => <Button key={id} variant="outline" aria-pressed={current.rating === id} className="h-auto justify-start py-2 text-left whitespace-normal aria-pressed:bg-accent" onClick={() => {
              try { onApply(new Map([[current.id, id]])); onOpenChange(false) }
              catch (failure) { setSaveError(failure instanceof Error ? failure.message : "Could not save the rating.") }
            }}><strong>{label}</strong><span className="text-muted-foreground">{meaning}</span></Button>)}
            <FieldError>{saveError}</FieldError>
          </div> : <>
          <Field>
            <FieldLabel>1. Choose what to revise</FieldLabel>
            <ul className="divide-y rounded-lg border" aria-label="Groups to include">
              {[...groups].map(([group, groupItems]) => (
                <li key={group}>
                  <Label className="flex cursor-pointer items-center gap-3 px-3 py-2 text-sm">
                    <Checkbox disabled={copying || !!text.trim()} checked={!skipped.has(group)} onCheckedChange={() => toggle(group)} />
                    <span className="min-w-0 flex-1 truncate font-medium">{group}</span>
                    <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{groupItems.length} item{groupItems.length === 1 ? "" : "s"}</span>
                  </Label>
                </li>
              ))}
            </ul>
          </Field>
          <Field>
            <div className="flex items-center justify-between gap-3">
              <FieldLabel>2. Copy the prompt and paste it into a chatbot that can run code</FieldLabel>
              <Button type="button" size="sm" variant="outline" disabled={copying || !selected.length || !!text.trim()} onClick={() => void copyPrompt()}>
                {copied ? <ClipboardCheck /> : <ClipboardCopy />}{copying ? "Copying…" : copied ? "Copied" : "Copy prompt"}
              </Button>
            </div>
            {manualPrompt ? <Textarea readOnly aria-label="Prompt to copy manually" className="max-h-64 overflow-y-auto font-mono text-xs" value={manualPrompt} /> : null}
            {promptItems ? <p role="status" className="text-xs text-muted-foreground">Pasted ratings use the {count(promptItems.length, "item")} in your last copied or shown prompt.</p> : null}
            <FieldDescription>Includes {count(selected.length, "item")} with your current ratings, open mistakes and marks{worksheet ? ", plus the worksheet template" : ""}.</FieldDescription>
          </Field>
          <Field data-invalid={error ? true : undefined}>
            <FieldLabel htmlFor="stoplight-revise-json">{worksheet ? "3. Upload your completed worksheet, then paste the marking reply" : `3. Say "done", then paste the chatbot's reply`}</FieldLabel>
            <Textarea id="stoplight-revise-json" rows={4} className="font-mono text-xs" placeholder='{"ratings":[{"n":1,"rating":"amber","marks":"2/3"}]}'
              value={text} onChange={(event) => { setText(event.target.value); setError(null); setSaveError(null) }} aria-invalid={error ? true : undefined} aria-describedby={error ? "stoplight-revise-json-error" : undefined} />
            {error ? <FieldError id="stoplight-revise-json-error">{error}</FieldError> : saveError ? <FieldError>{saveError}</FieldError> : <FieldDescription>Only the items it rated change. Clear this reply before changing the mode or groups, or copying another prompt.</FieldDescription>}
          </Field>
          </>}
        </FieldGroup>
        <DialogFooter>
          <Button type="button" variant="outline" disabled={copying} onClick={close}>Cancel</Button>
          {mode !== "self" && <Button type="button" disabled={copying || !text.trim() || !(promptItems ?? selected).length} onClick={apply}><Check />Apply ratings</Button>}
        </DialogFooter>
      </DialogContent>
      <DiscardChangesDialog open={confirmingClose} onKeep={() => setConfirmingClose(false)} onDiscard={() => { setConfirmingClose(false); setText(""); setError(null); setSaveError(null); onOpenChange(false) }} />
    </Dialog>
  )
}
