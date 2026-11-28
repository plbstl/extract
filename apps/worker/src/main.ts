import { createNodeRedisClient, Worker } from "bullmq"
import { createClient } from "redis"

import { loadEnv } from "#lib/env.ts"
import { EXTRACTION_QUEUE } from "@workspace/core"
import { db } from "@workspace/db"

const env = loadEnv()

const redis = createClient({ url: env.REDIS_URL })
await redis.connect()

const worker = new Worker(
  EXTRACTION_QUEUE,
  async (job) => {
    console.log(`received job ${job.id}`)
  },
  { connection: createNodeRedisClient(redis), concurrency: 4 }
)

console.log(
  `\n\x1b[32mworker consuming\x1b[0m \x1b[1;36m${EXTRACTION_QUEUE}\x1b[0m\n`
)

async function shutdown() {
  await worker.close()
  await Promise.allSettled([redis.close(), db.close()])
  process.exit(0)
}
process.on("SIGTERM", shutdown)
process.on("SIGINT", shutdown)
