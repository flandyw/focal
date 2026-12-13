import * as React from "react"

import { cn } from "../../lib/utils"

const FINE_POINTER = typeof matchMedia === "function" && matchMedia("(pointer: fine)").matches

function Textarea({ className, autoFocus, ...props }: React.ComponentProps<"textarea">) {
  return (
    <textarea
      autoFocus={autoFocus && FINE_POINTER}
      className={cn(
        "focal-input flex h-auto min-h-20 w-full field-sizing-content resize-y py-2 leading-relaxed",
        className
      )}
      {...props}
    />
  )
}

export { Textarea }
