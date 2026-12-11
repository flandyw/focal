import { useId, useState, type ReactNode } from "react"
import { toast } from "sonner"
import { useTheme } from "next-themes"
import { ArrowDown, ArrowUp, Check, Monitor, Moon, RotateCcw, Sun } from "lucide-react"
import { StudyLandscape } from "./study-landscape"
import { Button } from "./ui/button"
import { Input } from "./ui/input"
import { Slider } from "./ui/slider"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./ui/select"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "./ui/tabs"
import { NAVIGATION_GROUPS } from "../lib/navigation"
import { ACCENT_THEMES, DEFAULT_ACCENT } from "../lib/accent-theme"
import { DEFAULT_APPEARANCE, PHONE_LINKS, type PhoneLink, FONT_FAMILIES, SURFACE_THEMES, selectAccent, updateAppearance, useAccent, useAppearance, type Appearance } from "../lib/appearance"
import { Checkbox } from "./ui/checkbox"
import { Label } from "./ui/label"

function Setting({ title, description, children }: { title: string; description: string; children: ReactNode }) {
  return <div className="appearance-row">
    <div className="min-w-0"><h3 className="text-sm font-medium">{title}</h3><p className="mt-1 text-sm text-muted-foreground">{description}</p></div>
    <div className="appearance-control">{children}</div>
  </div>
}

function RangeSetting({ title, description, field, min, max, step = 1, unit = "" }: { title: string; description: string; field: "fontSize" | "readingSpacing" | "radius" | "sidebarWidth"; min: number; max: number; step?: number; unit?: string }) {
  const appearance = useAppearance()
  return <Setting title={title} description={description}>
    <div className="flex w-full items-center gap-3 sm:w-64">
      <Slider className="min-h-11" min={min} max={max} step={step} value={appearance[field]} aria-label={title} onValueChange={(value) => updateAppearance({ [field]: Number(value) })} />
      <output className="w-14 shrink-0 text-right text-sm tabular-nums">{appearance[field]}{unit}</output>
    </div>
  </Setting>
}

function ChoiceSetting<K extends keyof Appearance>({ title, description, field, options }: { title: string; description: string; field: K; options: { value: Appearance[K] & string; label: string }[] }) {
  const appearance = useAppearance()
  return <Setting title={title} description={description}>
    <div role="group" aria-label={title} className="flex flex-wrap gap-1">
      {options.map((option) => <Button key={option.value} size="sm" variant={appearance[field] === option.value ? "secondary" : "outline"} aria-pressed={appearance[field] === option.value} onClick={() => updateAppearance({ [field]: option.value })}>{option.label}</Button>)}
    </div>
  </Setting>
}

function ColourSetting({ title, description, value, fallback, onChange }: { title: string; description: string; value: string | null; fallback: string; onChange: (colour: string | null) => void }) {
  const [draft, setDraft] = useState<string | null>(null)
  const errorId = useId()
  const invalid = draft !== null && draft !== "" && !/^#[0-9a-f]{6}$/i.test(draft)
  return <Setting title={title} description={description}>
    <Input type="color" aria-label={`${title} picker`} className="h-9 w-12 shrink-0 cursor-pointer p-1" value={value ?? fallback} onChange={(event) => { setDraft(null); onChange(event.target.value) }} />
    <Input aria-label={`${title} hex code`} aria-invalid={invalid || undefined} aria-describedby={invalid ? errorId : undefined} placeholder={fallback} className="w-28 font-mono text-sm" maxLength={7} value={draft ?? value ?? ""} onChange={(event) => {
      const next = event.target.value
      const valid = /^#[0-9a-f]{6}$/i.test(next)
      setDraft(valid || next === "" ? null : next)
      if (valid) onChange(next)
      else if (next === "") onChange(null)
    }} />
    <Button variant="ghost" size="sm" aria-label={`Clear ${title.toLowerCase()}`} disabled={!value && !draft} onClick={() => { setDraft(null); onChange(null) }}>Clear</Button>
    {invalid ? <p id={errorId} role="alert" className="w-full text-sm text-destructive">Enter a hex colour such as #1a2b3c.</p> : null}
  </Setting>
}

function PhoneTabs() {
  const { phoneTabs } = useAppearance()
  function change(index: number, id: PhoneLink) {
    const next = [...phoneTabs]
    const previous = next.indexOf(id)
    if (previous >= 0) next[previous] = next[index]
    next[index] = id
    updateAppearance({ phoneTabs: next })
  }
  return <fieldset className="grid gap-3 border-b py-5">
    <legend className="float-left font-medium">Phone navigation</legend>
    <p className="text-sm text-muted-foreground">Choose four shortcuts. Selecting a page already in the bar swaps its position. More stays on the right.</p>
    <div className="grid grid-cols-2 gap-2 xl:grid-cols-4">
      {phoneTabs.map((id, index) => <label key={index} className="grid min-w-0 gap-1 text-xs text-muted-foreground">Tab {index + 1}
        <select className="h-11 w-full rounded-md border bg-card px-2 text-sm text-foreground" value={id} onChange={(event) => change(index,event.target.value as PhoneLink)}>
          {Object.entries(PHONE_LINKS).map(([key,label]) => <option key={key} value={key}>{label}</option>)}
        </select>
      </label>)}
    </div>
  </fieldset>
}

const styles = [
  {name:"Alpine",surface:"paper",accent:"blue",headingFont:"instrument",radius:14},
  {name:"Grove",surface:"forest",accent:"sage",headingFont:"newsreader",radius:12},
  {name:"Dune",surface:"sand",accent:"clay",headingFont:"serif",radius:6},
  {name:"Iris",surface:"slate",accent:"violet",headingFont:"instrument",radius:16},
  {name:"Bloom",surface:"rose",accent:"rose",headingFont:"newsreader",radius:16},
  {name:"Ink",surface:"paper",accent:"graphite",headingFont:"mono",radius:3},
] as const

export function AppearanceSettings() {
  const appearance = useAppearance()
  const accent = useAccent()
  const { theme, setTheme } = useTheme()
  const [tab, setTab] = useState("themes")
  const accentColour = appearance.customAccent ?? ACCENT_THEMES.find((item) => item.id === accent)!.swatch

  function reset() {
    updateAppearance(DEFAULT_APPEARANCE)
    selectAccent(DEFAULT_ACCENT)
    setTheme("light")
    toast("Appearance reset", { duration: 8000, action: { label: "Undo", onClick: () => {
      selectAccent(accent)
      updateAppearance(appearance)
      setTheme(theme ?? "system")
    } } })
  }

  function applyStyle(style: typeof styles[number]) {
    selectAccent(style.accent)
    updateAppearance({ surface:style.surface, sidebarTint:null, headingFont:style.headingFont, radius:style.radius })
    toast(style.name + " applied", { action: {label:"Undo", onClick: () => {
      selectAccent(accent)
      updateAppearance({surface:appearance.surface,headingFont:appearance.headingFont,customAccent:appearance.customAccent,sidebarTint:appearance.sidebarTint,radius:appearance.radius})
    }} })
  }

  return <div className="min-w-0">
    <header className="-mt-4 mb-3 flex flex-wrap items-center justify-between gap-1">
      <p className="text-sm text-muted-foreground">Saved automatically on this device</p>
      <Button variant="ghost" size="sm" onClick={reset}><RotateCcw />Reset</Button>
    </header>
    <div className="appearance-preview mb-5" aria-label="Live appearance preview">
      <div className="appearance-preview-sidebar max-sm:hidden" aria-hidden="true">
        <strong className="font-heading text-lg">Focal</strong>
        <div className="mt-3 rounded-md bg-sidebar-accent px-2 py-1.5 text-xs font-semibold text-primary">Today</div>
        <div className="mt-1 px-2 py-1 text-xs">Calendar</div>
      </div>
      <div className="min-w-0 flex-1 p-3 sm:p-4">
        <div className="relative isolate overflow-hidden rounded-lg bg-primary/[0.075] p-4">
          <StudyLandscape />
          <div className="relative"><h3 className="font-heading text-2xl font-semibold tracking-tight">Daily goal</h3>
            <p className="mt-1 text-sm" style={{lineHeight:appearance.readingSpacing}}>45 min of 1h 30m</p>
            <div className="mt-3 h-1.5 w-2/5 rounded-full bg-primary/15"><div className="h-full w-1/2 rounded-full bg-primary" /></div>
          </div>
        </div>
        <div className="mt-3 flex items-center justify-between gap-2 text-sm"><span>Revise chemistry</span><span className="rounded-md bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground">Start timer</span></div>
      </div>
    </div>
    <Tabs value={tab} onValueChange={setTab}>
      <TabsList className="w-full max-w-full justify-start overflow-x-auto [&>button]:flex-auto [&>button]:px-2 max-sm:[&>button]:text-xs" aria-label="Appearance categories">
        <TabsTrigger value="themes">Style</TabsTrigger><TabsTrigger value="type">Text</TabsTrigger><TabsTrigger value="layout">Layout</TabsTrigger><TabsTrigger value="sidebar">Navigation</TabsTrigger>
      </TabsList>
      <TabsContent value="themes">
        <Setting title="Colour mode" description="Choose a mode or follow your device’s appearance.">
          <div role="group" aria-label="Colour mode" className="flex flex-wrap gap-1">{[{ value: "light", label: "Light", icon: Sun }, { value: "dark", label: "Dark", icon: Moon }, { value: "system", label: "System", icon: Monitor }].map(({ value, label, icon: Icon }) => <Button key={value} size="sm" variant={theme === value ? "secondary" : "outline"} aria-pressed={theme === value} onClick={() => setTheme(value)}><Icon />{label}</Button>)}</div>
        </Setting>
        <section className="border-b py-5">
          <h3 className="text-sm font-semibold">Presets</h3><p className="mt-1 text-sm text-muted-foreground">Set colours, headings and corners together.</p>
          <div className="mt-3 grid grid-cols-3 gap-2 sm:gap-3 xl:grid-cols-6">
            {styles.map((style) => {
              const surface = SURFACE_THEMES.find((item) => item.id === style.surface)!
              const colour = ACCENT_THEMES.find((item) => item.id === style.accent)!.swatch
              const selected = !appearance.customAccent && !appearance.sidebarTint && appearance.surface === style.surface && accent === style.accent && appearance.radius === style.radius && appearance.headingFont === style.headingFont
              return <button key={style.name} type="button" aria-pressed={selected} className="min-w-0 rounded-lg border p-1.5 text-left transition hover:border-primary focus-visible:ring-2 focus-visible:ring-ring aria-pressed:border-primary aria-pressed:ring-1 aria-pressed:ring-primary" onClick={() => applyStyle(style)}>
                <span aria-hidden className="flex h-14 items-center justify-center gap-2 rounded-md border border-black/5" style={{background:surface.background,color:colour,fontFamily:FONT_FAMILIES.find((font) => font.id===style.headingFont)!.value}}>
                  <span className="text-2xl font-semibold">Aa</span><span className="size-4 bg-current" style={{borderRadius:style.radius/2}}/>
                </span>
                <span className="mt-1.5 flex items-center justify-between px-1 text-xs font-medium">{style.name}{selected && <Check className="size-3 text-primary" />}</span>
              </button>
            })}
          </div>
        </section>
        <Setting title="Accent" description="Buttons, highlights and links">
          <div role="group" aria-label="Accent" className="flex flex-wrap gap-2">{ACCENT_THEMES.map((item) =>
            <button key={item.id} type="button" aria-label={item.label} title={item.label} aria-pressed={!appearance.customAccent && item.id===accent} className="grid size-9 place-items-center rounded-full text-white outline-offset-2 aria-pressed:outline-2 aria-pressed:outline-primary" style={{background:item.swatch}} onClick={() => selectAccent(item.id)}>{!appearance.customAccent && item.id===accent && <Check className="size-4" />}</button>)}</div>
        </Setting>
        <ChoiceSetting title="Daily goal artwork" description="Choose the background on Today." field="artwork" options={[{value:"landscape",label:"Mountains"},{value:"grid",label:"Dots"},{value:"plain",label:"None"}]} />
        <Setting title="Background" description="Change the surface without changing your accent.">
          <div className="grid max-w-full grid-cols-2 gap-2 sm:grid-cols-3">{SURFACE_THEMES.map((surface) => <Button key={surface.id} size="sm" variant={appearance.surface===surface.id?"secondary":"outline"} aria-pressed={appearance.surface===surface.id} onClick={() => updateAppearance({surface:surface.id})}><span className="size-4 rounded-full border" style={{background: "light-dark("+surface.background+", "+surface.darkBackground+")"}}/>{surface.label}</Button>)}</div>
        </Setting>
        <ColourSetting title="Custom accent" description="Choose any colour. Focal adjusts its contrast for readable text in both modes." value={appearance.customAccent} fallback={accentColour} onChange={(customAccent) => updateAppearance({ customAccent })} />
        <ColourSetting title="Sidebar tint" description="Give the sidebar its own colour, independent of your accent." value={appearance.sidebarTint} fallback="#0b4c37" onChange={(sidebarTint) => updateAppearance({ sidebarTint })} />
      </TabsContent>
      <TabsContent value="type">
        {([['bodyFont', 'Interface font', 'The font used for navigation, controls, and body text.'], ['headingFont', 'Heading font', 'Used for page titles and headings.']] as const).map(([field, title, description]) => <Setting key={field} title={title} description={description}>
          <Select items={Object.fromEntries(FONT_FAMILIES.map((font) => [font.id, font.label]))} value={appearance[field]} onValueChange={(value) => { if (value && FONT_FAMILIES.some((font) => font.id === value)) updateAppearance({ [field]: value }) }}>
            <SelectTrigger aria-label={title} className="w-full sm:w-56"><SelectValue /></SelectTrigger><SelectContent>{FONT_FAMILIES.map((font) => <SelectItem key={font.id} value={font.id} style={{ fontFamily: font.value }}>{font.label}</SelectItem>)}</SelectContent>
          </Select>
        </Setting>)}
        <RangeSetting title="Text size" description="Scale the interface, including navigation and controls." field="fontSize" min={14} max={20} unit="px" />
        <RangeSetting title="Reading line spacing" description="Adjust line height in explanations and the preview." field="readingSpacing" min={1.4} max={2} step={0.1} unit="×" />
        <p className="py-4 text-xs text-muted-foreground">Allo, Instrument Sans, and Newsreader are included. Other fonts use the closest available font on your device. Equations keep their mathematical typeface.</p>
      </TabsContent>
      <TabsContent value="layout">
        <ChoiceSetting title="Page width" description="Use all available space or keep content centred." field="contentWidth" options={[{ value: "full", label: "Full width" }, { value: "wide", label: "Wide" }, { value: "reading", label: "Focused" }]} />
        <ChoiceSetting title="Interface density" description="Adjust spacing throughout the app." field="density" options={[{ value: "compact", label: "Compact" }, { value: "default", label: "Default" }, { value: "comfortable", label: "Comfortable" }]} />
        <RangeSetting title="Corner radius" description="From crisp square corners to softer rounded controls." field="radius" min={0} max={16} unit="px" />
        <Setting title="Reduced motion" description="Keep transitions and animations to a minimum."><Label className="flex items-center gap-2 text-sm"><Checkbox checked={appearance.reduceMotion} onCheckedChange={(checked) => updateAppearance({ reduceMotion: checked })} />Reduce motion</Label></Setting>
        <Setting title="Saved pane sizes" description="Drag the dividers in Calendar, the mistake library, and editors. Use arrow keys when a divider is focused. Also resets the Calendar layout."><Button variant="outline" size="sm" onClick={() => updateAppearance({ calendarPane: DEFAULT_APPEARANCE.calendarPane, mistakePane: DEFAULT_APPEARANCE.mistakePane, editorPane: DEFAULT_APPEARANCE.editorPane, calendarOrder: DEFAULT_APPEARANCE.calendarOrder, sidebarWidth: DEFAULT_APPEARANCE.sidebarWidth })}><RotateCcw />Reset layout</Button></Setting>
      </TabsContent>
      <TabsContent value="sidebar">
        <PhoneTabs />
        <ChoiceSetting title="Sidebar position" description="Put navigation on the side that suits you." field="sidebarSide" options={[{ value: "left", label: "Left" }, { value: "right", label: "Right" }]} />
        <RangeSetting title="Sidebar width" description="Drag the sidebar edge to resize it, or use this slider. Collapse it with Ctrl/⌘ B." field="sidebarWidth" min={200} max={400} unit="px" />
        <Setting title="Section labels" description="Show headings above the navigation groups."><Label className="flex items-center gap-2 text-sm"><Checkbox checked={appearance.sidebarLabels} onCheckedChange={(checked) => updateAppearance({ sidebarLabels: checked })} />Show section labels</Label></Setting>
        <div className="py-5"><h3 className="text-sm font-medium">Navigation links</h3><p className="mt-1 text-sm text-muted-foreground">Show what you use and reorder links within each section. Hidden pages remain available in Search. Settings always stays available.</p>
          {NAVIGATION_GROUPS.map((group) => {
            const ordered = [...group.items].sort((a, b) => (appearance.linkOrder.indexOf(a.id) + 1 || 100) - (appearance.linkOrder.indexOf(b.id) + 1 || 100))
            function move(index: number, direction: number) {
              const next = ordered.map((item) => item.id)
              ;[next[index], next[index + direction]] = [next[index + direction], next[index]]
              updateAppearance({ linkOrder: [...appearance.linkOrder.filter((id) => !next.some((item) => item === id)), ...next] })
            }
            return <fieldset key={group.label} className="mt-5"><legend className="mb-2 text-sm font-medium">{group.label}</legend><div className="divide-y border-y">{ordered.map((item, index) => <div key={item.id} className="flex items-center gap-2 py-2"><Label className="flex min-w-0 flex-1 items-center gap-3 text-sm"><Checkbox checked={!appearance.hiddenLinks.includes(item.id)} onCheckedChange={(checked) => updateAppearance({ hiddenLinks: checked ? appearance.hiddenLinks.filter((id) => id !== item.id) : [...appearance.hiddenLinks, item.id] })} />{item.label}</Label><Button variant="ghost" size="icon-sm" aria-label={`Move ${item.label} up`} disabled={index === 0} onClick={() => move(index, -1)}><ArrowUp /></Button><Button variant="ghost" size="icon-sm" aria-label={`Move ${item.label} down`} disabled={index === ordered.length - 1} onClick={() => move(index, 1)}><ArrowDown /></Button></div>)}</div></fieldset>
          })}
          <Button className="mt-4" variant="outline" size="sm" onClick={() => updateAppearance({ hiddenLinks: [], linkOrder: [], sidebarLabels: true, phoneTabs:DEFAULT_APPEARANCE.phoneTabs })}>Restore navigation defaults</Button>
        </div>
      </TabsContent>
    </Tabs>
  </div>
}
