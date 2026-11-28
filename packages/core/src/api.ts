// Response shapes shared by apps/api and apps/web. Types only: the web imports
// this subpath and nothing in it may pull runtime code (chrono-node above all).
import type { DocumentType, FieldType } from "./fields.ts"
import type { ValueChange } from "./carryover.ts"
import type { TextRange } from "./normalize.ts"
import type { Progress, ReviewAction, ReviewStatus } from "./review.ts"

export type {
  DocumentType,
  FieldType,
  Progress,
  ReviewAction,
  ReviewStatus,
  TextRange,
  ValueChange,
}

export type VersionStatusView =
  | "queued"
  | "extracting"
  | "extracted"
  | "failed"
  | "superseded"

export type ReviewView = {
  action: ReviewAction
  value: string | null
  note: string | null
  carried: boolean
  at: string
}

export type ValueView = {
  id: string
  field: string
  type: FieldType
  extracted: {
    value: string | null
    quote: string | null
    gapReason: string | null
  }
  effectiveValue: string | null
  status: ReviewStatus
  review: ReviewView | null
  change: ValueChange
  highlight: TextRange | null
  previous: {
    version: number
    value: string | null
    quote: string | null
    effectiveValue: string | null
    review: Omit<ReviewView, "carried" | "at"> | null
  } | null
}

export type VersionSummary = {
  number: number
  status: VersionStatusView
  stalled: boolean
  error: string | null
  createdAt: string
}

export type DocumentSummary = {
  id: string
  type: DocumentType
  title: string
  version: VersionSummary
  progress: Progress
}

export type DocumentView = {
  id: string
  type: DocumentType
  title: string
  version: VersionSummary & {
    isCurrent: boolean
    textUnchangedFrom: number | null
  }
  versions: Pick<VersionSummary, "number" | "status">[]
  text: string | null
  values: ValueView[]
  progress: Progress
}

export type UploadResult = {
  duplicate: boolean
  documentId: string
  version: { id: string; number: number; status: VersionStatusView }
}
