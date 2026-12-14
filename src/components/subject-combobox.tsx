import { useMemo } from "react"
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from "./ui/combobox"
import { isPreferredSubject, prioritiseSubjects } from "../lib/subjects"

const ALL_SUBJECTS = "All subjects"

export function SubjectCombobox({
  subjects,
  preferredSubjects,
  value,
  onValueChange,
  id,
  className,
  includeAll = false,
  allowCustom = false,
  required = false,
  placeholder = "Search subjects",
  ...aria
}: {
  subjects: string[]
  preferredSubjects: string[]
  value: string
  onValueChange: (value: string) => void
  id?: string
  className?: string
  includeAll?: boolean
  allowCustom?: boolean
  required?: boolean
  placeholder?: string
  "aria-invalid"?: boolean
  "aria-describedby"?: string
  disabled?: boolean
}) {
  const items = useMemo(() => [
    ...(includeAll ? [ALL_SUBJECTS] : []),
    ...prioritiseSubjects([...subjects, ...(!allowCustom && value && value !== "all" ? [value] : [])], preferredSubjects),
  ], [allowCustom, includeAll, preferredSubjects, subjects, value])
  const displayValue = includeAll && value === "all" ? ALL_SUBJECTS : value

  return (
    <Combobox
      items={items}
      value={items.includes(displayValue) ? displayValue : null}
      inputValue={allowCustom ? displayValue : undefined}
      onInputValueChange={(next, details) => {
        if (details.reason === "escape-key") return details.cancel()
        if (allowCustom) onValueChange(includeAll && next === ALL_SUBJECTS ? "all" : next)
      }}
      onValueChange={(next, details) => {
        if (details.reason === "escape-key") { details.allowPropagation(); return details.cancel() }
        onValueChange(includeAll && next === ALL_SUBJECTS ? "all" : (next ?? ""))
      }}
      autoHighlight
    >
      <ComboboxInput id={id} aria-label={id ? undefined : placeholder} className={className} placeholder={placeholder} showClear={allowCustom} required={required} {...aria} />
      <ComboboxContent>
        <ComboboxEmpty>{allowCustom ? "Use the subject you typed, or choose a suggestion." : "No matching subjects."}</ComboboxEmpty>
        <ComboboxList>
          {(item) => (
            <ComboboxItem
              key={item}
              value={item}
              className={item !== ALL_SUBJECTS && isPreferredSubject(item, preferredSubjects) ? "font-semibold" : undefined}
            >
              {item}
            </ComboboxItem>
          )}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  )
}
