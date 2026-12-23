import { useContext, type ReactNode } from "react"
import { motion } from "framer-motion"

import { PageHeaderControl } from "../lib/page-header-control"
import { riseItem } from "../lib/progress-motion"
import { cn } from "../lib/utils"

export function PageHeader({
  title,
  description,
  controls,
  children,
  keepTitle = false,
}: {
  title: string
  description?: ReactNode
  /** Navigation that belongs to the title, such as previous and next month. */
  controls?: ReactNode
  /** Page actions. */
  children?: ReactNode
  /** On mobile the top bar already names the page, so the title is hidden unless it says something else. */
  keepTitle?: boolean
}) {
  const control = useContext(PageHeaderControl)
  return (
    <motion.header variants={riseItem} data-slot="page-header" className={cn("flex flex-wrap items-start justify-between gap-x-5 gap-y-3", !children && !keepTitle && "compact:sr-only")}>
      <div className={cn("min-w-0 flex-[999_1_auto]", !keepTitle && "compact:sr-only")}>
        <div className="flex min-h-10 flex-wrap items-center gap-2">
          <h1 className="focal-page-title text-balance" aria-live={controls ? "polite" : undefined}>{title}</h1>
          {controls}
        </div>
        {description ? <div className="mt-1 max-w-[60ch] text-sm text-muted-foreground text-pretty">{description}</div> : null}
      </div>
      {children || control ? <div data-tour={children ? "page-actions" : undefined} className="flex min-h-10 min-w-0 max-w-full flex-auto flex-wrap items-center gap-2 sm:flex-initial max-sm:[&>*:not([data-size=icon])]:flex-auto">
        {control ? <div className="min-w-0 compact:hidden [&>button]:max-w-full [&>button]:border-border [&>button]:text-sm">{control}</div> : null}
        {children}
      </div> : null}
    </motion.header>
  )
}
