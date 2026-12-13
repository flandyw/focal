import { useEffect, useState } from "react"
import {
  ArrowUpRight, BookOpen, CalendarDays, ChartNoAxesCombined, Check, ChevronRight,
  FileText, Layers, Pause, Play, RotateCcw, Sun, Target, Timer,
} from "lucide-react"
import { routePath } from "../lib/routes"
import { FocalMark } from "./focal-mark"
import { StudyLandscape } from "./study-landscape"
import { TimerReadout } from "./timer-readout"

const pages = [
  { view: "today", icon: Sun, label: "Today" },
  { view: "calendar", icon: CalendarDays, label: "Calendar" },
  { view: "focus", icon: Timer, label: "Study timer" },
  { view: "progress", icon: ChartNoAxesCombined, label: "Progress" },
  { view: "subjects", icon: BookOpen, label: "Subjects" },
  { view: "exams", icon: FileText, label: "Practice" },
  { view: "mistakes", icon: Layers, label: "Mistakes" },
] as const

type PreviewPage = (typeof pages)[number]["view"]

const tasks = [
  { subject: "English", title: "Draft comparative essay", duration: "1h", colour: "#9c72db" },
  { subject: "Mathematical Methods", title: "Integration by substitution", duration: "45m", colour: "#3479e7" },
  { subject: "Chemistry", title: "Revise redox reactions", duration: "30m", colour: "#199979" },
]

const schedule = [
  ["Mon 12", "4:00 pm", "Integration by substitution", "45m"],
  ["Tue 13", "9:15 am", "English · Text response SAC", "1h"],
  ["Wed 14", "3:30 pm", "Chemistry · Practice exam", "3h 15m"],
  ["Thu 15", "5:00 pm", "Methods · Review mistakes", "30m"],
  ["Fri 16", "1:30 pm", "Chemistry · Redox SAC", "50m"],
]

const papers = [
  ["Mathematical Methods", "2025 VCAA Exam 1", "36 / 40", "90%"],
  ["Chemistry", "2024 VCAA Exam", "102 / 120", "85%"],
  ["Mathematical Methods", "2024 VCAA Exam 2", "64 / 80", "80%"],
  ["Mathematical Methods", "2024 VCAA Exam 1", "31 / 40", "78%"],
]

function PreviewTimer({ start }: { start: boolean }) {
  const [running, setRunning] = useState(start)
  const [seconds, setSeconds] = useState(0)
  useEffect(() => {
    if (!running) return
    let last = Date.now()
    const interval = setInterval(() => {
      const elapsed = Math.round((Date.now() - last) / 1000)
      last += elapsed * 1000
      setSeconds(value => value + elapsed)
    }, 1000)
    return () => clearInterval(interval)
  }, [running])
  const display = [Math.floor(seconds / 60), seconds % 60].map(n => String(n).padStart(2, "0")).join(":")
  return <div className="my-auto text-center">
    <TimerReadout label="Stopwatch" display={display} status={running ? "Studying" : seconds ? "Paused" : "Ready"} elapsed={seconds} progress={0} overtime={false} announcement="" />
    <div className="mt-5 flex justify-center gap-2">
      <button className="demo-action" onClick={() => setRunning(!running)}>
        {running ? <><Pause size={14} />Pause</> : <><Play size={14} />{seconds ? "Resume" : "Start"}</>}
      </button>
      <button className="rounded-lg border px-3" aria-label="Reset stopwatch" onClick={() => { setRunning(false); setSeconds(0) }}><RotateCcw size={16} /></button>
    </div>
  </div>
}

function ReviewCard() {
  const [answer, setAnswer] = useState(false)
  return <div className="my-auto rounded-2xl bg-primary/7 px-4 py-10 text-center">
    <p className="font-semibold text-primary">Chemistry · Redox reactions</p>
    <p className="mx-auto my-7 max-w-sm text-balance text-2xl font-semibold tracking-tight" aria-live="polite">
      {answer ? "The oxidising agent gains electrons and is reduced." : "What happens to the oxidising agent in a redox reaction?"}
    </p>
    <button className="demo-action" onClick={() => setAnswer(!answer)}>{answer ? "Show question" : "Reveal answer"}</button>
  </div>
}

export function StudyPreview() {
  const [page, setPage] = useState<PreviewPage>("today")
  const [autoStart, setAutoStart] = useState(false)
  const [done, setDone] = useState([true, false, false])
  const current = pages.find(item => item.view === page)!
  function goTo(view: PreviewPage, start = false) {
    setAutoStart(start)
    setPage(view)
    const preview = document.getElementById("preview")
    if (preview && (preview.getBoundingClientRect().top < 80 || preview.getBoundingClientRect().bottom > innerHeight)) {
      preview.scrollIntoView()
    }
  }

  return <section id="preview" aria-label="Interactive Focal preview with sample data" className="mx-auto">
    <div className="demo-window">
      <nav aria-label="Preview pages" className="hidden flex-col border-r bg-sidebar p-4 md:flex">
        <div className="mb-5 flex items-center gap-2.5 p-2 text-xl font-semibold tracking-tight"><FocalMark className="size-7 text-primary" />Focal</div>
        {pages.map(({ view, icon: Icon, label }) => <div key={view}>
          {view === "today" || view === "subjects" ? <p className="mb-2 px-2 pt-3 text-xs font-medium text-muted-foreground">{view === "today" ? "Workspace" : "Study"}</p> : null}
          <button aria-pressed={page === view} onClick={() => goTo(view)} className="mb-1 flex w-full items-center gap-3 rounded-lg px-2.5 py-2.5 font-medium text-sidebar-foreground hover:bg-primary/5 aria-pressed:bg-primary/10 aria-pressed:font-semibold aria-pressed:text-primary">
            <Icon size={17} />{label}
          </button>
        </div>)}
      </nav>
      <div className="flex min-w-0 flex-col gap-5 p-4 sm:p-7">
        <div className="flex items-center justify-between gap-2 md:hidden">
          <div className="flex items-center gap-2 font-semibold"><FocalMark className="size-6 text-primary" />Focal</div>
          <select className="rounded-lg border bg-card p-2" value={page} aria-label="Preview page" onChange={event => goTo(event.target.value as PreviewPage)}>
            {pages.map(({ view, label }) => <option key={view} value={view}>{label}</option>)}
          </select>
        </div>
        <div className="flex items-center justify-between gap-2">
          <div className="flex flex-wrap items-baseline gap-x-3">
            <h2 className="text-2xl font-semibold tracking-tight sm:text-[1.75rem]">{current.label}</h2>
            {page === "today" && <span className="text-muted-foreground max-sm:hidden">Monday, 12 October</span>}
          </div>
          {page === "today" ? <button className="demo-action" onClick={() => goTo("focus", true)}><Play className="size-3 fill-current" /> Try timer</button>
            : <a href={routePath({ view: page })} className="site-link">Open in app <ArrowUpRight size={15} /></a>}
        </div>
        {page === "today" && <>
          <div className="relative isolate overflow-hidden rounded-2xl bg-primary/8 p-4 sm:px-6 sm:py-5">
            <StudyLandscape />
            <div className="relative">
              <p className="flex items-center gap-2 font-medium text-primary"><Target size={17} />Daily goal</p>
              <p className="mt-1 text-base text-muted-foreground"><strong className="text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">2h 15m</strong> / 3h</p>
              <div className="my-2.5 h-2 w-[45%] rounded-full bg-primary/15"><div className="h-full w-3/4 rounded-full bg-primary" /></div>
              <p className="text-muted-foreground">45m to go</p>
            </div>
          </div>
          <div className="grid gap-4 lg:grid-cols-[1.6fr_1fr]">
            <div className="rounded-2xl border px-4 pt-4 sm:px-5">
              <h3 className="mb-1 text-lg font-semibold tracking-tight">My plan <span className="ml-2 text-xs font-medium tracking-normal text-muted-foreground">{done.filter(Boolean).length} of 3 done</span></h3>
              {tasks.map(({ title, subject, duration, colour }, i) =>
                <button key={title} role="checkbox" aria-checked={done[i]} onClick={() => setDone(done.map((checked, j) => i === j ? !checked : checked))}
                  className="group flex w-full items-center gap-3 border-b py-3 text-left last:border-0">
                  <span className="grid size-5 shrink-0 place-items-center rounded-full border border-input group-hover:border-primary group-aria-checked:border-primary group-aria-checked:bg-primary group-aria-checked:text-background">{done[i] && <Check size={14} />}</span>
                  <span className="flex-1"><span className="font-medium group-aria-checked:text-muted-foreground group-aria-checked:line-through">{title}</span>
                    <span className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground"><span className="size-2 rounded-full" style={{background: colour}} />{subject}</span>
                  </span>
                  <span className="text-muted-foreground">{duration}</span>
                </button>)}
            </div>
            <div className="flex flex-col gap-4">
              <button className="flex items-center gap-3 rounded-2xl border p-4 font-medium hover:bg-primary/5" onClick={() => goTo("mistakes")}><Layers className="size-5 text-primary" />1 mistake to review<ChevronRight className="ml-auto size-4" /></button>
              <div className="flex-1 rounded-2xl border p-4">
                <h3 className="mb-3 text-lg font-semibold tracking-tight">Upcoming SACs</h3>
                {[schedule[1], schedule[4]].map(([date, , name]) => <p key={date} className="mb-3 flex items-center justify-between gap-1">
                  <span>{name.split(" · ")[0]}</span><span className="text-muted-foreground">{date} Oct</span>
                </p>)}
              </div>
            </div>
          </div>
        </>}
        {page === "focus" && <PreviewTimer start={autoStart} />}
        {page === "mistakes" && <ReviewCard />}
        {(page === "calendar" || page === "exams") && <div>
          <h3 className="mb-3 text-lg font-semibold">{page === "calendar" ? "12–16 October" : "Recent papers"}</h3>
          {(page === "calendar" ? schedule : papers).map(([title, detail, item, value]) => (
            <div key={title + detail} className="grid grid-cols-[1fr_auto] items-center gap-2 border-t py-4 sm:grid-cols-[1fr_1.5fr_auto]">
              <div className="font-semibold">{title}<p className="text-xs font-normal text-muted-foreground">{detail}</p></div>
              <span className="max-sm:row-start-2">{item}</span><strong className="text-base text-primary">{value}</strong>
            </div>
          ))}
        </div>}
        {page === "progress" && <div className="rounded-2xl border p-6">
          <h3 className="text-lg font-semibold">Last week</h3>
          <p className="mt-1 text-muted-foreground">14h of study</p>
          <div className="mt-6 flex h-56 items-end justify-between">
            {[2, 1.5, 2.5, 1, 3, 2.5, 1.5].map((hours, i) => <div key={i} className="flex h-full w-[10%] flex-col justify-end gap-2 text-center text-xs">
              {hours}h<div className="rounded-t-md bg-primary" style={{ height: hours * 25 + "%" }} />{"MTWTFSS"[i]}
            </div>)}
          </div>
        </div>}
        {page === "subjects" && <div className="grid gap-3">
          {tasks.map(({ subject, colour, title }) => <div key={subject} className="rounded-xl border p-5">
            <h3 className="flex items-center gap-2 text-base font-semibold"><span className="size-3 rounded-full" style={{ background: colour }} />{subject}</h3>
            <p className="mt-2 text-muted-foreground">Next up · {title}</p>
            <a href={routePath({ view: "stoplight", subject })} className="site-link">Explore skills <ArrowUpRight size={14} /></a>
            <a href={routePath({ view: "goals", subject })} className="site-link ml-4">Set goals <ArrowUpRight size={14} /></a>
          </div>)}
        </div>}
      </div>
    </div>
    <p className="mt-5 text-center text-sm text-muted-foreground">Interactive preview · Sample data</p>
  </section>
}
