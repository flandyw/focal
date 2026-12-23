import { useState, type PointerEvent as ReactPointerEvent } from "react"
import { LayoutGroup, motion, useDragControls } from "framer-motion"
import { Archive, CalendarDays, ChevronDown, GripVertical, MoreHorizontal, Play } from "lucide-react"
import { toast } from "sonner"
import { parseISO } from "date-fns"
import { archiveTask, setEventColumn, setTaskColumn, TASK_COLUMNS, type BoardCard, type TaskColumn } from "../lib/day-plan"
import type { LearningWorkspaceUpdate } from "../lib/learning-workspace"
import { subjectColor } from "../lib/studySubjects"
import type { CalendarEvent } from "../lib/types"
import { cn, formatStudyMinutes } from "../lib/utils"
import { Button } from "./ui/button"
import { Checkbox } from "./ui/checkbox"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "./ui/dropdown-menu"
import { ToggleGroup, ToggleGroupItem } from "./ui/toggle-group"

const LABELS: Record<TaskColumn, string> = { todo: "To do", doing: "In progress", done: "Done" }
const GLIDE = { type: "spring", stiffness: 520, damping: 42 } as const
const shortDate = (date: string) => parseISO(date).toLocaleDateString("en-AU", { day: "numeric", month: "short" })

/** The column under the pointer. The dragged card is on top, so look through everything at that point. */
function columnAt(event: MouseEvent | TouchEvent | PointerEvent): TaskColumn | null {
  if (!("clientX" in event)) return null
  const hit = document.elementsFromPoint(event.clientX, event.clientY).find((element) => element.hasAttribute("data-column"))
  return TASK_COLUMNS.find((column) => column === hit?.getAttribute("data-column")) ?? null
}

/** One entry per subject, in order of its soonest card. */
function groupBySubject(cards: BoardCard[]) {
  const groups = new Map<string, BoardCard[]>()
  for (const card of cards) groups.set(card.subject ?? "", [...(groups.get(card.subject ?? "") ?? []), card])
  return [...groups]
}

function TaskCard({ card, column, today, onMove, onHover, onStart, onArchive, onOpenEvent }: {
  card: BoardCard
  column: TaskColumn
  today: string
  onMove: (column: TaskColumn) => void
  onHover: (column: TaskColumn | null) => void
  onStart: () => void
  onArchive: () => void
  onOpenEvent: () => void
}) {
  const controls = useDragControls()
  const [dragging, setDragging] = useState(false)
  const note = column === "doing" && card.kind === "task" && card.detail !== "Personal study task" ? card.detail : ""
  function grab(event: ReactPointerEvent<HTMLElement>) {
    // Menus open in a portal, so their pointer events reach here without coming from the card.
    if (event.button !== 0 || !event.currentTarget.contains(event.target as Node)) return
    if ((event.target as Element).closest("button, [role=checkbox]")) return
    // Touching a card scrolls the page; the grip drags it.
    if (event.pointerType === "touch" && !(event.target as Element).closest("[data-grip]")) return
    controls.start(event)
  }
  return (
    <motion.li
      layout="position"
      layoutId={`task-${card.id}`}
      transition={GLIDE}
      drag
      dragListener={false}
      dragControls={controls}
      dragSnapToOrigin
      dragMomentum={false}
      onPointerDown={grab}
      onDragStart={() => setDragging(true)}
      onDrag={(event) => onHover(columnAt(event))}
      onDragEnd={(event) => {
        setDragging(false)
        onHover(null)
        const target = event.type === "pointercancel" ? null : columnAt(event)
        if (target && target !== column) onMove(target)
      }}
      className={cn("group relative flex cursor-grab items-start gap-2.5 rounded-lg border bg-card p-3 select-none hover:border-input max-sm:rounded-none max-sm:border-x-0 max-sm:border-b-0 max-sm:px-0 max-sm:py-2.5", dragging && "z-50 cursor-grabbing border-primary shadow-lg hover:border-primary")}
    >
      {/* Above the checkbox, whose enlarged touch area would otherwise cover it. */}
      <span data-grip aria-hidden className="relative z-10 -my-1 -ml-1.5 hidden touch-none self-stretch py-1 text-muted-foreground @2xl:pointer-coarse:flex"><GripVertical className="size-5" /></span>
      <Checkbox className="mt-0.5 size-4.5 rounded-full" aria-label={card.title} checked={column === "done"} onCheckedChange={(checked) => onMove(checked ? "done" : "todo")} />
      <div className="min-w-0 flex-1">
        <p className={cn("text-sm font-medium wrap-anywhere", column === "done" && "text-muted-foreground line-through")}>{card.title}</p>
        {note ? <p className="mt-1 line-clamp-3 text-xs text-muted-foreground">{note}</p> : null}
        <p className="mt-1 text-xs text-muted-foreground tabular-nums">
          {card.kind === "event" ? <>{card.detail} · <span className={cn(column !== "done" && card.date <= today && "text-warning")}>{card.date === today ? "Due today" : `Due ${shortDate(card.date)}`}</span></>
            : <>{formatStudyMinutes(card.minutes)}{card.date !== today ? <span className={cn(card.date < today && "text-warning")}> · {card.date < today ? "from " : ""}{shortDate(card.date)}</span> : null}</>}
        </p>
      </div>
      <div className="-my-1 -mr-1.5 flex shrink-0 text-muted-foreground max-sm:-my-2 max-sm:-mr-3">
        {column !== "done" ? <Button variant="ghost" size="icon-sm" title="Start timer" aria-label={`Start ${card.title}`} onClick={onStart}><Play className="size-3.5 fill-current" /></Button> : null}
        <DropdownMenu>
          <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" className="max-sm:size-11" title="More actions" aria-label={`More actions for ${card.title}`} />}><MoreHorizontal /></DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-44">
            {TASK_COLUMNS.filter((target) => target !== column).map((target) => <DropdownMenuItem key={target} onClick={() => onMove(target)}>Move to {LABELS[target]}</DropdownMenuItem>)}
            <DropdownMenuSeparator />
            {card.kind === "event" ? <DropdownMenuItem onClick={onOpenEvent}><CalendarDays />Open in calendar</DropdownMenuItem>
              : <DropdownMenuItem onClick={onArchive}><Archive />Archive</DropdownMenuItem>}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </motion.li>
  )
}

export function TaskBoard({ board, today, onChange, onEventsChange, onOpenEvent, onStart }: {
  board: Record<TaskColumn, BoardCard[]>
  today: string
  onChange: (update: LearningWorkspaceUpdate) => void
  onEventsChange: (update: (events: CalendarEvent[]) => CalendarEvent[]) => void
  onOpenEvent: (id: string) => void
  onStart: (task: BoardCard) => void
}) {
  const [over, setOver] = useState<TaskColumn | null>(null)
  const [budget, setBudget] = useState("all")
  const [open, setOpen] = useState<string[]>([])
  const move = (card: BoardCard, column: TaskColumn) => card.kind === "event"
    ? onEventsChange((events) => setEventColumn(events, card.id, column))
    : onChange((current) => setTaskColumn(current, card.id, column))
  const archive = (id: string) => {
    onChange((current) => archiveTask(current, id))
    toast("Task archived", { duration: 8000, action: { label: "Undo", onClick: () => onChange((current) => {
      const stamp = new Date().toISOString()
      return { ...current, updatedAt: stamp, tasks: current.tasks.map((task) => task.id === id ? { ...task, archivedAt: undefined, updatedAt: stamp } : task) }
    }) } })
  }
  return (
    <div className="@container px-4 pb-4 sm:px-6">
      {(board.todo.length > 0 || budget !== "all") && (
        <div className="flex flex-wrap items-center justify-between gap-2 py-2">
          <span id="today-task-budget" className="text-xs font-medium text-muted-foreground"><span className="max-sm:hidden">Find a task that fits</span><span className="sm:hidden">Fits in</span></span>
          <ToggleGroup size="sm" variant="outline" spacing={0} className="max-sm:flex-1" aria-labelledby="today-task-budget" value={[budget]} onValueChange={([value]) => setBudget(value ?? "all")}>
            {["all", "15", "30", "60"].map((value) => <ToggleGroupItem key={value} value={value} className="max-sm:flex-1 aria-pressed:bg-primary aria-pressed:text-primary-foreground hover:aria-pressed:bg-primary/90"><span>{value === "all" ? "Any" : `${value} min`}</span></ToggleGroupItem>)}
          </ToggleGroup>
        </div>
      )}
      <LayoutGroup id="today-board">
        <div className="grid gap-3 @2xl:grid-cols-3">
          {TASK_COLUMNS.map((column) => {
            const filtered = column === "todo" && budget !== "all"
            const cards = filtered ? board.todo.filter((card) => card.kind === "task" && card.minutes <= Number(budget)) : board[column]
            return (
              <section key={column} data-column={column} aria-labelledby={`today-column-${column}`} className={cn("min-w-0 rounded-xl bg-muted/50 p-2.5 transition-colors max-sm:bg-transparent max-sm:p-0", over === column && "bg-primary/10",
                // A phone moves cards from their menu, so an empty column is only a gap. Work in progress comes first there.
                column !== "todo" && !cards.length && "max-sm:hidden", column === "doing" && "max-sm:-order-1")}>
                <h3 id={`today-column-${column}`} className={cn("flex justify-between px-1 pt-0.5 pb-2 text-sm font-semibold max-sm:px-0 max-sm:pt-2 max-sm:pb-0", column === "todo" && !board.doing.length && "max-sm:sr-only")}>{LABELS[column]}<span className="font-normal text-muted-foreground tabular-nums">{cards.length}</span></h3>
                {cards.length ? <div className="grid gap-4 max-sm:gap-2">{groupBySubject(cards).map(([subject, items]) => {
                  const key = `${column}:${subject}`
                  const expanded = open.includes(key)
                  // Folded, a subject still shows everything due, or else its next task. Only To do gets long enough to fold.
                  const shown = expanded || column !== "todo" ? items : items.filter((card, index) => index === 0 || card.date <= today)
                  const hidden = items.length - shown.length
                  const foldable = hidden > 0 || expanded
                  return (
                    <div key={key} className="relative">
                      <motion.h4 layout="position" transition={GLIDE} className={cn("flex items-center gap-2 px-1 pb-1.5 text-xs font-medium text-muted-foreground max-sm:px-0 max-sm:pb-0", foldable ? "max-sm:min-h-11" : "max-sm:min-h-9")}>
                        {subject ? <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ background: subjectColor(subject) }} /> : null}
                        <span className="min-w-0 flex-1 wrap-anywhere">{subject || "No subject"}</span>
                        {items.length > 1 ? <span className={cn("shrink-0 font-normal tabular-nums", foldable && "max-sm:invisible")}>{items.length} tasks</span> : null}
                      </motion.h4>
                      <ul className="grid gap-2 max-sm:gap-0">{shown.map((card) => (
                        <TaskCard key={card.id} card={card} column={column} today={today} onHover={setOver} onMove={(target) => move(card, target)}
                          onStart={() => { move(card, "doing"); onStart(card) }} onArchive={() => archive(card.id)} onOpenEvent={() => onOpenEvent(card.id)} />
                      ))}</ul>
                      {foldable ? <motion.div layout="position" transition={GLIDE} className="max-sm:absolute max-sm:top-0 max-sm:-right-2.5"><Button variant="ghost" size="sm" className="mt-1 text-muted-foreground max-sm:mt-0 max-sm:h-11 max-sm:flex-row-reverse" aria-expanded={expanded} aria-label={`${expanded ? "Show fewer" : `Show ${hidden} more`} ${subject || "other"} tasks`}
                        onClick={() => setOpen((current) => expanded ? current.filter((item) => item !== key) : [...current, key])}><ChevronDown className={cn(expanded && "rotate-180")} />{expanded ? "Show fewer" : `${hidden} more`}</Button></motion.div> : null}
                    </div>
                  )
                })}</div> : <p role={filtered ? "status" : undefined} className="rounded-lg border border-dashed px-3 py-6 text-center text-xs text-muted-foreground">{filtered ? `No tasks fit in ${budget} minutes.` : column === "todo" ? "Nothing left to do" : column === "doing" ? "Move a task here when you start it" : "Finished tasks land here"}</p>}
              </section>
            )
          })}
        </div>
      </LayoutGroup>
    </div>
  )
}
