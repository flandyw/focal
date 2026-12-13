import { cn } from "../lib/utils"

// Each mark is one second on the stopwatch. Countdown modes use the same
// scale for the fraction of the block remaining.
const ticks = Array.from({ length: 60 }, (_, tick) => (
  <line
    key={tick}
    transform={`rotate(${tick * 6} 150 150)`}
    x1="150" x2="150" y1="19"
    y2={tick % 5 === 0 ? 31 : 25}
    strokeWidth={tick % 5 === 0 ? 2 : 1.5}
    opacity={tick % 5 === 0 ? 0.85 : 0.4}
  />
))

export function TimerReadout({ label, display, status, elapsed, progress, overtime, announcement }: {
  label: string
  display: string
  status: string
  elapsed?: number
  progress: number
  overtime: boolean
  announcement: string
}) {
  const remaining = elapsed === undefined
  const position = remaining ? progress : (elapsed % 60) / 60 * 100

  return (
    <div className="@container/dial relative mx-auto flex aspect-square w-full max-w-[clamp(10rem,100svh_-_33rem,16rem)] flex-col items-center justify-center gap-2 text-center @min-[38rem]/timer:max-w-[21rem]">
      <svg
        viewBox="0 0 300 300"
        aria-hidden={!remaining}
        role={remaining ? "progressbar" : undefined}
        aria-label={remaining ? `${label} progress` : undefined}
        aria-valuenow={remaining ? Math.round(progress) : undefined}
        className={cn("absolute inset-0 size-full", overtime ? "text-destructive" : "text-primary")}
      >
        <g stroke="currentColor" strokeLinecap="round" className="text-muted-foreground">{ticks}</g>
        <g fill="none" stroke="currentColor" strokeWidth="6">
          <circle cx="150" cy="150" r="142" opacity="0.16" />
          <circle
            cx="150" cy="150" r="142" pathLength="100"
            transform="rotate(-90 150 150)" strokeLinecap="round"
            strokeDasharray="100"
            strokeDashoffset={remaining ? -position : 100 - position}
          />
        </g>
        <circle
          transform={`rotate(${position * 3.6} 150 150)`}
          cx="150" cy="8" r="6.5" fill="currentColor" className="stroke-card" strokeWidth="3"
        />
      </svg>
      <span className={cn("text-sm font-semibold", overtime ? "text-destructive" : "text-primary")}>{label}</span>
      <p
        role="timer"
        aria-label={`${label}, ${display} ${remaining ? "remaining" : "elapsed"}`}
        style={{ fontSize: `${Math.min(22, 110 / display.length)}cqw` }}
        className={cn("leading-none font-semibold tracking-[-0.01em] tabular-nums", overtime && "text-destructive")}
      >
        <span key={label} className="inline-block motion-safe:animate-in motion-safe:fade-in">{display}</span>
      </p>
      <span className="text-sm text-muted-foreground">{status}</span>
      <span className="sr-only" role="status">{announcement}</span>
    </div>
  )
}
