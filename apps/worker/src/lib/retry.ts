// Each try waits on the one before it, by design.
/* oxlint-disable no-await-in-loop */
import { setTimeout as sleep } from "node:timers/promises"

// Retries `fn` until it resolves or `deadlineMs` passes, then rethrows the last
// error. Used on shutdown, where Postgres may be restarting at the same moment.
export async function retryUntil<T>(
  fn: () => Promise<T>,
  { deadlineMs, delayMs = 250 }: { deadlineMs: number; delayMs?: number }
): Promise<T> {
  const until = Date.now() + deadlineMs
  for (;;) {
    try {
      return await fn()
    } catch (err) {
      if (Date.now() + delayMs > until) throw err
      await sleep(delayMs)
    }
  }
}
