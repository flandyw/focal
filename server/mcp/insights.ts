import { analyticsTools } from "./analytics.js"
import { predictionTools } from "./predictions.js"
import { resourceTools } from "./resources.js"
import type { Define } from "./tools"

export function insightTools(define: Define) {
  analyticsTools(define)
  predictionTools(define)
  resourceTools(define)
}
