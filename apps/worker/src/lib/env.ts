import { z } from "zod"

// compose passes `${ANTHROPIC_API_KEY:-}`, and a blank line in .env sets the
// variable too, so an absent value usually arrives as "", not undefined.
const blankAsUnset = (value: unknown) =>
  typeof value === "string" && value.trim() === "" ? undefined : value

const schema = z.object({
  DATABASE_URL: z.url(),
  REDIS_URL: z.url(),
  // Optional so the worker still boots without a key: each attempt then fails
  // visibly with a reason instead of documents sitting in `queued`.
  ANTHROPIC_API_KEY: z.preprocess(blankAsUnset, z.string().min(1).optional()),
  ANTHROPIC_MODEL: z.preprocess(
    blankAsUnset,
    z.string().min(1).default("claude-sonnet-5-5")
  ),
})

export type Env = z.infer<typeof schema>
export const loadEnv = (source: NodeJS.ProcessEnv = process.env): Env =>
  schema.parse(source)
