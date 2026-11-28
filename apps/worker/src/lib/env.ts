import { z } from "zod"

const schema = z.object({
  DATABASE_URL: z.url(),
  REDIS_URL: z.url(),
  // Optional so the worker still boots without a key: each attempt then fails
  // visibly with a reason instead of documents sitting in `queued`.
  ANTHROPIC_API_KEY: z.string().min(1).optional(),
  ANTHROPIC_MODEL: z.string().min(1).default("claude-sonnet-5-5"),
})

export type Env = z.infer<typeof schema>
export const loadEnv = (source: NodeJS.ProcessEnv = process.env): Env =>
  schema.parse(source)
