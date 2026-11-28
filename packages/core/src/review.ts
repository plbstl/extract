export const REVIEW_ACTIONS = ["approve", "correct"] as const
export type ReviewAction = (typeof REVIEW_ACTIONS)[number]

export type ReviewStatus = "pending" | "approved" | "corrected" | "carried_over"

export type LatestReview = {
  action: ReviewAction
  value: string | null
  carriedFromReviewId: number | null
} | null

// Carried reviews are their own bucket, so the four statuses partition the values.
export function reviewStatus(latest: LatestReview): ReviewStatus {
  if (!latest) return "pending"
  if (latest.carriedFromReviewId !== null) return "carried_over"
  return latest.action === "approve" ? "approved" : "corrected"
}

// Every review stores the value it asserts, so the latest one wins outright.
export const effectiveValue = (
  extracted: string | null,
  latest: LatestReview
): string | null => (latest ? latest.value : extracted)

export type Progress = {
  pending: number
  approved: number
  corrected: number
  carriedOver: number
  gaps: number
  total: number
}

export function progress(
  values: { value: string | null; latestReview: LatestReview }[]
): Progress {
  const counts: Progress = {
    pending: 0,
    approved: 0,
    corrected: 0,
    carriedOver: 0,
    gaps: 0,
    total: values.length,
  }
  for (const v of values) {
    const status = reviewStatus(v.latestReview)
    if (status === "pending") {
      counts.pending++
      // Gaps are pending until reviewed, and counted on their own too.
      if (v.value === null) counts.gaps++
    } else if (status === "approved") counts.approved++
    else if (status === "corrected") counts.corrected++
    else counts.carriedOver++
  }
  return counts
}
