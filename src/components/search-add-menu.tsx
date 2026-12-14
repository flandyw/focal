import { Command as CommandPrimitive } from "cmdk"
import { CornerDownLeft, Search, X } from "lucide-react"
import { useRef, useState, type ComponentProps, type ReactNode } from "react"
import { Button } from "./ui/button"
import { Command, CommandList } from "./ui/command"
import { Dialog, DialogContent, DialogTitle } from "./ui/dialog"

export function SearchAddMenu({ open, onOpenChange, placeholder, filter, onClosed, children }: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onClosed?: () => void
  placeholder: string
  filter?: ComponentProps<typeof Command>["filter"]
  children: (query: string) => ReactNode
}) {
  const input = useRef<HTMLInputElement>(null)
  const [query, setQuery] = useState("")

  return (
    <Dialog open={open} onOpenChange={onOpenChange} onOpenChangeComplete={(shown) => { if (!shown) { setQuery(""); onClosed?.() } }}>
      <DialogContent initialFocus={input} showCloseButton={false} className="max-w-lg gap-0 overflow-hidden p-0 max-sm:h-[80dvh] max-sm:pt-6 max-sm:pb-[env(safe-area-inset-bottom)] sm:top-[calc((100dvh-var(--keyboard-inset))*0.15)] sm:max-h-[calc((100dvh-var(--keyboard-inset))*0.75)] sm:translate-y-0">
        <DialogTitle className="sr-only">{placeholder}</DialogTitle>
        <Command label={placeholder} filter={filter} loop className="min-h-0 rounded-none! p-0">
          <div className="flex shrink-0 items-center gap-3 border-b px-4 py-2" onKeyDown={(event) => {
            if (event.key === "Enter" && event.target !== input.current) event.stopPropagation()
          }}>
            <Search className="size-4.5 shrink-0 text-muted-foreground" aria-hidden />
            <CommandPrimitive.Input
              ref={input}
              aria-label={placeholder}
              placeholder={placeholder}
              value={query}
              onValueChange={setQuery}
              enterKeyHint="go"
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
              className="h-10 min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground"
            />
            {query && <Button aria-label="Clear search" size="icon-sm" variant="ghost" onClick={() => { setQuery(""); input.current?.focus() }}><X /></Button>}
            <Button aria-label="Close" size="sm" variant="ghost" className="px-1 text-muted-foreground" onClick={() => onOpenChange(false)}>
              <span className="sm:hidden">Cancel</span>
              <kbd className="hidden rounded-xs border px-1.5 text-xs sm:block">Esc</kbd>
            </Button>
          </div>
          <CommandList className="max-h-none overscroll-contain p-1.5 [&_[cmdk-item]]:cursor-pointer max-sm:[&_[cmdk-item]]:min-h-12 [&_[cmdk-item]>svg:last-child]:hidden">
            {children(query.trim())}
          </CommandList>
          <div aria-hidden className="hidden shrink-0 items-center justify-end gap-1.5 border-t bg-muted/30 px-4 py-2 text-xs text-muted-foreground sm:pointer-fine:flex">
            <span className="text-sm">↑ ↓</span> Navigate <CornerDownLeft className="ml-3 size-3.5" /> Select
          </div>
        </Command>
      </DialogContent>
    </Dialog>
  )
}
