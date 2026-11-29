import { createNodeRedisClient, Queue } from "bullmq"
import { createClient } from "redis"

import { loadEnv } from "#lib/env.ts"
import {
  EXTRACTION_JOB_OPTIONS,
  EXTRACTION_QUEUE,
  quietErrors,
  extractionJobId,
  type ExtractionJob,
} from "@workspace/core"
import { db } from "@workspace/db"
import { createApp } from "./app.ts"

const env = loadEnv()

const redis = createClient({ url: env.REDIS_URL })
const quiet = quietErrors((line) => console.error(line))
redis.on("error", quiet.error("redis"))
redis.on("ready", () => quiet.recovered("redis"))
await redis.connect()

const queue = new Queue(EXTRACTION_QUEUE, {
  connection: createNodeRedisClient(redis),
})
queue.on("error", quiet.error("queue"))

const app = createApp({
  checks: {
    // A raw template only builds a statement; execute it or the check never touches Postgres.
    postgres: async () =>
      db.execute(db.raw.sql`SELECT 1`.affectedCount().build()),
    redis: async () => redis.ping(),
  },
  // Not awaited: the version is committed, and if this add is lost the worker's sweep re-adds it.
  enqueue: (versionId, attempt) => {
    const job: ExtractionJob = { versionId }
    queue
      .add("extract", job, {
        ...EXTRACTION_JOB_OPTIONS,
        jobId: extractionJobId(versionId, attempt),
      })
      .catch((err: unknown) =>
        console.error("enqueue:", err instanceof Error ? err.message : err)
      )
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
process.on("SIGTERM", () => void shutdown())
process.on("SIGINT", () => void shutdown())
