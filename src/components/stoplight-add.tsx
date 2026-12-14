import { useMemo, useState, type FormEvent } from "react"
import type { CurriculumArea, StoplightRating, StoplightType } from "../lib/learning-workspace"
import { RATINGS, SKILL_TYPES } from "../lib/stoplight"
import { DiscardChangesDialog } from "./discard-changes-dialog"
import { SubjectCombobox } from "./subject-combobox"
import { Button } from "./ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./ui/dialog"
import { Field, FieldError, FieldGroup, FieldLabel } from "./ui/field"
import { Input } from "./ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./ui/select"

export type SkillDraft = Pick<CurriculumArea, "subject" | "name" | "group" | "check" | "type" | "rating">

export function StoplightAddDialog({ item, subjects, preferredSubjects, defaultSubject, scopedSubject, groupsForSubject, onClose, onSave }: {
  item?: CurriculumArea
  subjects: string[]
  preferredSubjects: string[]
  defaultSubject: string
  scopedSubject?: string
  groupsForSubject?: (subject: string) => string[]
  onClose: () => void
  onSave: (draft: SkillDraft) => string | undefined
}) {
  const initialSubject = item?.subject ?? defaultSubject
  const initialName = item?.name ?? ""
  const initialGroup = item?.group ?? ""
  const initialCheck = item?.check ?? ""
  const initialType: StoplightType | "none" = item?.type ?? "none"
  const initialRating: StoplightRating | "none" = item?.rating ?? "none"

  const [subject, setSubject] = useState(initialSubject)
  const [name, setName] = useState(initialName)
  const [group, setGroup] = useState(initialGroup)
  const [check, setCheck] = useState(initialCheck)
  const [type, setType] = useState<StoplightType | "none">(initialType)
  const [rating, setRating] = useState<StoplightRating | "none">(initialRating)
  const [error, setError] = useState<{ message: string; field?: "subject" | "name" }>()
  const errorProps = (field: "subject" | "name") => error?.field === field ? { "aria-invalid": true, "aria-describedby": "add-skill-error" } : {}
  const [confirmingClose, setConfirmingClose] = useState(false)

  const subjectGroups = useMemo(() => {
    const target = scopedSubject ?? subject.trim()
    return target && groupsForSubject ? groupsForSubject(target) : []
  }, [groupsForSubject, scopedSubject, subject])

  const dirty = item
    ? subject.trim() !== initialSubject || name.trim() !== initialName || group.trim() !== initialGroup || check.trim() !== initialCheck || type !== initialType || rating !== initialRating
    : Boolean(name.trim() || group.trim() || check.trim() || type !== "none" || subject.trim() !== defaultSubject)

  function close() {
    if (dirty) setConfirmingClose(true)
    else onClose()
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const target = scopedSubject ?? subject.trim()
    if (!target || target.toLowerCase() === "all") return setError({ message: "Choose a subject for this skill.", field: "subject" })
    if (!name.trim()) return setError({ message: "Enter a skill name.", field: "name" })
    const failure = onSave({
      subject: target,
      name: name.trim(),
      group: group.trim() || (item ? undefined : "General"),
      check: check.trim() || undefined,
      type: type === "none" ? undefined : type,
      rating: item ? (rating === "none" ? undefined : rating) : undefined,
    })
    if (failure) return setError({ message: failure })
    onClose()
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open) close() }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{item ? "Edit skill" : "Add a skill"}</DialogTitle>
          <DialogDescription>{item ? "Update this skill's details. Linked mistakes and marked questions stay intact." : "Add a single item to your checklist without importing a study design."}</DialogDescription>
        </DialogHeader>
        <form className="grid gap-4" onSubmit={submit} onChange={() => setError(undefined)}>
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="add-skill-subject">Subject</FieldLabel>
              {scopedSubject ? <Input id="add-skill-subject" value={scopedSubject} readOnly {...errorProps("subject")} /> : <SubjectCombobox id="add-skill-subject" subjects={subjects} preferredSubjects={preferredSubjects} value={subject} onValueChange={(value) => { setSubject(value); setError(undefined) }} allowCustom required {...errorProps("subject")} />}
            </Field>
            <Field><FieldLabel htmlFor="add-skill-name">Skill name</FieldLabel><Input id="add-skill-name" value={name} onChange={(event) => setName(event.target.value)} maxLength={200} required {...errorProps("name")} /></Field>
            <Field>
              <FieldLabel htmlFor="add-skill-group">Group (optional)</FieldLabel>
              <Input id="add-skill-group" list={subjectGroups.length ? "stoplight-skill-groups" : undefined} value={group} onChange={(event) => setGroup(event.target.value)} maxLength={200} placeholder="General" />
              {subjectGroups.length ? <datalist id="stoplight-skill-groups">{subjectGroups.map((groupName) => <option key={groupName} value={groupName} />)}</datalist> : null}
            </Field>
            <div className={item ? "grid grid-cols-1 gap-4 sm:grid-cols-2" : undefined}>
              <Field>
                <FieldLabel htmlFor="add-skill-type">Type (optional)</FieldLabel>
                <Select value={type} onValueChange={(value) => { setType((value ?? "none") as StoplightType | "none"); setError(undefined) }}>
                  <SelectTrigger id="add-skill-type" className="w-full"><SelectValue>{type === "none" ? "None" : SKILL_TYPES.find((entry) => entry.id === type)?.label ?? type}</SelectValue></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">None</SelectItem>
                    {SKILL_TYPES.map((entry) => <SelectItem key={entry.id} value={entry.id}>{entry.label}</SelectItem>)}
                  </SelectContent>
                </Select>
              </Field>
              {item ? (
                <Field>
                  <FieldLabel htmlFor="add-skill-rating">Rating</FieldLabel>
                  <Select value={rating} onValueChange={(value) => { setRating((value ?? "none") as StoplightRating | "none"); setError(undefined) }}>
                    <SelectTrigger id="add-skill-rating" className="w-full"><SelectValue>{rating === "none" ? "Unrated" : RATINGS.find((entry) => entry.id === rating)?.label ?? rating}</SelectValue></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">Unrated</SelectItem>
                      {RATINGS.map((entry) => <SelectItem key={entry.id} value={entry.id}>{entry.label}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </Field>
              ) : null}
            </div>
            <Field><FieldLabel htmlFor="add-skill-check">Self-check (optional)</FieldLabel><Input id="add-skill-check" value={check} onChange={(event) => setCheck(event.target.value)} maxLength={200} placeholder="Explain photosynthesis without notes." /></Field>
            <FieldError id="add-skill-error">{error?.message}</FieldError>
          </FieldGroup>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={close}>Cancel</Button>
            <Button type="submit" disabled={Boolean(item) && !dirty}>{item ? "Save changes" : "Add skill"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
      <DiscardChangesDialog open={confirmingClose} onKeep={() => setConfirmingClose(false)} onDiscard={onClose} />
    </Dialog>
  )
}
