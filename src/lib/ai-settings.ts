import { workspaceKey } from "./workspace"

const REASONING_EFFORTS = ["none", "low", "medium", "high", "xhigh", "max"] as const

export type ReasoningEffort = (typeof REASONING_EFFORTS)[number]

export type AISettings = {
  model: string
  autoLink: boolean
  reasoningEffort: ReasoningEffort
}

const DEFAULT_AI_SETTINGS: AISettings = {
  model: "auto",
  autoLink: false,
  reasoningEffort: "medium",
}

export function supportsStreamedAnalysis(model: string) {
  return model !== "auto"
    && model !== "codex-auto-review"
    && !/(?:^|-)pro(?:-|$)/.test(model)
}

/** Planning is a cheap, high-volume job, so it gets its own model choice. */
const CHEAPEST_MODEL = "gpt-6-luna"

export function isCheapestModel(model: string) {
  return model === CHEAPEST_MODEL || model.endsWith("-luna")
}

/** Falls back to the cheapest model this account actually offers, so a stored
 *  preference never points at a model that stopped being available. */
export function pickPlannerModel(models: string[], preferred: string): string | null {
  const supported = models.filter(supportsStreamedAnalysis)
  if (supported.includes(preferred)) return preferred
  return supported.find(isCheapestModel) ?? supported[0] ?? null
}

const PLANNER_MODEL_KEY = "examtrack:ai-settings:planner-model:v1"

export function loadPlannerModel(): string {
  try {
    return localStorage.getItem(PLANNER_MODEL_KEY) || CHEAPEST_MODEL
  } catch {
    return CHEAPEST_MODEL // Missing or blocked storage: plan with the default.
  }
}

export function savePlannerModel(model: string) {
  try {
    localStorage.setItem(PLANNER_MODEL_KEY, model)
  } catch {
    // A blocked or full storage must not stop planning.
  }
}

const STORAGE_KEY = "examtrack:ai-settings:v1"

function parseAISettings(value: string | null): AISettings {
  if (!value) return DEFAULT_AI_SETTINGS
  try {
    const parsed: unknown = JSON.parse(value)
    if (!parsed || typeof parsed !== "object") return DEFAULT_AI_SETTINGS
    const settings = parsed as Record<string, unknown>
    return {
      autoLink: settings.autoLink === true,
      model: typeof settings.model === "string" && settings.model ? settings.model : "auto",
      reasoningEffort: REASONING_EFFORTS.includes(settings.reasoningEffort as ReasoningEffort)
        ? settings.reasoningEffort as ReasoningEffort
        : "medium",
    }
  } catch {
    return DEFAULT_AI_SETTINGS
  }
}

export function loadAISettings(): AISettings {
  try {
    return parseAISettings(localStorage.getItem(workspaceKey(STORAGE_KEY)))
  } catch {
    return DEFAULT_AI_SETTINGS
  }
}

export function saveAISettings(settings: AISettings) {
  try {
    localStorage.setItem(workspaceKey(STORAGE_KEY), JSON.stringify(settings))
  } catch {
    // Blocked or full storage: the choice still applies for this session.
  }
}
