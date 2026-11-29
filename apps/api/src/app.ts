import { createHash } from "node:crypto"
import express, { type ErrorRequestHandler, type Request } from "express"
import multer from "multer"
import { z } from "zod"

import { DOCUMENT_TYPES } from "@workspace/core"
import type {
  ProgressResponse,
  RetryResponse,
  ReviewResponse,
  UploadResult,
} from "@workspace/core/api"
import {
  addReview,
  addVersion,
  createDocument,
  getDocumentView,
  isDatabaseUnavailable,
  listDocuments,
  retryCurrent,
  type VersionRef,
} from "@workspace/db"

export type HealthChecks = Record<string, () => Promise<unknown>>
export type Enqueue = (versionId: string, attempt: number) => void

const MAX_PDF_BYTES = 10 * 1024 * 1024
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_PDF_BYTES, files: 1 },
})

// Manifest ids (doc-invoice-001) and UUIDs; anything else is a 400, never a 500.
const idParam = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/)
const documentParams = z.object({ id: idParam })
const versionParams = z.object({
  id: idParam,
  number: z.coerce.number().int().positive(),
})
const uploadBody = z.object({
  type: z.enum(DOCUMENT_TYPES),
  title: z.string().trim().max(200).optional(),
})
const versionBody = z.object({}).loose()
const reviewBody = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("approve"),
    note: z.string().max(2000).optional(),
  }),
  z.object({
    action: z.literal("correct"),
    value: z.string().trim().min(1).max(500),
    note: z.string().max(2000).optional(),
  }),
])

class HttpError extends Error {
  readonly status: number
  readonly code: string
  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

function pdfOf(req: Request) {
  const file = req.file
  if (!file)
    throw new HttpError(
      400,
      "file_required",
      "Send one PDF in the `file` field."
    )
  if (file.buffer.subarray(0, 5).toString("latin1") !== "%PDF-") {
    throw new HttpError(415, "not_a_pdf", "The file is not a PDF.")
  }
  return file
}

const onError: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof z.ZodError) {
    res.status(400).json({ error: "invalid_request", issues: err.issues })
  } else if (err instanceof HttpError) {
    res.status(err.status).json({ error: err.code, message: err.message })
  } else if (isDatabaseUnavailable(err)) {
    console.error("postgres:", err instanceof Error ? err.message : err)
    res.status(503).json({
      error: "database_unavailable",
      message: "The database is unavailable. Try again shortly.",
    })
  } else if (err instanceof multer.MulterError) {
    const tooLarge = err.code === "LIMIT_FILE_SIZE"
    res.status(tooLarge ? 413 : 400).json({
      error: tooLarge ? "file_too_large" : "single_file_only",
      message: tooLarge
        ? "PDFs are limited to 10 MB."
        : "Send exactly one file, in the `file` field.",
    })
  } else {
    console.error(err)
    res.status(500).json({ error: "internal_error" })
  }
}

const sha256 = (bytes: Uint8Array) =>
  createHash("sha256").update(bytes).digest("hex")
const uploaded = (version: VersionRef, duplicate: boolean): UploadResult => ({
  duplicate,
  documentId: version.documentId,
  version: { id: version.id, number: version.number, status: version.status },
})

// A check must answer fast or count as down: node-redis queues commands while it
// reconnects, so an unbounded ping would hold /health for its 5 s command timeout.
function within<T>(ms: number, work: Promise<T>): Promise<T> {
  let timer: NodeJS.Timeout | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`no answer within ${ms} ms`)), ms)
  })
  return Promise.race([work, timeout]).finally(() => clearTimeout(timer))
}

export function createApp(deps: {
  checks: HealthChecks
  enqueue?: Enqueue
  checkTimeoutMs?: number
}) {
  const enqueue = deps.enqueue ?? (() => {})
  const checkTimeoutMs = deps.checkTimeoutMs ?? 1000
  const app = express()
  app.disable("x-powered-by")
  app.use(express.json())

  app.get("/health", async (_req, res) => {
    const results = await Promise.all(
      Object.entries(deps.checks).map(async ([name, check]) => {
        try {
          await within(checkTimeoutMs, check())
          return [name, "ok"] as const
        } catch (err) {
          return [name, err instanceof Error ? err.message : "failed"] as const
        }
      })
    )
    const checks = Object.fromEntries(results)
    const healthy = results.every(([, status]) => status === "ok")
    res
      .status(healthy ? 200 : 503)
      .json({ status: healthy ? "ok" : "degraded", checks })
  })

  app.get("/documents", async (_req, res) => {
    res.json(await listDocuments())
  })

  // Responds before enqueueing: an upload never waits on Redis, let alone the LLM.
  app.post("/documents", upload.single("file"), async (req, res) => {
    const body = uploadBody.parse(req.body)
    const file = pdfOf(req)
    const version = await createDocument({
      type: body.type,
      title: body.title || file.originalname.replace(/\.pdf$/i, ""),
      pdf: file.buffer,
      sha256: sha256(file.buffer),
    })
    res.status(202).json(uploaded(version, false))
    enqueue(version.id, version.attempt)
  })

  app.post(
    "/documents/:id/versions",
    upload.single("file"),
    async (req, res) => {
      const { id } = documentParams.parse(req.params)
      versionBody.parse(req.body ?? {})
      const file = pdfOf(req)
      const result = await addVersion(id, {
        pdf: file.buffer,
        sha256: sha256(file.buffer),
      })
      if (!result) throw new HttpError(404, "not_found", "No such document.")
      if (result.duplicate) {
        res.status(200).json(uploaded(result.version, true))
        return
      }
      res.status(202).json(uploaded(result.version, false))
      enqueue(result.version.id, result.version.attempt)
    }
  )

  app.get("/documents/:id", async (req, res) => {
    const { id } = documentParams.parse(req.params)
    const view = await getDocumentView(id)
    if (!view) throw new HttpError(404, "not_found", "No such document.")
    res.json(view)
  })

  app.get("/documents/:id/versions/:number", async (req, res) => {
    const { id, number } = versionParams.parse(req.params)
    const view = await getDocumentView(id, number)
    if (!view)
      throw new HttpError(404, "not_found", "No such document version.")
    res.json(view)
  })

  app.get("/documents/:id/progress", async (req, res) => {
    const { id } = documentParams.parse(req.params)
    const view = await getDocumentView(id)
    if (!view) throw new HttpError(404, "not_found", "No such document.")
    res.json({
      version: view.version.number,
      status: view.version.status,
      ...view.progress,
    } satisfies ProgressResponse)
  })

  app.post("/documents/:id/retry", async (req, res) => {
    const { id } = documentParams.parse(req.params)
    const retry = await retryCurrent(id)
    if (!retry) throw new HttpError(404, "not_found", "No such document.")
    if (retry.result === "conflict") {
      throw new HttpError(
        409,
        "not_retryable",
        `Version ${retry.version.number} is ${retry.version.status}; only a failed version can be retried.`
      )
    }
    res.status(202).json({
      version: retry.version.number,
      status: retry.version.status,
    } satisfies RetryResponse)
    if (retry.result === "queued")
      enqueue(retry.version.id, retry.version.attempt)
  })

  app.post("/values/:id/review", async (req, res) => {
    const { id } = documentParams.parse(req.params)
    const body = reviewBody.parse(req.body)
    const review = await addReview(id, body)
    if (review.result === "not_found")
      throw new HttpError(404, "not_found", "No such value.")
    if (review.result === "not_current") {
      throw new HttpError(
        409,
        "version_superseded",
        "A newer version of this document exists; review that one."
      )
    }
    if (review.result === "invalid_value") {
      throw new HttpError(
        422,
        "invalid_value",
        `The corrected value is not a valid ${review.type}.`
      )
    }
    // The reviewed version, not the current one: an upload may have landed since.
    const view = await getDocumentView(review.documentId, review.number)
    const value = view?.values.find((v) => v.id === id)
    if (!view || !value)
      throw new Error(`reviewed value ${id} is missing from its version`)
    res
      .status(review.result === "created" ? 201 : 200)
      .json({ value, progress: view.progress } satisfies ReviewResponse)
  })

  app.use(onError)

  return app
}
