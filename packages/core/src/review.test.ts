import { describe, expect, it } from "vitest"

import { effectiveValue, progress, reviewStatus } from "./review.ts"

const approve = {
  action: "approve" as const,
  value: "x",
  carriedFromReviewId: null,
}
const correct = {
  action: "correct" as const,
  value: "y",
  carriedFromReviewId: null,
}
const carried = {
  action: "correct" as const,
  value: "y",
  carriedFromReviewId: 7,
}

describe("reviews", () => {
  it("counts a carried correction as carried over, not corrected", () => {
    expect(reviewStatus(carried)).toBe("carried_over")
    expect(reviewStatus(correct)).toBe("corrected")
    expect(reviewStatus(null)).toBe("pending")
  })

  it("takes the effective value from the latest review, else the extraction", () => {
    expect(effectiveValue("x", correct)).toBe("y")
    expect(effectiveValue("x", null)).toBe("x")
    // Approving a gap confirms the field is absent.
    expect(effectiveValue(null, { ...approve, value: null })).toBeNull()
  })

  it("partitions values into the four buckets and counts pending gaps", () => {
    const counts = progress([
      { value: "a", latestReview: null },
      { value: null, latestReview: null },
      { value: "b", latestReview: approve },
      { value: "c", latestReview: correct },
      { value: "d", latestReview: carried },
    ])
    expect(counts).toEqual({
      pending: 2,
      approved: 1,
      corrected: 1,
      carriedOver: 1,
      gaps: 1,
      total: 5,
    })
  })
})
