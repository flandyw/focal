import { z } from "zod"

import { MISTAKE_DIFFICULTIES } from "../../src/lib/exam-data.js"

export const confidence = z.enum(["low", "medium", "high"])
export const difficulty = z
  .literal(MISTAKE_DIFFICULTIES)
  .describe("Question difficulty: 1 = easy, 5 = very hard; separate from spaced-repetition recall ratings")
export const topicHelp =
  "Canonical topic for the exam's subject. Methods: Functions/domains/transformations; Inverse functions & intersections; Differentiation & applications; Integration & area; Probability (discrete, conditional, binomial); Continuous distributions, normal, sampling & CIs; Circular functions; Other. The matrix groups by this; areaOfStudy stays the free-text detail."
