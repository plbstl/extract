import { readFileSync } from "node:fs"
import { setTimeout as sleep } from "node:timers/promises"
import request from "supertest"
import { afterAll, beforeEach, describe, expect, it } from "vitest"

import type { DocumentView, UploadResult } from "@workspace/core/api"
import {
  claim,
  commitExtraction,
  db,
  failAttempt,
  saveText,
  type ExtractedValueInput,
} from "@workspace/db"

import { createApp } from "./app.ts"

const fixture = (name: string) =>
  readFileSync(
    new URL(`../../../fixtures/documents/${name}.pdf`, import.meta.url)
  )
const INVOICE_TEXT = readFileSync(
  new URL(
    "../../../packages/core/test/fixtures/invoice-001.txt",
    import.meta.url
  ),
  "utf8"
)

const enqueued: [string, number][] = []
const app = createApp({
  checks: {},
  enqueue: (id, attempt) => enqueued.push([id, attempt]),
})

const upload = (path: string, pdf: Buffer, type = "invoice") =>
  request(app)
    .post(path)
    .field("type", type)
    .attach("file", pdf, "invoice-001.pdf")

// Stands in for the worker: claim the version and commit a few validated values.
async function extract(versionId: string) {
  const claimed = await claim(versionId, "fake")
  await saveText(versionId, claimed!.attempt, INVOICE_TEXT, "hash")
  const values: ExtractedValueInput[] = [
    {
      field: "invoice_number",
      type: "string",
      value: "INV-2025-0847",
      quote: "Invoice Number: INV-2025-0847",
      gapReason: null,
    },
    {
      field: "due_date",
      type: "date",
      value: null,
      quote: null,
      gapReason: "not_stated: missing",
    },
  ]
  await commitExtraction(versionId, claimed!.attempt, values, null)
}

async function extractedInvoice() {
  const res = await upload("/documents", fixture("invoice-001"))
  const uploaded: UploadResult = res.body
  await extract(uploaded.version.id)
  const view = await request(app).get(`/documents/${uploaded.documentId}`)
  const { values }: DocumentView = view.body
  return { documentId: uploaded.documentId, values }
}

beforeEach(async () => {
  enqueued.length = 0
  await db.execute(
    db.raw
      .sql`TRUNCATE documents, versions, extraction_attempts, extracted_values, reviews RESTART IDENTITY CASCADE`
      .affectedCount()
      .build()
  )
})

afterAll(() => db.close())

const actionsOf = async (valueId: string) =>
  (
    await db.query(
      db.raw
        .sql`SELECT action FROM reviews WHERE value_id = ${valueId} ORDER BY id`
        .returnsRow({ action: "pg/text@1" })
        .build()
    )
  ).map((r) => r.action)

describe("uploads", () => {
  it("accepts a PDF at once and enqueues it after responding", async () => {
    const res = await upload("/documents", fixture("invoice-001"))
    expect(res.status).toBe(202)
    expect(res.body).toMatchObject({
      duplicate: false,
      version: { number: 1, status: "queued" },
    })
    expect(enqueued).toEqual([[res.body.version.id, 0]])
  })

  it("rejects a non-PDF, an unknown type and a second file", async () => {
    const notPdf = await request(app)
      .post("/documents")
      .field("type", "invoice")
      .attach("file", Buffer.from("hello"), "a.pdf")
    expect(notPdf.status).toBe(415)
    expect(
      (await upload("/documents", fixture("invoice-001"), "receipt")).status
    ).toBe(400)
    const two = await request(app)
      .post("/documents")
      .field("type", "invoice")
      .attach("file", fixture("invoice-001"), "a.pdf")
      .attach("file", fixture("invoice-001"), "b.pdf")
    expect(two.status).toBe(400)
    expect(enqueued).toHaveLength(0)
  })

  it("answers the current version's bytes with duplicate and takes older bytes as a revert", async () => {
    const first = await upload("/documents", fixture("invoice-001"))
    const path = `/documents/${first.body.documentId}/versions`
    expect((await upload(path, fixture("invoice-001.v2"))).body).toMatchObject({
      duplicate: false,
      version: { number: 2 },
    })
    const again = await upload(path, fixture("invoice-001.v2"))
    expect(again.status).toBe(200)
    expect(again.body).toMatchObject({
      duplicate: true,
      version: { number: 2 },
    })
    expect((await upload(path, fixture("invoice-001"))).body).toMatchObject({
      duplicate: false,
      version: { number: 3 },
    })
    const view = await request(app).get(`/documents/${first.body.documentId}`)
    expect(view.body.versions.map((v: { status: string }) => v.status)).toEqual(
      ["superseded", "superseded", "queued"]
    )
  })
})

describe("route params", () => {
  it("answers a malformed id with 400 and an unknown one with 404", async () => {
    expect((await request(app).get("/documents/not%20an%20id")).status).toBe(
      400
    )
    expect((await request(app).get("/documents/doc-missing")).status).toBe(404)
    expect(
      (await request(app).get("/documents/doc-missing/versions/0")).status
    ).toBe(400)
    expect(
      (
        await request(app)
          .post("/values/x%3By/review")
          .send({ action: "approve" })
      ).status
    ).toBe(400)
  })
})

describe("reviews", () => {
  it("approves, corrects with a typed value, and refuses a bad date", async () => {
    const { documentId, values } = await extractedInvoice()
    const number = values.find((v) => v.field === "invoice_number")!
    const due = values.find((v) => v.field === "due_date")!

    const approved = await request(app)
      .post(`/values/${number.id}/review`)
      .send({ action: "approve" })
    expect(approved.status).toBe(201)
    expect(approved.body.value).toMatchObject({
      status: "approved",
      effectiveValue: "INV-2025-0847",
    })

    expect(
      (
        await request(app)
          .post(`/values/${due.id}/review`)
          .send({ action: "correct", value: "soon" })
      ).status
    ).toBe(422)
    const corrected = await request(app)
      .post(`/values/${due.id}/review`)
      .send({ action: "correct", value: "2025-10-14", note: "from the PDF" })
    expect(corrected.body.value).toMatchObject({
      status: "corrected",
      effectiveValue: "2025-10-14",
      extracted: { value: null },
    })

    const progress = await request(app).get(`/documents/${documentId}/progress`)
    expect(progress.body).toMatchObject({
      version: 1,
      status: "extracted",
      pending: 0,
      approved: 1,
      corrected: 1,
      total: 2,
    })
  })

  it("stores a double-clicked approve once and approves again after a correction", async () => {
    const { values } = await extractedInvoice()
    const number = values.find((v) => v.field === "invoice_number")!
    const approve = () =>
      request(app)
        .post(`/values/${number.id}/review`)
        .send({ action: "approve" })

    // Hold the value's row so both clicks are in flight at once, as they are
    // when a double click outruns the first response.
    const locked = Promise.withResolvers<void>()
    const released = Promise.withResolvers<void>()
    const holder = db.transaction(async (tx) => {
      await tx.query(
        tx.raw
          .sql`SELECT id FROM extracted_values WHERE id = ${number.id} FOR NO KEY UPDATE`
          .returnsRow({ id: "pg/text@1" })
          .build()
      )
      locked.resolve()
      await released.promise
    })
    await locked.promise
    const inFlight = Promise.all([approve(), approve()])
    const blocked = await Promise.race([
      inFlight.then(() => false),
      sleep(300).then(() => true),
    ])
    expect(blocked).toBe(true)
    released.resolve()
    await holder

    const clicks = await inFlight
    expect(clicks.map((r) => r.status).toSorted((a, b) => a - b)).toEqual([
      200, 201,
    ])
    expect(clicks[0].body.value).toMatchObject({ status: "approved" })
    expect(await actionsOf(number.id)).toEqual(["approve"])

    await request(app)
      .post(`/values/${number.id}/review`)
      .send({ action: "correct", value: "INV-2025-0848" })
    expect((await approve()).status).toBe(201)
    expect(await actionsOf(number.id)).toEqual([
      "approve",
      "correct",
      "approve",
    ])
  })

  it("confirms a carried approval with an approval of its own", async () => {
    const { documentId, values } = await extractedInvoice()
    const v1Number = values.find((v) => v.field === "invoice_number")!
    await request(app)
      .post(`/values/${v1Number.id}/review`)
      .send({ action: "approve" })
    const v2 = await upload(
      `/documents/${documentId}/versions`,
      fixture("invoice-001.v2")
    )
    const uploaded: UploadResult = v2.body
    await extract(uploaded.version.id)
    const view: DocumentView = (
      await request(app).get(`/documents/${documentId}`)
    ).body
    const carried = view.values.find((v) => v.field === "invoice_number")!
    expect(carried.status).toBe("carried_over")

    const res = await request(app)
      .post(`/values/${carried.id}/review`)
      .send({ action: "approve" })
    expect(res.status).toBe(201)
    expect(res.body.value).toMatchObject({
      status: "approved",
      review: { carried: false },
    })
  })

  it("refuses a review on a version a newer upload replaced", async () => {
    const { documentId, values } = await extractedInvoice()
    await upload(`/documents/${documentId}/versions`, fixture("invoice-001.v2"))
    const res = await request(app)
      .post(`/values/${values[0]!.id}/review`)
      .send({ action: "approve" })
    expect(res.status).toBe(409)
    expect(res.body.error).toBe("version_superseded")
  })
})

describe("retry", () => {
  it("requeues a failed version once and refuses an extracted one", async () => {
    const res = await upload("/documents", fixture("invoice-001"))
    const claimed = await claim(res.body.version.id, "fake")
    await failAttempt(
      res.body.version.id,
      claimed!.attempt,
      "Anthropic API error 529"
    )
    enqueued.length = 0

    const retry = await request(app).post(
      `/documents/${res.body.documentId}/retry`
    )
    expect(retry.status).toBe(202)
    expect(enqueued).toEqual([[res.body.version.id, 1]])
    // An impatient second click is a no-op, not a second job.
    expect(
      (await request(app).post(`/documents/${res.body.documentId}/retry`))
        .status
    ).toBe(202)
    expect(enqueued).toHaveLength(1)

    const { documentId } = await extractedInvoice()
    expect(
      (await request(app).post(`/documents/${documentId}/retry`)).status
    ).toBe(409)
  })
})

describe("listing", () => {
  it("lists documents with their current version and progress", async () => {
    await extractedInvoice()
    const res = await request(app).get("/documents")
    expect(res.body).toHaveLength(1)
    expect(res.body[0]).toMatchObject({
      type: "invoice",
      title: "invoice-001",
      version: { number: 1, status: "extracted", stalled: false },
      progress: { pending: 2, gaps: 1, total: 2 },
    })
    expect(Date.parse(res.body[0].version.extractedAt)).not.toBeNaN()
  })

  it("keeps an uploaded title and has no extraction time before extraction", async () => {
    await upload("/documents", fixture("invoice-001")).field(
      "title",
      "  Meridian invoice  "
    )
    const res = await request(app).get("/documents")
    expect(res.body[0]).toMatchObject({
      title: "Meridian invoice",
      version: { status: "queued", extractedAt: null },
    })
  })
})

describe("progress", () => {
  it("counts a queued version as empty and answers 404 for an unknown document", async () => {
    const res = await upload("/documents", fixture("invoice-001"))
    const progress = await request(app).get(
      `/documents/${res.body.documentId}/progress`
    )
    expect(progress.status).toBe(200)
    expect(progress.body).toEqual({
      version: 1,
      status: "queued",
      pending: 0,
      approved: 0,
      corrected: 0,
      carriedOver: 0,
      gaps: 0,
      total: 0,
    })
    expect(
      (await request(app).get("/documents/no-such-doc/progress")).status
    ).toBe(404)
  })
})
