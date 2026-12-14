import { useId, useMemo, useRef, useState, type KeyboardEvent } from "react"
import { ChevronLeft, ChevronRight, Shuffle, CopyPlus } from "lucide-react"
import { toast } from "sonner"

import { MarkdownPreview } from "./markdown-preview"
import { Badge } from "./ui/badge"
import { Button } from "./ui/button"
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "./ui/card"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "./ui/empty"
import { Progress } from "./ui/progress"
import { Separator } from "./ui/separator"
import type { AlternativeMistakeDeck, ExamAttempt, Mistake } from "../lib/exam-data"
import { useChatGPT } from "../lib/chatgpt-client"
import { ChatGPTConnection } from "./chatgpt-connection"
import { formatChatGPTProgress, type ChatGPTProgress } from "../lib/mistake-ai-core"

type MistakeAlternativeDeckProps = {
  mistakes: Mistake[]
  allMistakes: Mistake[]
  attempts: ExamAttempt[]
  deck?: AlternativeMistakeDeck
  onSave: (deck: AlternativeMistakeDeck) => void
}

export function MistakeAlternativeDeck({ mistakes, allMistakes, attempts, deck, onSave }: MistakeAlternativeDeckProps) {
  const { isAuthenticated } = useChatGPT()
  const [generating, setGenerating] = useState(false)
  const generatingRef = useRef(false)
  const answerId = useId()
  const [generationProgress, setGenerationProgress] = useState<ChatGPTProgress | null>(null)
  const sourceMistakeMap = useMemo(() => new Map(mistakes.map((mistake) => [mistake.id, mistake])), [mistakes])
  const cards = useMemo(() => deck?.cards.filter((card) => sourceMistakeMap.has(card.sourceMistakeId)) ?? [], [deck, sourceMistakeMap])
  const cardMap = useMemo(() => new Map(cards.map((card) => [card.sourceMistakeId, card])), [cards])
  const cardIds = cards.map((card) => card.sourceMistakeId).join("\u0000")
  // revealed holds the content of the card whose answer is showing, so a regenerated or synced replacement starts hidden.
  const [view, setView] = useState(() => ({ cardIds, order: cards.map((card) => card.sourceMistakeId), position: 0, revealed: "" }))
  const currentView = view.cardIds === cardIds
  const order = currentView ? view.order : cards.map((card) => card.sourceMistakeId)
  const position = currentView ? view.position : 0
  const current = cardMap.get(order[position])
  const shown = current ? `${current.question}\u0000${current.answer}` : ""
  if (!currentView || view.revealed && view.revealed !== shown) setView({ cardIds, order, position, revealed: "" })
  const revealed = currentView && Boolean(shown) && view.revealed === shown
  const source = current ? sourceMistakeMap.get(current.sourceMistakeId) : undefined
  const staleCount = cards.filter((card) => (sourceMistakeMap.get(card.sourceMistakeId)?.updatedAt ?? "") > card.generatedAt).length
  const missingCount = Math.max(0, mistakes.length - cards.length)

  async function generateDeck() {
    if (generatingRef.current || !mistakes.length) return
    generatingRef.current = true
    setGenerating(true)
    setGenerationProgress(null)
    try {
      const { generateAlternativeMistakeQuestions } = await import("../lib/mistake-ai")
      const generated = await generateAlternativeMistakeQuestions(mistakes, attempts, setGenerationProgress)
      const generatedAt = new Date().toISOString()
      const replacedIds = new Set(mistakes.map((mistake) => mistake.id))
      const validMistakeIds = new Set(allMistakes.map((mistake) => mistake.id))
      onSave({
        cards: [
          ...(deck?.cards ?? []).filter((card) => validMistakeIds.has(card.sourceMistakeId) && !replacedIds.has(card.sourceMistakeId)),
          ...generated.map((card) => ({ ...card, generatedAt })),
        ],
        updatedAt: generatedAt,
      })
      toast.success("Alternative deck generated")
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not generate the alternative deck.")
    } finally {
      generatingRef.current = false
      setGenerating(false)
    }
  }

  function move(offset: number) {
    setView({ cardIds, order, position: (position + offset + order.length) % order.length, revealed: "" })
  }

  function shuffle() {
    const shuffled = [...order]
    for (let index = shuffled.length - 1; index > 0; index -= 1) {
      const swapIndex = Math.floor(Math.random() * (index + 1))
      ;[shuffled[index], shuffled[swapIndex]] = [shuffled[swapIndex], shuffled[index]]
    }
    setView({ cardIds, order: shuffled, position: 0, revealed: "" })
  }

  // Scoped to the deck so arrows still edit text, open menus and scroll the page elsewhere.
  function navigateWithArrows(event: KeyboardEvent) {
    if (order.length < 2 || (event.key !== "ArrowLeft" && event.key !== "ArrowRight") || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.nativeEvent.isComposing) return
    if (!(event.target instanceof Element) || !event.target.closest("button") || event.target.closest("input, textarea, select, a, [role=combobox], [role=slider], [contenteditable]:not([contenteditable=false])")) return
    event.preventDefault()
    move(event.key === "ArrowLeft" ? -1 : 1)
  }

  if (!current || !source) {
    return (
      <Empty className="min-h-96 border">
        <EmptyHeader>
          <EmptyMedia variant="icon"><CopyPlus /></EmptyMedia>
          <EmptyTitle>Create an alternative deck</EmptyTitle>
          <EmptyDescription>ChatGPT will turn each mistake card into a fresh question that tests the same skill, with a separate worked answer.</EmptyDescription>
        </EmptyHeader>
        {generationProgress && generating ? <p role="status" aria-live="polite" className="text-sm text-muted-foreground tabular-nums">{formatChatGPTProgress(generationProgress)}</p> : null}
        {!isAuthenticated && <ChatGPTConnection />}
        <Button onClick={() => void generateDeck()} disabled={!isAuthenticated || !mistakes.length || generating}>
          <CopyPlus />{generating ? "Generating deck…" : `Generate ${mistakes.length} alternative ${mistakes.length === 1 ? "card" : "cards"}`}
        </Button>
        <p className="max-w-lg text-center text-xs text-muted-foreground">Generating sends the mistakes in this view and their exam details to ChatGPT and uses your plan.</p>
      </Empty>
    )
  }

  return (
    <div className="grid gap-4" onKeyDown={navigateWithArrows}>
      <div className="grid w-full min-w-0 gap-2">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-sm font-medium">Alternative deck</p>
            <p className="text-xs text-muted-foreground">
              {position + 1} of {order.length}
              {staleCount || missingCount ? ` · ${staleCount + missingCount} ${staleCount + missingCount === 1 ? "card needs" : "cards need"} generating` : ` · Updated ${new Date(deck!.updatedAt).toLocaleDateString("en-AU", { day: "numeric", month: "short" })}`}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={shuffle} disabled={order.length < 2}><Shuffle />Shuffle</Button>
            <Button size="sm" variant="outline" onClick={() => void generateDeck()} disabled={!isAuthenticated || generating}>
              <CopyPlus />{generating ? "Generating…" : staleCount || missingCount ? "Update deck" : "Regenerate"}
            </Button>
          </div>
        </div>
        <Progress value={(position + 1) / order.length * 100} aria-label={`Alternative card ${position + 1} of ${order.length}`} />
        <p className="text-xs text-muted-foreground">Regenerating sends all {mistakes.length} mistakes in this view and their exam details to ChatGPT.</p>
        {!isAuthenticated && <ChatGPTConnection />}
        {generationProgress && generating ? <p role="status" aria-live="polite" className="text-xs text-muted-foreground tabular-nums">{formatChatGPTProgress(generationProgress)}</p> : null}
      </div>

      <Card className="w-full min-w-0" aria-live="polite">
        <CardHeader className="border-b">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <CardTitle className="text-balance">{current.skill}</CardTitle>
              <CardDescription>Alternative to {source.question}</CardDescription>
            </div>
            <div className="flex flex-wrap justify-end gap-1.5">
              {(source.updatedAt > current.generatedAt) ? <Badge variant="secondary">Needs refresh</Badge> : null}
              <Badge variant="outline">{current.marks} {current.marks === 1 ? "mark" : "marks"}</Badge>
              <Badge variant="outline">{source.category}</Badge>
            </div>
          </div>
        </CardHeader>
        <CardContent className="grid min-h-80 content-start gap-6">
          <section className="min-w-0">
            <p className="mb-3 text-xs font-medium text-muted-foreground ">Question</p>
            <MarkdownPreview unframed>{current.question}</MarkdownPreview>
          </section>
          {revealed ? <Separator /> : null}
          <section id={answerId} hidden={!revealed} className="min-w-0">
            {revealed ? <>
              <p className="mb-3 text-xs font-medium text-muted-foreground ">Worked answer</p>
              <MarkdownPreview unframed>{current.answer}</MarkdownPreview>
            </> : null}
          </section>
        </CardContent>
        <CardFooter className="flex flex-wrap items-center justify-between gap-2">
          <Button variant="outline" onClick={() => move(-1)} disabled={order.length < 2} aria-keyshortcuts="ArrowLeft"><ChevronLeft />Previous</Button>
          <Button variant={revealed ? "outline" : "default"} aria-expanded={revealed} aria-controls={answerId} onClick={() => setView({ cardIds, order, position, revealed: revealed ? "" : shown })}>{revealed ? "Hide answer" : "Show answer"}</Button>
          <Button variant="outline" onClick={() => move(1)} disabled={order.length < 2} aria-keyshortcuts="ArrowRight">Next<ChevronRight /></Button>
        </CardFooter>
      </Card>
      {order.length > 1 ? <p className="text-center text-xs text-muted-foreground">Use the ← and → keys to move between cards while a deck button is focused.</p> : null}
    </div>
  )
}
