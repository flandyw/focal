import { useState } from "react"
import { Archive, CalendarDays, MoreHorizontal, Play } from "lucide-react"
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
      <div className="grid gap-3 @xl:grid-cols-3">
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
              <h3 id={`today-column-${column}`} className="flex justify-between px-1 pb-2 text-xs font-medium text-muted-foreground">{LABELS[column]}<span className="tabular-nums">{tasks.length}</span></h3>
              {tasks.length ? <ul className="grid gap-2">{tasks.map((task) => (
                <li
                  key={task.id}
                  draggable
                  onDragStart={(event) => { event.dataTransfer.setData(DRAG_TYPE, task.id); event.dataTransfer.effectAllowed = "move" }}
                  onDragEnd={() => setOver(null)}
                  className="cursor-grab rounded-md border bg-card p-2.5 active:cursor-grabbing"
                >
                  <div className="flex items-start gap-2.5">
                    <Checkbox className="mt-0.5 size-4.5 rounded-full" aria-label={task.title} checked={column === "done"} onCheckedChange={(checked) => move(task.id, checked ? "done" : "todo")} />
                    <div className="min-w-0 flex-1">
                      <p className={cn("text-sm font-medium wrap-anywhere", column === "done" && "text-muted-foreground line-through")}>{task.title}</p>
                      <p className="mt-0.5 text-xs wrap-anywhere text-muted-foreground">
                        {task.subject ? <span aria-hidden className="mr-1.5 inline-block size-2 rounded-full" style={{ background: subjectColor(task.subject) }} /> : null}
                        {task.kind === "event" ? [task.detail, task.subject].filter(Boolean).join(" · ") : task.subject || task.detail}
                      </p>
                    </div>
                  </div>
                  <div className="mt-1 flex items-center gap-1 pl-7 text-xs text-muted-foreground tabular-nums">
                    <span className="mr-auto">{task.kind === "event" ? <span className={cn(column !== "done" && task.date <= today && "text-warning")}>{task.date === today ? "Due today" : `Due ${shortDate(task.date)}`}</span>
                      : <>{formatStudyMinutes(task.minutes)}{task.date < today ? <span className="text-warning"> · from {shortDate(task.date)}</span> : null}</>}</span>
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
                </li>
              ))}</ul> : <p role={filtered ? "status" : undefined} className="px-1 py-3 text-xs text-muted-foreground">{filtered ? `No tasks fit in ${budget} minutes.` : "No tasks"}</p>}
            </section>
          )
        })}
      </div>
    </div>
  )
}
