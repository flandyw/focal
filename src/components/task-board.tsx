import { useState } from "react"
import { Archive, CalendarDays, ChevronDown, MoreHorizontal, Play } from "lucide-react"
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
const DRAG_TYPE = "application/x-focal-task"
const shortDate = (date: string) => parseISO(date).toLocaleDateString("en-AU", { day: "numeric", month: "short" })

/** One entry per subject, in order of its soonest card. Cards without a subject stand alone. */
function groupBySubject(cards: BoardCard[]) {
  const groups = new Map<string, BoardCard[]>()
  for (const card of cards) {
    const key = card.subject ?? card.id
    groups.set(key, [...(groups.get(key) ?? []), card])
  }
  return [...groups]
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
  const move = (id: string, column: TaskColumn) => TASK_COLUMNS.some((from) => board[from].some((card) => card.id === id && card.kind === "event"))
    ? onEventsChange((events) => setEventColumn(events, id, column))
    : onChange((current) => setTaskColumn(current, id, column))
  const archive = (id: string) => {
    onChange((current) => archiveTask(current, id))
    toast("Task archived", { duration: 8000, action: { label: "Undo", onClick: () => onChange((current) => {
      const stamp = new Date().toISOString()
      return { ...current, updatedAt: stamp, tasks: current.tasks.map((task) => task.id === id ? { ...task, archivedAt: undefined, updatedAt: stamp } : task) }
    }) } })
  }
  const row = (task: BoardCard, column: TaskColumn, grouped = false) => (
    <div
      draggable
      onDragStart={(event) => { event.dataTransfer.setData(DRAG_TYPE, task.id); event.dataTransfer.effectAllowed = "move" }}
      onDragEnd={() => setOver(null)}
      className="flex cursor-grab items-start gap-2.5 p-3 active:cursor-grabbing"
    >
      <Checkbox className="mt-0.5 size-4.5 rounded-full" aria-label={task.title} checked={column === "done"} onCheckedChange={(checked) => move(task.id, checked ? "done" : "todo")} />
      <div className="min-w-0 flex-1">
        <p className={cn("text-sm font-medium wrap-anywhere", column === "done" && "text-muted-foreground line-through")}>{task.title}</p>
        {column === "doing" && task.kind === "task" && task.detail !== "Personal study task" ? <p className="mt-1 line-clamp-3 text-xs text-muted-foreground">{task.detail}</p> : null}
        <p className="mt-1 text-xs text-muted-foreground tabular-nums">
          {task.subject && !grouped ? <><span aria-hidden className="mr-1.5 inline-block size-2 rounded-full" style={{ background: subjectColor(task.subject) }} />{task.subject} · </> : null}
          {task.kind === "event" ? <>{task.detail} · <span className={cn(column !== "done" && task.date <= today && "text-warning")}>{task.date === today ? "Due today" : `Due ${shortDate(task.date)}`}</span></>
            : <>{formatStudyMinutes(task.minutes)}{task.date !== today ? <span className={cn(task.date < today && "text-warning")}> · {task.date < today ? "from " : ""}{shortDate(task.date)}</span> : null}</>}
        </p>
      </div>
      <div className="-my-1 -mr-1.5 flex shrink-0 text-muted-foreground">
        {column !== "done" ? <Button variant="ghost" size="icon-sm" title="Start" aria-label={`Start ${task.title}`} onClick={() => { move(task.id, "doing"); onStart(task) }}><Play className="size-3.5 fill-current" /></Button> : null}
        <DropdownMenu>
          <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" title="More actions" aria-label={`More actions for ${task.title}`} />}><MoreHorizontal /></DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-44">
            {TASK_COLUMNS.filter((target) => target !== column).map((target) => <DropdownMenuItem key={target} onClick={() => move(task.id, target)}>Move to {LABELS[target]}</DropdownMenuItem>)}
            <DropdownMenuSeparator />
            {task.kind === "event" ? <DropdownMenuItem onClick={() => onOpenEvent(task.id)}><CalendarDays />Open in calendar</DropdownMenuItem>
              : <DropdownMenuItem onClick={() => archive(task.id)}><Archive />Archive</DropdownMenuItem>}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  )
  const group = (subject: string, cards: BoardCard[]) => {
    const expanded = open.includes(subject)
    // Folded, a subject still shows everything due, or else its next task.
    const shown = expanded ? cards : cards.filter((card, index) => index === 0 || card.date <= today)
    const hidden = cards.length - shown.length
    return (
      <li key={subject} className="rounded-md border bg-card">
        <h4 className="flex items-center gap-2 px-3 pt-3 text-sm font-semibold">
          <span aria-hidden className="size-2.5 shrink-0 rounded-full" style={{ background: subjectColor(subject) }} />
          <span className="min-w-0 flex-1 wrap-anywhere">{subject}</span>
          <span className="shrink-0 text-xs font-normal text-muted-foreground tabular-nums">{cards.length} tasks · {formatStudyMinutes(cards.reduce((sum, card) => sum + card.minutes, 0))}</span>
        </h4>
        <ul className="divide-y divide-border/75">{shown.map((card) => <li key={card.id}>{row(card, "todo", true)}</li>)}</ul>
        {hidden > 0 || expanded ? <Button variant="ghost" size="sm" className="w-full rounded-t-none border-0 border-t border-border/75 text-muted-foreground" aria-expanded={expanded} aria-label={`${expanded ? "Show fewer" : `Show ${hidden} more`} ${subject} tasks`}
          onClick={() => setOpen((current) => expanded ? current.filter((item) => item !== subject) : [...current, subject])}>{expanded ? "Show fewer" : `${hidden} more`}<ChevronDown className={cn(expanded && "rotate-180")} /></Button> : null}
      </li>
    )
  }
  return (
    <div className="@container px-4 pb-4 sm:px-6">
      {(board.todo.length > 0 || budget !== "all") && (
        <div className="flex flex-wrap items-center justify-between gap-2 py-2">
          <span id="today-task-budget" className="text-xs font-medium text-muted-foreground">Find a task that fits</span>
          <ToggleGroup size="sm" variant="outline" spacing={0} aria-labelledby="today-task-budget" value={[budget]} onValueChange={([value]) => setBudget(value ?? "all")}>
            {["all", "15", "30", "60"].map((value) => <ToggleGroupItem key={value} value={value} className="aria-pressed:bg-primary aria-pressed:text-primary-foreground hover:aria-pressed:bg-primary/90"><span>{value === "all" ? "All" : `${value} min`}</span></ToggleGroupItem>)}
          </ToggleGroup>
        </div>
      )}
      <div className="grid gap-3 @2xl:grid-cols-3">
        {TASK_COLUMNS.map((column) => {
          const filtered = column === "todo" && budget !== "all"
          const tasks = filtered ? board.todo.filter((task) => task.kind === "task" && task.minutes <= Number(budget)) : board[column]
          return (
            <section
              key={column}
              aria-labelledby={`today-column-${column}`}
              className={cn("min-w-0 rounded-lg bg-muted/50 p-2", over === column && "bg-primary/10 ring-1 ring-primary")}
              onDragOver={(event) => {
                if (!event.dataTransfer.types.includes(DRAG_TYPE)) return
                event.preventDefault()
                setOver(column)
              }}
              onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(null) }}
              onDrop={(event) => {
                setOver(null)
                const id = event.dataTransfer.getData(DRAG_TYPE)
                if (!id) return
                event.preventDefault()
                move(id, column)
              }}
            >
              <h3 id={`today-column-${column}`} className="flex justify-between px-1 pt-1 pb-3 text-sm font-semibold">{LABELS[column]}<span className="font-normal text-muted-foreground tabular-nums">{tasks.length}</span></h3>
              {tasks.length ? <ul className="-m-1 grid max-h-[36rem] content-start gap-2 overflow-y-auto p-1">{(column === "todo" ? groupBySubject(tasks) : tasks.map((task): [string, BoardCard[]] => [task.id, [task]])).map(([key, cards]) =>
                cards.length > 1 ? group(key, cards) : <li key={key} className="rounded-md border bg-card">{row(cards[0], column)}</li>)}</ul> : <p role={filtered ? "status" : undefined} className="px-1 py-3 text-xs text-muted-foreground">{filtered ? `No tasks fit in ${budget} minutes.` : "No tasks"}</p>}
            </section>
          )
        })}
      </div>
    </div>
  )
}
