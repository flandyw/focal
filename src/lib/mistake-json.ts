import { MISTAKE_EDIT_FIELDS, type MistakeEdit } from "./mistake-autofill"
import { formatExamTitle, isMistakeDifficulty, MISTAKE_CATEGORIES, validateAttempt, validateMistakeMarks, validateQuestionResults, type QuestionResult, type ExamAttempt, type Mistake, type MistakeCategory, type MistakeDifficulty } from "./exam-data"

export type ParsedMistakeDraft = {
  question: string
  questionText: string
  category: MistakeCategory
  difficulty?: MistakeDifficulty
  explanation: string
  correction: string
  totalMarks: number
  marksLost: number
  areaOfStudy: string
}

const PROMPT_EXAMPLE = `[
  {
    "question": "Section B, Question 4",
    "questionText": "A 0.150 kg ball is thrown vertically upwards at **6.0 m/s**. Ignoring air resistance, determine the maximum height reached. (3 marks)",
    "category": "Accuracy",
    "explanation": "Used $v = u + at$ with the wrong sign for $g$, so the maximum height came out negative and I wrote it as positive without checking.",
    "correction": "Take up as positive so $g$ is $-9.8\\\\ \\\\text{m/s}^2$. At the top $v = 0$, so $h = u^2/(2g) = 6.0^2/19.6 \\\\approx 1.8\\\\ \\\\text{m}$. Always sanity-check that a height is positive.",
    "totalMarks": 3,
    "marksLost": 2,
    "areaOfStudy": "Motion"
  }
]`

/** Shared with the JSON export instructions in mistake-export.ts (copied there as plain strings). */
const SVG_GUIDE = `DIAGRAMS
- Put a diagram inside "questionText" (or "correction" for a model graph) as a fenced block: three backticks, the word svg, a newline, one <svg> element, a newline, three backticks. The app draws it under the text around it.
- Inside the JSON string, write the fence with \\n line breaks, use SINGLE quotes for every SVG attribute (so no \\" escaping is needed), and keep the whole SVG on one line.
- Always include xmlns='http://www.w3.org/2000/svg' and a viewBox (about 0 0 400 300), no width or height. Draw on a white background (<rect width='100%' height='100%' fill='white'/>) with black strokes, so it reads in light and dark mode.
- Graphs: draw labelled x and y axes with arrowheads, tick marks and numeric labels at the key values, and the curve as a <path> or <polyline> computed from the real function (plot enough points for a smooth curve). Label intercepts, turning points, asymptotes (dashed) and endpoints (open or closed circles) when the question refers to them.
- Text: <text> with font-family='sans-serif' and font-size 12 to 14. LaTeX does not render inside an SVG, so use plain text and Unicode (x², π, √, θ).
- No scripts, images, external references or CSS files. Only draw what the question shows; never put the answer on the question's diagram.`

export function buildMistakeImportPrompt(): string {
  return `You are helping me log my exam mistakes into my study tracker. I will give you material such as marked exam papers, photos of questions and responses, transcripts, or my own description of what happened. Turn every distinct mistake in that material into one JSON record so I can paste the result straight into the app.

OUTPUT RULES
- Return ONLY one fenced \`\`\`json code block containing the JSON array, ending with \`\`\`. Do not include explanations or commentary outside the code block.
- The response must be a single JSON array of objects, one object per distinct mistake, even when there is only one mistake.
- Keep mathematical and scientific notation as Markdown with LaTeX ($...$ inline or $$...$$ display) only where needed, and escape backslashes correctly inside JSON strings.
- Diagrams: where a question needs a graph or figure, draw it as an SVG (see DIAGRAMS below) instead of only describing it.
- Write concise, student-friendly text. Never invent unreadable or missing content; use context to infer what you can.

Each object must use these keys (and may include an optional "difficulty"):

{
  "question": "...",
  "questionText": "...",
  "category": "...",
  "explanation": "...",
  "correction": "...",
  "totalMarks": 0,
  "marksLost": 0,
  "areaOfStudy": ""
}

FIELD DETAILS
- "question" (required string): short item identifier exactly as labelled on the assessment, e.g. "Section B, Question 4", "Multiple Choice Question 17", "Essay 1", "Practical Report Part A". Use "Item unclear" only if the label is unreadable.
- "questionText" (required string): the complete question or task written to stand alone without the original paper. Include every stem, source, stimulus, table, definition, diagram description, subpart dependency, and referenced context ("using the information above") needed to answer it later. Describe non-text visuals precisely in words.
- "category" (required string): EXACTLY one of:
  ${MISTAKE_CATEGORIES.join(" | ")}
  Pick the single best match for the root cause of the error; use "Other" when nothing fits.
- "explanation" (required string): what went wrong (the specific misunderstanding, omission, unsupported claim, unclear wording, wrong process, or careless slip), written diagnostically so I can recognise the same error next time.
- "correction" (required string): the improved response, model answer, correct method, structure, evidence, or working that I should reproduce next time.
- "totalMarks" (required number > 0): total marks available for the whole item; infer from mark schemes, bracketed marks, or question wording.
- "marksLost" (required number >= 0): marks I lost on the item; never greater than totalMarks; infer from cross marks, annotations, subtotals, or my description. Use 0 if I received full marks but still want the habit logged.
- "areaOfStudy" (optional string): concise topic, skill, or curriculum area, e.g. "Calculus", "Argument analysis", "Cellular respiration"; "" if unknown.
- "difficulty" (optional integer 1–5): how difficult the question feels to the student, from 1 (easy) to 5 (very hard). Include only if the student supplied a rating; otherwise omit it. This is separate from spaced-repetition recall ratings.

${SVG_GUIDE}

EXAMPLE OF A COMPLETE RECORD

\`\`\`json
${PROMPT_EXAMPLE}
\`\`\`

EXAM LOG (optional)
If the material shows the result of a whole practice exam or SAC (a total mark), also log the exam: instead of a bare array, return one object {"exam": {...}, "mistakes": [ ...the records above... ]}. The exam object uses these keys:
- "subject" (required string): VCE subject name, e.g. "Mathematical Methods".
- "provider" (string): who wrote the paper, e.g. "VCAA", "Neap", "Insight", or the school; "Other" if unknown.
- "examYear" (required integer): year the paper was published.
- "paper" (required string): e.g. "Exam 1", "Exam 2", "SAC 1".
- "completedAt" (string): date I sat it, YYYY-MM-DD; omit if unknown.
- "rawScore" (required number >= 0) and "rawMax" (required number > 0): my total mark and the paper's maximum.
- "comment" (optional string): one short line of overall feedback.
Omit "exam" entirely if no total mark is visible.

Material to analyse follows after this line.`
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value)
}

function extractJsonPayload(text: string): string {
  const trimmed = text.trim()
  const fenced = trimmed.match(/^```[a-zA-Z]*\s*\n([\s\S]*?)\n?\s*```\s*$/)
  return fenced ? fenced[1] : trimmed
}

// Index 0 is the "exam" object; mistake records count from 1.
const where = (index: number) => index ? `Item ${index}` : "Exam"

function coerceString(value: unknown, label: string, index: number): string {
  if (value === undefined || value === null || value === "") throw new Error(`${where(index)}: "${label}" is required.`)
  if (typeof value !== "string") throw new Error(`${where(index)}: "${label}" must be text.`)
  const trimmed = value.trim()
  if (!trimmed) throw new Error(`${where(index)}: "${label}" cannot be empty.`)
  return trimmed
}

function coerceOptionalString(value: unknown, label: string, index: number): string {
  if (value === undefined || value === null) return ""
  if (typeof value === "number" && Number.isFinite(value)) return String(value)
  if (typeof value !== "string") throw new Error(`${where(index)}: "${label}" must be text.`)
  return value.trim()
}

function coerceNumber(value: unknown, label: string, index: number): number {
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new Error(`${where(index)}: "${label}" must be a finite number.`)
    return value
  }
  if (typeof value === "string" && value.trim() && Number.isFinite(Number(value))) return Number(value)
  throw new Error(`${where(index)}: "${label}" must be a number.`)
}

function coerceCategory(value: unknown, index: number): MistakeCategory {
  if (typeof value !== "string") throw new Error(`Item ${index}: "category" must be text.`)
  const exact = MISTAKE_CATEGORIES.find((category) => category === value)
  if (exact) return exact
  const normalised = value.trim().toLowerCase()
  const loose = MISTAKE_CATEGORIES.find((category) => category.toLowerCase() === normalised)
  if (loose) return loose
  throw new Error(`Item ${index}: "category" must be exactly one of the listed values.`)
}

function readImportJson(text: string): unknown {
  try {
    return JSON.parse(extractJsonPayload(text))
  } catch {
    const start = text.search(/[[{]/)
    const end = Math.max(text.lastIndexOf("]"), text.lastIndexOf("}"))
    if (start === -1 || end <= start) throw new Error("Paste the JSON returned by your chatbot.")
    try {
      return JSON.parse(text.slice(start, end + 1))
    } catch {
      throw new Error("This is not valid JSON. Ask your chatbot to return one fenced JSON code block, then paste it again.")
    }
  }
}

function parseExam(value: unknown, timestamp: string): ExamAttempt {
  if (!isRecord(value)) throw new Error('"exam" must be a JSON object.')
  const subject = coerceString(value.subject, "subject", 0)
  const provider = coerceOptionalString(value.provider, "provider", 0) || "Other"
  const examYear = coerceNumber(value.examYear, "examYear", 0)
  if (!Number.isInteger(examYear) || examYear < 1990 || examYear > 2100) throw new Error(`Exam: "examYear" must be a year such as 2025.`)
  const completedAt = coerceOptionalString(value.completedAt, "completedAt", 0) || timestamp.slice(0, 10)
  const completedTime = Date.parse(completedAt)
  // Date.parse rolls 2025-02-30 over to March, so require the calendar date to round-trip.
  if (!/^\d{4}-\d{2}-\d{2}$/.test(completedAt) || Number.isNaN(completedTime) || new Date(completedTime).toISOString().slice(0, 10) !== completedAt) throw new Error(`Exam: "completedAt" must be a date in YYYY-MM-DD form.`)
  const rawScore = coerceNumber(value.rawScore, "rawScore", 0)
  const rawMax = coerceNumber(value.rawMax, "rawMax", 0)
  const scoreError = validateAttempt({ rawScore, rawMax })
  if (scoreError) throw new Error(`Exam: ${scoreError}`)
  let questionResults: QuestionResult[] | undefined
  if (value.questions !== undefined) {
    if (!Array.isArray(value.questions)) throw new Error('Exam: "questions" must be an array.')
    questionResults = value.questions.map((question: unknown) => {
      if (!isRecord(question)) throw new Error("Exam: each question must be an object.")
      return {
        id: crypto.randomUUID(),
        label: coerceString(question.label, "question label", 0),
        marksAwarded: coerceNumber(question.marksAwarded, "marksAwarded", 0),
        maxMarks: coerceNumber(question.maxMarks, "maxMarks", 0),
        areaOfStudy: coerceOptionalString(question.areaOfStudy, "areaOfStudy", 0) || undefined,
        confidence: "medium" as const,
        examinerNote: coerceOptionalString(question.examinerNote, "examinerNote", 0) || undefined,
      }
    })
    const error = validateQuestionResults(questionResults)
    if (error) throw new Error(`Exam: ${error}`)
  }
  return {
    id: crypto.randomUUID(),
    subject,
    provider,
    title: formatExamTitle(provider, examYear, subject),
    examYear,
    paper: coerceString(value.paper, "paper", 0),
    completedAt,
    rawScore,
    rawMax,
    comment: coerceOptionalString(value.comment, "comment", 0) || undefined,
    referenceId: null,
    ...(questionResults ? { questionResults } : {}),
    createdAt: timestamp,
    updatedAt: timestamp,
  }
}

/** Reads a chatbot reply: a bare array of mistakes, or `{ exam?, mistakes }` to also log the exam they came from. */
export function parseMistakeImport(text: string, timestamp = new Date().toISOString()): { exam: ExamAttempt | null; drafts: ParsedMistakeDraft[] } {
  const parsed = readImportJson(text)
  const exam = isRecord(parsed) && parsed.exam !== undefined && parsed.exam !== null ? parseExam(parsed.exam, timestamp) : null

  let items: unknown[]
  if (exam && isRecord(parsed) && parsed.mistakes !== undefined && !Array.isArray(parsed.mistakes)) throw new Error('"mistakes" must be an array of mistake objects. Use [] to log only the exam.')
  if (Array.isArray(parsed)) items = parsed
  else if (isRecord(parsed) && Array.isArray(parsed.mistakes)) items = parsed.mistakes
  else if (exam) items = []
  else if (isRecord(parsed)) items = [parsed]
  else throw new Error("The JSON must be an array of mistake objects.")

  if (!items.length && !exam) throw new Error("The JSON contains no mistake records.")

  const drafts = items.map((item, itemIndex) => {
    if (!isRecord(item)) throw new Error(`Item ${itemIndex + 1}: each record must be a JSON object.`)
    const index = itemIndex + 1
    const totalMarks = coerceNumber(item.totalMarks, "totalMarks", index)
    const marksLost = coerceNumber(item.marksLost, "marksLost", index)
    const difficulty = item.difficulty === null || item.difficulty === "" ? undefined : item.difficulty
    if (difficulty !== undefined && !isMistakeDifficulty(difficulty)) throw new Error(`Item ${index}: "difficulty" must be an integer from 1 to 5.`)
    const draft: ParsedMistakeDraft = {
      question: coerceString(item.question, "question", index),
      questionText: coerceString(item.questionText, "questionText", index),
      category: coerceCategory(item.category, index),
      difficulty,
      explanation: coerceString(item.explanation, "explanation", index),
      correction: coerceString(item.correction, "correction", index),
      areaOfStudy: coerceOptionalString(item.areaOfStudy, "areaOfStudy", index),
      totalMarks,
      marksLost,
    }
    const marksError = validateMistakeMarks(totalMarks, marksLost)
    if (marksError) throw new Error(`Item ${index}: ${marksError}`)
    return draft
  })
  return { exam, drafts }
}

export function createMistakesFromImport(
  drafts: ParsedMistakeDraft[],
  attemptId: string,
  timestamp = new Date().toISOString(),
): Mistake[] {
  return drafts.map((draft) => ({
    id: crypto.randomUUID(),
    attemptId,
    question: draft.question,
    questionText: draft.questionText,
    category: draft.category,
    difficulty: draft.difficulty,
    explanation: draft.explanation,
    correction: draft.correction,
    totalMarks: draft.totalMarks,
    marksLost: draft.marksLost,
    areaOfStudy: draft.areaOfStudy || undefined,
    dueAt: timestamp,
    resolved: false,
    createdAt: timestamp,
    updatedAt: timestamp,
  }))
}

/** Reads a chatbot-edited JSON export back into edits keyed by mistake id. `unmatched` counts records the app doesn't know. */
export function parseMistakeRoundTrip(text: string, mistakes: Mistake[]) {
  const body = extractJsonPayload(text)
  let parsed: unknown
  try {
    parsed = JSON.parse(body)
  } catch {
    try {
      // ponytail: repairs only backslashes that are invalid JSON (\[ \( \{ ...); \f \t \b \n \r are valid escapes, so those are caught as corruption below.
      parsed = JSON.parse(body.replace(/\\(?!["\\/bfnrtu])/g, "\\\\"))
    } catch {
      throw new Error("This is not valid JSON. Ask the chatbot to double every backslash in LaTeX and return one fenced JSON code block.")
    }
  }
  const list = Array.isArray(parsed) ? parsed : isRecord(parsed) && Array.isArray(parsed.mistakes) ? parsed.mistakes : null
  if (!list) throw new Error('Expected the exported object with a "mistakes" array.')
  const known = new Set(mistakes.map((mistake) => mistake.id))
  const edits: MistakeEdit[] = []
  const seen = new Set<string>()
  let unmatched = 0
  for (const item of list) {
    if (!isRecord(item) || typeof item.id !== "string" || !known.has(item.id)) { unmatched += 1; continue }
    if (seen.has(item.id)) throw new Error(`Mistake ${item.id} appears more than once. Keep one record per id, then review again.`)
    seen.add(item.id)
    const edit: MistakeEdit = { id: item.id }
    for (const field of MISTAKE_EDIT_FIELDS) {
      const value = item[field]
      if (typeof value !== "string") continue
      if (/[\b\f\t]/.test(value)) throw new Error(`"${field}" of ${item.id} contains a control character. An unescaped LaTeX backslash (\\frac, \\theta, \\beta) was read as an escape. Ask the chatbot to double every backslash.`)
      edit[field] = value
    }
    edits.push(edit)
  }
  return { edits, unmatched }
}
