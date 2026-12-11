import { useAppearance } from "../lib/appearance"

// A single, theme-tinted horizon for the study goal. The left edge
// dissolves into the surface, leaving room for text even on a narrow phone.
export function StudyLandscape() {
  const { artwork } = useAppearance()
  if (artwork === "plain") return null
  if (artwork === "grid") return <div aria-hidden className="pointer-events-none absolute inset-0 opacity-40 [mask-image:linear-gradient(to_right,transparent_20%,black)]" style={{ backgroundImage: "radial-gradient(var(--primary) 1.3px, transparent 1.5px)", backgroundSize: "15px 15px" }} />
  return (
    <svg aria-hidden viewBox="0 0 720 200" preserveAspectRatio="xMaxYMax slice"
      className="pointer-events-none absolute bottom-0 right-0 h-full max-w-[calc(100%_-_7rem)] w-[62%] text-primary [mask-image:linear-gradient(to_right,transparent,#000_48%)] sm:w-[68%] sm:max-w-[37rem] sm:[mask-image:linear-gradient(to_right,transparent,#000_35%)]">
      <defs>
        <linearGradient id="focal-sky" x2="0" y2="1">
          <stop stopColor="currentColor" stopOpacity=".16" />
          <stop offset=".62" stopColor="var(--card)" stopOpacity=".6" />
        </linearGradient>
        <linearGradient id="focal-lake" x2="0" y2="1">
          <stop stopColor="currentColor" stopOpacity=".32" />
          <stop offset="1" stopColor="currentColor" stopOpacity=".08" />
        </linearGradient>
        <path id="focal-pine" d="M0 0l-3 13 2-1-5 12 3-1-6 12 4-1-7 15 10-3v7h4v-7l10 3-7-15 4 1-6-12 3 1-5-12 2 1Z" />
      </defs>
      <path fill="url(#focal-sky)" d="M0 0H720V200H0Z" />
      <circle cx="580" cy="68" r="32" fill="light-dark(#fff6d6,#e1e9ff)" />
      <g fill="currentColor">
        <path opacity=".14" d="M0 123 134 70l29 14 18-6 90 38 38-6 66-26 16 2 38-21 14 5 17-6 63 32 32-10 34 5 69-38 21 5 41-18v103H0Z" />
        <path opacity=".25" d="m0 125 202-46 54-21 17 6 28-11 65 28 18-1 74 32 49-11 54 8 54-23 22 1 83-39v94H0Z" />
        <path opacity=".32" d="m0 148 158-39 69-13 58-19 22 6 61 26 45 8 36-4 60 10 34-7 96-17 81-28v80Z" />
        <path opacity=".5" d="M0 127q120-60 213-26t163 26l83 13H0Zm477 13q55-17 88-20t76-21l79-31v72Z" />
      </g>
      <path fill="url(#focal-lake)" d="M0 140H720V200H0Z" />
      <path stroke="var(--card)" strokeLinecap="round" opacity=".72" d="M375 147h100m-65 4h92m-60 7h48m-22 5h36m-70 10h37m-49 10h61m-120 6h47m100-42h51m-30 8h14m-25 13h58m-195-9h37" />
      <g fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" opacity=".78">
        <path d="M476 36q6-1 11 5 3-7 10-8m10 16q5-1 8 3 2-5 7-5m-73-20q4 0 7 3 2-4 7-5" />
      </g>
      <g fill="currentColor" opacity=".7">
        <path d="M0 93q165 30 232 49l97 7 63 10H0Zm720 0-88 28-45 17-49 6 182 5Z" />
        {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15].map((i) => (
          <use key={i} href="#focal-pine" transform={`translate(${578 + i * 10} ${142 - i * 2.5}) scale(${0.25 + (i % 3) * 0.09 + i * 0.025}) translate(0 -52)`} />
        ))}
      </g>
      <g fill="color-mix(in srgb, currentColor 65%, var(--foreground))" className="dark:fill-[color-mix(in_srgb,currentColor_20%,var(--background))]">
        <path d="M720 117q-60 5-90 27t-67 22l-55 9 80 3-84 11-120 11h336Z" />
        {[[575, 169, .47], [590, 166, .78], [604, 164, .6], [617, 160, 1.12], [636, 151, .91], [654, 155, 1.68], [672, 140, 1.1], [688, 154, 2.2], [710, 149, 1.65], [722, 146, 2.6]].map(([x, y, scale]) => (
          <use key={x} href="#focal-pine" transform={`translate(${x} ${y}) scale(${scale}) translate(0 -52)`} />
        ))}
      </g>
    </svg>
  )
}
