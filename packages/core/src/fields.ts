import { z } from "zod"

import expected from "../../../fixtures/expected-fields.json" with { type: "json" }
import {
  DOCUMENT_TYPES,
  FIELD_TYPES,
  type DocumentType,
  type FieldType,
} from "./types.ts"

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
