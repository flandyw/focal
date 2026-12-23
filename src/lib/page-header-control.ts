import { createContext, type ReactNode } from "react"

/** App-wide control (the subject picker) that sits with every page's own actions. On mobile the top bar shows it instead. */
export const PageHeaderControl = createContext<ReactNode>(null)
