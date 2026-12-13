import { Bell, BookOpen, Compass, Database, Download, SlidersHorizontal, Smartphone, MessagesSquare, Sun, UserRound } from "lucide-react"

export const SETTINGS_SECTIONS = [
  { id: "account", group: "You", label: "Account", icon: UserRound, keywords: ["sign in", "sync", "password"] },
  { id: "notifications", group: "You", label: "Notifications", icon: Bell, keywords: ["reminders", "timer alerts"] },
  { id: "subjects", group: "Study", label: "Subjects", icon: BookOpen, keywords: ["add subject", "archive subject", "default subject", "completed", "resume", "study score", "finish a year"] },
  { id: "difficulty", group: "Study", label: "Difficulty calibration", icon: SlidersHorizontal, keywords: ["paper difficulty", "providers"] },
  { id: "appearance", group: "App", label: "Appearance", icon: Sun, keywords: ["theme", "dark mode", "light mode", "colour"] },
  { id: "ai", group: "App", label: "AI", icon: MessagesSquare, keywords: ["study chat", "overviews", "gateway"] },
  ...(!import.meta.env.VITE_DESKTOP ? [{ id: "app" as const, group: "App", label: "Phone app", icon: Smartphone, keywords: ["install", "home screen"] }] : []),
  ...(import.meta.env.VITE_DESKTOP ? [{ id: "updates" as const, group: "App", label: "Updates", icon: Download, keywords: ["version", "upgrade"] }] : []),
  { id: "help", group: "App", label: "Getting started", icon: Compass, keywords: ["help", "tour", "welcome", "setup", "guide"] },
  { id: "data", group: "Data", label: "Backup and recovery", icon: Database, keywords: ["export", "import", "restore"] },
] as const

export type SettingsSectionId = (typeof SETTINGS_SECTIONS)[number]["id"]
