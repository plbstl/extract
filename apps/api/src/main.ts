import { createNodeRedisClient, Queue, RedisConnection } from "bullmq"
import { createClient } from "redis"

import { loadEnv } from "#lib/env.ts"
import { EXTRACTION_QUEUE } from "@workspace/core"
import { db } from "@workspace/db"
import { createApp } from "./app.ts"

const env = loadEnv()

const redis = createClient({ url: env.REDIS_URL })
await redis.connect()

RedisConnection.clientFactory = () => createNodeRedisClient(redis)
const queue = new Queue(EXTRACTION_QUEUE)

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
  await Promise.allSettled([queue.close(), redis.close(), db.close()])
  process.exit(0)
}
process.on("SIGTERM", shutdown)
process.on("SIGINT", shutdown)
