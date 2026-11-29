import {
  canonicalize,
  DOCUMENT_TYPES,
  EXPECTED_FIELDS,
  effectiveValue,
  FIELD_TYPES,
  locate,
  progress,
  REVIEW_ACTIONS,
  reviewStatus,
  VALUE_CHANGES,
  VERSION_STATUSES,
  type FieldType,
  type LatestReview,
} from "@workspace/core"
import type {
  DocumentSummary,
  DocumentView,
  ProgressResponse,
  ReviewInput,
  ValueView,
} from "@workspace/core/api"

import { db } from "./prisma/db.ts"
import {
  nullableBool,
  nullableDate,
  nullableInt,
  nullableText,
  oneOf,
  textParam,
} from "./rows.ts"

const latest = (
  action: string | null,
  value: string | null,
  carriedFrom: number | null
): LatestReview =>
  action === null
    ? null
    : {
        action: oneOf(REVIEW_ACTIONS, action),
        value,
        carriedFromReviewId: carriedFrom,
      }

type ReviewedRow = {
  value: string | null
  action: string | null
  review_value: string | null
  carried_from_review_id: number | null
}

const progressOf = (rows: ReviewedRow[]) =>
  progress(
    rows.map((r) => ({
      value: r.value,
      latestReview: latest(r.action, r.review_value, r.carried_from_review_id),
    }))
  )

type Reader = Pick<typeof db, "query" | "execute" | "raw">

// Each read view runs several queries; one snapshot keeps them consistent, so a
// version committed between them can't pair one version's status with
// another's values.
const snapshot = <T>(read: (tx: Reader) => Promise<T>): Promise<T> =>
  db.transaction(async (tx) => {
    await tx.execute(
      tx.raw.sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`
        .affectedCount()
        .build()
    )
    return read(tx)
  })

export const listDocuments = (): Promise<DocumentSummary[]> =>
  snapshot(async (tx) => {
    const docs = await tx.query(
      tx.raw.sql`
      SELECT d.id, d.type, d.title, v.number, v.status, v.error, v.created_at, (SELECT max(finished_at) FROM extraction_attempts
               WHERE version_id = v.id AND outcome = 'succeeded') AS extracted_at,
             (v.status = 'extracting' AND v.lease_until < now()) AS stalled
      FROM documents d
      JOIN LATERAL (SELECT * FROM versions WHERE document_id = d.id ORDER BY number DESC LIMIT 1) v ON true
      ORDER BY d.created_at, d.id`
        .returnsRow({
          id: "pg/text@1",
          type: "pg/text@1",
          title: "pg/text@1",
          number: "pg/int4@1",
          status: "pg/text@1",
          error: nullableText,
          created_at: "pg/timestamptz-date@1",
          extracted_at: nullableDate,
          stalled: nullableBool,
        })
        .build()
    )
    const values = await tx.query(
      tx.raw.sql`
      SELECT d.id AS document_id, ev.value, r.action, r.value AS review_value, r.carried_from_review_id
      FROM documents d
      JOIN LATERAL (SELECT id FROM versions WHERE document_id = d.id ORDER BY number DESC LIMIT 1) v ON true
      JOIN extracted_values ev ON ev.version_id = v.id
      LEFT JOIN LATERAL (
        SELECT action, value, carried_from_review_id FROM reviews
        WHERE value_id = ev.id ORDER BY id DESC LIMIT 1
      ) r ON true`
        .returnsRow({
          document_id: "pg/text@1",
          value: nullableText,
          action: nullableText,
          review_value: nullableText,
          carried_from_review_id: nullableInt,
        })
        .build()
    )
    return docs.map((d) => ({
      id: d.id,
      type: oneOf(DOCUMENT_TYPES, d.type),
      title: d.title,
      version: {
        number: d.number,
        status: oneOf(VERSION_STATUSES, d.status),
        stalled: d.stalled === true,
        error: d.error,
        createdAt: d.created_at.toISOString(),
        extractedAt: d.extracted_at?.toISOString() ?? null,
      },
      progress: progressOf(values.filter((v) => v.document_id === d.id)),
    }))
  })

// The counts alone: no text, quotes or highlights.
export const getProgress = (
  documentId: string
): Promise<ProgressResponse | null> =>
  snapshot(async (tx) => {
    const [current] = await tx.query(
      tx.raw.sql`
        SELECT id, number, status FROM versions
        WHERE document_id = ${documentId} ORDER BY number DESC LIMIT 1`
        .returnsRow({
          id: "pg/text@1",
          number: "pg/int4@1",
          status: "pg/text@1",
        })
        .build()
    )
    if (!current) return null
    const values = await tx.query(
      tx.raw.sql`
        SELECT ev.value, r.action, r.value AS review_value, r.carried_from_review_id
        FROM extracted_values ev
        LEFT JOIN LATERAL (
          SELECT action, value, carried_from_review_id FROM reviews
          WHERE value_id = ev.id ORDER BY id DESC LIMIT 1
        ) r ON true
        WHERE ev.version_id = ${current.id}`
        .returnsRow({
          value: nullableText,
          action: nullableText,
          review_value: nullableText,
          carried_from_review_id: nullableInt,
        })
        .build()
    )
    return {
      version: current.number,
      status: oneOf(VERSION_STATUSES, current.status),
      ...progressOf(values),
    }
  })

// `number` null means the current version.
export const getDocumentView = (
  documentId: string,
  number: number | null = null
): Promise<DocumentView | null> =>
  snapshot(async (tx) => {
    const versions = await tx.query(
      tx.raw.sql`
      SELECT d.type, d.title, v.id, v.number, v.status, v.error, v.created_at, (SELECT max(finished_at) FROM extraction_attempts
               WHERE version_id = v.id AND outcome = 'succeeded') AS extracted_at,
             v.text, v.text_sha256, (v.status = 'extracting' AND v.lease_until < now()) AS stalled
      FROM documents d JOIN versions v ON v.document_id = d.id
      WHERE d.id = ${documentId} ORDER BY v.number`
        .returnsRow({
          type: "pg/text@1",
          title: "pg/text@1",
          id: "pg/text@1",
          number: "pg/int4@1",
          status: "pg/text@1",
          error: nullableText,
          created_at: "pg/timestamptz-date@1",
          extracted_at: nullableDate,
          text: nullableText,
          text_sha256: nullableText,
          stalled: nullableBool,
        })
        .build()
    )
    const current = versions.at(-1)
    const version =
      number === null ? current : versions.find((v) => v.number === number)
    if (!current || !version) return null

    const rows = await tx.query(
      tx.raw.sql`
      SELECT ev.id, ev.field, ev.type, ev.value, ev.quote, ev.gap_reason, ev.change,
             r.action, r.value AS review_value, r.note, r.carried_from_review_id, r.created_at AS reviewed_at,
             pv.value AS prev_value, pv.quote AS prev_quote, pvv.number AS prev_number,
             pr.action AS prev_action, pr.value AS prev_review_value, pr.note AS prev_note
      FROM extracted_values ev
      LEFT JOIN LATERAL (
        SELECT action, value, note, carried_from_review_id, created_at FROM reviews
        WHERE value_id = ev.id ORDER BY id DESC LIMIT 1
      ) r ON true
      LEFT JOIN extracted_values pv ON pv.id = ev.previous_value_id
      LEFT JOIN versions pvv ON pvv.id = pv.version_id
      LEFT JOIN LATERAL (
        SELECT action, value, note FROM reviews WHERE value_id = pv.id ORDER BY id DESC LIMIT 1
      ) pr ON true
      WHERE ev.version_id = ${version.id}`
        .returnsRow({
          id: "pg/text@1",
          field: "pg/text@1",
          type: "pg/text@1",
          value: nullableText,
          quote: nullableText,
          gap_reason: nullableText,
          change: "pg/text@1",
          action: nullableText,
          review_value: nullableText,
          note: nullableText,
          carried_from_review_id: nullableInt,
          reviewed_at: nullableDate,
          prev_value: nullableText,
          prev_quote: nullableText,
          prev_number: nullableInt,
          prev_action: nullableText,
          prev_review_value: nullableText,
          prev_note: nullableText,
        })
        .build()
    )

    const type = oneOf(DOCUMENT_TYPES, version.type)
    const order = EXPECTED_FIELDS[type].map((f) => f.field)
    const values: ValueView[] = rows
      .map((r) => {
        const review = latest(
          r.action,
          r.review_value,
          r.carried_from_review_id
        )
        const prevReview = latest(r.prev_action, r.prev_review_value, null)
        return {
          id: r.id,
          field: r.field,
          type: oneOf(FIELD_TYPES, r.type),
          extracted: {
            value: r.value,
            quote: r.quote,
            gapReason: r.gap_reason,
          },
          effectiveValue: effectiveValue(r.value, review),
          status: reviewStatus(review),
          // The review and its timestamp come from the same row.
          review: review &&
            r.reviewed_at && {
              action: review.action,
              value: review.value,
              note: r.note,
              carried: review.carriedFromReviewId !== null,
              at: r.reviewed_at.toISOString(),
            },
          change: oneOf(VALUE_CHANGES, r.change),
          highlight:
            r.quote && version.text ? locate(r.quote, version.text) : null,
          previous:
            r.prev_number === null
              ? null
              : {
                  version: r.prev_number,
                  value: r.prev_value,
                  quote: r.prev_quote,
                  effectiveValue: effectiveValue(r.prev_value, prevReview),
                  review: prevReview && {
                    action: prevReview.action,
                    value: prevReview.value,
                    note: r.prev_note,
                  },
                },
        }
      })
      .toSorted((a, b) => order.indexOf(a.field) - order.indexOf(b.field))

    const previousExtracted = versions.findLast(
      (v) => v.number < version.number && v.status === "extracted"
    )
    return {
      id: documentId,
      type,
      title: version.title,
      version: {
        number: version.number,
        status: oneOf(VERSION_STATUSES, version.status),
        stalled: version.stalled === true,
        error: version.error,
        createdAt: version.created_at.toISOString(),
        extractedAt: version.extracted_at?.toISOString() ?? null,
        isCurrent: version.id === current.id,
        textUnchangedFrom:
          previousExtracted &&
          version.text_sha256 !== null &&
          previousExtracted.text_sha256 === version.text_sha256
            ? previousExtracted.number
            : null,
      },
      versions: versions.map((v) => ({
        number: v.number,
        status: oneOf(VERSION_STATUSES, v.status),
      })),
      text: version.text,
      values,
      progress: progressOf(rows),
    }
  })

export type ReviewResult =
  | { result: "created"; documentId: string; number: number }
  | { result: "unchanged"; documentId: string; number: number }
  | { result: "not_found" }
  | { result: "not_current" }
  | { result: "invalid_value"; type: FieldType }

// Reviews serialize with uploads on the document row: a review can't land on
// a version that a committed upload has already replaced. Reviews of one value
// also serialize on its row, so the second click of a double click sees the first.
export async function addReview(
  valueId: string,
  input: ReviewInput
): Promise<ReviewResult> {
  return db.transaction(async (tx) => {
    const [row] = await tx.query(
      tx.raw.sql`
        SELECT ev.type, ev.value, v.document_id, v.number
        FROM extracted_values ev JOIN versions v ON v.id = ev.version_id
        WHERE ev.id = ${valueId}
        FOR NO KEY UPDATE OF ev`
        .returnsRow({
          type: "pg/text@1",
          value: nullableText,
          document_id: "pg/text@1",
          number: "pg/int4@1",
        })
        .build()
    )
    if (!row) return { result: "not_found" }
    await tx.query(
      tx.raw
        .sql`SELECT id FROM documents WHERE id = ${row.document_id} FOR SHARE`
        .returnsRow({ id: "pg/text@1" })
        .build()
    )
    const [current] = await tx.query(
      tx.raw
        .sql`SELECT max(number) AS number FROM versions WHERE document_id = ${row.document_id}`
        .returnsRow({ number: "pg/int4@1" })
        .build()
    )
    if (current?.number !== row.number) return { result: "not_current" }

    const type = oneOf(FIELD_TYPES, row.type)
    // Every review stores the value it asserts; an approval asserts the extracted one.
    const value =
      input.action === "approve" ? row.value : canonicalize(type, input.value)
    if (input.action === "correct" && value === null)
      return { result: "invalid_value", type }
    const note = input.note?.trim() ? input.note.trim() : null
    if (input.action === "approve") {
      const [last] = await tx.query(
        tx.raw.sql`
          SELECT action, value, note, carried_from_review_id FROM reviews
          WHERE value_id = ${valueId} ORDER BY id DESC LIMIT 1`
          .returnsRow({
            action: "pg/text@1",
            value: nullableText,
            note: nullableText,
            carried_from_review_id: nullableInt,
          })
          .build()
      )
      // Repeating the latest approval asserts nothing new. A carried approval is
      // not a repeat: approving it confirms the value on this version.
      if (
        last?.action === "approve" &&
        last.carried_from_review_id === null &&
        last.value === value &&
        last.note === note
      ) {
        return {
          result: "unchanged",
          documentId: row.document_id,
          number: row.number,
        }
      }
    }
    await tx.execute(
      tx.raw.sql`
        INSERT INTO reviews (value_id, action, value, note)
        VALUES (${valueId}, ${input.action}, ${textParam(value)}, ${textParam(note)})`
        .affectedCount()
        .build()
    )
    return {
      result: "created",
      documentId: row.document_id,
      number: row.number,
    }
  })
}
