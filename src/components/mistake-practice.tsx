import { useState } from "react"
import { count } from "../lib/utils"
import { ArrowLeft, ArrowRight, RotateCcw, Shuffle } from "lucide-react"
import { MarkdownPreview } from "./markdown-preview"
import { MistakeAttachments } from "./mistake-attachments"
import { Button } from "./ui/button"
import { Badge } from "./ui/badge"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "./ui/dialog"
import { Progress } from "./ui/progress"
import type { Mistake } from "../lib/exam-data"

export function MistakePractice({ mistakes, onClose, returnLabel = "Back to library" }: { mistakes: Mistake[]; onClose: () => void; returnLabel?: string }) {
  const [cards, setCards] = useState(mistakes)
  const [index, setIndex] = useState(0)
  const [revealed, setRevealed] = useState(false)
  const [finished, setFinished] = useState(false)
  const card = cards[index]
  function go(next: number) { setIndex(next); setRevealed(false) }
  return <Dialog open onOpenChange={(open) => { if (!open) onClose() }}>
    <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-3xl" onKeyDown={(event) => {
      if (finished || !card || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.nativeEvent.isComposing) return
      // Shortcuts apply on the dialog itself or its buttons; links, fields, sliders and focused scrollable content keep their own keys.
      const target = event.target as HTMLElement
      if (target !== event.currentTarget && (!target.closest("button") || target.closest("a, input, textarea, select, [role=combobox], [role=slider], [role=separator], [contenteditable]:not([contenteditable=false])"))) return
      if (event.key === " ") {
        if (target !== event.currentTarget) return
        event.preventDefault(); setRevealed(!revealed)
      }
      else if (event.key === "ArrowLeft") { event.preventDefault(); if (index > 0) go(index - 1) }
      else if (event.key === "ArrowRight") { event.preventDefault(); if (index < cards.length - 1) go(index + 1) }
    }}>
      <DialogHeader>
        <DialogTitle>{finished ? "Practice complete" : "Practice your way"}</DialogTitle>
        <DialogDescription>Explore answers at your own pace. Practice does not change your review schedule.</DialogDescription>
      </DialogHeader>
      {finished ? <div className="grid justify-items-center gap-5 py-10 text-center">
        <p className="font-heading text-xl">{count(cards.length, "card")} explored</p>
        <p className="text-muted-foreground">Come back to these whenever you need a refresher.</p>
        <div className="flex flex-wrap justify-center gap-2"><Button variant="outline" onClick={() => { go(0); setFinished(false) }}><RotateCcw />Start again</Button><Button onClick={onClose}>{returnLabel}</Button></div>
      </div> : card ? <div className="grid gap-5">
        <div className="flex items-center justify-between"><span className="text-sm text-muted-foreground tabular-nums" aria-live="polite">Card {index + 1} of {cards.length}</span>{cards.length > 1 ? <Button variant="ghost" size="sm" onClick={() => {
          const shuffled = [...cards]
          for (let i = shuffled.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]] }
          setCards(shuffled); go(0)
        }}><Shuffle />Shuffle & restart</Button> : null}</div>
        <Progress value={(index + 1) / cards.length * 100} aria-label="Practice progress" />
        <div className="flex flex-wrap gap-2"><Badge variant="secondary">{card.category}</Badge>{card.areaOfStudy ? <Badge variant="outline">{card.areaOfStudy}</Badge> : null}</div>
        {card.questionText?.trim() && card.questionText.trim() !== card.question.trim() ? (
          <>
            <h3 className="focal-section-title"><MarkdownPreview inline>{card.question}</MarkdownPreview></h3>
            <div className="min-h-20"><MarkdownPreview>{card.questionText}</MarkdownPreview><MistakeAttachments attachments={card.attachments} /></div>
          </>
        ) : (
          <div className="min-h-20"><MarkdownPreview>{card.questionText?.trim() || card.question}</MarkdownPreview><MistakeAttachments attachments={card.attachments} /></div>
        )}
        <Button variant="secondary" aria-expanded={revealed} aria-keyshortcuts="Space" onClick={() => setRevealed(!revealed)}>{revealed ? "Hide answer" : "Reveal answer"}</Button>
        {revealed ? <div className="grid gap-5 rounded-xl border bg-muted/30 p-5">
          <section><h4 className="mb-2 font-semibold">What went wrong</h4><MarkdownPreview>{card.explanation}</MarkdownPreview></section>
          <section><h4 className="mb-2 font-semibold">A better approach</h4><MarkdownPreview>{card.correction}</MarkdownPreview></section>
        </div> : null}
        <div className="flex justify-between gap-2"><Button variant="outline" disabled={index === 0} aria-keyshortcuts="ArrowLeft" onClick={() => go(index - 1)}><ArrowLeft />Previous</Button><Button aria-keyshortcuts="ArrowRight" onClick={() => index === cards.length - 1 ? setFinished(true) : go(index + 1)}>{index === cards.length - 1 ? "Finish practice" : "Next card"}<ArrowRight /></Button></div>
      </div> : <Button onClick={onClose}>{returnLabel}</Button>}
    </DialogContent>
  </Dialog>
}
