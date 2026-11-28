import { z } from "zod"

import expected from "../../../fixtures/expected-fields.json" with { type: "json" }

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

export type FieldDef = { field: string; type: FieldType }

// The brief's fixture file is the single source of the fields per document type.
export const EXPECTED_FIELDS: Record<DocumentType, FieldDef[]> = z
  .record(
    z.enum(DOCUMENT_TYPES),
    z.array(z.object({ field: z.string(), type: z.enum(FIELD_TYPES) }))
  )
  .parse(expected)

export const isDocumentType = (value: string): value is DocumentType =>
  (DOCUMENT_TYPES as readonly string[]).includes(value)
