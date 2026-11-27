import { z } from "zod"

const schema = z.object({
  PORT: z.int().default(3001),
  DATABASE_URL: z.url(),
  REDIS_URL: z.url(),
})

export type Env = z.infer<typeof schema>
export const loadEnv = (source: NodeJS.ProcessEnv = process.env): Env =>
  schema.parse(source)
