import { useDeferredValue, useMemo, useState } from "react"
import { Archive, CalendarPlus, ClipboardCopy, ChevronDown, FileJson, GraduationCap, Pencil, Plus, Link2, TrafficCone } from "lucide-react"
import { toast } from "sonner"

import { Badge } from "./ui/badge"
import { Button } from "./ui/button"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "./ui/collapsible"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "./ui/dialog"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "./ui/empty"
import { Tabs, TabsList, TabsTrigger } from "./ui/tabs"
import { MarkdownPreview } from "./markdown-preview"
import { ChatGPTRequestDialog } from "./chatgpt-connection"
import { PageHeader } from "./page-header"
import { StoplightAddDialog, type SkillDraft } from "./stoplight-add"
import { StoplightImportDialog } from "./stoplight-import"
import { StoplightReviseDialog } from "./stoplight-revise"
import { useIsMobile } from "../hooks/use-mobile"
import { ArchivedItems, Panel, Ring, StatGrid, StatTile, WorkspacePage } from "./workspace-layout"
import { AI_ENABLED, downloadExamFile } from "../lib/host"
import { canonicalNow } from "../lib/study-session-sync"
import type { AppData } from "../lib/exam-data"
import type { CurriculumArea, LearningWorkspaceUpdate, StoplightRating } from "../lib/learning-workspace"
import { formatChatGPTProgress, type ChatGPTProgress } from "../lib/mistake-ai-core"
import {
  RATINGS, groupBy, activeItems, buildChecklistShare, buildItemEvidence, collectLinkRecords, isRecheckDue, itemGroup,
  mergeStoplightItems, setRating, setRatings, type ItemEvidence, type ItemLink,
} from "../lib/stoplight"
import { sameStudySubject, subjectKey } from "../lib/studySubjects"
import { cn, count } from "../lib/utils"
import { Input } from "./ui/input"

const FILTERS = { all: "All items", red: "Red", amber: "Amber", green: "Green", recheck: "Re-check due", unrated: "Unrated" } as const
type Filter = keyof typeof FILTERS

// Selected state always carries the label too, so colour is never the only signal.
const SELECTED: Record<StoplightRating, string> = {
  red: "border-stoplight-red bg-stoplight-red text-white hover:border-stoplight-red hover:bg-stoplight-red hover:text-white dark:text-background dark:hover:text-background",
  amber: "border-stoplight-amber bg-stoplight-amber text-warning-foreground hover:border-stoplight-amber hover:bg-stoplight-amber/90 hover:text-warning-foreground",
  green: "border-stoplight-green bg-stoplight-green text-white hover:border-stoplight-green hover:bg-stoplight-green hover:text-white dark:text-background dark:hover:text-background",
}
const SEGMENT: Record<StoplightRating, string> = { red: "bg-stoplight-red", amber: "bg-stoplight-amber", green: "bg-stoplight-green" }

function CountBar({ items }: { items: CurriculumArea[] }) {
  const counts = RATINGS.map(({ id }) => items.filter((item) => item.rating === id).length)
  return (
    <div className="flex h-2 w-14 shrink-0 overflow-hidden rounded-full bg-muted sm:w-24" role="img" aria-label={`${counts[0]} red, ${counts[1]} amber, ${counts[2]} green of ${items.length}`}>
      {RATINGS.map(({ id }, index) => counts[index] ? <div key={id} className={SEGMENT[id]} style={{ width: `${counts[index] / items.length * 100}%` }} /> : null)}
    </div>
  )
}

function evidenceText(evidence: ItemEvidence) {
  return [
    evidence.mistakes ? `${evidence.passed}/${evidence.mistakes} linked mistake${evidence.mistakes === 1 ? "" : "s"} passed${evidence.due ? ` · ${evidence.due} due` : ""}` : "",
    evidence.available ? `${evidence.awarded}/${evidence.available} marks` : "",
  ].filter(Boolean).join(" · ")
}

const skillLabel = (value: string) => value.trim().replace(/\s+/g, " ").toLowerCase()
const matchesSkill = (a: Pick<CurriculumArea, "subject" | "group" | "name">, b: Pick<CurriculumArea, "subject" | "group" | "name">) =>
  sameStudySubject(a.subject, b.subject) && skillLabel(itemGroup(a as CurriculumArea)) === skillLabel(itemGroup(b as CurriculumArea)) && skillLabel(a.name) === skillLabel(b.name)

export function StoplightPage({ data, subjects, scopedSubject, now, filterQuery, onFilterChange, onChange, onApplyLinks, onRelatedMistakes, onPlan }: {
  onPlan: (subject: string) => void
  onRelatedMistakes?: (subject: string, skill: string) => void
  data: AppData
  subjects: string[]
  scopedSubject?: string
  now: Date
  filterQuery: string | null
  onFilterChange: (filter: Filter) => void
  onChange: (learning: LearningWorkspaceUpdate) => void
  onApplyLinks: (links: ItemLink[]) => void
}) {
  const items = useMemo(() => activeItems(data.learning), [data.learning])
  const itemSubjects = useMemo(() => [...new Map(items.map((item) => [subjectKey(item.subject), item.subject])).values()].toSorted((a, b) => a.localeCompare(b)), [items])
  const [chosen, setChosen] = useState("")
  const subject = itemSubjects.find((name) => sameStudySubject(name, chosen)) ?? itemSubjects[0] ?? ""
  const filter: Filter = filterQuery && Object.hasOwn(FILTERS, filterQuery) ? filterQuery as Filter : "all"
  const [query, setQuery] = useState("")
  const needle = useDeferredValue(query.trim().toLowerCase())
  const mobile = useIsMobile()
  const [importOpen, setImportOpen] = useState(false)
  const [addOpen, setAddOpen] = useState(false)
  const [editing, setEditing] = useState<CurriculumArea | null>(null)
  const [viewing, setViewing] = useState<CurriculumArea | null>(null)
  const archivedItems = useMemo(() => data.learning.curriculumAreas.filter((item) => item.archivedAt), [data.learning.curriculumAreas])
  const groupsForSubject = (target: string) => [...new Set(items.filter((item) => sameStudySubject(item.subject, target)).map(itemGroup))].toSorted((a, b) => a.localeCompare(b))
  const [revising, setRevising] = useState(false)
  const [confirmLinks, setConfirmLinks] = useState(false)
  const [linking, setLinking] = useState(false)
  const [progress, setProgress] = useState<ChatGPTProgress | null>(null)
  const evidence = useMemo(() => buildItemEvidence(data, now), [data, now])
  const unlinked = useMemo(() => collectLinkRecords(data), [data])
  const subjectItems = useMemo(() => items.filter((item) => sameStudySubject(item.subject, subject)), [items, subject])
  const groups = useMemo(() => groupBy(subjectItems.filter((item) =>
    (filter === "all" || filter === "unrated" && !item.rating || filter === "recheck" && isRecheckDue(item, now) || item.rating === filter) &&
    (!needle || `${item.name} ${item.group ?? ""} ${item.check ?? ""}`.toLowerCase().includes(needle))), itemGroup), [subjectItems, filter, now, needle])
  const green = subjectItems.filter((item) => item.rating === "green").length
  const reds = subjectItems.filter((item) => item.rating === "red").length
  const rechecks = subjectItems.filter((item) => isRecheckDue(item, now)).length
  const ambers = subjectItems.filter((item) => item.rating === "amber").length
  const unrated = subjectItems.filter((item) => !item.rating).length
  const subjectUnlinked = unlinked.filter((record) => sameStudySubject(record.subject, subject))

  function importItems(importSubject: string, imported: Parameters<typeof mergeStoplightItems>[2]) {
    onChange((current) => mergeStoplightItems(current, importSubject, imported).learning)
    setChosen(importSubject)
    setQuery("")
    if (filter !== "all") onFilterChange("all")
    toast.success(`Checklist updated for ${importSubject}`)
  }

  function addSkill(draft: SkillDraft) {
    const timestamp = canonicalNow().toISOString()
    const skill: CurriculumArea = { ...draft, id: crypto.randomUUID(), createdAt: timestamp, updatedAt: timestamp }
    const matches = (item: CurriculumArea) => matchesSkill(item, skill)
    if (items.some(matches)) return "A skill with this name already exists in this subject and group."
    onChange((current) => activeItems(current).some(matches) ? current : {
      ...current, curriculumAreas: [...current.curriculumAreas, skill], updatedAt: timestamp,
    })
    setChosen(skill.subject)
    setQuery("")
    if (filter !== "all" && filter !== "unrated") onFilterChange("all")
    toast.success("Skill added")
  }

  const editingHasLinks = Boolean(editing && (
    data.mistakes.some((mistake) => mistake.itemIds?.includes(editing.id)) ||
    data.attempts.some((attempt) => attempt.questionResults?.some((result) => result.itemIds?.includes(editing.id)))
  ))

  function editSkill(draft: SkillDraft) {
    if (!editing) return
    const editingId = editing.id
    const nextDraft = editingHasLinks ? { ...draft, subject: editing.subject } : draft
    const collides = (item: CurriculumArea) => item.id !== editingId && matchesSkill(item, nextDraft)
    if (items.some(collides)) return "A skill with this name already exists in this subject and group."
    const timestamp = canonicalNow().toISOString()
    onChange((current) => activeItems(current).some(collides) ? current : {
      ...current,
      curriculumAreas: current.curriculumAreas.map((item) => {
        if (item.id !== editingId) return item
        const ratingChanged = nextDraft.rating !== item.rating
        return {
          ...item,
          subject: nextDraft.subject,
          name: nextDraft.name,
          group: nextDraft.group,
          check: nextDraft.check,
          type: nextDraft.type,
          rating: nextDraft.rating,
          ratedAt: ratingChanged ? timestamp : item.ratedAt,
          updatedAt: timestamp,
        }
      }),
      updatedAt: timestamp,
    })
    setChosen(nextDraft.subject)
    toast.success("Skill updated")
  }

  function archiveSkill(item: CurriculumArea) {
    const timestamp = canonicalNow().toISOString()
    onChange((current) => ({
      ...current,
      curriculumAreas: current.curriculumAreas.map((area) => area.id === item.id ? { ...area, archivedAt: timestamp, updatedAt: timestamp } : area),
      updatedAt: timestamp,
    }))
    if (viewing?.id === item.id) setViewing(null)
    toast.success("Skill archived", { duration: 8000, action: { label: "Undo", onClick: () => restoreSkill(item.id, item.subject, true) } })
  }

  function restoreSkill(id: string, targetSubject?: string, fromUndo = false) {
    if (!fromUndo) {
      const target = data.learning.curriculumAreas.find((item) => item.id === id)
      if (target && items.some((item) => item.id !== id && matchesSkill(item, target))) {
        toast.error("An active skill with this name already exists in this group.")
        return
      }
    }
    const timestamp = canonicalNow().toISOString()
    onChange((current) => {
      const candidate = current.curriculumAreas.find((item) => item.id === id)
      if (!candidate || activeItems(current).some((item) => item.id !== id && matchesSkill(item, candidate))) return current
      return {
        ...current,
        curriculumAreas: current.curriculumAreas.map((item) => item.id === id ? { ...item, archivedAt: undefined, updatedAt: timestamp } : item),
        updatedAt: timestamp,
      }
    })
    if (targetSubject) setChosen(targetSubject)
    toast.success("Skill restored")
  }

  async function shareChecklist() {
    const text = buildChecklistShare(subjectItems)
    try {
      await navigator.clipboard.writeText(text)
      toast.success(`Copied ${count(subjectItems.length, "item")}`, { description: "Classmates can paste it into Import checklist. Ratings stay private." })
    } catch {
      const name = `${subject.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "") || "skills"}-checklist.json`
      if (await downloadExamFile(new Blob([text], { type: "application/json" }), name)) toast.success("Checklist downloaded", { description: "Clipboard access was blocked, so the checklist was saved as a file instead." })
    }
  }

  function applyRatings(ratings: Map<string, StoplightRating>) {
    onChange((current) => setRatings(current, ratings))
    toast.success(`Updated ${ratings.size} rating${ratings.size === 1 ? "" : "s"}`)
  }

  async function linkMistakes() {
    setLinking(true)
    setProgress(null)
    try {
      const { classifyToStoplight } = await import("../lib/mistake-ai")
      const links = await classifyToStoplight(subjectUnlinked, subjectItems, setProgress)
      if (!links.length) return toast("ChatGPT found no confident matches. Link items by hand when logging a mistake.")
      onApplyLinks(links)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not link mistakes.")
    } finally {
      setLinking(false)
    }
  }

  const viewingMistakes = viewing ? data.mistakes.filter((mistake) => mistake.itemIds?.includes(viewing.id)) : []
  const viewingResults = viewing ? data.attempts.flatMap((attempt) => (attempt.questionResults ?? []).filter((result) => result.itemIds?.includes(viewing.id)).map((result) => ({ attempt, result }))) : []

  return (
    <WorkspacePage>
      <PageHeader title="Skills" description="Rate each topic and plan revision">
        {subject && <Button variant="secondary" onClick={() => setAddOpen(true)}><Plus />Add skill</Button>}
        {subject && <Button variant="outline" onClick={() => setImportOpen(true)}><span className="inline-flex items-center gap-2"><FileJson />Import</span></Button>}
        {AI_ENABLED && subjectItems.length > 0 && subjectUnlinked.length > 0 ? <Button variant="outline" disabled={linking} onClick={() => setConfirmLinks(true)}><span className="inline-flex items-center gap-2"><Link2 />{linking ? "Linking…" : "Link mistakes"}{!linking && ` (${subjectUnlinked.length})`}</span></Button> : null}
        {subject ? <Button variant="outline" onClick={() => setRevising(true)}><span className="inline-flex items-center gap-2"><GraduationCap />Revise</span></Button> : null}
        {subject ? <Button onClick={() => onPlan(subject)}><CalendarPlus />Plan week</Button> : null}
      </PageHeader>
      {confirmLinks && <ChatGPTRequestDialog action="Link mistakes"
        description={`Send your ${subject} skills and ${count(subjectUnlinked.length, "unlinked record")} to ChatGPT, including question text, explanations and examiner notes. Focal will apply confident matches. You can also link a skill by hand in the mistake editor.`}
        onClose={() => setConfirmLinks(false)} onConfirm={() => void linkMistakes()} />}
      {linking && progress ? <p role="status" aria-live="polite" className="text-sm text-muted-foreground tabular-nums">{formatChatGPTProgress(progress)}</p> : null}

      {subject ? (
        <>
          {itemSubjects.length > 1 && <Tabs value={subject} onValueChange={(value) => setChosen(String(value))}>
            <TabsList>{itemSubjects.map((name) => <TabsTrigger key={name} value={name}>{name}</TabsTrigger>)}</TabsList>
          </Tabs>}
          <details open={!mobile && subjectItems.length > 3}>
            <summary className="cursor-pointer text-sm font-medium">{subject} · {count(unrated, "unrated skill")} · {reds} red</summary>
          <div className="mt-3 grid grid-cols-1 gap-3 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
            {/* Subject at a glance: one ring and bar for the whole checklist, so the filters below read as slices of it. */}
            <Panel title={subject} description={count(subjectItems.length, "item")} action={<Button size="sm" variant="ghost" aria-label={`Share ${subject} checklist`} onClick={() => void shareChecklist()}><ClipboardCopy />Share</Button>}>
              <div className="flex flex-wrap items-center gap-4">
                <Ring value={subjectItems.length ? green / subjectItems.length : 0} tone="var(--stoplight-green)"><span className="block text-lg font-semibold tabular-nums">{subjectItems.length ? Math.round(green / subjectItems.length * 100) : 0}%</span><span className="block text-[11px] text-muted-foreground">green</span></Ring>
                <div className="grid min-w-0 flex-1 basis-36 gap-2">
                  <div className="flex h-2.5 gap-0.5 overflow-hidden rounded-full bg-muted" role="img" aria-label={`${subject}: ${reds} red, ${ambers} amber, ${green} green, ${unrated} unrated`}>
                    {RATINGS.map(({ id }) => { const n = subjectItems.filter((item) => item.rating === id).length; return n ? <div key={id} className={cn("focal-grow", SEGMENT[id])} style={{ width: `${n / subjectItems.length * 100}%` }} /> : null })}
                  </div>
                  <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-xs sm:grid-cols-4">
                    {([["Green", green, SEGMENT.green], ["Amber", ambers, SEGMENT.amber], ["Red", reds, SEGMENT.red], ["Unrated", unrated, "bg-muted-foreground/40"]] as const).map(([label, total, tone]) => (
                      <div key={label} className="min-w-0"><dt className="flex items-center gap-1.5 truncate text-muted-foreground"><span aria-hidden className={cn("size-2 shrink-0 rounded-full", tone)} />{label}</dt><dd className="text-base font-semibold tabular-nums">{total}</dd></div>
                    ))}
                  </dl>
                </div>
              </div>
              <p className="mt-3 max-w-prose text-xs text-muted-foreground text-pretty max-sm:hidden">Good or Easy on every linked mistake turns an item green. Hard, Again or a new mistake brings green back to amber.</p>
            </Panel>
            <StatGrid className="grid-cols-3 max-sm:[&_.focal-tile]:p-2.5 max-sm:[&_.focal-tile>div:first-child]:flex-col max-sm:[&_.focal-tile>div:first-child]:items-start max-sm:[&_.focal-tile>div:last-child]:hidden md:grid-cols-3">
              <StatTile tone={reds ? "danger" : "default"} label="Red" value={reds} hint={reds ? "Start here" : "All clear"} onClick={reds || filter === "red" ? () => onFilterChange(filter === "red" ? "all" : "red") : undefined} className={cn(filter === "red" && "outline-2 -outline-offset-1 outline-destructive/50 focus-visible:outline-ring focus-visible:outline-offset-[3px]")} />
              <StatTile tone={rechecks ? "warning" : "default"} label="Recheck" value={rechecks} hint="After 14–21 days" onClick={rechecks || filter === "recheck" ? () => onFilterChange(filter === "recheck" ? "all" : "recheck") : undefined} className={cn(filter === "recheck" && "outline-2 -outline-offset-1 outline-warning/50 focus-visible:outline-ring focus-visible:outline-offset-[3px]")} />
              <StatTile label="Unlinked" value={subjectUnlinked.length} hint="Mistakes & questions"  />
            </StatGrid>
          </div>
          </details>
          {(subjectItems.length > 3 || filter !== "all" || query) && <div className="grid grid-cols-1 gap-3">
            <div className="flex flex-wrap items-center gap-2 rounded-lg bg-muted/60 p-3">
              <Input type="search" className="min-w-0 sm:max-w-sm sm:flex-auto sm:basis-48" aria-label="Search checklist" placeholder="Search knowledge, skills or checks" value={query} onChange={(event) => setQuery(event.target.value)} />
              <div role="group" aria-label="Filter items" className="-mx-1 flex max-w-full gap-1 overflow-x-auto px-1 py-0.5">
                {(Object.keys(FILTERS) as Filter[]).map((id) => {
                  const total = id === "all" ? subjectItems.length : subjectItems.filter((item) => id === "unrated" ? !item.rating : id === "recheck" ? isRecheckDue(item, now) : item.rating === id).length
                  return <Button key={id} size="sm" variant={filter === id ? "secondary" : "ghost"} aria-pressed={filter === id} disabled={!total && filter !== id} className="shrink-0" onClick={() => onFilterChange(id)}>
                    {id in SEGMENT ? <span aria-hidden className={cn("size-2 rounded-full", SEGMENT[id as StoplightRating])} /> : null}
                    {id === "all" ? "All" : FILTERS[id]}<span className="text-muted-foreground tabular-nums">{total}</span>
                  </Button>
                })}
              </div>
            </div>
          </div>}
          <p className="text-sm text-muted-foreground">Red · Needs work   Amber · With notes   Green · Ready without notes</p>
          {groups.size ? [...groups].map(([group, groupItems]) => (
            <Collapsible key={group} defaultOpen className="rounded-lg border bg-card">
              <CollapsibleTrigger className="group/trigger flex w-full items-center justify-between gap-3 rounded-lg px-4 py-3 text-left transition-colors hover:bg-muted/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset sm:px-5">
                <span className="min-w-0 line-clamp-2 text-sm font-semibold sm:truncate">{group}</span>
                <span className="flex shrink-0 items-center gap-2 text-xs text-muted-foreground tabular-nums sm:gap-3">
                  {groupItems.filter((item) => item.rating === "green").length}/{groupItems.length}<span className="sr-only"> green</span>
                  <CountBar items={groupItems} />
                  <ChevronDown className="size-4 transition-transform group-data-[panel-open]/trigger:rotate-180" />
                </span>
              </CollapsibleTrigger>
              <CollapsibleContent keepMounted><ul className="divide-y border-t">
                {groupItems.map((item) => {
                  const entry = evidence.get(item.id)
                  const text = entry ? evidenceText(entry) : ""
                  return (
                    <li key={item.id} className="grid gap-3 px-4 py-3 transition-colors hover:bg-muted/30 sm:px-5 [contain-intrinsic-size:auto_5rem] [content-visibility:auto] sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="min-w-0 break-words font-medium">{item.name}</span>
                          {item.type ? <Badge variant="outline" className="capitalize">{item.type}</Badge> : null}
                          {isRecheckDue(item, now) ? <Badge variant="secondary">Re-check</Badge> : null}
                        </div>
                        {item.check ? <p className="break-words text-sm text-muted-foreground">{item.check}</p> : null}
                        {(item.rating === "red" && onRelatedMistakes) || text ? (
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                            {item.rating === "red" && onRelatedMistakes ? <Button variant="link" size="xs" className="h-auto p-0" onClick={() => onRelatedMistakes(item.subject, item.id)}>See related mistakes</Button> : null}
                            {text ? <Button variant="link" size="xs" className="h-auto p-0 text-muted-foreground" onClick={() => setViewing(item)}>{text}</Button> : null}
                          </div>
                        ) : null}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <div role="radiogroup" aria-label={`Rate ${item.name}`} className="flex flex-wrap gap-1 max-sm:flex-1 max-sm:[&>*]:flex-auto" onKeyDown={(event) => {
                          const offset = ["ArrowRight", "ArrowDown"].includes(event.key) ? 1 : ["ArrowLeft", "ArrowUp"].includes(event.key) ? -1 : 0
                          if (!offset) return
                          event.preventDefault()
                          const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]')]
                          const next = buttons[(buttons.indexOf(document.activeElement as HTMLButtonElement) + offset + buttons.length) % buttons.length]
                          next.focus()
                          next.click()
                        }}>
                          {RATINGS.map(({ id, label, meaning }) => (
                            <Button key={id} role="radio" tabIndex={item.rating === id || !item.rating && id === "red" ? 0 : -1} aria-checked={item.rating === id} aria-label={`${label} · ${meaning}`} title={meaning} size="sm" variant="outline"
                              className={cn(item.rating === id && SELECTED[id])} onClick={() => onChange((current) => setRating(current, item.id, id))}>{label}</Button>
                          ))}
                        </div>
                        <div className="flex shrink-0 items-center gap-0.5">
                          <Button size="icon-sm" variant="ghost" aria-label={`Edit ${item.name}`} title="Edit skill" onClick={() => setEditing(item)}><Pencil /></Button>
                          <Button size="icon-sm" variant="ghost" aria-label={`Archive ${item.name}`} title="Archive skill" onClick={() => archiveSkill(item)}><Archive /></Button>
                        </div>
                      </div>
                    </li>
                  )
                })}
              </ul></CollapsibleContent>
            </Collapsible>
          )) : <Empty className="min-h-40 border"><EmptyHeader><EmptyTitle>No items match these filters</EmptyTitle><EmptyDescription>{needle ? `Nothing in ${subject} matches “${query.trim()}”` : `No ${FILTERS[filter].toLowerCase()} items in ${subject}`}.</EmptyDescription></EmptyHeader><Button variant="outline" onClick={() => { setQuery(""); onFilterChange("all") }}>Clear filters</Button></Empty>}
        </>
      ) : (
        <Empty className="min-h-64 rounded-xl border bg-primary/5"><EmptyHeader><EmptyMedia variant="icon"><TrafficCone /></EmptyMedia><EmptyTitle>What do you need to revise?</EmptyTitle><EmptyDescription>Add a topic or import a checklist. Mark each skill red, amber or green to decide what to practise next.</EmptyDescription></EmptyHeader><div className="flex flex-wrap justify-center gap-2"><Button onClick={() => setAddOpen(true)}><Plus />Add skill</Button><Button variant="outline" onClick={() => setImportOpen(true)}><FileJson />Import checklist</Button></div></Empty>
      )}

      {archivedItems.length ? (
        <ArchivedItems label="Archived skills" count={archivedItems.length}>
          {archivedItems.map((item) => (
            <div key={item.id} className="flex items-center justify-between gap-3 px-4 py-2">
              <div className="min-w-0">
                <p className="truncate text-sm font-medium">{item.name}</p>
                <p className="truncate text-xs text-muted-foreground">
                  {scopedSubject ? itemGroup(item) : `${item.subject} · ${itemGroup(item)}`}
                  {item.rating ? ` · ${RATINGS.find((entry) => entry.id === item.rating)?.label ?? item.rating}` : ""}
                </p>
              </div>
              <Button size="sm" variant="ghost" aria-label={`Restore ${item.name}`} onClick={() => restoreSkill(item.id, item.subject)}>Restore</Button>
            </div>
          ))}
        </ArchivedItems>
      ) : null}

      {addOpen ? <StoplightAddDialog subjects={[...subjects, ...itemSubjects, ...data.subjects]} preferredSubjects={data.subjects} defaultSubject={scopedSubject || subject || data.subjects[0] || ""} scopedSubject={scopedSubject} groupsForSubject={groupsForSubject} onClose={() => setAddOpen(false)} onSave={addSkill} /> : null}
      {editing ? <StoplightAddDialog key={editing.id} item={editing} subjects={[...subjects, ...itemSubjects, ...data.subjects]} preferredSubjects={data.subjects} defaultSubject={editing.subject} scopedSubject={scopedSubject ?? (editingHasLinks ? editing.subject : undefined)} groupsForSubject={groupsForSubject} onClose={() => setEditing(null)} onSave={editSkill} /> : null}
      <StoplightImportDialog key={String(importOpen)} open={importOpen} subjects={subjects} preferredSubjects={data.subjects} defaultSubject={scopedSubject || subject || data.subjects[0] || ""} scopedSubject={scopedSubject} onOpenChange={setImportOpen} onImport={importItems} />
      <StoplightReviseDialog key={`${revising}${subject}`} open={revising} subject={subject} items={subjectItems} evidence={evidence} onOpenChange={setRevising} onApply={applyRatings} />
      <Dialog open={Boolean(viewing)} onOpenChange={(open) => { if (!open) setViewing(null) }}>
        <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-lg lg:max-w-2xl">
          <DialogHeader><DialogTitle>{viewing?.name}</DialogTitle><DialogDescription>{count(viewingMistakes.length, "linked mistake")} · {count(viewingResults.length, "marked question")}.{viewingMistakes.length ? " Review mistakes in Mistakes." : ""}</DialogDescription></DialogHeader>
          <ul className="grid gap-3">
            {viewingMistakes.map((mistake) => (
              <li key={mistake.id} className="grid gap-2 rounded-lg border p-3">
                <div className="flex items-center justify-between gap-2"><span className="min-w-0 font-medium"><MarkdownPreview inline>{mistake.question}</MarkdownPreview></span>{mistake.itemsBy === "ai" ? <Badge variant="outline" className="shrink-0">Linked by ChatGPT</Badge> : null}</div>
                <MarkdownPreview unframed>{mistake.explanation}</MarkdownPreview>
                <MarkdownPreview unframed>{mistake.correction}</MarkdownPreview>
              </li>
            ))}
            {viewingResults.map(({ attempt, result }) => (
              <li key={`${attempt.id}:${result.id}`} className="grid gap-1 rounded-lg border p-3">
                <div className="flex items-center justify-between gap-2"><span className="min-w-0 font-medium">{result.label}</span><span className="shrink-0 text-sm tabular-nums">{Number.isFinite(result.marksAwarded) ? result.marksAwarded : "–"} / {result.maxMarks} marks</span></div>
                <p className="text-xs text-muted-foreground">{attempt.title} · {attempt.paper} · {attempt.completedAt.slice(0, 10)}</p>
              </li>
            ))}
          </ul>
        </DialogContent>
      </Dialog>
    </WorkspacePage>
  )
}
