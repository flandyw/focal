import type { SupabaseClient } from "@supabase/supabase-js"
import { z } from "zod"

export type ChatContext = {
  sb: SupabaseClient
  userId: string
  headers: Headers
  signal: AbortSignal
  fail: (message: string, status: number) => Response
}

export const DEFAULT_MODEL = "openai/gpt-6-luna"
export const inputSchema = z.object({
  model: z.string().min(1).max(200),
  messages: z
    .array(z.object({ role: z.enum(["user", "assistant"]) }).passthrough())
    .min(1)
    .max(60),
  context: z.object({
    subject: z.string().max(200),
    timeZone: z
      .string()
      .max(100)
      .refine((value) => {
        try {
          new Intl.DateTimeFormat("en", { timeZone: value })
          return true
        } catch {
          return false
        }
      }),
  }),
})

export const overviewInputSchema = z.object({
  area: z.enum(["today", "mistakes", "subject", "progress", "exams"]),
  model: z
    .string()
    .min(1)
    .max(200)
    .default(() => process.env.AI_GATEWAY_MODEL || DEFAULT_MODEL),
  subject: z.string().max(200).optional(),
  timeZone: inputSchema.shape.context.shape.timeZone,
})

export type Conversation = z.infer<typeof inputSchema>
export type Overview = z.infer<typeof overviewInputSchema>
