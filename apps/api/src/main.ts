import { db } from "@workspace/db"
import { createClient } from "redis"

import { loadEnv } from "#lib/env.ts"
import { createApp } from "./app.ts"

const env = loadEnv()

const redis = createClient({ url: env.REDIS_URL })
redis.on("error", (err) => console.log("Redis Client Error", err))
await redis.connect()

const app = createApp({
  checks: {
    postgres: async () => db.raw.sql`SELECT 1`,
    redis: async () => redis.ping(),
  },
})
const server = app.listen(env.PORT, () =>
  console.log(
    `\n\x1b[32mapi listening on\x1b[0m \x1b[1;36mhttp://localhost:${env.PORT}\x1b[0m\n`
  )
)

async function shutdown() {
  server.close()
  await Promise.allSettled([redis.close(), db.close()])
  process.exit(0)
}
process.on("SIGTERM", shutdown)
process.on("SIGINT", shutdown)
