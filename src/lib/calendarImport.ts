// Pure (no React/Tauri) so desktop and web share one calendar-import contract.
import { localDate } from "./local-date.js"

type ImportEventType = "sac" | "exam" | "assignment" | "event" | "homework" | "other" | "practice-sac"
export interface ImportSubject { id: string; name: string; shortCode: string }
export interface ImportProject { id: string; name: string }

// --- Types ---

export interface TextEventDraft {
  kind: "event" | "session"
  title: string
  description?: string
  date: string
  endDate?: string
  startTime: string
  startTimestamp?: number
  allDay?: boolean
  durationMinutes: number
  eventType: ImportEventType
  subjectId?: string
  subjectIds: string[]
  projectId?: string
  location?: string
  topics?: string[]
  approved: boolean
}

// --- Constants ---

const VALID_EVENT_TYPES = new Set<ImportEventType>(["sac", "exam", "assignment", "event", "homework", "other", "practice-sac"])
// --- API / Parsing ---

function readString(record: Record<string, unknown>, ...keys: string[]): string {
  for (const key of keys) {
    const value = record[key]
    if (typeof value === "string" && value.trim()) return value.trim()
  }
  return ""
}

function readStringArray(record: Record<string, unknown>, ...keys: string[]): string[] {
  for (const key of keys) {
    const value = record[key]
    if (Array.isArray(value)) {
      return value.filter((item): item is string => typeof item === "string" && item.trim().length > 0).map((item) => item.trim())
    }
    if (typeof value === "string" && value.trim()) return [value.trim()]
  }
  return []
}

function readNumber(record: Record<string, unknown>, fallback: number, ...keys: string[]): number {
  for (const key of keys) {
    const value = record[key]
    if (typeof value === "number" && Number.isFinite(value)) return value
    if (typeof value === "string" && value.trim()) {
      const parsed = Number(value)
      if (Number.isFinite(parsed)) return parsed
    }
  }
  return fallback
}

function readDurationMinutes(record: Record<string, unknown>): number {
  const value = record.duration_minutes ?? record.durationMinutes ?? record.duration ?? record.minutes
  if (typeof value === "string") {
    const match = /^(?:(\d+(?:\.\d+)?)\s*h(?:ours?)?)?(?:\s*(\d+)\s*m(?:in(?:utes?)?)?)?$/i.exec(value.trim())
    if (match && (match[1] || match[2])) return Number(match[1] ?? 0) * 60 + Number(match[2] ?? 0)
  }
  return readNumber(record, 60, "duration_minutes", "durationMinutes", "duration", "minutes")
}

function keyText(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()
}

function compactKey(value: string): string {
  return keyText(value).replace(/\s+/g, "")
}

function resolveSubjectId(raw: string, subjects: ImportSubject[], unambiguous = false): string | undefined {
  if (!raw || raw.toLowerCase() === "none") return undefined
  const rawKey = keyText(raw)
  const rawCompact = compactKey(raw)
  const exact = subjects.filter((subject) =>
    subject.id === raw ||
    keyText(subject.id) === rawKey ||
    keyText(subject.shortCode) === rawKey ||
    keyText(subject.name) === rawKey ||
    compactKey(subject.shortCode) === rawCompact ||
    compactKey(subject.name) === rawCompact,
  )
  if (exact.length) return !unambiguous || exact.length === 1 ? exact[0].id : undefined
  const fuzzy = subjects.filter((subject) => {
    const name = keyText(subject.name)
    const code = keyText(subject.shortCode)
    return rawKey.length >= 4 && (name.includes(rawKey) || (name && rawKey.includes(name)) || code.includes(rawKey))
  })
  // ponytail: one unambiguous fuzzy subject match is useful; multiple matches
  // stay unresolved so we don't attach sessions to the wrong class.
  return fuzzy.length === 1 ? fuzzy[0].id : undefined
}

function resolveProjectId(raw: string, projects: ImportProject[]): string | undefined {
  if (!raw || raw.toLowerCase() === "none") return undefined
  const rawKey = keyText(raw)
  const exact = projects.find((project) => project.id === raw || keyText(project.name) === rawKey)
  if (exact) return exact.id
  const fuzzy = projects.filter((project) => rawKey.length >= 4 && keyText(project.name).includes(rawKey))
  return fuzzy.length === 1 ? fuzzy[0].id : undefined
}

function normaliseDateValue(value: string): string {
  const trimmed = value.trim()
  const iso = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(trimmed)
  if (iso) return `${iso[1]}-${iso[2].padStart(2, "0")}-${iso[3].padStart(2, "0")}`
  const local = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/.exec(trimmed)
  if (local) return `${local[3]}-${local[2].padStart(2, "0")}-${local[1].padStart(2, "0")}`
  return trimmed
}

function normaliseTimeValue(value: string): string {
  const compact = value.trim().toLowerCase().replace(/\s+/g, "")
  const ampm = /^(\d{1,2})(?::?(\d{2}))?(am|pm)$/.exec(compact)
  if (ampm) {
    let hours = Number(ampm[1])
    const minutes = Number(ampm[2] ?? "00")
    // Out-of-range 12-hour times (13am, 0pm, 9:75pm) stay raw so isValidDateTime drops them.
    if (hours < 1 || hours > 12 || minutes > 59) return value.trim()
    if (hours === 12) hours = 0
    if (ampm[3] === "pm") hours += 12
    return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`
  }
  const time = /^(\d{1,2})(?::(\d{1,2}))?$/.exec(compact)
  if (time) {
    return `${time[1].padStart(2, "0")}:${(time[2] ?? "00").padStart(2, "0")}`
  }
  return value.trim()
}

function coerceItems(parsed: unknown): unknown[] {
  if (Array.isArray(parsed)) return parsed
  if (typeof parsed !== "object" || parsed === null) return []
  const events = (parsed as { events?: unknown }).events
  // ponytail: 8B local models sometimes return one event object or a bare
  // array even after schema nudging; accept those shallow shapes here.
  if (Array.isArray(events)) return events.flat()
  if (typeof events === "object" && events !== null) return [events]
  return []
}

export function parseJsonPayload(content: string): unknown {
  const trimmed = content.trim()
  try {
    return JSON.parse(trimmed)
  } catch {
    // ponytail: recover the single JSON object/array commonly wrapped by
    // small local models; nested prose with multiple payloads stays rejected.
    const firstObject = trimmed.indexOf("{")
    const firstArray = trimmed.indexOf("[")
    const start = [firstObject, firstArray].filter((index) => index >= 0).sort((a, b) => a - b)[0]
    if (start === undefined) throw new Error("Planner response was not valid JSON")
    const closing = trimmed[start] === "{" ? "}" : "]"
    const end = trimmed.lastIndexOf(closing)
    if (end <= start) throw new Error("Planner response was not valid JSON")
    return JSON.parse(trimmed.slice(start, end + 1))
  }
}

function isValidDateTime(dateValue: string, timeValue: string): boolean {
  const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateValue)
  const timeMatch = /^(\d{2}):(\d{2})$/.exec(timeValue)
  if (!dateMatch || !timeMatch) return false
  const [, y, mo, d] = dateMatch.map(Number)
  const [, h, mi] = timeMatch.map(Number)
  const date = new Date(y, mo - 1, d, h, mi)
  return date.getFullYear() === y && date.getMonth() + 1 === mo && date.getDate() === d && date.getHours() === h && date.getMinutes() === mi
}

const clampDuration = (minutes: number) => Math.min(180, Math.max(15, Math.round(minutes)))

function uniqueDrafts(drafts: TextEventDraft[]): TextEventDraft[] {
  const seen = new Set<string>()
  return drafts.filter((draft) => {
    const key = `${draft.kind}|${keyText(draft.title)}|${draft.date}|${draft.startTime}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

export function parseTextEventResponse(content: string, subjects: ImportSubject[], projects: ImportProject[]): { drafts: TextEventDraft[]; rejectedCount: number; duplicateCount: number } {
  const parsed = parseJsonPayload(content)
  if ((typeof parsed !== "object" || parsed === null) && !Array.isArray(parsed)) {
    throw new Error("Invalid planner response")
  }

  const items = coerceItems(parsed)
  if (items.length === 0) {
    throw new Error("Planner response missing events array")
  }

  const drafts: TextEventDraft[] = items.flatMap((item) => {
    if (typeof item !== "object" || item === null) return []
    const record = item as Record<string, unknown>
    const title = readString(record, "title", "name")
    const date = normaliseDateValue(readString(record, "date", "start_date", "startDate"))
    const endDate = normaliseDateValue(readString(record, "end_date", "endDate")) || undefined
    const startTime = normaliseTimeValue(readString(record, "start_time", "startTime", "time"))
    const durationMinutes = readDurationMinutes(record)
    const itemType = readString(record, "item_type", "itemType", "kind", "type").toLowerCase()
    const kind = itemType === "session" || itemType === "study" || itemType === "study_session" ? "session" : "event"
    const rawEventType = readString(record, "event_type", "eventType").toLowerCase()
    const eventType = VALID_EVENT_TYPES.has(rawEventType as ImportEventType) ? (rawEventType as ImportEventType) : "event"
    const rawSubjectId = readString(record, "subject_id", "subjectId")
    const subjectId = resolveSubjectId(rawSubjectId, subjects)
    const subjectIdsForDraft = readStringArray(record, "subject_ids", "subjectIds", "subjects")
      .flatMap((id) => {
        const resolved = resolveSubjectId(id, subjects)
        return resolved ? [resolved] : []
      })
    const resolvedSubjectIds = subjectIdsForDraft.length > 0
      ? Array.from(new Set(subjectIdsForDraft))
      : subjectId ? [subjectId] : []
    const rawProjectId = readString(record, "project_id", "projectId", "assessment_id", "assessmentId")
    const projectId = resolveProjectId(rawProjectId, projects)
    const description = readString(record, "description", "notes")
    const location = readString(record, "location", "place")
    const topics = readStringArray(record, "topics", "topic")

    if (!title || !isValidDateTime(date, startTime)) return []
    if (endDate && (!isValidDateTime(endDate, startTime) || endDate < date)) return []
    if (kind === "session" && resolvedSubjectIds.length === 0) return []

    return [{
      kind,
      title,
      description: description || undefined,
      date,
      endDate: endDate && endDate !== date ? endDate : undefined,
      startTime,
      durationMinutes: clampDuration(durationMinutes),
      eventType,
      subjectId,
      subjectIds: resolvedSubjectIds,
      projectId,
      location: location || undefined,
      topics: topics.length > 0 ? topics : undefined,
      approved: true,
    }]
  })

  const unique = uniqueDrafts(drafts)
  return { drafts: unique, rejectedCount: items.length - drafts.length, duplicateCount: drafts.length - unique.length }
}

interface IcsProperty { parameters: string; value: string }

const DAY_MS = 86_400_000

function icsDateTime({ parameters, value }: IcsProperty) {
  const match = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/i.exec(value.trim())
  if (!match) return undefined
  const [, year, month, day, hour = "00", minute = "00", second = "00", utc] = match
  const allDay = match[4] === undefined
  const type = /;VALUE="?([^;"]+)/i.exec(parameters)?.[1].toUpperCase()
  if (type && type !== (allDay ? "DATE" : "DATE-TIME")) return undefined
  const date = `${year}-${month}-${day}`
  const iso = `${date}T${hour}:${minute}:${second}`
  const wall = Date.parse(`${iso}Z`)
  if (!Number.isFinite(wall) || new Date(wall).toISOString() !== `${iso}.000Z`) return undefined
  if (allDay || utc) return { allDay, date, time: wall }
  const zone = /;TZID=(?:"([^"]+)"|([^;]+))/i.exec(parameters)
  const timeZone = zone?.[1] ?? zone?.[2]
  if (timeZone) {
    let formatter: Intl.DateTimeFormat | undefined
    try {
      formatter = new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" })
    } catch {
      // ponytail: unknown TZIDs stay local; interpreting custom VTIMEZONE definitions needs a full iCalendar library.
    }
    if (formatter) {
      const zonedFormatter = formatter
      const offsetAt = (time: number) => {
        const parts = Object.fromEntries(zonedFormatter.formatToParts(time).map(({ type, value }) => [type, value]))
        return Date.parse(`${parts.year.padStart(4, "0")}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}Z`) - time
      }
      const before = wall - offsetAt(wall - DAY_MS)
      const after = wall - offsetAt(wall + DAY_MS)
      // The first instant wins on an overlap; a gap uses the pre-transition offset.
      const valid = [before, after].filter((candidate) => candidate + offsetAt(candidate) === wall)
      const time = valid.length ? Math.min(...valid) : before
      return Number.isFinite(time) ? { allDay, date, time } : undefined
    }
  }
  if (!isValidDateTime(date, `${hour}:${minute}`)) return undefined
  return { allDay, date, time: Date.parse(iso) }
}

function icsDurationMinutes(value: string): number {
  const match = /^\+?P(?:(\d+)W|(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?)$/i.exec(value.trim())
  if (!match || /T$/i.test(value.trim())) return NaN
  const [, weeks = 0, days = 0, hours = 0, minutes = 0, seconds = 0] = match
  return Number(weeks) * 10080 + Number(days) * 1440 + Number(hours) * 60 + Number(minutes) + Number(seconds) / 60
}

function icsEventDraft(properties: Map<string, IcsProperty>, subjects: ImportSubject[]): TextEventDraft | undefined {
  const readText = (name: string) => properties.get(name)?.value.replace(/\\([nN,;\\])/g, (_, char: string) => char.toLowerCase() === "n" ? "\n" : char).trim() || undefined
  const title = readText("SUMMARY")
  const startProperty = properties.get("DTSTART")
  const start = startProperty && icsDateTime(startProperty)
  if (!title || !start) return undefined
  const endProperty = properties.get("DTEND")
  const end = endProperty && icsDateTime(endProperty)
  if (endProperty && (!end || end.allDay !== start.allDay || end.time <= start.time)) return undefined
  const duration = properties.get("DURATION")
  const minutes = end ? (end.time - start.time) / 60_000 : duration ? icsDurationMinutes(duration.value) : start.allDay ? 1440 : 60
  if (!Number.isFinite(minutes) || minutes <= 0 || (start.allDay && minutes % 1440 !== 0)) return undefined
  const startTime = start.allDay ? start.time : Math.floor(start.time / 60_000) * 60_000
  const durationMinutes = start.allDay ? minutes : Math.max(1, Math.round(minutes))
  const localStart = new Date(startTime)
  const eventEnd = new Date(startTime + durationMinutes * 60_000)
  if (!Number.isFinite(eventEnd.getTime())) return undefined
  const endDate = start.allDay ? eventEnd.toISOString().slice(0, 10) : undefined
  if (endDate && !/^\d{4}-\d{2}-\d{2}$/.test(endDate)) return undefined
  const subjectId = resolveSubjectId(title, subjects, true)
  return {
    kind: "event", title, eventType: "event", approved: true,
    description: readText("DESCRIPTION"), location: readText("LOCATION"),
    date: start.allDay ? start.date : localDate(localStart), endDate,
    startTime: start.allDay ? "00:00" : localStart.toTimeString().slice(0, 5),
    startTimestamp: start.allDay ? undefined : startTime, allDay: start.allDay,
    durationMinutes,
    subjectId, subjectIds: subjectId ? [subjectId] : [],
  }
}

export function parseIcsEvents(content: string, subjects: ImportSubject[]): { drafts: TextEventDraft[]; rejectedCount: number; duplicateCount: number; recurringCount: number } {
  const drafts: TextEventDraft[] = []
  const uids = new Set<string>()
  let rejectedCount = 0
  let duplicateCount = 0
  let recurringCount = 0
  let properties: Map<string, IcsProperty> | undefined
  let nested = 0
  for (const line of content.replace(/\r\n|\r/g, "\n").replace(/\n[ \t]/g, "").split("\n")) {
    const match = /^([\w-]+)(;(?:[^:"]|"[^"]*")*)?:(.*)$/.exec(line)
    if (!match) continue
    const name = match[1].toUpperCase()
    const value = match[3]
    if (name === "BEGIN" && value.trim().toUpperCase() === "VEVENT" && !properties) {
      properties = new Map()
    } else if (properties) {
      if (name === "END" && nested === 0 && value.trim().toUpperCase() === "VEVENT") {
        // ponytail: import only DTSTART for a recurrence; expanding RRULE/RDATE and exceptions needs a recurrence engine.
        // UID identifies an event; independent events may share a visible title and time.
        const uid = properties.get("UID")?.value.trim()
        if (properties.get("STATUS")?.value.trim().toUpperCase() !== "CANCELLED" && !properties.has("RECURRENCE-ID")) {
          const draft = icsEventDraft(properties, subjects)
          if (!draft) rejectedCount++
          else if (uid && uids.has(uid)) duplicateCount++
          else {
            if (uid) uids.add(uid)
            if (properties.has("RRULE") || properties.has("RDATE")) recurringCount++
            drafts.push(draft)
          }
        }
        properties = undefined
      } else if (name === "BEGIN") nested++
      else if (name === "END" && nested > 0) nested--
      else if (!nested && !properties.has(name)) properties.set(name, { parameters: match[2] ?? "", value })
    }
  }
  return { drafts, rejectedCount: rejectedCount + Number(Boolean(properties)), duplicateCount, recurringCount }
}

/** Prompt the user pastes into any chatbot; the reply is read back by parseTextEventResponse. */
export function buildChatbotImportPrompt(subjects: ImportSubject[], projects: ImportProject[], now = new Date()): string {
  const today = localDate(now)
  const weekday = now.toLocaleDateString("en-AU", { weekday: "long" })
  const subjectLines = subjects.map((subject) => `- ${subject.id}: ${subject.name}`).join("\n") || "- (none)"
  const projectLines = projects.map((project) => `- ${project.id}: ${project.name}`).join("\n") || "- (none)"
  return `Turn the schedule, notice, or plan I give you (text, screenshot, or file) into calendar items for my study planner.

Today is ${weekday} ${today}. Resolve relative dates ("next Tuesday") from that. Australian dates like 10/05 are DD/MM.

Reply with ONLY one JSON code block, no other text, in exactly this shape:
{"events":[{"title":"Maths SAC 2","item_type":"event","date":"YYYY-MM-DD","end_date":"","start_time":"HH:mm","duration_minutes":60,"event_type":"sac","subject_id":"none","project_id":"none","location":"","description":"","topics":[]}]}

Rules:
- item_type: "event" for SACs, exams, deadlines, meetings, reminders; "session" for study, revision or homework blocks.
- event_type: one of sac, exam, assignment, event, homework, other, practice-sac.
- date and end_date are YYYY-MM-DD; end_date is "" unless the item spans several days. start_time is 24-hour HH:mm (use 15:30 if no time is given).
- duration_minutes is 15-180.
- subject_id: pick from my subjects below, or "none". A "session" must have a subject.
- project_id: pick from my assessments below, or "none".
- Only include items actually in my source. Do not invent extras.

My subjects:
${subjectLines}

My assessments:
${projectLines}

Source:
`
}
