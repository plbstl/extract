import type { Queue } from "bullmq"

import { extractionJob } from "@workspace/core"
import { sweep } from "@workspace/db"

// The sweeper is the outbox relay and the only liveness mechanism: queued rows
// in Postgres are the pending messages, whatever Redis remembers.
export async function sweepOnce(queue: Queue) {
  const result = await sweep()
  await Promise.all(
    result.queued.map(({ versionId, attempt }) =>
      queue.add(...extractionJob(versionId, attempt))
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
