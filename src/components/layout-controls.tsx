import { ArrowDown, ArrowUp, LayoutGrid, RotateCcw } from "lucide-react"
import { changeLayout, PANELS, panelKeys, useAppearance } from "../lib/appearance"
import { Button } from "./ui/button"
import { Checkbox } from "./ui/checkbox"
import { Label } from "./ui/label"
import { Popover, PopoverContent, PopoverDescription, PopoverTitle, PopoverTrigger } from "./ui/popover"

export function ArrangePanels({ group }: { group: keyof typeof PANELS }) {
  const appearance = useAppearance()
  const titles = { today: "Today", habits: "study habits", practice: "Practice insights", results: "exam results", friendPeriod: "friend statistics", friendHistory: "longer-term trends" }
  const labels: Record<string, string> = PANELS[group]
  const order: string[] = panelKeys(group, appearance, true)
  const { hiddenPanels, panelOrder } = appearance
  const rest = panelOrder.filter((id) => !order.includes(id))
  const only = order.filter((id) => !hiddenPanels.includes(id)).length === 1
  function move(index: number, by: number) {
    const next = [...order]
    ;[next[index], next[index + by]] = [next[index + by], next[index]]
    changeLayout({ panelOrder: [...rest, ...next] })
  }
  return <Popover>
    <PopoverTrigger render={<Button size="sm" variant="outline" className="max-sm:size-11" aria-label="Arrange layout" title="Arrange layout" />}>
      <LayoutGrid /><span className="max-sm:sr-only">Arrange</span>
    </PopoverTrigger>
    <PopoverContent align="end" className="max-h-[min(80dvh,var(--available-height))] w-80 max-w-[calc(100vw-2rem)] overflow-y-auto p-4">
      <PopoverTitle>Arrange {titles[group]}</PopoverTitle>
      <PopoverDescription>Changes show immediately. Name this layout in Settings → Appearance → Layout.</PopoverDescription>
      <ul className="divide-y">{order.map((id, index) => <li key={id} className="flex items-center gap-1 py-1">
        <Label className="flex min-h-10 min-w-0 flex-1 items-center gap-2 text-sm">
          <Checkbox checked={!hiddenPanels.includes(id)} disabled={only && !hiddenPanels.includes(id)}
            onCheckedChange={(show) => changeLayout({ hiddenPanels: show ? hiddenPanels.filter((key) => key !== id) : [...hiddenPanels, id] })} />
          {labels[id]}
        </Label>
        <Button variant="ghost" size="icon-sm" aria-label={`Move ${labels[id]} earlier`} disabled={!index} onClick={() => move(index, -1)}><ArrowUp /></Button>
        <Button variant="ghost" size="icon-sm" aria-label={`Move ${labels[id]} later`} disabled={index === order.length - 1} onClick={() => move(index, 1)}><ArrowDown /></Button>
      </li>)}</ul>
      <Button variant="outline" size="sm" onClick={() => changeLayout({ panelOrder: rest, hiddenPanels: hiddenPanels.filter((id) => !order.includes(id)) }, "Panel layout reset")}><RotateCcw />Reset panels</Button>
    </PopoverContent>
  </Popover>
}
