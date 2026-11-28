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

export type ReviewStatus = "pending" | "approved" | "corrected" | "carried_over"
export type ValueChange = "new" | "unchanged" | "changed"
export type TextRange = { start: number; end: number }

export type Progress = {
  pending: number
  approved: number
  corrected: number
  carriedOver: number
  gaps: number
  total: number
}
