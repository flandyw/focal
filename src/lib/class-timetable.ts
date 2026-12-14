import { localDate } from "./local-date.js"
import { VCE_SUBJECTS, type SchoolHoliday, type TimetableConfig, type TimetablePeriod } from "./types.js"
import { getDayLabelForDate, getTimetablePeriodError, getTimetablePeriodsForDate, isTimetableBreakLabel, parseLocalDate, resolveTimetableSubject } from "./class-timetable-core.js"
import { normaliseComparisonName } from "./exam-data.js"
import { calendarDate, escapeCalendarText } from "./timetable.js"

export { getDayLabelForDate }
export {
  TIMETABLE_SCREENSHOT_PROMPT,
  getDay1StartsForDate,
  getNextSchoolDay,
  getTimetablePeriodError,
  isTimetableBreakLabel,
  parseLocalDate,
  parseTimetableImport,
} from "./class-timetable-core.js"

/** The class timetable shares its shape (and sync row) with the desktop app. */
export function defaultClassTimetable(now = new Date()): TimetableConfig {
  const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7))
  const day1Starts = localDate(monday)
  return { enabled: true, day1Starts, holidays: [], entries: [], cycleLength: 10, weekendTimetables: false }
}

/** Events store the desktop subject id when the name is a known VCE subject, so both apps agree. */
export function subjectIdFor(name: string): string {
  const key = normaliseComparisonName(name)
  return VCE_SUBJECTS.find((subject) => normaliseComparisonName(subject.name) === key)?.id ?? name
}

export function subjectNameFor(id: string | undefined): string {
  if (!id) return ""
  return VCE_SUBJECTS.find((subject) => subject.id === id)?.name ?? id
}

/** A period's subject may be a desktop id, a display name, or a school label like "VCE Biology Units 3&4". */
export function periodSubjectName(period: TimetablePeriod): string {
  return resolveTimetableSubject(period.subject, VCE_SUBJECTS)?.name ?? period.subject
}

export function periodMatchesSubject(period: TimetablePeriod, subjectName: string): boolean {
  return Boolean(subjectName) && normaliseComparisonName(periodSubjectName(period)) === normaliseComparisonName(subjectName)
}

export function holidaysOn(date: string, holidays: SchoolHoliday[] = []) {
  return holidays.filter(({ startDate, endDate }) => startDate <= date && date <= endDate)
}

export function classPeriodsOn(date: string, config: TimetableConfig | undefined): TimetablePeriod[] {
  if (!config) return []
  const [year, month, day] = date.split("-").map(Number)
  if (!year || !month || !day) return []
  return getTimetablePeriodsForDate(new Date(year, month - 1, day), config)
}

export function buildClassTimetableCalendar(config: TimetableConfig, from: string, through: string) {
  const date = parseLocalDate(from)
  const end = parseLocalDate(through)
  if (!date || !end || date > end) return null
  const last = new Date(date)
  last.setDate(last.getDate() + 364)
  if (end > last) return null

  const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "")
  const escape = (value: string) => escapeCalendarText(value.replace(/\r\n?/g, "\n"))
  const events: string[][] = []
  for (; date <= end; date.setDate(date.getDate() + 1)) {
    const day = localDate(date)
    const occurrences = new Map<string, number>()
    for (const period of classPeriodsOn(day, config)) {
      if (isTimetableBreakLabel(period.subject) || isTimetableBreakLabel(period.period) || getTimetablePeriodError(period)) continue
      const label = period.period.trim()
      const key = escape(label)
      const occurrence = (occurrences.get(key) ?? 0) + 1
      occurrences.set(key, occurrence)
      const time = (value: string) => `${calendarDate(day)}T${value.replace(":", "")}00`
      events.push([
        "BEGIN:VEVENT",
        // ponytail: periods have no stored ID; use the slot label and distinguish repeated labels by order.
        `UID:class-${day}-${occurrence}-${key}@focal.local`,
        `DTSTAMP:${stamp}`,
        `DTSTART;TZID=Australia/Melbourne:${time(period.startTime)}`,
        `DTEND;TZID=Australia/Melbourne:${time(period.endTime)}`,
        `SUMMARY:${escape(periodSubjectName(period).trim() || label)}`,
        ...(period.location ? [`LOCATION:${escape(period.location)}`] : []),
        "END:VEVENT",
      ])
    }
  }

  return {
    count: events.length,
    calendar: [
      "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Focal//Class Timetable//EN", "CALSCALE:GREGORIAN",
      "BEGIN:VTIMEZONE", "TZID:Australia/Melbourne",
      "BEGIN:STANDARD", "DTSTART:20080406T030000", "TZOFFSETFROM:+1100", "TZOFFSETTO:+1000",
      "RRULE:FREQ=YEARLY;BYMONTH=4;BYDAY=1SU", "END:STANDARD",
      "BEGIN:DAYLIGHT", "DTSTART:20081005T020000", "TZOFFSETFROM:+1000", "TZOFFSETTO:+1100",
      "RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=1SU", "END:DAYLIGHT", "END:VTIMEZONE",
      ...events.flat(), "END:VCALENDAR", "",
    ].join("\r\n"),
  }
}
