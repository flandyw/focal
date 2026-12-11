import { z } from "zod"

import { deleteSacRecord, saveSacRecord } from "../../src/lib/app-operations.js"
import {
  defaultClassTimetable,
  classPeriodsOn,
  getDayLabelForDate,
  parseTimetableImport,
  subjectIdFor,
} from "../../src/lib/class-timetable.js"
import { localDate } from "../../src/lib/local-date.js"
import { computeSacStats, isCompletedSac, sacPercentage, validateSac } from "../../src/lib/sac.js"
import { currentSubjectWork } from "../../src/lib/subject-completion.js"
import type { CalendarEvent } from "../../src/lib/types"
import { readAll, updateApp } from "./store.js"
import type { Define } from "./tools"
import { clock, day, instant, limit, localInstant, nowIso, required, round, text } from "./util.js"

export function calendarTools(define: Define) {
  define(
    "list_sacs",
    "List SACs (school assessed coursework) with percentages, plus overall and per-status stats.",
    { subject: z.string().optional(), status: z.enum(["upcoming", "completed", "all"]).default("all") },
    "read",
    async ({ subject, status }) => {
      const { data } = await readAll()
      const records = currentSubjectWork(data)
        .sacRecords.filter(
          (r) =>
            (!subject || r.subject.toLowerCase() === subject.toLowerCase()) &&
            (status === "all" || isCompletedSac(r) === (status === "completed")),
        )
        .toSorted((a, b) => a.scheduledAt.localeCompare(b.scheduledAt))
      return {
        stats: computeSacStats(currentSubjectWork(data).sacRecords),
        sacs: records.map((r) => ({ ...r, percentage: sacPercentage(r) === null ? null : round(sacPercentage(r)!) })),
      }
    },
  )

  define(
    "save_sac",
    "Plan a SAC, log its result, or update one when `id` is given. Give score and maxScore together once it is marked.",
    {
      id: z.string().optional(),
      subject: z.string().min(1),
      provider: z.string().min(1).describe("School or practice provider"),
      title: z.string().min(1),
      sacNumber: z.string().optional(),
      unit: z.number().int().min(1).max(4),
      areaOfStudy: z.string().optional(),
      scheduledAt: z
        .union([day, instant])
        .describe(
          "The SAC date, YYYY-MM-DD (preferred: it is what the app stores). A timestamp with an offset is accepted too; only its date is kept.",
        ),
      durationMinutes: z.number().positive(),
      score: z.number().min(0).optional(),
      maxScore: z.number().positive().optional(),
      weighting: z.number().min(0).max(100).optional(),
      notes: z.string().optional(),
    },
    "write",
    async (a) => {
      const id = a.id ?? crypto.randomUUID()
      const timestamp = nowIso()
      const scheduledAt = a.scheduledAt.slice(0, 10) // the app stores plain dates; for a timestamp this is its date at the offset given
      const candidate = {
        subject: a.subject.trim(),
        provider: a.provider.trim(),
        title: a.title.trim(),
        unit: a.unit as 1 | 2 | 3 | 4,
        scheduledAt,
        durationMinutes: a.durationMinutes,
        score: a.score,
        maxScore: a.maxScore,
        weighting: a.weighting,
      }
      const error = validateSac(candidate)
      if (error) throw new Error(error)
      await updateApp((data) => {
        const old = data.sacRecords.find((r) => r.id === id)
        if (a.id && !old) throw new Error("No SAC with that id.")
        const record = {
          ...old,
          id,
          ...candidate,
          sacNumber: text(a.sacNumber),
          areaOfStudy: text(a.areaOfStudy),
          notes: text(a.notes),
          completedAt: a.score !== undefined ? (old?.completedAt?.slice(0, 10) ?? scheduledAt) : undefined,
          createdAt: old?.createdAt ?? timestamp,
          updatedAt: timestamp,
        }
        return saveSacRecord(data, record, timestamp)
      })
      return { id }
    },
  )

  define("delete_sac", "Delete a SAC.", { id: z.string() }, "delete", async ({ id }) => {
    const stamp = nowIso()
    await updateApp((data) => {
      required(
        data.sacRecords.find((r) => r.id === id),
        "SAC",
      )
      return deleteSacRecord(data, id, stamp)
    })
  })

  define(
    "list_events",
    "List calendar events (SACs, exams, assignments, homework, other) in a date range.",
    { from: day.optional(), to: day.optional(), limit },
    "read",
    async ({ from, to, limit }) => {
      const { data } = await readAll()
      return currentSubjectWork(data)
        .events.filter(
          (e) => (!from || localDate(new Date(e.startTime)) >= from) && (!to || localDate(new Date(e.startTime)) <= to),
        )
        .toSorted((a, b) => Date.parse(a.startTime) - Date.parse(b.startTime))
        .slice(0, limit)
    },
  )

  define(
    "save_event",
    "Create a calendar event, or update one when `id` is given. Give the time either as `date` + `startClock` (+ `endClock`, and `endDate` if it ends on another day), all in local time, e.g. an exam on 2026-10-06 from 09:00 to 11:15; or as full timestamps `startTime` / `endTime` with a UTC offset. The result returns the timestamps stored.",
    {
      id: z.string().optional(),
      title: z.string().min(1),
      date: day.optional().describe("Local start date; use with startClock"),
      startClock: clock.optional(),
      endClock: clock.optional(),
      endDate: day.optional().describe("Local end date if not the same as `date`"),
      timeZone: z
        .string()
        .max(100)
        .optional()
        .describe(
          "IANA zone for local clock times, e.g. Australia/Melbourne; defaults to the MCP server's configured TZ",
        ),
      startTime: instant.optional(),
      endTime: instant.optional(),
      eventType: z.enum(["event", "sac", "practice-sac", "exam", "assignment", "homework", "other"]).default("event"),
      subject: z.string().optional(),
      description: z.string().optional(),
      location: z.string().optional(),
      isFinished: z.boolean().optional(),
    },
    "write",
    async (a) => {
      const id = a.id ?? crypto.randomUUID()
      const timestamp = nowIso()
      if ((a.startTime && (a.date || a.startClock)) || (a.endTime && (a.endClock || a.endDate)))
        throw new Error("Give the time as date + startClock/endClock, or as startTime/endTime, not both.")
      const startTime =
        a.startTime ?? (a.date && a.startClock ? localInstant(a.date, a.startClock, a.timeZone) : undefined)
      if (!startTime) throw new Error("Give date and startClock, or startTime.")
      if ((a.endClock || a.endDate) && !a.date) throw new Error("endClock and endDate need date.")
      const endTime = a.endTime ?? (a.endClock ? localInstant(a.endDate ?? a.date!, a.endClock, a.timeZone) : undefined)
      if (endTime && Date.parse(endTime) <= Date.parse(startTime)) throw new Error("The end must be after the start.")
      await updateApp((data) => {
        const old = data.events.find((e) => e.id === id)
        if (a.id && !old) throw new Error("No event with that id.")
        if (Date.parse(endTime ?? old?.endTime ?? "") <= Date.parse(startTime))
          throw new Error("The end must be after the start.")
        const finished = a.isFinished ?? old?.isFinished ?? false
        const event: CalendarEvent = {
          ...old,
          id,
          title: a.title.trim(),
          startTime,
          endTime: endTime ?? old?.endTime,
          eventType: a.eventType,
          description: a.description === undefined ? old?.description : text(a.description),
          location: a.location === undefined ? old?.location : text(a.location),
          subjectId: a.subject === undefined ? old?.subjectId : a.subject.trim() ? subjectIdFor(a.subject) : undefined,
          isFinished: finished,
          finishedAt: finished ? (old?.finishedAt ?? timestamp) : undefined,
          created_at: old?.created_at ?? timestamp,
          updated_at: timestamp,
        }
        return { ...data, events: old ? data.events.map((e) => (e.id === id ? event : e)) : [...data.events, event] }
      })
      return { id, startTime, endTime: endTime ?? null }
    },
  )

  define("delete_event", "Delete a calendar event.", { id: z.string() }, "delete", async ({ id }) => {
    await updateApp((data) => {
      required(
        data.events.find((e) => e.id === id),
        "event",
      )
      return { ...data, events: data.events.filter((e) => e.id !== id) }
    })
  })

  define(
    "get_class_timetable",
    "The school class timetable (day cycle, holidays, periods) and what is on for a date.",
    { date: day.optional().describe("Defaults to today") },
    "read",
    async ({ date }) => {
      const { data } = await readAll()
      const config = currentSubjectWork(data).classTimetable
      if (!config) return { configured: false }
      const on = date ?? new Date().toLocaleDateString("en-CA")
      const [y, m, d] = on.split("-").map(Number)
      return {
        configured: true,
        config,
        date: on,
        dayLabel: getDayLabelForDate(
          new Date(y, m - 1, d),
          config.day1Starts,
          config.holidays,
          config.cycleLength,
          config.weekendTimetables,
        ),
        periods: classPeriodsOn(on, config),
      }
    },
  )

  define(
    "import_class_timetable",
    "Replace the class timetable from JSON in Focal's timetable import format (read the focal://formats/timetable resource for the exact format). Invalid input is rejected with the reason.",
    { json: z.string().min(2).describe("The timetable JSON, as a string") },
    "write",
    async ({ json }) => {
      await updateApp((data) => ({
        ...data,
        classTimetable: parseTimetableImport(json, "timetable.json", data.classTimetable ?? defaultClassTimetable()),
      }))
    },
  )
}
