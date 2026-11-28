import type { Queue } from "bullmq"

import {
  EXTRACTION_JOB_OPTIONS,
  extractionJobId,
  type ExtractionJob,
} from "@workspace/core"
import { sweep } from "@workspace/db"

export async function enqueue(
  queue: Queue,
  versionId: string,
  attempt: number
) {
  const job: ExtractionJob = { versionId }
  await queue.add("extract", job, {
    ...EXTRACTION_JOB_OPTIONS,
    jobId: extractionJobId(versionId, attempt),
  })
}

// The sweeper is the outbox relay and the only liveness mechanism: queued rows
// in Postgres are the pending messages, whatever Redis remembers.
export async function sweepOnce(queue: Queue) {
  const result = await sweep()
  await Promise.all(
    result.queued.map(({ versionId, attempt }) =>
      enqueue(queue, versionId, attempt)
    )
  )
  return result
}

export function startSweeper(
  queue: Queue,
  intervalMs: number,
  onError: (err: unknown) => void
): () => void {
  let running = false
  const tick = async () => {
    if (running) return
    running = true
    try {
      await sweepOnce(queue)
    } catch (err) {
      onError(err)
    } finally {
      running = false
    }
  }
  void tick()
  const timer = setInterval(() => void tick(), intervalMs)
  return () => clearInterval(timer)
}
