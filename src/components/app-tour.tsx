import { useLayoutEffect, useRef, useState } from "react"
import type { AppView } from "../lib/app-view"
import { useBackClose } from "../lib/mobile"
import { Button } from "./ui/button"

const STEPS = [
  { view: "today", target: "goal", label: "Today", title: "Set a daily goal", text: "Choose your study days and a realistic time target. As you finish sessions, the bar on Today fills up.", action: "Set goal" },
  { view: "calendar", target: "event", label: "Calendar", title: "Make room for study", text: "Add a class, deadline or study block. Choose a date to see what else you have on that day.", action: "Add event" },
  { view: "focus", target: "timer", label: "Study timer", title: "Choose how to study", text: "Start Free study right away, or choose a subject for Pomodoro blocks with breaks. Use Timed paper for exam conditions.", action: "Use timer" },
  { view: "exams", target: "exam", label: "Practice", title: "Learn from a paper", text: "Enter your mark after a practice exam. Save tricky questions in Mistakes and check your results in Progress.", action: "Log exam" },
  { view: "today", target: "task", label: "Today", title: "Plan your next task", text: "Try “Review 5 chemistry questions” for 20 minutes. Press play beside the task to start a session.", action: "Add task" },
] as const

export function AppTour({ view, onNavigate, onClose }: { view: AppView; onNavigate: (view: AppView) => void; onClose: () => void }) {
  const [index, setIndex] = useState(0)
  const step = STEPS[index]
  const last = index === STEPS.length - 1
  const dialog = useRef<HTMLDialogElement>(null)
  const exit = useRef<HTMLButtonElement>(null)
  const primary = useRef<HTMLButtonElement>(null)
  const [spot, setSpot] = useState<{ target: HTMLElement; rect: DOMRect } | null>(null)
  useBackClose(exit)

  useLayoutEffect(() => {
    const node = dialog.current!
    node.showModal()
    return () => node.close()
  }, [])

  useLayoutEffect(() => {
    primary.current?.focus({ preventScroll: true })
    if (view !== step.view) return
    const main = document.getElementById("main-content")
    if (!main) return
    // Lazy pages may still be showing their loading placeholder.
    let target: HTMLElement | null = null
    const measure = () => {
      const next = main.querySelector<HTMLElement>(`[data-tour="${step.target}"]`)
      if (next && target !== next) next.scrollIntoView({ block: "nearest", behavior: "instant" })
      target = next
      const rect = target?.getBoundingClientRect()
      if (target && rect?.width) {
        const element = target
        setSpot((prev) => prev?.target === element && prev.rect.x === rect.x && prev.rect.y === rect.y && prev.rect.width === rect.width && prev.rect.height === rect.height ? prev : { target: element, rect })
      }
      else setSpot(null)
    }
    measure()
    const observer = new MutationObserver(measure)
    observer.observe(main, { childList: true, subtree: true })
    window.addEventListener("resize", measure)
    window.addEventListener("scroll", measure, true)
    return () => {
      observer.disconnect()
      window.removeEventListener("resize", measure)
      window.removeEventListener("scroll", measure, true)
    }
  }, [step, view])

  function move(next: number) {
    if (next < 0 || next >= STEPS.length) return
    setSpot(null)
    setIndex(next)
    onNavigate(STEPS[next].view)
  }

  function skip() {
    onNavigate("today")
    onClose()
  }

  function tryStep() {
    dialog.current?.close()
    onClose()
    if (step.target !== "timer" && spot?.target.isConnected) spot.target.click()
  }

  const rect = spot?.rect
  const below = rect && rect.top + rect.height / 2 < window.innerHeight / 2
  return (
    <dialog ref={dialog} aria-labelledby="tour-title" aria-describedby="tour-text" onCancel={skip}
      onKeyDown={(event) => {
        if (event.key === "ArrowRight") move(index + 1)
        if (event.key === "ArrowLeft") move(index - 1)
      }}
      className="fixed inset-0 m-0 h-dvh max-h-none w-full max-w-none overflow-hidden bg-transparent p-0 text-popover-foreground backdrop:bg-transparent">
      <div aria-hidden className="absolute rounded-lg shadow-[0_0_0_9999px_rgb(8_15_31/0.54)] ring-2 ring-primary"
        style={rect ? { left: rect.left - 5, top: rect.top - 5, width: rect.width + 10, height: rect.height + 10 } : { inset: 0, background: "rgb(8 15 31 / 0.54)" }} />
      <div className="absolute grid max-h-[calc(100dvh-2rem)] w-[min(23rem,calc(100%-2rem))] gap-4 overflow-y-auto rounded-xl bg-popover p-4 sm:p-5 text-sm shadow-xl"
        style={rect ? {
          left: `clamp(1rem, ${rect.left}px, 100% - 24rem)`,
          ...(below ? { top: `min(${rect.bottom + 18}px, 100% - 16rem)` } : { bottom: `min(${window.innerHeight - rect.top + 18}px, 100% - 16rem)` }),
        } : { top: "50%", left: "50%", translate: "-50% -50%" }}>
        <div aria-live="polite" aria-atomic="true" className="grid gap-1.5">
          <p className="text-xs font-medium text-primary">{step.label} · {index + 1} of {STEPS.length}</p>
          <h2 id="tour-title" className="text-lg font-semibold">{step.title}</h2>
          <p id="tour-text" className="leading-relaxed text-muted-foreground">{step.text}</p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Button ref={exit} variant="ghost" size="sm" className="-ml-2 mr-auto text-muted-foreground" onClick={skip}>{last ? "Done" : "Skip"}</Button>
          {index > 0 && <Button variant="ghost" size="sm" onClick={() => move(index - 1)}>Back</Button>}
          {!last && spot && <Button variant="outline" size="sm" onClick={tryStep}>{step.action}</Button>}
          <Button ref={primary} size="sm" onClick={() => last ? tryStep() : move(index + 1)}>{last ? spot ? step.action : "Finish" : "Next"}</Button>
        </div>
      </div>
    </dialog>
  )
}
