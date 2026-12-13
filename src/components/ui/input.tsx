import * as React from "react"
import { Input as InputPrimitive } from "@base-ui/react/input"

import { cn } from "../../lib/utils"

const FINE_POINTER = typeof matchMedia === "function" && matchMedia("(pointer: fine)").matches

function Input({ className, type, autoFocus, onFocus, inputMode, ...props }: React.ComponentProps<"input">) {
  return (
    <InputPrimitive
      type={type}
      // Phones get the decimal pad for marks, and aren't handed a keyboard covering the form they just opened.
      inputMode={inputMode ?? (type === "number" ? "decimal" : undefined)}
      autoCapitalize={type === "email" || type === "url" ? "none" : undefined}
      spellCheck={type === "search" || type === "email" || type === "url" ? false : undefined}
      // Scrolling the page past a focused mark must not quietly change it.
      onWheel={type === "number" ? (event) => event.currentTarget.blur() : undefined}
      enterKeyHint={type === "search" ? "search" : undefined}
      // Tapping a pre-filled mark should replace it; on a phone, placing the caret to delete a 0 is fiddly.
      onFocus={(event) => { if (type === "number") event.target.select(); onFocus?.(event) }}
      autoFocus={autoFocus && FINE_POINTER}
      className={cn(
        "focal-input w-full file:inline-flex file:h-6 file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground disabled:pointer-events-none",
        className
      )}
      {...props}
    />
  )
}

export { Input }
