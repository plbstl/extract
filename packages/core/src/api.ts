// Response shapes shared by apps/api and apps/web. Types only: the web imports
// this subpath and nothing in it may pull runtime code (chrono-node above all).
import type { TextRange } from "./normalize.ts"
import type {
  DocumentType,
  FieldType,
  Progress,
  ReviewAction,
  ReviewStatus,
  ValueChange,
  VERSION_STATUSES,
} from "./types.ts"

export type * from "./types.ts"

export type VersionStatusView = (typeof VERSION_STATUSES)[number]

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
  // When the succeeded attempt committed; null until the version is extracted.
  extractedAt: string | null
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

export type ProgressResponse = Progress & {
  version: number
  status: VersionStatusView
}

export type RetryResponse = { version: number; status: VersionStatusView }

// The reviewed value as it now reads, on the version the review landed on.
export type ReviewResponse = { value: ValueView; progress: Progress }

export type UploadResult = {
  duplicate: boolean
  documentId: string
  version: { id: string; number: number; status: VersionStatusView }
}

// The body of POST /values/:id/review. An approval asserts the extracted value.
export type ReviewInput =
  | { action: "approve"; note?: string | undefined }
  | { action: "correct"; value: string; note?: string | undefined }
