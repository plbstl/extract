import { describe, expect, it } from "vitest"

import { extractionJob, extractionJobId } from "./queue.ts"

describe("extractionJobId", () => {
  it("names the claim the job will trigger", () => {
    expect(extractionJobId("v-1", 0)).toBe("v-1.1")
  })

  it("never reuses the id of the job that triggered the previous claim", () => {
    const first = extractionJobId("v-1", 0)
    // After that claim fails and is retried, the row holds attempt 1.
    const retry = extractionJobId("v-1", 1)
    expect(retry).not.toBe(first)
  })

  it("never produces an integer-looking id, which BullMQ rejects", () => {
    const id = extractionJobId("7", 0)
    expect(String(Number.parseInt(id, 10))).not.toBe(id)
  })

  it("rejects ids BullMQ cannot store", () => {
    expect(() => extractionJobId("a:b", 0)).toThrow(/cannot contain/)
    expect(() => extractionJobId("v-1", -1)).toThrow(/non-negative integer/)
  })
})

describe("extractionJob", () => {
  it("carries only the version id, under the id of the claim it triggers", () => {
    expect(extractionJob("v-1", 2)).toEqual([
      "extract",
      { versionId: "v-1" },
      {
        attempts: 1,
        removeOnComplete: true,
        removeOnFail: true,
        jobId: "v-1.3",
      },
    ])
  })
})
