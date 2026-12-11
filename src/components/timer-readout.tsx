import type { ReactNode } from "react"

import { Badge } from "./ui/badge"
import { cn } from "../lib/utils"

export function TimerReadout({
  mode,
  status,
  display,
  progress,
  overtime = false,
  countUp = false,
  animationKey,
  marks,
  caption,
  onCaption,
  children,
}: {
  mode: string
  status: string
  display: string
  progress: number
  overtime?: boolean
  countUp?: boolean
  animationKey: string
  /** Discrete marks for a multi-step run: a set of focus blocks, or exam phases. */
  marks?: { total: number; filled: number; label: string }
  caption: string
  onCaption?: string
  children?: ReactNode
}) {
  return (
    <div className="grid min-w-0 grid-cols-1 justify-items-center gap-5 text-center">
      <div className="@container relative flex aspect-square w-full max-w-[min(20rem,36svh)] flex-col items-center justify-center gap-2 rounded-full bg-primary/[0.035]">
        {!countUp && <svg role="progressbar" aria-label={`${mode} progress`} aria-valuenow={Math.round(progress)} viewBox="0 0 100 100" fill="none" strokeWidth="2.5" className="absolute inset-0 size-full -rotate-90">
          <circle cx="50" cy="50" r="48" stroke="currentColor" className="text-primary/15" />
          <circle cx="50" cy="50" r="48" pathLength="100" stroke="currentColor" strokeLinecap="round" strokeDasharray="100" strokeDashoffset={100 - progress} className={overtime ? "text-destructive" : "text-primary"} />
        </svg>}
        <Badge variant={overtime ? "destructive" : "secondary"}>{mode}</Badge>
        <p role="timer" aria-label={`${mode}, ${display} ${countUp || overtime ? "elapsed" : "remaining"}`}
          style={{ fontSize: `${Math.min(23, 125 / display.length)}cqw` }}
          className={cn("font-heading leading-none font-semibold tracking-tight tabular-nums", overtime && "text-destructive")}>
          <span key={animationKey} className="inline-block motion-safe:animate-in motion-safe:fade-in">{display}</span>
        </p>
        <span className="max-w-[78%] text-xs text-muted-foreground sm:text-sm">{status}{marks && ` · ${marks.label}`}</span>
      </div>
      {marks ? (
        <ol aria-label={marks.label} className="flex max-w-full flex-wrap justify-center gap-1.5">
          {Array.from({ length: marks.total }, (_, index) => (
            <li
              className={cn("size-2 rounded-full", index < marks.filled ? "bg-primary" : "bg-muted")}
              key={index}
            />
          ))}
        </ol>
      ) : null}

      {children ? <div className="grid w-full min-w-0 grid-cols-1 justify-items-center gap-2 [&_.flex]:justify-center">{children}</div> : null}

      <p className="max-w-[50ch] text-xs text-pretty text-muted-foreground">{caption}</p>
      <p className="sr-only" role="status">{onCaption ?? ""}</p>
    </div>
  )
}
