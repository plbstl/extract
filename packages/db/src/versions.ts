import {
  decideCarryOver,
  DOCUMENT_TYPES,
  REVIEW_ACTIONS,
  type DocumentType,
  type FieldType,
  type PreviousValue,
} from "@workspace/core"

import { param } from "@prisma/orm-postgres/relational-core/expression"

import { db } from "./prisma/db.ts"
import { oneOf } from "./rows.ts"

// Bare interpolations infer their codec from the value, which null has none of.
const textParam = (value: string | null) =>
  param(value, { codecId: "pg/text@1" })
const jsonParam = (value: unknown) =>
  param(value ?? null, { codecId: "pg/jsonb@1" })

// The version state machine (docs/architecture.md §2). Every write a worker makes
// to `versions` after its claim carries the fence `id = $v AND attempt = $a AND
// status = 'extracting'`. Attempt records are keyed by (version, attempt) and
// only a running one is closed, so a fenced-out worker can't rewrite them either.

export const LEASE_SECONDS = 30
export const MAX_LOST_LEASES = 3

export type Claim = {
  versionId: string
  attempt: number
  documentId: string
  documentType: DocumentType
  number: number
  pdf: Uint8Array
  text: string | null
}

export async function claim(
  versionId: string,
  model: string
): Promise<Claim | null> {
  return db.transaction(async (tx) => {
    const [claimed] = await tx.query(
      tx.raw.sql`
        UPDATE versions
        SET status = 'extracting', attempt = attempt + 1,
            lease_until = now() + make_interval(secs => ${LEASE_SECONDS})
        WHERE id = ${versionId} AND status = 'queued'
        RETURNING attempt`
        .returnsRow({ attempt: "pg/int4@1" })
        .build()
    )
    if (!claimed) return null
    const [row] = await tx.query(
      tx.raw.sql`
        SELECT v.document_id, d.type, v.number, v.pdf, v.text
        FROM versions v JOIN documents d ON d.id = v.document_id
        WHERE v.id = ${versionId}`
        .returnsRow({
          document_id: "pg/text@1",
          type: "pg/text@1",
          number: "pg/int4@1",
          pdf: "pg/bytea@1",
          text: { codecId: "pg/text@1", nullable: true },
        })
        .build()
    )
    // Throwing rolls the claim back, so the version stays queued.
    if (!row) throw new Error(`claimed version ${versionId} has no row`)
    await tx.execute(
      tx.raw.sql`
        INSERT INTO extraction_attempts (version_id, attempt, model, outcome)
        VALUES (${versionId}, ${claimed.attempt}, ${model}, 'running')`
        .affectedCount()
        .build()
    )
    return {
      versionId,
      attempt: claimed.attempt,
      documentId: row.document_id,
      documentType: oneOf(DOCUMENT_TYPES, row.type),
      number: row.number,
      pdf: row.pdf,
      text: row.text,
    }
  })
}

// Written once: a retry validates against the same string the reviewer reads.
export async function saveText(
  versionId: string,
  attempt: number,
  text: string,
  textSha256: string
): Promise<boolean> {
  const { affectedRows } = await db.execute(
    db.raw.sql`
      UPDATE versions SET text = ${text}, text_sha256 = ${textSha256}
      WHERE id = ${versionId} AND attempt = ${attempt}
        AND status = 'extracting' AND text IS NULL`
      .affectedCount()
      .build()
  )
  return affectedRows === 1
}

export async function heartbeat(
  versionId: string,
  attempt: number
): Promise<boolean> {
  const { affectedRows } = await db.execute(
    db.raw.sql`
      UPDATE versions SET lease_until = now() + make_interval(secs => ${LEASE_SECONDS})
      WHERE id = ${versionId} AND attempt = ${attempt} AND status = 'extracting'`
      .affectedCount()
      .build()
  )
  return affectedRows === 1
}

export async function recordPrompt(
  versionId: string,
  attempt: number,
  prompt: unknown
): Promise<void> {
  await db.execute(
    db.raw.sql`
      UPDATE extraction_attempts SET prompt = ${jsonParam(prompt)}
      WHERE version_id = ${versionId} AND attempt = ${attempt}`
      .affectedCount()
      .build()
  )
}

export type ExtractedValueInput = {
  field: string
  type: FieldType
  value: string | null
  quote: string | null
  gapReason: string | null
}

// One transaction: values, carried reviews, status and the attempt record land
// together or not at all. Returns false when the fence rejects a stale worker.
export async function commitExtraction(
  versionId: string,
  attempt: number,
  values: ExtractedValueInput[],
  response: unknown
): Promise<boolean> {
  const committed = await db.transaction(async (tx) => {
    const [version] = await tx.query(
      tx.raw.sql`
        SELECT document_id, number, text FROM versions
        WHERE id = ${versionId} AND attempt = ${attempt} AND status = 'extracting'
        FOR NO KEY UPDATE`
        .returnsRow({
          document_id: "pg/text@1",
          number: "pg/int4@1",
          text: { codecId: "pg/text@1", nullable: true },
        })
        .build()
    )
    if (!version) return false
    // saveText runs before any model call; carry-over against "" would mark
    // every value changed and drop every review.
    if (version.text === null)
      throw new Error(`version ${versionId} has no text to commit against`)

    const previousRows = await tx.query(
      tx.raw.sql`
        SELECT ev.id, ev.field, ev.value, ev.quote,
               r.id AS review_id, r.action, r.value AS review_value, r.note
        FROM extracted_values ev
        LEFT JOIN LATERAL (
          SELECT id, action, value, note FROM reviews
          WHERE value_id = ev.id ORDER BY id DESC LIMIT 1
        ) r ON true
        WHERE ev.version_id = (
          SELECT id FROM versions
          WHERE document_id = ${version.document_id} AND number < ${version.number}
            AND status = 'extracted'
          ORDER BY number DESC LIMIT 1
        )`
        .returnsRow({
          id: "pg/text@1",
          field: "pg/text@1",
          value: { codecId: "pg/text@1", nullable: true },
          quote: { codecId: "pg/text@1", nullable: true },
          review_id: { codecId: "pg/int4@1", nullable: true },
          action: { codecId: "pg/text@1", nullable: true },
          review_value: { codecId: "pg/text@1", nullable: true },
          note: { codecId: "pg/text@1", nullable: true },
        })
        .build()
    )
    const previous: PreviousValue[] | null =
      previousRows.length === 0
        ? null
        : previousRows.map((r) => ({
            id: r.id,
            field: r.field,
            value: r.value,
            quote: r.quote,
            latestReview:
              r.review_id === null || r.action === null
                ? null
                : {
                    id: r.review_id,
                    action: oneOf(REVIEW_ACTIONS, r.action),
                    value: r.review_value,
                    note: r.note,
                  },
          }))

    const decisions = decideCarryOver(version.text, values, previous)
    const rows = values.map((value, i) => {
      const decision = decisions[i]!
      return {
        field: value.field,
        type: value.type,
        value: value.value,
        quote: value.quote,
        gap_reason: value.gapReason,
        previous_value_id: decision.previousValueId,
        change: decision.change,
        carry_review_id: decision.carry?.id ?? null,
        carry_action: decision.carry?.action ?? null,
        carry_value: decision.carry?.value ?? null,
        carry_note: decision.carry?.note ?? null,
      }
    })
    // One statement: the values and the reviews they carry over land together.
    await tx.execute(
      tx.raw.sql`
        WITH input AS (
          SELECT * FROM jsonb_to_recordset(${jsonParam(rows)}) AS x(
            field text, type text, value text, quote text, gap_reason text,
            previous_value_id text, change text, carry_review_id int,
            carry_action text, carry_value text, carry_note text)
        ), inserted AS (
          INSERT INTO extracted_values
            (version_id, field, type, value, quote, gap_reason, previous_value_id, change)
          SELECT ${versionId}, field, type, value, quote, gap_reason, previous_value_id, change
          FROM input
          RETURNING id, field
        )
        INSERT INTO reviews (value_id, action, value, note, carried_from_review_id)
        SELECT inserted.id, input.carry_action, input.carry_value, input.carry_note, input.carry_review_id
        FROM inserted JOIN input ON input.field = inserted.field
        WHERE input.carry_review_id IS NOT NULL`
        .affectedCount()
        .build()
    )
    await tx.execute(
      tx.raw.sql`
        UPDATE versions SET status = 'extracted', lease_until = NULL, error = NULL
        WHERE id = ${versionId} AND attempt = ${attempt} AND status = 'extracting'`
        .affectedCount()
        .build()
    )
    await finishAttempt(tx, versionId, attempt, "succeeded", null, response)
    return true
  })
  if (!committed) await discardAttempt(versionId, attempt)
  return committed
}

type Executor = Pick<typeof db, "execute" | "raw">

// Only a running record is closed: whoever fenced the worker out (the sweep, a
// release, an upload) has already closed it with the real reason.
async function finishAttempt(
  q: Executor,
  versionId: string,
  attempt: number,
  outcome: "succeeded" | "discarded",
  error: string | null,
  response: unknown
) {
  await q.execute(
    q.raw.sql`
      UPDATE extraction_attempts
      SET outcome = ${outcome}, error = ${textParam(error)}, finished_at = now(),
          response = COALESCE(${jsonParam(response)}, response)
      WHERE version_id = ${versionId} AND attempt = ${attempt} AND outcome = 'running'`
      .affectedCount()
      .build()
  )
}

const discardAttempt = (versionId: string, attempt: number) =>
  finishAttempt(
    db,
    versionId,
    attempt,
    "discarded",
    "superseded or fenced out",
    undefined
  )

// A failure is a state: visible, with its reason, and retryable. One statement,
// like the release and the sweep, so the version and its attempt record can't
// disagree if Postgres goes away halfway.
export async function failAttempt(
  versionId: string,
  attempt: number,
  error: string,
  response?: unknown
): Promise<boolean> {
  const failed = await db.query(
    db.raw.sql`
      WITH failed AS (
        UPDATE versions SET status = 'failed', error = ${error}, lease_until = NULL
        WHERE id = ${versionId} AND attempt = ${attempt} AND status = 'extracting'
        RETURNING id, attempt
      ), closed AS (
        UPDATE extraction_attempts a
        SET outcome = 'failed', error = ${error}, finished_at = now(),
            response = COALESCE(${jsonParam(response)}, a.response)
        FROM failed f
        WHERE a.version_id = f.id AND a.attempt = f.attempt AND a.outcome = 'running'
      )
      SELECT id FROM failed`
      .returnsRow({ id: "pg/text@1" })
      .build()
  )
  if (failed.length === 1) return true
  await discardAttempt(versionId, attempt)
  return false
}

// Graceful shutdown hands the version back at once instead of waiting out the lease.
// One statement, like the sweep: Postgres may be shutting down alongside the
// worker, and a half-applied release would leave the attempt record `running`.
// False when the fence no longer matches, so there is nothing to hand back.
export async function releaseLease(
  versionId: string,
  attempt: number
): Promise<boolean> {
  const released = await db.query(
    db.raw.sql`
      WITH released AS (
        UPDATE versions SET status = 'queued', lease_until = NULL
        WHERE id = ${versionId} AND attempt = ${attempt} AND status = 'extracting'
        RETURNING id, attempt
      ), abandoned AS (
        UPDATE extraction_attempts a
        SET outcome = 'abandoned', error = 'worker shut down', finished_at = now()
        FROM released r
        WHERE a.version_id = r.id AND a.attempt = r.attempt AND a.outcome = 'running'
      )
      SELECT id FROM released`
      .returnsRow({ id: "pg/text@1" })
      .build()
  )
  return released.length === 1
}

export type Sweep = {
  requeued: string[]
  failed: string[]
  queued: { versionId: string; attempt: number }[]
}

// Expired leases go back to the queue, and the third lost lease fails the version
// so a PDF that crashes the worker can't loop. Then every queued version is
// returned for (re-)enqueueing; BullMQ drops adds whose jobId it still holds.
export async function sweep(): Promise<Sweep> {
  // One statement, so the version and its attempt record can't disagree.
  const expired = await db.query(
    db.raw.sql`
      WITH expired AS (
        UPDATE versions
        SET lost_leases = lost_leases + 1, lease_until = NULL,
            status = CASE WHEN lost_leases + 1 >= ${MAX_LOST_LEASES} THEN 'failed' ELSE 'queued' END,
            error = CASE WHEN lost_leases + 1 >= ${MAX_LOST_LEASES}
                         THEN ${`worker lost this version ${MAX_LOST_LEASES} times`} ELSE error END
        WHERE status = 'extracting' AND lease_until < now()
        RETURNING id, attempt, status
      ), abandoned AS (
        UPDATE extraction_attempts a
        SET outcome = 'abandoned', error = 'lease expired', finished_at = now()
        FROM expired e
        WHERE a.version_id = e.id AND a.attempt = e.attempt AND a.outcome = 'running'
      )
      SELECT id, attempt, status FROM expired`
      .returnsRow({
        id: "pg/text@1",
        attempt: "pg/int4@1",
        status: "pg/text@1",
      })
      .build()
  )
  const queued = await db.query(
    db.raw
      .sql`SELECT id, attempt FROM versions WHERE status = 'queued' ORDER BY created_at`
      .returnsRow({ id: "pg/text@1", attempt: "pg/int4@1" })
      .build()
  )
  return {
    requeued: expired.filter((r) => r.status === "queued").map((r) => r.id),
    failed: expired.filter((r) => r.status === "failed").map((r) => r.id),
    queued: queued.map((r) => ({ versionId: r.id, attempt: r.attempt })),
  }
}
