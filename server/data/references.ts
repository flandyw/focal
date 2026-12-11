import { readFile } from "node:fs/promises"
import { join } from "node:path"

import { type AssessmentReference } from "../../src/lib/exam-data.js"
import type { ScalingReference } from "../../src/lib/scaling"
import { isTimetable, type Timetable } from "../../src/lib/timetable.js"
import type { VcaaStudyResources } from "../../src/lib/vcaa-resources"

const assets = new Map<string, Promise<unknown>>()
function asset(name: string): Promise<unknown> {
  if (!assets.has(name))
    assets.set(
      name,
      readFile(
        process.env.VERCEL ? join(process.cwd(), "public", name) : new URL(`../../public/${name}`, import.meta.url),
        "utf8",
      ).then(JSON.parse),
    )
  return assets.get(name)!
}
const list = <T>(value: unknown): T[] => (Array.isArray(value) ? (value as T[]) : [])

export async function gradeReferences(): Promise<AssessmentReference[]> {
  const data = (await asset("vcaa-grade-distributions.json")) as { assessments?: unknown }
  return list<AssessmentReference>(data.assessments).filter(
    (entry) => entry.studyName && entry.name && Array.isArray(entry.gradeBands),
  )
}

export async function examResources(): Promise<VcaaStudyResources[]> {
  const data = (await asset("vcaa-exam-resources.json")) as { studies?: unknown }
  return list<VcaaStudyResources>(data.studies).filter((entry) => entry.studyName && Array.isArray(entry.resources))
}

export async function scalingReferences(): Promise<ScalingReference[]> {
  const data = (await asset("vtac-scaling-reports.json")) as { references?: unknown }
  return list<ScalingReference>(data.references).filter(
    (entry) => entry.id && entry.studyName && typeof entry.year === "number",
  )
}

export async function vceTimetable(): Promise<Timetable | null> {
  const data = await asset("vce-2026-timetable.json")
  return isTimetable(data) ? data : null
}
