// Polling and lease steps are sequential by design.
/* oxlint-disable no-await-in-loop */
import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { setTimeout as sleep } from "node:timers/promises"
import { createNodeRedisClient, Queue, Worker } from "bullmq"
import { createClient } from "redis"
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest"

import {
  extractionJobId,
  MAX_TEXT_CHARS,
  type ExtractionJob,
  type ModelField,
} from "@workspace/core"
import {
  addVersion,
  claim,
  commitExtraction,
  createDocument,
  db,
  failAttempt,
  releaseLease,
  retryCurrent,
  sweep,
} from "@workspace/db"

import type { Extractor } from "./extract.ts"
import { parsePdf } from "./parse.ts"
import { processVersion } from "./process.ts"
import { sweepOnce } from "./sweeper.ts"

const QUEUE = "extraction-test"
const pdf = (name: string) =>
  new Uint8Array(
    readFileSync(
      new URL(`../../../fixtures/documents/${name}.pdf`, import.meta.url)
    )
  )
const sha256 = (bytes: Uint8Array) =>
  createHash("sha256").update(bytes).digest("hex")

const field = (value: string | null, quote: string | null): ModelField => ({
  value,
  quote,
  reason: null,
})
const INVOICE_V1: Record<string, ModelField> = {
  invoice_number: field("INV-2025-0847", "Invoice Number: INV-2025-0847"),
  issue_date: field("2025-09-14", "Issue Date: 2025-09-14"),
  due_date: field("2025-10-14", "Due Date: 2025-10-14"),
  vendor_name: field(
    "MERIDIAN OFFICE SUPPLIES LLC",
    "MERIDIAN OFFICE SUPPLIES LLC"
  ),
  total_amount: field("5230.29", "Total Due: $5,230.29"),
}
const INVOICE_V2: Record<string, ModelField> = {
  ...INVOICE_V1,
  due_date: field("2025-11-13", "Due Date: 2025-11-13"),
  vendor_name: field(
    "Meridian Office Supplies LLC",
    "MERIDIAN OFFICE SUPPLIES LLC"
  ),
  total_amount: field("6126.45", "Total Due: $6,126.45"),
}

const fake =
  (overrides: Record<string, ModelField> = {}): Extractor =>
  async (_type, text, _signal, withTitle) => {
    const revised = text.includes("INVOICE (REVISED)")
    return {
      prompt: { fake: true },
      response: { fake: true },
      fields: { ...(revised ? INVOICE_V2 : INVOICE_V1), ...overrides },
      title: withTitle
        ? revised
          ? "Revised invoice"
          : "Meridian invoice"
        : null,
      ok: true,
    }
  }
const deps = (extract: Extractor = fake()) => ({
  model: "fake",
  extract,
  parse: parsePdf,
})

const one = async <T>(rows: PromiseLike<T[]>) => (await rows)[0]!
const versionState = (id: string) =>
  one(
    db.query(
      db.raw
        .sql`SELECT status, attempt, lost_leases, error FROM versions WHERE id = ${id}`
        .returnsRow({
          status: "pg/text@1",
          attempt: "pg/int4@1",
          lost_leases: "pg/int4@1",
          error: { codecId: "pg/text@1", nullable: true },
        })
        .build()
    )
  )
const titleOf = (id: string) =>
  one(
    db.query(
      db.raw.sql`SELECT title, untitled FROM documents WHERE id = ${id}`
        .returnsRow({ title: "pg/text@1", untitled: "pg/bool@1" })
        .build()
    )
  )
const valuesOf = (id: string) =>
  db.query(
    db.raw.sql`
      SELECT ev.field, ev.value, ev.gap_reason, ev.change,
             (SELECT count(*)::int FROM reviews r WHERE r.value_id = ev.id AND r.carried_from_review_id IS NOT NULL) AS carried
      FROM extracted_values ev WHERE ev.version_id = ${id} ORDER BY ev.field`
      .returnsRow({
        field: "pg/text@1",
        value: { codecId: "pg/text@1", nullable: true },
        gap_reason: { codecId: "pg/text@1", nullable: true },
        change: "pg/text@1",
        carried: "pg/int4@1",
      })
      .build()
  )
const attemptsOf = (id: string) =>
  db.query(
    db.raw.sql`
      SELECT attempt, outcome, error FROM extraction_attempts
      WHERE version_id = ${id} ORDER BY attempt`
      .returnsRow({
        attempt: "pg/int4@1",
        outcome: "pg/text@1",
        error: { codecId: "pg/text@1", nullable: true },
      })
      .build()
  )
const expireLease = (id: string) =>
  db.execute(
    db.raw
      .sql`UPDATE versions SET lease_until = now() - interval '1 second' WHERE id = ${id}`
      .affectedCount()
      .build()
  )
const newInvoice = (untitled = false) =>
  createDocument({
    type: "invoice",
    title: "Invoice",
    untitled,
    pdf: pdf("invoice-001"),
    sha256: sha256(pdf("invoice-001")),
  })

async function waitFor(check: () => Promise<boolean>, timeoutMs = 15_000) {
  const until = Date.now() + timeoutMs
  while (Date.now() < until) {
    if (await check()) return
    await sleep(100)
  }
  throw new Error("timed out waiting for the condition")
}

const redis = createClient({ url: process.env["REDIS_URL"] })
let queue: Queue
const workers: Worker[] = []
const startWorker = (
  handle: (job: { data: ExtractionJob }) => Promise<unknown>
) => {
  const worker = new Worker<ExtractionJob>(QUEUE, handle, {
    connection: createNodeRedisClient(redis),
  })
  workers.push(worker)
  return worker
}

beforeAll(async () => {
  await redis.connect()
  queue = new Queue(QUEUE, { connection: createNodeRedisClient(redis) })
})

beforeEach(async () => {
  await Promise.all(workers.splice(0).map((w) => w.close(true)))
  // Db 1 only, never FLUSHALL: that would wipe every database, the dev queue included.
  await redis.flushDb()
  await db.execute(
    db.raw
      .sql`TRUNCATE documents, versions, extraction_attempts, extracted_values, reviews RESTART IDENTITY CASCADE`
      .affectedCount()
      .build()
  )
})

afterAll(async () => {
  await Promise.all(workers.map((w) => w.close(true)))
  await queue.close()
  await redis.close()
  await db.close()
})

describe("processVersion", () => {
  it("extracts a version once when its job is delivered twice", async () => {
    const v = await newInvoice()
    const outcomes = await Promise.all([
      processVersion(v.id, deps()),
      processVersion(v.id, deps()),
    ])
    expect(outcomes.toSorted()).toEqual(["extracted", "skipped"])
    expect(await valuesOf(v.id)).toHaveLength(5)
  })

  it("leaves a version queued when its job arrives after SIGTERM", async () => {
    const v = await newInvoice()
    const shutdown = new AbortController()
    shutdown.abort()
    expect(
      await processVersion(v.id, { ...deps(), shutdown: shutdown.signal })
    ).toBe("skipped")
    expect(await versionState(v.id)).toMatchObject({
      status: "queued",
      attempt: 0,
    })
    expect(await attemptsOf(v.id)).toEqual([])
  })

  it("fails a version whose text is over the limit without calling the model", async () => {
    const v = await newInvoice()
    let called = false
    const outcome = await processVersion(v.id, {
      model: "fake",
      extract: async (...args) => {
        called = true
        return fake()(...args)
      },
      parse: async () => "x".repeat(MAX_TEXT_CHARS + 1),
    })
    expect(outcome).toBe("failed")
    expect(called).toBe(false)
    expect((await versionState(v.id)).error).toMatch(/^the text is too long/)
    expect(await attemptsOf(v.id)).toEqual([
      {
        attempt: 1,
        outcome: "failed",
        error: expect.stringMatching(/^the text is too long/),
      },
    ])
  })

  it("fails an attempt at its deadline and keeps the prompt it sent", async () => {
    const v = await newInvoice()
    const outcome = await processVersion(v.id, {
      ...deps(async (_type, _text, signal) => {
        await new Promise((resolve) =>
          signal.addEventListener("abort", resolve, { once: true })
        )
        return {
          prompt: { sent: true },
          response: null,
          ok: false,
          error: "aborted",
        }
      }),
      deadlineMs: 50,
    })
    expect(outcome).toBe("failed")
    expect((await versionState(v.id)).error).toMatch(/deadline/)
    const [record] = await db.query(
      db.raw
        .sql`SELECT outcome, prompt FROM extraction_attempts WHERE version_id = ${v.id}`
        .returnsRow({
          outcome: "pg/text@1",
          prompt: { codecId: "pg/jsonb@1", nullable: true },
        })
        .build()
    )
    expect(record).toEqual({ outcome: "failed", prompt: { sent: true } })
  })

  it("reports a parse failure as discarded once a newer version took over", async () => {
    const v1 = await newInvoice()
    const v2pdf = pdf("invoice-001.v2")
    const outcome = await processVersion(v1.id, {
      ...deps(),
      parse: async () => {
        await addVersion(v1.documentId, { pdf: v2pdf, sha256: sha256(v2pdf) })
        throw new Error("unreadable")
      },
    })
    expect(outcome).toBe("discarded")
    expect((await versionState(v1.id)).status).toBe("superseded")
  })

  it("skips the model call when a newer version takes over during the parse", async () => {
    const v1 = await newInvoice()
    const v2pdf = pdf("invoice-001.v2")
    let called = false
    const outcome = await processVersion(v1.id, {
      model: "fake",
      extract: async (...args) => {
        called = true
        return fake()(...args)
      },
      parse: async (bytes) => {
        await addVersion(v1.documentId, { pdf: v2pdf, sha256: sha256(v2pdf) })
        return parsePdf(bytes)
      },
    })
    expect(outcome).toBe("discarded")
    expect(called).toBe(false)
  })

  it("titles an untitled document from its first extraction only", async () => {
    const titled = await newInvoice()
    await processVersion(titled.id, deps())
    expect(await titleOf(titled.documentId)).toEqual({
      title: "Invoice",
      untitled: false,
    })

    const v1 = await newInvoice(true)
    expect(await processVersion(v1.id, deps())).toBe("extracted")
    expect(await titleOf(v1.documentId)).toEqual({
      title: "Meridian invoice",
      untitled: false,
    })
    const v2pdf = pdf("invoice-001.v2")
    const added = await addVersion(v1.documentId, {
      pdf: v2pdf,
      sha256: sha256(v2pdf),
    })
    await processVersion(added!.version.id, deps())
    expect((await titleOf(v1.documentId)).title).toBe("Meridian invoice")
  })

  it("stores a fabricated quote as a gap, never the value", async () => {
    const v = await newInvoice()
    const extract = fake({
      total_amount: field("9999.00", "Total Due: $9,999.00"),
    })
    expect(await processVersion(v.id, deps(extract))).toBe("extracted")
    const total = (await valuesOf(v.id)).find(
      (r) => r.field === "total_amount"
    )!
    expect(total.value).toBeNull()
    expect(total.gap_reason).toMatch(/^quote_not_found:/)
  })

  it("carries reviews to the revised invoice and brings back exactly the two changed fields", async () => {
    const v1 = await newInvoice()
    await processVersion(v1.id, deps())
    await db.execute(
      db.raw.sql`INSERT INTO reviews (value_id, action, value)
                 SELECT id, 'approve', value FROM extracted_values WHERE version_id = ${v1.id}`
        .affectedCount()
        .build()
    )
    const v2pdf = pdf("invoice-001.v2")
    const added = await addVersion(v1.documentId, {
      pdf: v2pdf,
      sha256: sha256(v2pdf),
    })
    expect(await processVersion(added!.version.id, deps())).toBe("extracted")
    const rows = await valuesOf(added!.version.id)
    expect(
      rows.filter((r) => r.change === "changed").map((r) => r.field)
    ).toEqual(["due_date", "total_amount"])
    expect(rows.filter((r) => r.carried === 1).map((r) => r.field)).toEqual([
      "invoice_number",
      "issue_date",
      "vendor_name",
    ])
    // The same file again is a duplicate, not a third version.
    expect(
      await addVersion(v1.documentId, { pdf: v2pdf, sha256: sha256(v2pdf) })
    ).toMatchObject({ duplicate: true, version: { number: 2 } })
  })
})

describe("fencing and leases", () => {
  it("discards a stale commit once a newer version supersedes it", async () => {
    const v1 = await newInvoice()
    const claimed = await claim(v1.id, "fake")
    const v2pdf = pdf("invoice-001.v2")
    await addVersion(v1.documentId, { pdf: v2pdf, sha256: sha256(v2pdf) })
    // Closed by the upload, even if this worker never comes back.
    expect(await attemptsOf(v1.id)).toEqual([
      { attempt: 1, outcome: "discarded", error: "superseded by version 2" },
    ])
    expect(await commitExtraction(v1.id, claimed!.attempt, [], null)).toBe(
      false
    )
    expect((await versionState(v1.id)).status).toBe("superseded")
    expect(await valuesOf(v1.id)).toHaveLength(0)
    // The stale commit leaves the upload's reason in place.
    expect((await attemptsOf(v1.id))[0]?.error).toBe("superseded by version 2")
  })

  it("rejects the commit of a worker whose lease was taken over", async () => {
    const v = await newInvoice()
    const first = await claim(v.id, "fake")
    await expireLease(v.id)
    await sweep()
    const second = await claim(v.id, "fake")
    expect(second!.attempt).toBe(first!.attempt + 1)
    expect(await commitExtraction(v.id, first!.attempt, [], null)).toBe(false)
    expect((await versionState(v.id)).status).toBe("extracting")
    expect(await attemptsOf(v.id)).toEqual([
      { attempt: 1, outcome: "abandoned", error: "lease expired" },
      { attempt: 2, outcome: "running", error: null },
    ])
  })

  it("hands a version back on shutdown without counting a lost lease", async () => {
    const v = await newInvoice()
    const claimed = await claim(v.id, "fake")
    expect(await releaseLease(v.id, claimed!.attempt)).toBe(true)
    expect(await versionState(v.id)).toMatchObject({
      status: "queued",
      lost_leases: 0,
    })
    expect(await attemptsOf(v.id)).toEqual([
      { attempt: 1, outcome: "abandoned", error: "worker shut down" },
    ])
    // Fenced: a second release, or one from a worker that lost the lease, is a no-op.
    expect(await releaseLease(v.id, claimed!.attempt)).toBe(false)
  })

  it("retries only the current version when an upload lands mid-retry", async () => {
    const v1 = await newInvoice()
    const claimed = await claim(v1.id, "fake")
    await failAttempt(v1.id, claimed!.attempt, "boom")
    let retry: ReturnType<typeof retryCurrent> | undefined
    // An upload holding the document row, as addVersion does, while v2 goes in.
    await db.transaction(async (tx) => {
      await tx.query(
        tx.raw
          .sql`SELECT id FROM documents WHERE id = ${v1.documentId} FOR NO KEY UPDATE`
          .returnsRow({ id: "pg/text@1" })
          .build()
      )
      retry = retryCurrent(v1.documentId)
      await sleep(200)
      await tx.execute(
        tx.raw.sql`
          INSERT INTO versions (document_id, number, status, pdf, sha256)
          VALUES (${v1.documentId}, 2, 'queued', ${new Uint8Array([1])}, 'v2')`
          .affectedCount()
          .build()
      )
    })
    expect(await retry).toMatchObject({
      result: "noop",
      version: { number: 2 },
    })
    expect((await versionState(v1.id)).status).toBe("failed")
  })

  it("requeues a version whose worker vanished and fails it on the third lost lease", async () => {
    const v = await newInvoice()
    for (let lost = 1; lost <= 3; lost++) {
      expect(await claim(v.id, "fake")).not.toBeNull()
      await expireLease(v.id)
      const result = await sweep()
      expect(lost < 3 ? result.requeued : result.failed).toContain(v.id)
    }
    expect(await versionState(v.id)).toMatchObject({
      status: "failed",
      lost_leases: 3,
      error: "worker lost this version 3 times",
    })
  })
})

describe("the queue", () => {
  it("picks a failed version up again after a retry", async () => {
    let calls = 0
    const flaky: Extractor = async (type, text, signal) =>
      ++calls === 1
        ? {
            prompt: {},
            response: null,
            ok: false,
            error: "Anthropic API error 529: overloaded",
          }
        : fake()(type, text, signal)
    startWorker((job) => processVersion(job.data.versionId, deps(flaky)))
    const v = await newInvoice()
    await sweepOnce(queue)
    await waitFor(async () => (await versionState(v.id)).status === "failed")
    expect((await versionState(v.id)).error).toContain("529")

    expect((await retryCurrent(v.documentId))?.result).toBe("queued")
    await sweepOnce(queue)
    await waitFor(async () => (await versionState(v.id)).status === "extracted")
    expect(await valuesOf(v.id)).toHaveLength(5)
  })

  it("re-enqueues a job that threw before its claim", async () => {
    let deliveries = 0
    startWorker(async (job) => {
      if (++deliveries === 1) throw new Error("database briefly unavailable")
      return processVersion(job.data.versionId, deps())
    })
    const v = await newInvoice()
    await waitFor(async () => {
      await sweepOnce(queue)
      return (await versionState(v.id)).status === "extracted"
    })
    expect(deliveries).toBeGreaterThanOrEqual(2)
  })

  it("rebuilds an emptied queue from Postgres", async () => {
    const v = await newInvoice()
    const jobId = extractionJobId(v.id, 0)
    await sweepOnce(queue)
    expect(await queue.getJob(jobId)).toBeTruthy()
    await redis.flushDb()
    expect(await queue.getJob(jobId)).toBeFalsy()
    await sweepOnce(queue)
    expect(await queue.getJob(jobId)).toBeTruthy()
  })
})
