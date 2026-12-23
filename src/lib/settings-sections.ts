import { CalendarPlus, FileJson, FilePlus2, History, ListChecks, ListPlus, PanelLeft, Timer, Bell, BookOpen, Compass, Database, Download, SlidersHorizontal, Smartphone, MessagesSquare, Sun, UserRound } from "lucide-react"

export const SETTINGS_SECTIONS = [
  { id: "account", group: "You", label: "Account", icon: UserRound, keywords: ["sign in", "sync", "password", "MCP", "tokens", "integrations", "delete account"] },
  { id: "notifications", group: "You", label: "Notifications", icon: Bell, keywords: ["reminders", "timer alerts"] },
  { id: "subjects", group: "Study", label: "Subjects", icon: BookOpen, keywords: ["add subject", "archive subject", "default subject", "completed", "resume", "study score", "finish a year"] },
  { id: "difficulty", group: "Study", label: "Difficulty calibration", icon: SlidersHorizontal, keywords: ["paper difficulty", "providers"] },
  { id: "appearance", group: "App", label: "Appearance", icon: Sun, keywords: ["theme", "dark mode", "light mode", "colour"] },
  { id: "ai", group: "App", label: "AI", icon: MessagesSquare, keywords: ["overviews", "gateway", "ChatGPT", "link skills", "model"] },
  ...(!import.meta.env.VITE_DESKTOP ? [{ id: "app" as const, group: "App", label: "Phone app", icon: Smartphone, keywords: ["install", "home screen"] }] : []),
  ...(import.meta.env.VITE_DESKTOP ? [{ id: "updates" as const, group: "App", label: "Updates", icon: Download, keywords: ["version", "upgrade"] }] : []),
  { id: "help", group: "App", label: "Getting started", icon: Compass, keywords: ["help", "tour", "welcome", "setup", "guide", "privacy", "terms", "legal"] },
  { id: "data", group: "Data", label: "Backup and recovery", icon: Database, keywords: ["export", "import", "restore"] },
] as const

export type SettingsSectionId = (typeof SETTINGS_SECTIONS)[number]["id"]

// Global search and Find a setting use the same names, aliases and actions.
export const COMMANDS = [
  { id: "task", label: "Add task", keywords: ["new task", "plan today", "to do"], icon: ListPlus },
  { id: "event", label: "New event", keywords: ["add event", "calendar event"], icon: CalendarPlus },
  { id: "holiday", label: "Add holiday", keywords: ["school holidays", "new holiday", "calendar holiday"], icon: Sun },
  { id: "importEvents", label: "Import events", keywords: ["calendar import", "import calendar", "ics", "chatbot events"], icon: CalendarPlus },
  { id: "exportCalendar", label: "Export calendar as .ics", keywords: ["export events", "export as .ics", "download calendar"], icon: Download },
  { id: "calendarLayout", label: "Arrange calendar layout", keywords: ["arrange layout", "move calendar panels", "calendar layout"], icon: PanelLeft },
  { id: "review", label: "Review due", keywords: ["review due cards", "due mistakes", "flashcards"], icon: ListChecks },
  { id: "result", label: "Log practice exam", keywords: ["log exam", "log first exam", "add result"], icon: FilePlus2 },
  { id: "past", label: "Log past study", keywords: ["add session", "record study time"], icon: History },
  { id: "mistake", label: "Add mistake", keywords: ["log mistake", "revision card"], icon: ListPlus },
  { id: "exam", label: "Start timed paper", keywords: ["exam timer", "test mode", "timed practice"], icon: Timer },
  { id: "presets", label: "Timer presets", keywords: ["timer settings", "pomodoro", "focus lengths"], icon: Timer },
  { id: "exportMistakes", label: "Export mistakes", keywords: ["export PDF", "export JSON", "worksheet", "import and export"], icon: FileJson },
  { id: "reimport", label: "Re-import edited JSON", keywords: ["update mistakes", "import and export", "reimport"], icon: FileJson },
  { id: "bulk", label: "Bulk import mistakes", keywords: ["bulk import", "import from chatbot", "import JSON"], icon: FileJson },
  ...(import.meta.env.VITE_DESKTOP ? [
    { id: "bulkEdit" as const, label: "Bulk edit with ChatGPT", keywords: ["edit mistakes", "bulk edit mistakes"], icon: FileJson },
    { id: "merge" as const, label: "Merge fields", keywords: ["merge topics", "merge mistakes", "duplicate labels"], icon: FileJson },
    { id: "autofill" as const, label: "Autofill empty fields", keywords: ["fill missing fields", "autofill mistakes"], icon: FileJson },
  ] : []),
  { id: "theme", label: "Theme", keywords: ["colour mode", "dark mode", "light mode", "appearance"], icon: Sun, tab: "themes", control: "Colour mode" },
  { id: "sidebar", label: "Sidebar", keywords: ["sidebar position", "navigation"], icon: PanelLeft, tab: "sidebar", control: "Sidebar position" },
  { id: "sidebarWidth", label: "Sidebar width", keywords: ["resize sidebar"], icon: PanelLeft, tab: "sidebar", control: "Sidebar width" },
  { id: "tabs", label: "Edit tabs", keywords: ["pin tab", "phone navigation", "phone tabs", "mobile tabs"], icon: Smartphone, tab: "sidebar", control: "Phone navigation" },
  { id: "links", label: "Pin to sidebar", keywords: ["navigation links", "hide pages", "reorder links"], icon: PanelLeft, tab: "sidebar", control: "Navigation links" },
  { id: "views", label: "Saved views and presets", keywords: ["open on launch", "startup", "launch view", "favourite views", "timer defaults"], icon: PanelLeft, tab: "layout", control: "Saved views" },
  { id: "reviewEffects", label: "Review effects", keywords: ["subtle effects", "confetti", "quiet sound effects"], icon: SlidersHorizontal, tab: "layout", control: "Review effects" },
  { id: "layouts", label: "Saved layouts", keywords: ["layout", "arrange panels", "reset layout"], icon: PanelLeft, tab: "layout", control: "Saved layouts" },
  { id: "text", label: "Text size", keywords: ["font size", "larger type"], icon: SlidersHorizontal, tab: "type", control: "Text size" },
  { id: "spacing", label: "Reading line spacing", keywords: ["line height", "readability"], icon: SlidersHorizontal, tab: "type", control: "Reading line spacing" },
  { id: "width", label: "Page width", keywords: ["content width", "full width"], icon: SlidersHorizontal, tab: "layout", control: "Page width" },
  { id: "density", label: "Interface density", keywords: ["compact", "comfortable"], icon: SlidersHorizontal, tab: "layout", control: "Interface density" },
  { id: "radius", label: "Corner radius", keywords: ["rounded corners"], icon: SlidersHorizontal, tab: "layout", control: "Corner radius" },
  { id: "panes", label: "Saved pane sizes", keywords: ["reset panes", "resize panels"], icon: SlidersHorizontal, tab: "layout", control: "Saved pane sizes" },
  { id: "motion", label: "Reduced motion", keywords: ["animation", "reduce motion"], icon: SlidersHorizontal, tab: "layout", control: "Reduced motion" },
] as const

export type CommandId = (typeof COMMANDS)[number]["id"]
export type QuickDialog = "task" | "event" | "holiday" | "importEvents" | "calendarLayout" | "presets" | "bulk" | "exportMistakes" | "reimport" | "bulkEdit" | "merge" | "autofill" | null

export function commandScore(value: string, query: string, keywords: readonly string[] = []) {
  const term = query.trim().toLowerCase()
  if (!term) return 1
  const label = value.toLowerCase()
  if (label === term) return 1
  const aliases = keywords.map((key) => key.toLowerCase())
  if (aliases.includes(term)) return 0.95
  if (label.startsWith(term)) return 0.9
  if (label.includes(term)) return 0.8
  if (aliases.some((key) => key.includes(term))) return 0.65
  const text = [label, ...aliases].join(" ")
  return term.split(/\s+/).every((part) => text.includes(part)) ? 0.4 : 0
}
