import type { DocumentType } from "@workspace/core"

import { db } from "./prisma/db.ts"
import type { VersionStatus } from "./versions.ts"

export type VersionRef = {
  id: string
  documentId: string
  number: number
  status: VersionStatus
  attempt: number
}

const versionRow = {
  id: "pg/text@1",
  document_id: "pg/text@1",
  number: "pg/int4@1",
  status: "pg/text@1",
  attempt: "pg/int4@1",
} as const

const toRef = (r: Record<keyof typeof versionRow, unknown>): VersionRef => ({
  id: r.id as string,
  documentId: r.document_id as string,
  number: r.number as number,
  status: r.status as VersionStatus,
  attempt: r.attempt as number,
})

export type NewPdf = { pdf: Uint8Array; sha256: string }

export async function createDocument(
  input: { type: DocumentType; title: string } & NewPdf
): Promise<VersionRef> {
  return db.transaction(async (tx) => {
    const [doc] = await tx.query(
      tx.raw
        .sql`INSERT INTO documents (type, title) VALUES (${input.type}, ${input.title}) RETURNING id`
        .returnsRow({ id: "pg/text@1" })
        .build()
    )
    const [version] = await tx.query(
      tx.raw.sql`
        INSERT INTO versions (document_id, number, status, pdf, sha256)
        VALUES (${doc!.id}, 1, 'queued', ${input.pdf}, ${input.sha256})
        RETURNING id, document_id, number, status, attempt`
        .returnsRow(versionRow)
        .build()
    )
    return toRef(version!)
  })
}

// Seeding is plain SQL: the worker's boot sweep enqueues whatever is queued.
export async function seedDocument(
  input: { id: string; type: DocumentType; title: string } & NewPdf
): Promise<boolean> {
  return db.transaction(async (tx) => {
    const [doc] = await tx.query(
      tx.raw.sql`
        INSERT INTO documents (id, type, title) VALUES (${input.id}, ${input.type}, ${input.title})
        ON CONFLICT (id) DO NOTHING RETURNING id`
        .returnsRow({ id: "pg/text@1" })
        .build()
    )
    if (!doc) return false
    await tx.execute(
      tx.raw.sql`
        INSERT INTO versions (document_id, number, status, pdf, sha256)
        VALUES (${input.id}, 1, 'queued', ${input.pdf}, ${input.sha256})`
        .affectedCount()
        .build()
    )
    return true
  })
}

export type AddVersionResult =
  | { duplicate: false; version: VersionRef }
  | { duplicate: true; version: VersionRef }

// Uploads serialize on the document row, so version numbers and supersession
// can't race, and a review can't land on the old version once this commits.
export async function addVersion(
  documentId: string,
  input: NewPdf
): Promise<AddVersionResult | null> {
  return db.transaction(async (tx) => {
    const [doc] = await tx.query(
      tx.raw
        .sql`SELECT id FROM documents WHERE id = ${documentId} FOR NO KEY UPDATE`
        .returnsRow({ id: "pg/text@1" })
        .build()
    )
    if (!doc) return null
    const [current] = await tx.query(
      tx.raw.sql`
        SELECT id, document_id, number, status, attempt, sha256 FROM versions
        WHERE document_id = ${documentId} ORDER BY number DESC LIMIT 1`
        .returnsRow({ ...versionRow, sha256: "pg/text@1" })
        .build()
    )
    // Only the current version counts, so re-uploading older bytes still works as a revert.
    if (current && current.sha256 === input.sha256) {
      return { duplicate: true, version: toRef(current) }
    }
    await tx.execute(
      tx.raw.sql`
        UPDATE versions SET status = 'superseded', lease_until = NULL
        WHERE document_id = ${documentId} AND status IN ('queued', 'extracting')`
        .affectedCount()
        .build()
    )
    const [version] = await tx.query(
      tx.raw.sql`
        INSERT INTO versions (document_id, number, status, pdf, sha256)
        VALUES (${documentId}, ${((current?.number as number | undefined) ?? 0) + 1}, 'queued',
                ${input.pdf}, ${input.sha256})
        RETURNING id, document_id, number, status, attempt`
        .returnsRow(versionRow)
        .build()
    )
    return { duplicate: false, version: toRef(version!) }
  })
}

export type RetryResult =
  | { result: "queued"; version: VersionRef }
  | { result: "noop"; version: VersionRef }
  | { result: "conflict"; version: VersionRef }

export async function retryCurrent(
  documentId: string
): Promise<RetryResult | null> {
  return db.transaction(async (tx) => {
    const [current] = await tx.query(
      tx.raw.sql`
        SELECT v.id, v.document_id, v.number, v.status, v.attempt FROM versions v
        WHERE v.document_id = ${documentId} ORDER BY v.number DESC LIMIT 1
        FOR NO KEY UPDATE`
        .returnsRow(versionRow)
        .build()
    )
    if (!current) return null
    const version = toRef(current)
    if (version.status === "queued" || version.status === "extracting") {
      return { result: "noop", version }
    }
    if (version.status !== "failed") return { result: "conflict", version }
    await tx.execute(
      tx.raw.sql`
        UPDATE versions SET status = 'queued', error = NULL, lost_leases = 0
        WHERE id = ${version.id} AND status = 'failed'`
        .affectedCount()
        .build()
    )
    return { result: "queued", version: { ...version, status: "queued" } }
  })
}
