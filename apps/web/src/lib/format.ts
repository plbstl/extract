import type {
  DocumentType,
  FieldType,
  ReviewStatus,
  VersionStatusView,
} from "@workspace/core/api"

export const DOCUMENT_TYPE_LABELS: Record<DocumentType, string> = {
  invoice: "Invoice",
  lease: "Lease",
  market_report: "Market report",
}

// The web can't import core's runtime guard, so the label map stands in for the list.
export const isDocumentType = (value: string): value is DocumentType =>
  Object.hasOwn(DOCUMENT_TYPE_LABELS, value)

export const fieldLabel = (field: string) =>
  field
    .replaceAll("_", " ")
    .replace(/^\w/, (c) => c.toUpperCase())
    .replace(/\b1br\b/, "1BR")

const money = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
})

export function formatValue(type: FieldType, value: string | null): string {
  if (value === null) return "Not found"
  if (type === "money") return money.format(Number(value))
  if (type === "percent") return `${value}%`
  return value
}

export const STATUS_LABELS: Record<ReviewStatus, string> = {
  pending: "Needs review",
  approved: "Approved",
  corrected: "Corrected",
  carried_over: "Carried over",
}

export const VERSION_STATUS_LABELS: Record<VersionStatusView, string> = {
  queued: "Queued",
  extracting: "Extracting",
  extracted: "Extracted",
  failed: "Failed",
  superseded: "Superseded",
}

const dateTime = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeStyle: "short",
})

export const formatDateTime = (iso: string) => dateTime.format(new Date(iso))

export const isActive = (status: VersionStatusView) =>
  status === "queued" || status === "extracting"
