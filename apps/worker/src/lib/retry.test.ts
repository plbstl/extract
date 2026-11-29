import { describe, expect, it } from "vitest"

import { retryUntil } from "./retry.ts"

describe("retryUntil", () => {
  it("returns once a later try succeeds", async () => {
    let calls = 0
    const result = await retryUntil(
      async () => {
        calls++
        if (calls < 3) throw new Error("ECONNREFUSED")
        return "released"
      },
      { deadlineMs: 1000, delayMs: 1 }
    )
    expect(result).toBe("released")
    expect(calls).toBe(3)
  })

  it("rethrows the last error after the deadline", async () => {
    let calls = 0
    await expect(
      retryUntil(
        async () => {
          calls++
          throw new Error(`try ${calls}`)
        },
        { deadlineMs: 30, delayMs: 5 }
      )
    ).rejects.toThrow(/^try \d+$/)
    expect(calls).toBeGreaterThan(1)
  })
})
