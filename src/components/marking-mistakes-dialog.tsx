import { useState } from "react"
import { MISTAKE_CATEGORIES, type ExamAttempt, type Mistake, type MistakeCategory, type QuestionResult } from "../lib/exam-data"
import { DiscardChangesDialog } from "./discard-changes-dialog"
import { Button } from "./ui/button"
import { Checkbox } from "./ui/checkbox"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "./ui/dialog"
import { Field, FieldError, FieldLabel } from "./ui/field"
import { NativeSelect, NativeSelectOption } from "./ui/native-select"
import { Textarea } from "./ui/textarea"

export function MarkingMistakesDialog({ attempt, results, onClose, onSave }: { attempt: ExamAttempt; results: QuestionResult[]; onClose: () => void; onSave: (mistakes: Mistake[]) => void }) {
  const [initial] = useState(() => results.map((result) => ({ result, selected: false, category: "Other" as MistakeCategory, explanation: result.examinerNote ?? "", correction: "" })))
  const [cards, setCards] = useState(initial)
  const [confirmingClose, setConfirmingClose] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const selected = cards.filter((card) => card.selected)
  // Prefilled examiner notes alone aren't changes worth confirming.
  function close() { if (cards.some((card, index) => card.correction || card.explanation !== initial[index].explanation || card.category !== initial[index].category)) setConfirmingClose(true); else onClose() }
  return <Dialog open onOpenChange={(open) => { if (!open) close() }}>
    <DialogContent className="overflow-hidden sm:max-w-2xl">
      <DialogHeader><DialogTitle>Turn lost marks into revision</DialogTitle><DialogDescription>Your exam is saved. Select missed questions to write revision cards. You can return from the attempt in Practice.</DialogDescription></DialogHeader>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" form="marked-mistakes" disabled={!selected.length}>Create {selected.length || ""} {selected.length === 1 ? "card" : "cards"}</Button>
        <Button variant="outline" onClick={close}>Later</Button>
      </div>
      <form id="marked-mistakes" className="-mx-1 grid min-h-16 gap-3 overflow-y-auto px-1 py-1" onSubmit={(event) => {
        event.preventDefault()
        const timestamp = new Date().toISOString()
        if (selected.some((card) => !card.explanation.trim() || !card.correction.trim())) return setError("Add an explanation and correction for each selected question.")
        setError(null)
        try { onSave(selected.map(({ result, category, explanation, correction }) => ({
          id: crypto.randomUUID(), attemptId: attempt.id, question: result.label, category,
          explanation: explanation.trim(), correction: correction.trim(),
          totalMarks: result.maxMarks, marksLost: result.maxMarks - result.marksAwarded,
          areaOfStudy: result.areaOfStudy, topic: result.topic, itemIds: result.itemIds, itemsBy: result.itemsBy,
          resolved: false, createdAt: timestamp, updatedAt: timestamp,
        }))) } catch (failure) {
          setError(failure instanceof Error ? failure.message : "Couldn’t save just now. Your notes are still here, so give it another try.")
        }
      }}>
        {cards.map((card, index) => <div key={card.result.id} className="grid gap-3 border-b pb-5 last:border-0">
          <label className="flex items-center gap-2 text-sm font-medium"><Checkbox checked={card.selected} onCheckedChange={(selected) => setCards((current) => current.map((item, i) => i === index ? { ...item, selected: selected === true } : item))} />{card.result.label}<span className="ml-auto text-muted-foreground tabular-nums">{card.result.maxMarks - card.result.marksAwarded} mark{card.result.maxMarks - card.result.marksAwarded === 1 ? "" : "s"} lost</span></label>
          {card.selected ? <>
            <Field><FieldLabel htmlFor={`mark-category-${index}`}>Category</FieldLabel><NativeSelect id={`mark-category-${index}`} value={card.category} onChange={(event) => setCards((current) => current.map((item, i) => i === index ? { ...item, category: event.target.value as MistakeCategory } : item))}>{MISTAKE_CATEGORIES.map((category) => <NativeSelectOption key={category} value={category}>{category}</NativeSelectOption>)}</NativeSelect></Field>
            <Field><FieldLabel htmlFor={`mark-explanation-${index}`}>What went wrong?</FieldLabel><Textarea id={`mark-explanation-${index}`} required value={card.explanation} onChange={(event) => setCards((current) => current.map((item, i) => i === index ? { ...item, explanation: event.target.value } : item))} /></Field>
            <Field><FieldLabel htmlFor={`mark-correction-${index}`}>How will you fix it?</FieldLabel><Textarea id={`mark-correction-${index}`} required value={card.correction} onChange={(event) => setCards((current) => current.map((item, i) => i === index ? { ...item, correction: event.target.value } : item))} /></Field>
          </> : null}
        </div>)}
      </form>
      {error ? <FieldError>{error}</FieldError> : null}
    </DialogContent>
    <DiscardChangesDialog open={confirmingClose} onKeep={() => setConfirmingClose(false)} onDiscard={onClose} />
  </Dialog>
}
