import { planningTools } from "./planning.js"
import { sessionTools } from "./sessions.js"
import { skillTools } from "./skills.js"
import type { Define } from "./tools"

export function studyTools(define: Define) {
  sessionTools(define)
  skillTools(define)
  planningTools(define)
}
