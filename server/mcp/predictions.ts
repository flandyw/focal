import { z } from "zod"

import { atarYears, buildAtarModel, type AtarModel } from "../../src/lib/atar-model.js"
import { type SavedAtarEstimate, type AtarEstimatorRow } from "../../src/lib/exam-data.js"
import { normaliseScalingStudyName, predictScaledStudyScore } from "../../src/lib/scaling.js"
import { buildStudyScoreTrend, predictStudyScore } from "../../src/lib/study-score.js"
import { gradeReferences, readAll, scalingReferences, updateApp } from "./store.js"
import type { Define } from "./tools"
import { nowIso, round } from "./util.js"

/** The shared ATAR model in the shape MCP clients get. */
function atarModelSummary(model: AtarModel) {
  const estimate = model.estimate!
  const counted = (role: string) =>
    model.rows
      .filter((r) => (role === "Increment" ? r.role === role : r.role === "English" || r.role === "Primary"))
      .map((r) => ({
        study: r.study!.studyName,
        rawScore: r.rawScore!,
        scaledScore: round(r.scaledScore!),
        contribution: round(r.contribution),
      }))
  return {
    year: model.year,
    atar: estimate.atarLabel,
    aggregate: estimate.aggregate,
    sources: model.rows.map((r) => ({
      study: r.study?.studyName ?? r.row.code,
      source: r.source === "focal" ? "Focal estimate" : "Manual",
      ...(r.source === "focal" && r.prediction
        ? { low: r.prediction.low, high: r.prediction.high, confidence: r.prediction.confidence }
        : {}),
    })),
    primaryFour: counted("Primary"),
    increments: counted("Increment"),
    excluded: estimate.excluded.map((r) => r.studyName),
    sensitivity: model.rows
      .flatMap((r) =>
        r.sensitivity
          ? [
              {
                study: r.study!.studyName,
                aggregatePerRawMark: r.sensitivity.aggregate,
                atarPerRawMark: r.sensitivity.atar,
              },
            ]
          : [],
      )
      .toSorted((a, b) => b.aggregatePerRawMark - a.aggregatePerRawMark),
    range: model.range && { low: model.range.low, high: model.range.high },
    target: model.target,
    gap: model.gap,
    targetAggregate: model.targetAggregate,
    aggregateGap: model.aggregateGap,
  }
}

export function predictionTools(define: Define) {
  define(
    "predict_study_score",
    "Predict a subject's raw study score (with a low-high range and confidence) from your logged exams weighted against VCAA distributions, plus its scaled score and how the prediction moved after each exam.",
    {
      subject: z.string().min(1),
      sacPercentile: z.number().min(0.1).max(99.9).optional().describe("Your SAC result as a percentile, if known"),
      examWeightPercent: z
        .number()
        .min(0)
        .max(100)
        .optional()
        .describe("Exam share of the study score; defaults per subject"),
    },
    "read",
    async ({ subject, sacPercentile, examWeightPercent }) => {
      const [{ data }, references, scaling] = await Promise.all([readAll(), gradeReferences(), scalingReferences()])
      const options = { subject, attempts: data.attempts, references, sacPercentile, examWeightPercent }
      const prediction = predictStudyScore(options)
      if (!prediction)
        return { prediction: null, reason: "No logged exam for this subject matches a VCAA grade distribution yet." }
      return {
        studyScore: prediction.studyScore,
        low: prediction.low,
        high: prediction.high,
        confidence: prediction.confidence,
        examWeightPercent: prediction.examWeightPercent,
        components: prediction.components,
        excludedAttempts: prediction.excludedAttemptCount,
        scaled: predictScaledStudyScore(prediction.studyScore, subject, scaling),
        evidence: prediction.evidence.map((e) => ({
          exam: e.attempt.title,
          completedAt: e.attempt.completedAt,
          percentile: round(e.percentile),
          weight: round(e.weight, 2),
        })),
        trend: buildStudyScoreTrend(options).map((p) => ({
          date: p.attempt.completedAt,
          studyScore: p.studyScore,
          low: p.low,
          high: p.high,
        })),
      }
    },
  )

  define(
    "scale_study_score",
    "Convert a raw study score (20-50) to a scaled score using VTAC scaling reports, averaged across report years unless you pick one.",
    { subject: z.string().min(1), rawScore: z.number().min(20).max(50), year: z.number().int().optional() },
    "read",
    async ({ subject, rawScore, year }) => {
      return (
        predictScaledStudyScore(rawScore, subject, await scalingReferences(), year) ?? {
          scaled: null,
          reason: "No VTAC scaling data for that subject, score or year.",
        }
      )
    },
  )

  define(
    "estimate_atar",
    "Estimate an ATAR from at least four Unit 3/4 studies including an English-group study, using the same model as the app's ATAR page. Give each study's raw score, or omit it to use the Focal prediction. Returns each study's raw → scaled → contribution and role, the ATAR change from +1 raw per study (sensitivity), the likely range from Focal estimate ranges, and the gap to the ATAR goal. Set save to keep the estimate in the account.",
    {
      year: z.number().int().optional().describe("VTAC report year; defaults to the latest"),
      studies: z
        .array(
          z.object({
            study: z.string().min(1).describe("Study name or VTAC study code"),
            rawScore: z.number().int().min(20).max(50).optional(),
          }),
        )
        .min(4)
        .max(12),
      save: z.boolean().default(false),
    },
    "write",
    async ({ year, studies, save }) => {
      const [{ data }, references, scaling] = await Promise.all([readAll(), gradeReferences(), scalingReferences()])
      const reportYear = year ?? atarYears(scaling)[0]
      const rows: AtarEstimatorRow[] = studies.map((entry) => {
        const reference = scaling.find(
          (s) =>
            s.code === entry.study || normaliseScalingStudyName(s.studyName) === normaliseScalingStudyName(entry.study),
        )
        if (!reference)
          throw new Error(`No VTAC scaling data in any year for "${entry.study}". Use the exact study name or code.`)
        return {
          id: crypto.randomUUID(),
          code: reference.code,
          raw: entry.rawScore === undefined ? "" : String(entry.rawScore),
          usePrediction: entry.rawScore === undefined,
        }
      })
      const model = buildAtarModel({ data, references, scaling, rows, year: reportYear })
      for (const [index, item] of model.rows.entries()) {
        if (item.issue === "no-estimate")
          throw new Error(
            `Give a rawScore for "${studies[index].study}"; log a practice paper with valid marks and a matching grade distribution (one usable result is enough), or supply a whole manual score from 20 to 50.`,
          )
        if (item.issue) throw new Error(`No published scaling for ${item.study?.studyName ?? studies[index].study}`)
      }
      const estimate = model.estimate
      if (!estimate)
        throw new Error("Could not estimate: need four studies with scores from 20-50 and one English-group study.")
      if (save) {
        const saved: SavedAtarEstimate = {
          id: crypto.randomUUID(),
          year: reportYear,
          atarLabel: estimate.atarLabel,
          aggregate: estimate.aggregate,
          savedAt: nowIso(),
          rows,
        }
        await updateApp((current) => ({
          ...current,
          atarEstimates: [saved, ...current.atarEstimates],
          atarEstimatesUpdatedAt: saved.savedAt,
        }))
      }
      return { ...atarModelSummary(model), saved: save }
    },
  )

  define(
    "list_atar_estimates",
    "Saved ATAR estimates, newest first, each with `live`: the scenario recalculated with current scores (null when it no longer forms an estimate), as the app's ATAR page, goals and widgets show it.",
    {},
    "read",
    async () => {
      const [{ data }, references, scaling] = await Promise.all([readAll(), gradeReferences(), scalingReferences()])
      return data.atarEstimates
        .toSorted((a, b) => b.savedAt.localeCompare(a.savedAt))
        .map((saved) => {
          const live = buildAtarModel({ data, references, scaling, rows: saved.rows, year: saved.year })
          return {
            ...saved,
            live: live.estimate
              ? { atar: live.estimate.atarLabel, aggregate: live.estimate.aggregate, gap: live.gap }
              : null,
          }
        })
    },
  )

  define("delete_atar_estimate", "Delete a saved ATAR estimate.", { id: z.string() }, "delete", async ({ id }) => {
    const stamp = nowIso()
    await updateApp((data) => ({
      ...data,
      atarEstimates: data.atarEstimates.filter((e) => e.id !== id),
      atarEstimatesUpdatedAt: stamp,
    }))
  })
}
