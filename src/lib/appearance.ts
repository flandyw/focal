import { toast } from "sonner"
import { useSyncExternalStore } from "react"
import { ACCENT_THEMES, loadAccentTheme } from "./accent-theme"
import { NAVIGATION_GROUPS } from "./navigation"

export const SURFACE_THEMES = [
  { id: "focal", label: "Focal", description: "The original warm green", background: "#f6f4ee", sidebar: "#eeeee5", darkBackground: "#191e1b", darkSidebar: "#161c18" },
  { id: "paper", label: "Paper", description: "Clean, neutral whites", background: "#ffffff", sidebar: "#f7f8fa", darkBackground: "#12161f", darkSidebar: "#161b26" },
  { id: "sand", label: "Sand", description: "A softer, warmer workspace", background: "#f5efe5", sidebar: "#eae1d2", darkBackground: "#211e19", darkSidebar: "#1b1814" },
  { id: "forest", label: "Forest", description: "Quiet green surfaces", background: "#edf3ee", sidebar: "#dfe9e0", darkBackground: "#18221c", darkSidebar: "#131d17" },
  { id: "slate", label: "Slate", description: "Cool blue-grey surfaces", background: "#f0f3f7", sidebar: "#e0e6ee", darkBackground: "#191f29", darkSidebar: "#141a23" },
  { id: "rose", label: "Rose", description: "A little warmth and colour", background: "#faf0f1", sidebar: "#f0e0e3", darkBackground: "#261c21", darkSidebar: "#20171c" },
] as const

export const FONT_FAMILIES = [
  { id: "allo", label: "Allo", value: '"Allo", sans-serif' },
  { id: "instrument", label: "Instrument Sans", value: '"Instrument Sans Variable", sans-serif' },
  { id: "system", label: "System sans", value: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif' },
  { id: "humanist", label: "Humanist", value: '"Trebuchet MS", "Segoe UI", sans-serif' },
  { id: "newsreader", label: "Newsreader", value: '"Newsreader", Georgia, serif' },
  { id: "serif", label: "Classic serif", value: '"Iowan Old Style", "Palatino Linotype", Georgia, serif' },
  { id: "mono", label: "Monospace", value: 'ui-monospace, "SFMono-Regular", Consolas, monospace' },
] as const

type FontFamily = (typeof FONT_FAMILIES)[number]["id"]
type Pane = "calendarPane" | "mistakePane" | "editorPane"
export const CALENDAR_MODULES = ["month", "day", "timeline"] as const
export type CalendarModule = (typeof CALENDAR_MODULES)[number]
export const PHONE_LINKS = {
  today: "Today", calendar: "Calendar", exams: "Practice", focus: "Timer",
  mistakes: "Mistakes", progress: "Progress", subjects: "Subjects", library: "Papers",
  goals: "Goals", stoplight: "Skills", sacs: "SACs", atar: "ATAR", friends: "Friends",
  predictor: "Scores", timetable: "Classes", vcaa: "VCAA",
} as const
export type PhoneLink = keyof typeof PHONE_LINKS

export const PANELS = {
  today: { plan: "My plan", review: "Reviews", upcoming: "Coming up", papers: "Recent papers", week: "Last 7 days" },
  friendPeriod: { friendTime: "Study time", friendShare: "Share of study time", friendConsistency: "Consistency", friendRecords: "Records" },
  friendHistory: { friendWeeks: "Weekly hours", friendWeekdays: "Weekday rhythm", friendSubjects: "Subject mix", friendScores: "Exam scores" },
  practice: { signals: "Momentum and consistency", outcomes: "Outcomes and lost marks", activity: "Exam activity", context: "Exam conditions", marks: "Mark trend", benchmark: "Subject benchmarks", percentile: "Percentiles", outlook: "Improvement outlook", forecast: "Review forecast", focus: "Focus priorities", revision: "Revision priorities" },
  results: { exams: "Exam results", monthly: "Monthly trends" },
  habits: { coverage: "Study coverage", trend: "Study time", weekday: "Study by weekday", breakdown: "Time by subject", completion: "Completion", hours: "Time of day", efficiency: "Efficiency", highlights: "Highlights", consistency: "Consistency" },
}

export type Appearance = {
  showTimeline: boolean
  pinnedLinks: string[]
  panelOrder: string[]
  hiddenPanels: string[]
  phoneTabs: PhoneLink[]
  artwork: "landscape" | "grid" | "plain"
  surface: (typeof SURFACE_THEMES)[number]["id"]
  customAccent: string | null
  sidebarTint: string | null
  bodyFont: FontFamily
  headingFont: FontFamily
  fontSize: number
  readingSpacing: number
  density: "compact" | "default" | "comfortable"
  contentWidth: "full" | "wide" | "reading"
  radius: number
  sidebarWidth: number
  sidebarSide: "left" | "right"
  sidebarLabels: boolean
  hiddenLinks: string[]
  linkOrder: string[]
  reduceMotion: boolean
  calendarPane: number
  mistakePane: number
  editorPane: number
  calendarOrder: CalendarModule[]
}

export const DEFAULT_APPEARANCE: Appearance = {
  phoneTabs: ["today","calendar","exams","focus"], artwork: "landscape",
  surface: "paper", customAccent: null, sidebarTint: null,
  bodyFont: "instrument", headingFont: "instrument", fontSize: 16, readingSpacing: 1.6,
  density: "default", contentWidth: "wide", radius: 14,
  sidebarWidth: 244, sidebarSide: "left", sidebarLabels: true,
  hiddenLinks: [], linkOrder: [], pinnedLinks: [], showTimeline: true, panelOrder: [], hiddenPanels: [], reduceMotion: false,
  calendarPane: 65, mistakePane: 40, editorPane: 40,
  calendarOrder: [...CALENDAR_MODULES],
}

const STORAGE_KEY = "focal:appearance:v1"
const navigationIds = NAVIGATION_GROUPS.flatMap((group) => group.items.map((item) => item.id))
const listeners = new Set<() => void>()
const bounds = { fontSize: [14, 20], readingSpacing: [1.4, 2], radius: [0, 16], sidebarWidth: [200, 400], calendarPane: [35, 75], mistakePane: [25, 70], editorPane: [25, 85] } as const
const choices = {
  artwork: ["landscape", "grid", "plain"],
  surface: SURFACE_THEMES.map((item) => item.id),
  bodyFont: FONT_FAMILIES.map((item) => item.id),
  headingFont: FONT_FAMILIES.map((item) => item.id),
  density: ["compact", "default", "comfortable"], contentWidth: ["full", "wide", "reading"], sidebarSide: ["left", "right"],
}

function readAppearance(snapshot?: unknown): Appearance {
  const result = { ...DEFAULT_APPEARANCE }
  try {
    const saved: unknown = snapshot ?? JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null")
    if (!saved || typeof saved !== "object" || Array.isArray(saved)) return result
    const values = saved as Record<string, unknown>
    for (const key of Object.keys(choices) as (keyof typeof choices)[]) {
      if (typeof values[key] === "string" && (choices[key] as readonly string[]).includes(values[key])) Object.assign(result, { [key]: values[key] })
    }
    for (const key of Object.keys(bounds) as (keyof typeof bounds)[]) {
      const value = values[key]
      if (typeof value === "number" && Number.isFinite(value)) result[key] = Math.min(bounds[key][1], Math.max(bounds[key][0], value))
    }
    for (const key of ["customAccent", "sidebarTint"] as const) {
      if (typeof values[key] === "string" && /^#[0-9a-f]{6}$/i.test(values[key])) result[key] = values[key]
    }
    for (const key of ["sidebarLabels", "reduceMotion", "showTimeline"] as const) if (typeof values[key] === "boolean") result[key] = values[key]
    for (const key of ["hiddenLinks", "linkOrder", "pinnedLinks"] as const) {
      if (Array.isArray(values[key])) result[key] = [...new Set(values[key].filter((id): id is string => typeof id === "string" && navigationIds.some((item) => item === id)))]
    }
    for (const key of ["panelOrder", "hiddenPanels"] as const) {
      const ids = values[key]
      if (Array.isArray(ids)) result[key] = [...new Set(ids.filter((id): id is string => typeof id === "string" && Object.values(PANELS).some((group) => Object.hasOwn(group, id))))]
    }
    for (const group of Object.values(PANELS)) {
      if (Object.keys(group).every((id) => result.hiddenPanels.includes(id))) result.hiddenPanels = result.hiddenPanels.filter((id) => !Object.hasOwn(group, id))
    }
    const tabs = values.phoneTabs
    if (Array.isArray(tabs) && tabs.length === 4 && new Set(tabs).size === 4 &&
      tabs.every((id) => typeof id === "string" && Object.hasOwn(PHONE_LINKS, id))) result.phoneTabs = tabs as PhoneLink[]
    const order = values.calendarOrder
    // Only a full permutation of the modules is valid; anything else keeps the default layout.
    if (Array.isArray(order) && order.length === CALENDAR_MODULES.length && CALENDAR_MODULES.every((id) => order.includes(id))) result.calendarOrder = order as CalendarModule[]
  } catch { /* Use defaults when storage is unavailable or malformed. */ }
  return result
}

let appearance = readAppearance()
let accent = loadAccentTheme()

// Custom accents keep readable buttons and text in both modes, including very pale colours.
function luminance(hex: string) {
  const channels = hex.slice(1).match(/../g)!.map((part) => parseInt(part, 16) / 255).map((n) => n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4)
  return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722
}
function readableAccent(hex: string, dark: boolean) {
  let channels = hex.slice(1).match(/../g)!.map((part) => parseInt(part, 16))
  let colour = hex
  for (let i = 0; i < 30; i++) {
    const light = luminance(colour)
    if (dark ? (light + 0.05) / (luminance("#354332") + 0.05) >= 4.5 : (luminance("#e9e1d2") + 0.05) / (light + 0.05) >= 4.5) break
    channels = channels.map((n) => Math.round(n * 0.85 + (dark ? 255 : 0) * 0.15))
    colour = `#${channels.map((n) => n.toString(16).padStart(2, "0")).join("")}`
  }
  return colour
}

export function applyAppearance() {
  const root = document.documentElement
  const a = appearance
  root.dataset.surface = a.surface
  root.dataset.accent = accent
  root.dataset.density = a.density
  root.dataset.contentWidth = a.contentWidth
  root.dataset.sidebarSide = a.sidebarSide
  root.dataset.reduceMotion = String(a.reduceMotion)
  root.style.fontSize = `${a.fontSize / 16 * 100}%`
  root.style.setProperty("--app-font-body", FONT_FAMILIES.find((font) => font.id === a.bodyFont)!.value)
  root.style.setProperty("--app-font-heading", FONT_FAMILIES.find((font) => font.id === a.headingFont)!.value)
  root.style.setProperty("--reading-spacing", String(a.readingSpacing))
  root.style.setProperty("--radius", `${a.radius / 16}rem`)
  root.style.setProperty("--app-sidebar-width", `${a.sidebarWidth}px`)
  root.style.setProperty("--spacing", `${a.density === "compact" ? 0.21875 : a.density === "comfortable" ? 0.28125 : 0.25}rem`)
  const colour = a.customAccent ?? ACCENT_THEMES.find((theme) => theme.id === accent)!.swatch
  const light = readableAccent(colour, false)
  const dark = readableAccent(colour, true)
  root.style.setProperty("--primary", `light-dark(${light}, ${dark})`)
  root.style.setProperty("--primary-foreground", "light-dark(#ffffff, #141815)")
  root.style.setProperty("--ring", "var(--primary)")
  root.style.setProperty("--accent", `color-mix(in srgb, var(--primary) 12%, var(--background))`)
  root.style.setProperty("--accent-foreground", "var(--primary)")
  root.style.setProperty("--secondary", "var(--accent)")
  root.style.setProperty("--secondary-foreground", "var(--primary)")
  root.style.setProperty("--sidebar-accent", "color-mix(in srgb, var(--primary) 10%, var(--sidebar))")
  root.style.setProperty("--sidebar-accent-foreground", "var(--primary)")
  if (a.sidebarTint) {
    root.style.setProperty("--sidebar", `light-dark(color-mix(in srgb, ${a.sidebarTint} 12%, #ffffff), color-mix(in srgb, ${a.sidebarTint} 14%, #16191c))`)
    root.style.setProperty("--sidebar-foreground", "var(--foreground)")
  } else {
    root.style.removeProperty("--sidebar")
    root.style.removeProperty("--sidebar-foreground")
  }
}

export function updateAppearance(changes: Partial<Appearance>) {
  appearance = { ...appearance, ...changes }
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(appearance)) } catch { /* Changes still apply for this session. */ }
  applyAppearance()
  listeners.forEach((listener) => listener())
}

const layoutFields = ["pinnedLinks", "hiddenLinks", "linkOrder", "sidebarSide", "sidebarLabels", "sidebarWidth", "phoneTabs", "panelOrder", "hiddenPanels", "showTimeline", "calendarOrder", "calendarPane", "mistakePane", "editorPane", "contentWidth", "density"] as const
export type Layout = Pick<Appearance, typeof layoutFields[number]>

export function getLayout(snapshot: unknown = appearance) {
  const source = readAppearance(snapshot)
  return Object.fromEntries(layoutFields.map((key) => [key, source[key]])) as Layout
}

export function changeLayout(changes: Partial<Layout>, message = "Layout updated") {
  const before = Object.fromEntries(Object.keys(changes).map((key) => [key, appearance[key as keyof Layout]]))
  updateAppearance(changes)
  toast(message, { id: "layout-change", duration: 8000, action: { label: "Undo", onClick: () => updateAppearance(before) } })
}

export function sidebarGroups({ pinnedLinks, linkOrder }: Appearance) {
  const groups = NAVIGATION_GROUPS.map((group) => ({
    ...group,
    items: group.items.filter((item) => !pinnedLinks.includes(item.id))
      .sort((a, b) => (linkOrder.indexOf(a.id) + 1 || 100) - (linkOrder.indexOf(b.id) + 1 || 100)),
  }))
  const pinned = NAVIGATION_GROUPS.flatMap((group) => group.items).filter((item) => pinnedLinks.includes(item.id))
    .sort((a, b) => pinnedLinks.indexOf(a.id) - pinnedLinks.indexOf(b.id))
  return pinned.length ? [{ label: "Pinned", items: pinned }, ...groups] : groups
}

export function togglePin(id: string) {
  const { pinnedLinks, hiddenLinks } = appearance
  const pinned = pinnedLinks.includes(id)
  changeLayout({
    pinnedLinks: pinned ? pinnedLinks.filter((link) => link !== id) : [...pinnedLinks, id],
    hiddenLinks: hiddenLinks.filter((link) => link !== id),
  }, pinned ? "Unpinned from sidebar" : "Pinned to sidebar")
}

export function panelKeys<T extends keyof typeof PANELS>(group: T, settings: Appearance, includeHidden = false) {
  const keys = Object.keys(PANELS[group]) as (keyof typeof PANELS[T] & string)[]
  const rank = (id: string) => settings.panelOrder.indexOf(id) + 1 || Infinity
  return keys.filter((id) => includeHidden || !settings.hiddenPanels.includes(id)).sort((a, b) => rank(a) - rank(b))
}

export function selectAccent(next: typeof accent) {
  accent = next
  try { localStorage.setItem("focal:accent:v1", next) } catch { /* Changes still apply for this session. */ }
  updateAppearance({ customAccent: null })
}

export function useAppearance() {
  return useSyncExternalStore(subscribe, () => appearance)
}
export function useAccent() {
  return useSyncExternalStore(subscribe, () => accent)
}
function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export function savePaneSize(pane: Pane, percent: number) {
  if (Number.isFinite(percent)) updateAppearance({ [pane]: Math.min(bounds[pane][1], Math.max(bounds[pane][0], percent)) })
}

window.addEventListener("storage", (event) => {
  if (event.key !== STORAGE_KEY && event.key !== "focal:accent:v1" && event.key !== null) return
  appearance = readAppearance()
  accent = loadAccentTheme()
  applyAppearance()
  listeners.forEach((listener) => listener())
})
