import { useState, type FormEvent } from "react"
import { shrinkPhoto } from "../lib/mobile"
import { count } from "../lib/utils"
import { canonicalNow } from "../lib/study-session-sync"
import { useChatGPT } from "../lib/chatgpt-client"
import { AI_ENABLED } from "../lib/host"
import { ChatGPTConnection } from "./chatgpt-connection"
import { ArrowLeft, ChevronDown, Images, Pencil, ScanText, X } from "lucide-react"
import { MistakeAttachments } from "./mistake-attachments"
import type { CurriculumArea } from "../lib/learning-workspace"
import { SubjectCombobox } from "./subject-combobox"
import { StoplightItemPicker } from "./stoplight-item-picker"
import { Badge } from "./ui/badge"
import { Button } from "./ui/button"
import { Checkbox } from "./ui/checkbox"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "./ui/collapsible"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "./ui/card"
import { DiscardChangesDialog } from "./discard-changes-dialog"
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "./ui/field"
import { Input } from "./ui/input"
import { Label } from "./ui/label"
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from "./ui/combobox"
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "./ui/select"
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "./ui/sheet"
import { Textarea } from "./ui/textarea"
import { MarkdownPreview } from "./markdown-preview"
import {
  GENERAL_MISTAKE_CATEGORIES,
  MATHEMATICS_MISTAKE_CATEGORIES,
  MISTAKE_DIFFICULTIES,
  type ExamAttempt,
  type Mistake,
  type MistakeCategory,
  type MistakeDifficulty,
  validateMistakeMarks,
} from "../lib/exam-data"
import { formatChatGPTProgress, validateMistakeBatchImages, validateMistakeImages, type ChatGPTProgress, type MistakeDraft } from "../lib/mistake-ai-core"
import { sameStudySubject } from "../lib/studySubjects"
import { removeMistakeAttachments, uploadMistakeAttachments, validateSavedMistakeImages } from "../lib/mistake-attachments"
import type { VcaaStudyResources } from "../lib/vcaa-resources"

type MistakeSheetProps = {
  open: boolean
  attempts: ExamAttempt[]
  studies: VcaaStudyResources[]
  initialSubject?: string
  initialAttemptId?: string | null
  initialMistake?: Mistake | null
  storageUserId?: string | null
  items: CurriculumArea[]
  onOpenChange: (open: boolean) => void
  onSave: (mistake: Mistake | Mistake[]) => void
}

// One textarea with its own Write/Preview switch, so a long answer can be proofread
// without flipping every field in the form.
function MarkdownField({ id, label, hint, value, rows, placeholder, onChange, required }: { id: string; label: string; hint?: string; value: string; rows: number; placeholder: string; onChange: (value: string) => void; required?: boolean }) {
  const [preview, setPreview] = useState(false)
  return (
    <Field>
      <div className="flex items-center justify-between gap-2">
        <FieldLabel htmlFor={id}>{label}</FieldLabel>
        <div className="flex rounded-md bg-muted p-0.5" role="group" aria-label={`${label} mode`}>
          <Button type="button" size="xs" variant={preview ? "ghost" : "secondary"} aria-pressed={!preview} onClick={() => setPreview(false)}>Write</Button>
          <Button type="button" size="xs" variant={preview ? "secondary" : "ghost"} aria-pressed={preview} onClick={() => setPreview(true)}>Preview</Button>
        </div>
      </div>
      {preview ? (
        <div className="min-h-24 rounded-lg border bg-muted/20 p-3">{value.trim() ? <MarkdownPreview unframed>{value}</MarkdownPreview> : <p className="text-sm text-muted-foreground">Nothing to preview yet.</p>}</div>
      ) : <Textarea id={id} aria-required={required} rows={rows} value={value} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} />}
      {hint ? <FieldDescription>{hint}</FieldDescription> : null}
    </Field>
  )
}

function draftFromFields({
  attemptId,
  question,
  questionText,
  category,
  difficulty,
  explanation,
  correction,
  areaOfStudy,
  totalMarks,
  marksLost,
}: Omit<MistakeDraft, "attemptId"> & { attemptId: string }): MistakeDraft {
  return { attemptId, question, questionText, category, difficulty, explanation, correction, areaOfStudy, totalMarks, marksLost }
}

function validateMistakeDraft(draft: MistakeDraft, imageCount = 0): string | null {
  const missing = [
    !draft.question.trim() && "a question number or name",
    !draft.questionText.trim() && !imageCount && "the prompt (text or an image)",
    !draft.explanation.trim() && "what went wrong",
    !draft.correction.trim() && "the improved response",
  ].filter(Boolean)
  if (missing.length) return `Add ${missing.join(", ")}.`
  if (Number.isNaN(draft.totalMarks) && Number.isNaN(draft.marksLost)) return null
  return validateMistakeMarks(draft.totalMarks, draft.marksLost)
}

function createMistake(draft: MistakeDraft, timestamp: string, initialMistake?: Mistake | null, itemIds: string[] = []): Mistake {
  const unchanged = itemIds.join() === (initialMistake?.itemIds ?? []).join()
  return {
    ...initialMistake,
    id: initialMistake?.id ?? crypto.randomUUID(),
    attemptId: draft.attemptId,
    subject: initialMistake?.subject,
    question: draft.question.trim(),
    questionText: draft.questionText.trim(),
    category: draft.category,
    difficulty: draft.difficulty,
    explanation: draft.explanation.trim(),
    correction: draft.correction.trim(),
    areaOfStudy: draft.areaOfStudy.trim() || undefined,
    itemIds: itemIds.length ? itemIds : undefined,
    itemsBy: itemIds.length ? unchanged && initialMistake?.itemsBy || "user" : undefined,
    totalMarks: Number.isFinite(draft.totalMarks) ? draft.totalMarks : undefined,
    marksLost: Number.isFinite(draft.marksLost) ? draft.marksLost : undefined,
    dueAt: initialMistake?.dueAt ?? timestamp,
    reviewHistory: initialMistake?.reviewHistory,
    reviewState: initialMistake?.reviewState,
    intervalDays: initialMistake?.intervalDays,
    easeFactor: initialMistake?.easeFactor,
    repetitions: initialMistake?.repetitions,
    lapses: initialMistake?.lapses,
    lastReviewedAt: initialMistake?.lastReviewedAt,
    suspended: initialMistake?.suspended,
    resolved: initialMistake?.resolved ?? false,
    createdAt: initialMistake?.createdAt ?? timestamp,
    updatedAt: timestamp,
  }
}

export function MistakeSheet({
  open,
  attempts,
  studies,
  initialSubject,
  initialAttemptId,
  initialMistake,
  storageUserId,
  items,
  onOpenChange,
  onSave,
}: MistakeSheetProps) {
  const auth = useChatGPT()
  const [subject, setSubject] = useState(initialMistake?.subject ?? initialSubject ?? "")
  const [attemptId, setAttemptId] = useState(initialMistake?.attemptId ?? initialAttemptId ?? "")
  const [question, setQuestion] = useState(initialMistake?.question ?? "")
  const [questionText, setQuestionText] = useState(initialMistake?.questionText ?? "")
  const [category, setCategory] = useState<MistakeCategory>(initialMistake?.category ?? "Concept")
  const [difficulty, setDifficulty] = useState<MistakeDifficulty | undefined>(initialMistake?.difficulty)
  const [explanation, setExplanation] = useState(initialMistake?.explanation ?? "")
  const [correction, setCorrection] = useState(initialMistake?.correction ?? "")
  const [areaOfStudy, setAreaOfStudy] = useState(initialMistake?.areaOfStudy ?? "")
  const [itemIds, setItemIds] = useState(initialMistake?.itemIds ?? [])
  const [totalMarks, setTotalMarks] = useState(initialMistake?.totalMarks ?? Number.NaN)
  const [marksLost, setMarksLost] = useState(initialMistake?.marksLost ?? Number.NaN)
  const [questionImages, setQuestionImages] = useState<File[]>([])
  const [images, setImages] = useState<File[]>([])
  const [savedAttachments, setSavedAttachments] = useState(initialMistake?.attachments ?? [])
  const [saveImages, setSaveImages] = useState(Boolean(storageUserId))
  const [importMode, setImportMode] = useState<"single" | "batch">("single")
  const [batchDrafts, setBatchDrafts] = useState<MistakeDraft[]>([])
  const [activeBatchIndex, setActiveBatchIndex] = useState<number | null>(null)
  const [analysing, setAnalysing] = useState(false)
  const [saving, setSaving] = useState(false)
  const [progress, setProgress] = useState<ChatGPTProgress | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [initialSnapshot] = useState(() => JSON.stringify({
    attemptId, question, questionText, category, difficulty, explanation, correction,
    subject, areaOfStudy, itemIds, totalMarks, marksLost, imageCount: 0, batchCount: 0, questionImageCount: 0, attachmentIds: (initialMistake?.attachments ?? []).map(({ id }) => id),
  }))
  const dirty = JSON.stringify({
    attemptId, question, questionText, category, difficulty, explanation, correction,
    subject, areaOfStudy, itemIds, totalMarks, marksLost,
    imageCount: images.length, batchCount: batchDrafts.length, questionImageCount: questionImages.length, attachmentIds: savedAttachments.map(({ id }) => id),
  }) !== initialSnapshot
  const [confirmingClose, setConfirmingClose] = useState(false)

  function handleOpenChange(next: boolean) {
    if (!next && (saving || analysing)) return
    if (!next && dirty) {
      setConfirmingClose(true)
      return
    }
    onOpenChange(next)
  }

  const selectedAttempt = attemptId
  const attemptOptions = [{ value: "", label: "Uncategorised (no exam)" }, ...attempts.map((attempt) => ({
    value: attempt.id,
    label: `${attempt.title} · ${attempt.paper}`,
  }))]
  const selectedAttemptOption = attemptOptions.find((attempt) => attempt.value === selectedAttempt) ?? null
  const marksError = Number.isNaN(totalMarks) || Number.isNaN(marksLost) ? null : validateMistakeMarks(totalMarks, marksLost)
  const isBatchReview = importMode === "batch" && batchDrafts.length > 0
  const isEditingBatchDraft = isBatchReview && activeBatchIndex !== null

  function reset() {
    setAttemptId("")
    setQuestion("")
    setQuestionText("")
    setCategory("Concept")
    setDifficulty(undefined)
    setExplanation("")
    setCorrection("")
    setAreaOfStudy("")
    setItemIds([])
    setTotalMarks(Number.NaN)
    setMarksLost(Number.NaN)
    setImages([])
    setQuestionImages([])
    setSavedAttachments([])
    setSaveImages(Boolean(storageUserId))
    setImportMode("single")
    setBatchDrafts([])
    setActiveBatchIndex(null)
    setProgress(null)
    setError(null)
  }

  function applyDraft(draft: MistakeDraft) {
    setAttemptId(draft.attemptId)
    setQuestion(draft.question)
    setQuestionText(draft.questionText)
    setCategory(draft.category)
    setDifficulty(draft.difficulty)
    setExplanation(draft.explanation)
    setCorrection(draft.correction)
    setAreaOfStudy(draft.areaOfStudy)
    setTotalMarks(draft.totalMarks)
    setMarksLost(draft.marksLost)
  }

  function readCurrentDraft(): MistakeDraft {
    return draftFromFields({
      attemptId: selectedAttempt,
      question,
      questionText,
      category,
      difficulty,
      explanation,
      correction,
      areaOfStudy,
      totalMarks,
      marksLost,
    })
  }

  function commitActiveBatchDraft() {
    if (activeBatchIndex === null) return batchDrafts
    const currentDraft = readCurrentDraft()
    const updatedDrafts = batchDrafts.map((draft, index) => index === activeBatchIndex ? currentDraft : draft)
    setBatchDrafts(updatedDrafts)
    return updatedDrafts
  }

  async function analyse() {
    const validationError = importMode === "batch" ? validateMistakeBatchImages(images) : validateMistakeImages(images)
    if (validationError) return setError(validationError)

    let completedDrafts: MistakeDraft[] = []
    setAnalysing(true)
    setError(null)
    try {
      const { analyseMistakeImageBatch, analyseMistakeImages } = await import("../lib/mistake-ai")
      if (importMode === "batch") {
        const drafts = await analyseMistakeImageBatch(images, attempts, selectedAttempt, studies, setProgress, (drafts) => { completedDrafts = drafts })
        setBatchDrafts(drafts)
        setActiveBatchIndex(null)
      } else {
        setBatchDrafts([])
        applyDraft({ ...await analyseMistakeImages(images, attempts, selectedAttempt, studies, setProgress), difficulty })
      }
    } catch (error) {
      if (completedDrafts.length) {
        setBatchDrafts(completedDrafts)
        setActiveBatchIndex(null)
      }
      setError(error instanceof Error ? error.message : "Could not analyse this image.")
    } finally {
      setAnalysing(false)
    }
  }

  function openBatchDraft(index: number) {
    commitActiveBatchDraft()
    applyDraft(batchDrafts[index])
    setActiveBatchIndex(index)
    setError(null)
  }

  function returnToBatchGrid() {
    commitActiveBatchDraft()
    setActiveBatchIndex(null)
    setError(null)
  }

  async function saveBatch() {
    const reviewedDrafts = commitActiveBatchDraft()
    const invalidIndex = reviewedDrafts.findIndex((draft) => validateMistakeDraft(draft))
    if (invalidIndex !== -1) {
      const invalidDraft = reviewedDrafts[invalidIndex]
      applyDraft(invalidDraft)
      setActiveBatchIndex(invalidIndex)
      setError(`Question ${invalidIndex + 1}: ${validateMistakeDraft(invalidDraft)}`)
      return
    }

    if (saveImages && !storageUserId) {
      setError("Sign in to Focal sync in Settings to save images with mistakes.")
      return
    }
    setSaving(true)
    setError(null)
    const uploadedPaths: string[] = []
    try {
      const timestamp = canonicalNow().toISOString()
      const mistakes: Mistake[] = []
      for (const [index, draft] of reviewedDrafts.entries()) {
        const mistake = createMistake(draft, timestamp)
        const files = saveImages && images[index] ? [images[index]] : []
        const validationError = validateSavedMistakeImages(files)
        if (validationError) throw new Error(`Question ${index + 1}: ${validationError}`)
        const attachments = files.length && storageUserId ? await uploadMistakeAttachments(storageUserId, mistake.id, files) : []
        uploadedPaths.push(...attachments.map(({ storagePath }) => storagePath))
        mistakes.push({ ...mistake, subject: !mistake.attemptId ? subject.trim() || undefined : undefined, attachments })
      }
      onSave(mistakes)
      reset()
      onOpenChange(false)
    } catch (error) {
      if (uploadedPaths.length) await removeMistakeAttachments(uploadedPaths).catch(() => undefined)
      setError(error instanceof Error ? error.message : "Could not save the attached images.")
    } finally {
      setSaving(false)
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const draft = readCurrentDraft()
    const validationError = validateMistakeDraft(draft, isEditingBatchDraft ? 0 : savedAttachments.length + questionImages.length + (saveImages ? images.length : 0))
    if (validationError) {
      setError(validationError)
      const field = !draft.question.trim() ? "question"
        : !draft.questionText.trim() && !savedAttachments.length && !questionImages.length && !(saveImages && images.length) ? "question-text"
        : !draft.explanation.trim() ? "explanation" : !draft.correction.trim() ? "correction"
        : !(draft.totalMarks > 0) ? "mistake-total-marks" : "mistake-marks-lost"
      document.getElementById(field)?.focus()
      return
    }

    if (isEditingBatchDraft) {
      commitActiveBatchDraft()
      setActiveBatchIndex(null)
      setError(null)
      return
    }

    const filesToSave = [...questionImages, ...(saveImages ? images : [])]
    const attachmentError = validateSavedMistakeImages(filesToSave, savedAttachments.length, savedAttachments.reduce((total, attachment) => total + attachment.size, 0))
    if (attachmentError) return setError(attachmentError)
    if (filesToSave.length && !storageUserId) return setError("Sign in to Focal sync in Settings to save images with mistakes.")
    const removedPaths = (initialMistake?.attachments ?? [])
      .filter((attachment) => !savedAttachments.some(({ id }) => id === attachment.id))
      .map(({ storagePath }) => storagePath)
    if (removedPaths.length && !storageUserId) return setError("Sign in to Focal sync before removing saved images.")

    setSaving(true)
    setError(null)
    const mistake = createMistake(draft, canonicalNow().toISOString(), initialMistake, itemIds)
    let uploadedAttachments: Mistake["attachments"] = []
    try {
      if (filesToSave.length && storageUserId) uploadedAttachments = await uploadMistakeAttachments(storageUserId, mistake.id, filesToSave)
      if (removedPaths.length) await removeMistakeAttachments(removedPaths)
      onSave({ ...mistake, subject: !mistake.attemptId ? subject.trim() || undefined : undefined, attachments: [...savedAttachments, ...(uploadedAttachments ?? [])] })
      reset()
      onOpenChange(false)
    } catch (error) {
      if (uploadedAttachments?.length) await removeMistakeAttachments(uploadedAttachments.map(({ storagePath }) => storagePath)).catch(() => undefined)
      setError(error instanceof Error ? error.message : "Could not save the attached images.")
    } finally {
      setSaving(false)
    }
  }

  return (
    <Sheet open={open} onOpenChange={handleOpenChange}>
      <SheetContent resizable className="w-full">
        <SheetHeader>
          <SheetTitle>
            {initialMistake ? "Edit mistake" : isEditingBatchDraft ? `Edit question ${activeBatchIndex! + 1}` : isBatchReview ? "Review separate questions" : "Log mistake"}
          </SheetTitle>
          <SheetDescription>
            {isBatchReview
              ? "ChatGPT made one draft per image. Look over each card, tweak anything that looks off, then save the batch."
              : "Jot down any slip-up, gap in knowledge, or method fix you want to remember. Markdown and LaTeX are supported."}
          </SheetDescription>
        </SheetHeader>

        {isBatchReview && !isEditingBatchDraft ? (
          <div className="grid gap-4 overflow-y-auto px-4 pb-4">
            <div className="flex items-center justify-between gap-3 rounded-lg border bg-muted/30 p-3">
              <div>
                <p className="text-sm font-medium">{batchDrafts.length} separate mistake cards ready</p>
                <p className="text-sm text-muted-foreground">Each image has been kept as its own question{saveImages && storageUserId ? " and will be saved as private context" : ""}.</p>
              </div>
              <Button type="button" size="sm" variant="outline" onClick={() => { setBatchDrafts([]); setImages([]); setProgress(null); setError(null) }}>
                Start over
              </Button>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              {batchDrafts.map((draft, index) => (
                <Card
                  key={`${index}-${draft.question}`}
                  className="cursor-pointer transition-colors hover:bg-muted/40"
                  onClick={() => openBatchDraft(index)}
                >
                  <CardHeader className="gap-2">
                    <div className="flex items-start justify-between gap-2">
                      <CardTitle className="min-w-0">{draft.question || `Question ${index + 1}`}</CardTitle>
                      <Badge variant="outline">{index + 1}</Badge>
                    </div>
                    <CardDescription className="line-clamp-2">{draft.questionText || "No prompt generated"}</CardDescription>
                  </CardHeader>
                  <CardContent className="grid gap-3">
                    <div className="flex flex-wrap gap-1.5">
                      <Badge variant="secondary">{draft.category}</Badge>
                      {draft.difficulty !== undefined ? <Badge variant="outline">Difficulty {draft.difficulty}/5</Badge> : null}
                      <Badge variant="outline">{Number.isFinite(draft.totalMarks) ? `${draft.marksLost}/${draft.totalMarks} marks lost` : "Unscored"}</Badge>
                      {draft.areaOfStudy ? <Badge variant="outline">{draft.areaOfStudy}</Badge> : null}
                    </div>
                    <p className="line-clamp-3 text-sm text-muted-foreground">{draft.explanation || "No mistake explanation generated"}</p>
                    <Button type="button" size="sm" variant="outline" className="w-full" onClick={(event) => { event.stopPropagation(); openBatchDraft(index) }}>
                      <Pencil />Edit this mistake
                    </Button>
                  </CardContent>
                </Card>
              ))}
            </div>
            <FieldError>{error}</FieldError>
          </div>
        ) : (
          <form id="mistake-form" className="overflow-y-auto px-4 pb-6 sm:px-6" onSubmit={submit} onKeyDown={(event) => { if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) { event.preventDefault(); event.currentTarget.requestSubmit() } }}>
            <FieldGroup>
              {isEditingBatchDraft ? (
                <div className="flex items-center justify-between gap-3 rounded-lg border bg-muted/30 p-2">
                  <Button type="button" size="sm" variant="ghost" onClick={returnToBatchGrid}><ArrowLeft />All questions</Button>
                  <span className="text-sm font-medium tabular-nums">{activeBatchIndex! + 1} of {batchDrafts.length}</span>
                </div>
              ) : AI_ENABLED ? (
                <Field>
                  <Collapsible className="rounded-xl border bg-muted/20 p-4">
                    <CollapsibleTrigger className="group/trigger flex w-full items-center justify-between text-sm font-semibold"><span>Draft with ChatGPT <span className="font-normal text-muted-foreground">· optional</span></span><ChevronDown className="size-4 transition-transform group-data-[panel-open]/trigger:rotate-180" /></CollapsibleTrigger>
                    <CollapsibleContent keepMounted><div className="mt-4 grid gap-4">
                  <p className="text-sm text-muted-foreground">Connect ChatGPT to send the selected images for a draft. You can keep filling in the fields below without a connection.</p>
                  <FieldLabel htmlFor="mistake-image">Prompt, response, and feedback images</FieldLabel>
                  {!initialMistake ? (
                    <div className="grid grid-cols-2 gap-2 rounded-lg bg-muted p-1">
                      <Button type="button" size="sm" variant={importMode === "single" ? "secondary" : "ghost"} disabled={analysing || batchDrafts.length > 0} onClick={() => { setImportMode("single"); setBatchDrafts([]); setActiveBatchIndex(null); setProgress(null); setError(null) }}>
                        <ScanText />One mistake
                      </Button>
                      <Button type="button" size="sm" variant={importMode === "batch" ? "secondary" : "ghost"} disabled={analysing || batchDrafts.length > 0 || questionImages.length > 0} onClick={() => { setImportMode("batch"); setBatchDrafts([]); setActiveBatchIndex(null); setProgress(null); setError(null) }}>
                        <Images />Separate questions
                      </Button>
                    </div>
                  ) : null}
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <Input
                      id="mistake-image"
                      type="file"
                      accept="image/*"
                      multiple
                      disabled={analysing || batchDrafts.length > 0}
                      onChange={async (event) => {
                        const picked = Array.from(event.target.files ?? [])
                        event.target.value = ""
                        const added = await Promise.all(picked.map((file) => shrinkPhoto(file)))
                        setImages((current) => [...current, ...added])
                        setBatchDrafts([])
                        setActiveBatchIndex(null)
                        setProgress(null)
                        setError(null)
                      }}
                    />
                    <Button type="button" variant="secondary" disabled={!images.length || analysing || batchDrafts.length > 0 || !auth.isAuthenticated} onClick={() => void analyse()}>
                      <ScanText />{analysing ? "Analysing…" : importMode === "batch" ? `Import ${images.length > 1 ? `${images.length} ` : ""}questions` : "Draft with ChatGPT"}
                    </Button>
                  </div>
                  <FieldDescription>{importMode === "batch" ? "Optionally choose a shared exam, then add 2–10 images. Each image becomes a separate mistake in the same order; each can be up to 3 MB and the batch up to 15 MB." : "Optionally choose an exam, then upload one or more related images totalling up to 3 MB. Matching VCAA attempts also include the official exam PDF for context."}</FieldDescription>
                  {images.map((file, index) => <div key={index} className="flex items-center justify-between gap-2 text-sm"><span className="truncate">{index + 1}. {file.name}</span><Button type="button" size="icon-xs" variant="ghost" disabled={saving || analysing || batchDrafts.length > 0} aria-label={"Remove AI image " + (index + 1)} onClick={() => setImages((files) => files.filter((_, i) => i !== index))}><X /></Button></div>)}
                  {images.length ? (
                    <Label className="items-start rounded-lg border p-3 text-sm leading-normal">
                      <Checkbox className="mt-0.5" checked={saveImages} disabled={!storageUserId} onCheckedChange={(checked) => { setSaveImages(checked); setError(null) }} />
                      <span><span className="font-medium">Save {importMode === "batch" ? "each image with its mistake" : "these images with the mistake"}</span><br /><span className="text-xs text-muted-foreground">{storageUserId ? "Keeps graphs, annotations, and other context available during review." : "Sign in to Focal sync in Settings to store private image attachments."}</span></span>
                    </Label>
                  ) : null}
                  {progress ? <p role="status" aria-live="polite" className="text-sm text-muted-foreground tabular-nums">{formatChatGPTProgress(progress)}</p> : null}
                  <div className="rounded-lg border bg-muted/30 p-3">
                    <ChatGPTConnection />
                  </div>
                    </div>
                  </CollapsibleContent></Collapsible>
                </Field>
              ) : null}

              <div className="border-t pt-5"><h3 className="focal-section-title">01 · The question</h3><p className="mt-1 text-sm text-muted-foreground">Keep the original task and exam context together.</p></div>
              <div className="grid gap-5 sm:grid-cols-2">
                <Field>
                  <FieldLabel htmlFor="mistake-exam">Exam (optional)</FieldLabel>
                  <Combobox items={attemptOptions} value={selectedAttemptOption} onValueChange={(value) => {
                    const nextId = value?.value ?? ""
                    if (!sameStudySubject(attempts.find((attempt) => attempt.id === attemptId)?.subject, attempts.find((attempt) => attempt.id === nextId)?.subject ?? "")) setItemIds([])
                    setAttemptId(nextId)
                  }} autoHighlight>
                    <ComboboxInput id="mistake-exam" className="w-full" placeholder="Search practice exams" />
                    <ComboboxContent>
                      <ComboboxEmpty>No matching practice exams.</ComboboxEmpty>
                      <ComboboxList>{(item) => <ComboboxItem key={item.value} value={item}>{item.label}</ComboboxItem>}</ComboboxList>
                    </ComboboxContent>
                  </Combobox>
                </Field>
                <Field>
                  <FieldLabel htmlFor="question">Question number or name</FieldLabel>
                  <Input id="question" aria-required="true" value={question} onChange={(event) => setQuestion(event.target.value)} placeholder="Section B, Question 4 or Essay 1" />
                </Field>
              </div>

              {!selectedAttempt ? <Field>
                <FieldLabel htmlFor="mistake-subject">Subject (optional)</FieldLabel>
                <SubjectCombobox id="mistake-subject" subjects={[...new Set([...(initialSubject ? [initialSubject] : []), ...studies.map((study) => study.studyName), ...attempts.map((attempt) => attempt.subject)])]} preferredSubjects={initialSubject ? [initialSubject] : []} value={subject} onValueChange={(next) => { if (!sameStudySubject(subject, next)) setItemIds([]); setSubject(next) }} allowCustom />
              </Field> : null}

              <MarkdownField id="question-text" label="Prompt or task" required={!questionImages.length && !savedAttachments.length && !(saveImages && images.length)} rows={3} value={questionText} onChange={setQuestionText} placeholder="Enter the full question, essay prompt, stimulus task, or practical requirement." hint="Markdown and LaTeX ($x^2$) are supported." />

              {!isEditingBatchDraft && <details open={!!(savedAttachments.length || questionImages.length)} className="grid gap-3">
                <summary className="cursor-pointer text-sm font-medium">Attach question images {storageUserId ? "(optional)" : "· Sign in to save images"}</summary>
                <Field className="mt-3">
                <FieldLabel htmlFor="question-images">Question images <span className="text-muted-foreground">(optional)</span></FieldLabel>
                <FieldDescription>Add diagrams, screenshots, or multiple pages as part of this question. Up to 5 images, 5 MB each, 20 MB total including saved and retained AI images. Text above is optional when the question is in images.</FieldDescription>
                <Input id="question-images" type="file" accept="image/jpeg,image/png,image/webp,image/gif" multiple disabled={!storageUserId || saving || analysing || importMode === "batch"} onChange={async (event) => {
                  const picked = Array.from(event.target.files ?? [])
                  event.target.value = ""
                  const added = await Promise.all(picked.map((file) => shrinkPhoto(file)))
                  const next = [...questionImages, ...added]
                  const validation = validateSavedMistakeImages([...next, ...(saveImages ? images : [])], savedAttachments.length, savedAttachments.reduce((total, attachment) => total + attachment.size, 0))
                  if (validation) { setError(validation); return }
                  setQuestionImages(next); setError(null)
                }} />
                {!storageUserId ? <FieldDescription>Sign in to Focal sync in Settings to save question images.</FieldDescription> : null}
                {importMode === "batch" ? <FieldDescription>Switch to One mistake to attach multiple images to the same question.</FieldDescription> : null}
                {questionImages.map((file, index) => <div key={index} className="grid gap-2 rounded-xl border p-3">
                  <div className="flex items-center justify-between gap-2"><span className="truncate text-sm">{index + 1}. {file.name}</span><Button type="button" size="icon-xs" variant="ghost" disabled={saving || analysing} aria-label={"Remove question image " + (index + 1) + ": " + file.name} onClick={() => setQuestionImages((files) => files.filter((_, i) => i !== index))}><X /></Button></div>
                  <img ref={(node) => {
                    if (!node) return
                    const url = URL.createObjectURL(file)
                    node.src = url
                    return () => URL.revokeObjectURL(url)
                  }} alt={"Question image " + (index + 1) + ": " + file.name} className="max-h-96 w-full rounded-lg object-contain" />
                </div>)}
                  {initialMistake?.attachments?.length ? (
                    <div className="grid gap-2">
                      <p className="text-sm font-medium">Saved question images</p>
                      <MistakeAttachments attachments={savedAttachments} />
                      {savedAttachments.map((attachment) => (
                        <div key={attachment.id} className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                          <span className="truncate">{attachment.name}</span>
                          <Button type="button" size="icon-xs" variant="ghost" aria-label={`Remove ${attachment.name}`} disabled={!storageUserId || saving || analysing} onClick={() => setSavedAttachments((items) => items.filter(({ id }) => id !== attachment.id))}><X /></Button>
                        </div>
                      ))}
                    </div>
                  ) : null}

                </Field>
              </details>}

              <details open={isEditingBatchDraft || Number.isFinite(totalMarks) || Number.isFinite(marksLost)}>
                <summary className="cursor-pointer font-medium">Marks (optional)</summary>
                <div className="mt-3 grid gap-5 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
                  <Field data-invalid={Boolean(marksError) || undefined}>
                    <FieldLabel htmlFor="mistake-total-marks">Total marks</FieldLabel>
                    <Input id="mistake-total-marks" type="number" inputMode="decimal" min="0.5" step="any" value={Number.isFinite(totalMarks) ? totalMarks : ""} aria-invalid={Boolean(marksError)} aria-describedby={marksError ? "mistake-marks-error" : undefined} onChange={(event) => setTotalMarks(event.target.valueAsNumber)} required={Number.isFinite(marksLost)} />
                  </Field>
                  <Field data-invalid={Boolean(marksError) || undefined}>
                    <FieldLabel htmlFor="mistake-marks-lost">Marks lost</FieldLabel>
                    <Input id="mistake-marks-lost" type="number" inputMode="decimal" min="0" step="any" value={Number.isFinite(marksLost) ? marksLost : ""} aria-invalid={Boolean(marksError)} aria-describedby={marksError ? "mistake-marks-error" : undefined} onChange={(event) => setMarksLost(event.target.valueAsNumber)} required={Number.isFinite(totalMarks)} />
                  </Field>
                  <Button type="button" variant="outline" disabled={!(totalMarks > 0)} onClick={() => setMarksLost(totalMarks)}>All marks</Button>
                  {marksError ? <FieldError id="mistake-marks-error" className="sm:col-span-3">{marksError}</FieldError> : null}
                </div>
              </details>

              <div className="border-t pt-5"><h3 className="focal-section-title">02 · The takeaway</h3><p className="mt-1 text-sm text-muted-foreground">Write the lesson you want to remember next time.</p></div>
              <MarkdownField id="explanation" label="What went wrong?" required rows={3} value={explanation} onChange={setExplanation} placeholder="Describe the gap: what was misunderstood, omitted, unsupported, unclear, or done inaccurately?" hint="Describe the error precisely enough to recognise it next time." />

              <MarkdownField id="correction" label="Improved response or method" required rows={3} value={correction} onChange={setCorrection} placeholder="Write the correct idea, evidence, structure, process, or answer you should use next time." />

              <details open={Boolean(initialMistake || isEditingBatchDraft)} className="border-t pt-4">
                <summary className="cursor-pointer font-medium">Category, topic, skills and difficulty · {category}</summary>
                <div className="mt-4 grid gap-5">
                  <Field>
                    <FieldLabel htmlFor="mistake-category">Category</FieldLabel>
                    <Select value={category} onValueChange={(value) => setCategory(value as MistakeCategory)}>
                      <SelectTrigger id="mistake-category" className="w-full"><SelectValue>{category}</SelectValue></SelectTrigger>
                      <SelectContent>
                        <SelectGroup>
                          <SelectLabel>All subjects</SelectLabel>
                          {GENERAL_MISTAKE_CATEGORIES.map((item) => <SelectItem key={item} value={item}>{item}</SelectItem>)}
                        </SelectGroup>
                        <SelectGroup>
                          <SelectLabel>Mathematics-specific</SelectLabel>
                          {MATHEMATICS_MISTAKE_CATEGORIES.map((item) => <SelectItem key={item} value={item}>{item}</SelectItem>)}
                        </SelectGroup>
                      </SelectContent>
                    </Select>
                  </Field>

                  <div className="grid gap-5 sm:grid-cols-2">
                    <Field>
                      <FieldLabel htmlFor="mistake-area">Topic, skill, or Area of Study <span className="text-muted-foreground">(optional)</span></FieldLabel>
                      <Input id="mistake-area" value={areaOfStudy} onChange={(event) => setAreaOfStudy(event.target.value)} placeholder="e.g. Cellular respiration, argument analysis, or a key process" />
                    </Field>
                    <Field>
                      <FieldLabel htmlFor="mistake-items">Linked skills <span className="text-muted-foreground">(optional)</span></FieldLabel>
                      <StoplightItemPicker id="mistake-items" items={items} subject={attempts.find((attempt) => attempt.id === selectedAttempt)?.subject ?? subject} value={itemIds} onChange={setItemIds} />
                      <FieldDescription>Pick related skills to see this mistake when you revise them.</FieldDescription>
                    </Field>
                  </div>

                  <Field>
                    <FieldLabel htmlFor="mistake-difficulty">Difficulty (optional)</FieldLabel>
                    <Select value={difficulty === undefined ? "unrated" : String(difficulty)} onValueChange={(value) => setDifficulty(MISTAKE_DIFFICULTIES.find((rating) => String(rating) === value))}>
                      <SelectTrigger id="mistake-difficulty" className="w-full"><SelectValue>{difficulty === undefined ? "Unrated" : `${difficulty}/5`}</SelectValue></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="unrated">Unrated</SelectItem>
                        {MISTAKE_DIFFICULTIES.map((rating) => <SelectItem key={rating} value={String(rating)}>{rating}/5{rating === 1 ? " · Easy" : rating === 5 ? " · Very hard" : ""}</SelectItem>)}
                      </SelectContent>
                    </Select>
                    <FieldDescription>How difficult this question feels: 1 is easy, 5 is very hard. Separate from your recall rating during reviews.</FieldDescription>
                  </Field>
                </div>
              </details>
            </FieldGroup>
          </form>
        )}

        <SheetFooter>
          {error ? <FieldError className="sm:mr-auto sm:self-center">{error}</FieldError> : null}
          <Button type="button" variant="outline" disabled={saving || analysing} onClick={() => handleOpenChange(false)}>Cancel</Button>
          {isBatchReview && !isEditingBatchDraft ? (
            <Button type="button" onClick={() => void saveBatch()} disabled={analysing || saving}>{saving ? "Saving…" : `Save all ${count(batchDrafts.length, "mistake")}`}</Button>
          ) : (
            <Button type="submit" form="mistake-form" disabled={analysing || saving}>{saving ? "Saving…" : isEditingBatchDraft ? "Done editing" : initialMistake ? "Save changes" : "Save mistake"}</Button>
          )}
        </SheetFooter>
      </SheetContent>
      <DiscardChangesDialog
        open={confirmingClose}
        onKeep={() => setConfirmingClose(false)}
        onDiscard={() => { setConfirmingClose(false); onOpenChange(false) }}
      />
    </Sheet>
  )
}
