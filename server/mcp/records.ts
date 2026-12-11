import { calendarTools } from "./calendar.js"
import { examTools } from "./exams.js"
import { mistakeTools } from "./mistakes.js"
import { reviewTools } from "./reviews.js"
import { settingsTools } from "./settings.js"
import type { Define } from "./tools"

export function recordTools(define: Define) {
  examTools(define)
  mistakeTools(define)
  reviewTools(define)
  calendarTools(define)
  settingsTools(define)
}
