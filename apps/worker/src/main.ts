import { createNodeRedisClient, Queue, Worker } from "bullmq"
import { createClient } from "redis"

import { loadEnv } from "#lib/env.ts"
import { EXTRACTION_QUEUE, type ExtractionJob } from "@workspace/core"
import { db, releaseLease } from "@workspace/db"
import { claudeExtractor } from "./extract.ts"
import { parsePdf } from "./parse.ts"
import { processVersion } from "./process.ts"
import { startSweeper } from "./sweeper.ts"

const env = loadEnv()

const redis = createClient({ url: env.REDIS_URL })
redis.on("error", (err) => console.error("redis:", err.message))
await redis.connect()

const shutdown = new AbortController()
const inFlight = new Map<string, number>()
const deps = {
  model: env.ANTHROPIC_MODEL,
  extract: claudeExtractor({
    apiKey: env.ANTHROPIC_API_KEY,
    model: env.ANTHROPIC_MODEL,
  }),
  parse: parsePdf,
  shutdown: shutdown.signal,
  inFlight,
}

const queue = new Queue(EXTRACTION_QUEUE, {
  connection: createNodeRedisClient(redis),
})
queue.on("error", (err) => console.error("queue:", err.message))

const worker = new Worker<ExtractionJob>(
  EXTRACTION_QUEUE,
  async (job) => {
    const outcome = await processVersion(job.data.versionId, deps)
    console.log(`${job.id}: ${outcome}`)
    return outcome
  },
  { connection: createNodeRedisClient(redis), concurrency: 4 }
)
// After a FLUSHALL, finishing a job whose keys vanished errors here; the
// result is already in Postgres, so this is only logged.
worker.on("error", (err) => console.error("worker:", err.message))

const stopSweeper = startSweeper(queue, 10_000, (err) =>
  console.error("sweep:", err instanceof Error ? err.message : err)
)

console.log(
  `\n\x1b[32mworker consuming\x1b[0m \x1b[1;36m${EXTRACTION_QUEUE}\x1b[0m with ${env.ANTHROPIC_MODEL}\n`
)

let stopping = false
async function stop() {
  if (stopping) return
  stopping = true
  stopSweeper()
  shutdown.abort()
  // Hand in-flight versions back now instead of waiting out their leases.
  await Promise.allSettled(
    [...inFlight].map(([id, attempt]) => releaseLease(id, attempt))
  )
  await Promise.allSettled([worker.close(true), queue.close()])
  await Promise.allSettled([redis.close(), db.close()])
  process.exit(0)
}
process.on("SIGTERM", () => void stop())
process.on("SIGINT", () => void stop())
