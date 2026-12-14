import { questionKey, validateQuestionResults, type ExamAttempt, type Mistake, type QuestionResult } from "./exam-data"

export { questionKey }

export function questionTotals(results: QuestionResult[]) {
  const earned = results.reduce((sum, row) => sum + (row.marksAwarded || 0), 0)
  const outOf = results.reduce((sum, row) => sum + (row.maxMarks || 0), 0)
  return { earned: Number(earned.toPrecision(12)), outOf: Number(outOf.toPrecision(12)) }
}

export function validateBreakdown(results: QuestionResult[], score: number, maximum: number) {
  const error = validateQuestionResults(results)
  if (error || !results.length) return error
  const { earned, outOf } = questionTotals(results)
  // Partially marked papers can account for at most the marks earned and lost.
  if (earned - score >= 0.01 || outOf - earned - (maximum - score) >= 0.01) {
    return `Questions total ${Number(earned.toFixed(2))}/${Number(outOf.toFixed(2))}, which conflicts with ${score}/${maximum}. Correct the marks or choose “Use as overall mark”.`
  }
  return null
}

/** Accept spreadsheet TSV and quoted CSV without treating pasted cells as markup or code. */
export function parseScoreTable(text: string): QuestionResult[] {
  if (text.length > 200_000) throw new Error("Paste up to 200 KB of scores at a time.")
  const delimiter = text.includes("\t") ? "\t" : ","
  const rows: string[][] = []
  let row: string[] = [], cell = "", quoted = false
  for (let i = 0; i < text.length; i++) {
    const char = text[i]
    if (char === '"') {
      if (quoted && text[i + 1] === '"') { cell += '"'; i++ }
      else if (quoted || !cell) quoted = !quoted
      else throw new Error("A quote must start a cell. Check the pasted table.")
    } else if (!quoted && (char === delimiter || char === "\n" || char === "\r")) {
      row.push(cell.trim()); cell = ""
      if (char !== delimiter) {
        if (row.some(Boolean)) rows.push(row)
        row = []
        if (char === "\r" && text[i + 1] === "\n") i++
      }
    } else cell += char
  }
  if (quoted) throw new Error("A quoted cell is unfinished. Check the pasted table.")
  row.push(cell.trim())
  if (row.some(Boolean)) rows.push(row)
  if (/^(?:item|question|label|earned|marks awarded)$/i.test(rows[0]?.[0] ?? "") && !Number.isFinite(Number(rows[0]?.[1]))) rows.shift()
  if (!rows.length || rows.length > 500) throw new Error("Paste between 1 and 500 questions.")
  const results = rows.map((cells, index): QuestionResult => {
    if (cells.length < 2 || cells.length > 5) throw new Error(`Row ${index + 1}: use earned/out of, or item/earned/out of/topic/feedback.`)
    const offset = cells.length === 2 ? 0 : 1
    if (!cells[offset] || !cells[offset + 1]) throw new Error(`Row ${index + 1}: both marks are required.`)
    return {
      id: crypto.randomUUID(), label: offset ? cells[0] : `Question ${index + 1}`,
      marksAwarded: Number(cells[offset]), maxMarks: Number(cells[offset + 1]),
      confidence: "medium", areaOfStudy: cells[3] || undefined, examinerNote: cells[4] || undefined,
    }
  })
  const error = validateQuestionResults(results)
  if (error) throw new Error(error)
  return results
}

export function findMarkingTemplate(attempts: ExamAttempt[], paper: Pick<ExamAttempt, "subject" | "provider" | "examYear" | "paper">): ExamAttempt | undefined {
  const subject = paper.subject.trim().toLowerCase()
  const provider = paper.provider.trim().toLowerCase()
  const name = paper.paper.trim().toLowerCase()
  let latest: ExamAttempt | undefined
  for (const attempt of attempts) {
    if (!attempt.questionResults?.length || attempt.examYear !== paper.examYear ||
      attempt.subject.trim().toLowerCase() !== subject || attempt.provider.trim().toLowerCase() !== provider ||
      attempt.paper.trim().toLowerCase() !== name) continue
    if (!latest || attempt.updatedAt.localeCompare(latest.updatedAt) > 0) latest = attempt
  }
  return latest
}

export function unloggedMistakes(attempt: ExamAttempt, mistakes: Mistake[]): QuestionResult[] {
  const logged = new Set(mistakes.filter((mistake) => mistake.attemptId === attempt.id).map((mistake) => questionKey(mistake.question)))
  return (attempt.questionResults ?? []).filter((result) => result.marksAwarded < result.maxMarks && !logged.has(questionKey(result.label)))
}
