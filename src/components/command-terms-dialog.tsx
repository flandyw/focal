import { useId, useState } from "react"
import { Dialog as DialogPrimitive } from "@base-ui/react/dialog"
import { BookOpen, ExternalLink } from "lucide-react"
import { COMMAND_TERMS } from "../lib/command-terms"
import { Button } from "./ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "./ui/dialog"
import { Input } from "./ui/input"
import { Label } from "./ui/label"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "./ui/tabs"

function CommandTermsGuide() {
  const searchId = useId()
  const [search, setSearch] = useState("")
  const query = search.trim().toLowerCase()
  const terms = COMMAND_TERMS.filter(({ term, meaning }) => `${term} ${meaning}`.toLowerCase().includes(query))

  return (
    <div className="grid gap-3">
      <div className="grid gap-2">
        <Label htmlFor={searchId}>Search command terms</Label>
        <Input id={searchId} type="search" placeholder="e.g. evaluate" value={search} onChange={(event) => setSearch(event.target.value)} />
      </div>
      <p role="status" className="text-muted-foreground">{terms.length ? `${terms.length} ${terms.length === 1 ? "term" : "terms"}` : "No matching terms. Try a different search."}</p>
      {terms.length > 0 && (
        <dl className="divide-y rounded-lg border bg-card px-4 text-card-foreground">
          {terms.map(({ term, meaning }) => (
            <div key={term} className="grid gap-1 py-3 sm:grid-cols-[6rem_1fr] sm:gap-3">
              <dt className="font-medium">{term}</dt>
              <dd className="text-muted-foreground">{meaning}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  )
}

function CommandTermsDrill() {
  const guidanceId = useId()
  const [index, setIndex] = useState(0)
  const [revealed, setRevealed] = useState(false)
  const { prompt, guidance } = COMMAND_TERMS[index]
  const last = index === COMMAND_TERMS.length - 1

  return (
    <div className="grid gap-3">
      <p className="text-muted-foreground">Read the question and think about what your response needs to do. Then check it against the guidance.</p>
      <div className="grid gap-2 rounded-lg border bg-card p-4 text-card-foreground" aria-live="polite" aria-atomic="true">
        <p className="text-muted-foreground tabular-nums">Prompt {index + 1} of {COMMAND_TERMS.length}</p>
        <p className="font-medium">{prompt}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="button" aria-expanded={revealed} aria-controls={guidanceId} onClick={() => setRevealed(!revealed)}>{revealed ? "Hide guidance" : "Show guidance"}</Button>
        <Button type="button" variant="outline" onClick={() => {
          setIndex(last ? 0 : index + 1)
          setRevealed(false)
        }}>{last ? "Start again" : "Next prompt"}</Button>
      </div>
      <div id={guidanceId} aria-live="polite">
        {revealed && (
          <div className="grid gap-1 rounded-lg border bg-muted p-4">
            <p className="font-medium">What to include</p>
            <p>{guidance}</p>
          </div>
        )}
      </div>
    </div>
  )
}

export function CommandTermsDialog() {
  return (
    <Dialog>
      <DialogPrimitive.Trigger render={<Button variant="outline" />}>
        <span className="inline-flex items-center gap-2"><BookOpen aria-hidden />Command terms</span>
      </DialogPrimitive.Trigger>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>VCE command terms</DialogTitle>
          <DialogDescription>Work out what a SAC or exam question is asking you to do.</DialogDescription>
        </DialogHeader>
        <Tabs defaultValue="guide">
          <TabsList aria-label="Command terms activity">
            <TabsTrigger value="guide">Guide</TabsTrigger>
            <TabsTrigger value="drill">Drill</TabsTrigger>
          </TabsList>
          <TabsContent value="guide" keepMounted><CommandTermsGuide /></TabsContent>
          <TabsContent value="drill" keepMounted><CommandTermsDrill /></TabsContent>
        </Tabs>
        <div className="grid gap-2 border-t pt-3">
          <p className="text-muted-foreground">What a term asks for can vary by subject. Check your study design and examiner reports for examples.</p>
          <a className="inline-flex w-fit items-center gap-1.5 text-primary underline underline-offset-4" href="https://vcaa.vic.edu.au/assessment/vce/glossary-command-terms" target="_blank" rel="noreferrer">
            VCAA glossary of command terms <ExternalLink className="size-3.5" aria-hidden />
            <span className="sr-only"> (opens in a new tab)</span>
          </a>
        </div>
      </DialogContent>
    </Dialog>
  )
}
