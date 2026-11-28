// Plain types and constants with no imports, so apps/web can typecheck against
// them without reaching chrono-node or Temporal.

export const DOCUMENT_TYPES = ["invoice", "lease", "market_report"] as const
export type DocumentType = (typeof DOCUMENT_TYPES)[number]

export const FIELD_TYPES = [
  "string",
  "date",
  "money",
  "number",
  "percent",
] as const
export type FieldType = (typeof FIELD_TYPES)[number]

export const REVIEW_ACTIONS = ["approve", "correct"] as const
export type ReviewAction = (typeof REVIEW_ACTIONS)[number]

export const VALUE_CHANGES = ["new", "unchanged", "changed"] as const
export type ValueChange = (typeof VALUE_CHANGES)[number]

export const VERSION_STATUSES = [
  "queued",
  "extracting",
  "extracted",
  "failed",
  "superseded",
] as const

export type ReviewStatus = "pending" | "approved" | "corrected" | "carried_over"

export type Progress = {
  pending: number
  approved: number
  corrected: number
  carriedOver: number
  gaps: number
  total: number
}
