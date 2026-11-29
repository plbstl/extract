import { createHash } from "node:crypto"

import { retryUntil } from "#lib/retry.ts"
import {
  errorMessage,
  EXPECTED_FIELDS,
  gapReason,
  MAX_TEXT_CHARS,
  normalize,
  validateField,
} from "@workspace/core"
import {
  claim,
  commitExtraction,
  failAttempt,
  heartbeat,
  recordPrompt,
  releaseLease,
  saveText,
  type ExtractedValueInput,
} from "@workspace/db"

import type { Extractor } from "./extract.ts"

export type ProcessDeps = {
  model: string
  extract: Extractor
  parse: (bytes: Uint8Array) => Promise<string>
  // Aborted on SIGTERM; the caller then releases the lease.
  shutdown?: AbortSignal
  inFlight?: Map<string, number>
  heartbeatMs?: number
  deadlineMs?: number
}

// Inside compose's 10 s stop grace period, while Postgres may be restarting too.
export const RELEASE_DEADLINE_MS = 8_000

export type ProcessOutcome = "skipped" | "extracted" | "failed" | "discarded"

class LeaseLost extends Error {}
class DeadlinePassed extends Error {}

const sha256 = (text: string) => createHash("sha256").update(text).digest("hex")

export async function processVersion(
  versionId: string,
  deps: ProcessDeps
): Promise<ProcessOutcome> {
  // A job fetched after SIGTERM stays queued for the next worker.
  if (deps.shutdown?.aborted) return "skipped"
  const claimed = await claim(versionId, deps.model)
  // Stale job: done, superseded, or claimed elsewhere.
  if (!claimed) return "skipped"
  const { attempt } = claimed
  // SIGTERM landed while the claim was in flight, after the shutdown handler
  // listed the leases to release, so this one is handed back here.
  // A release that never lands costs a lost lease, as a crash would.
  if (deps.shutdown?.aborted) {
    await retryUntil(() => releaseLease(versionId, attempt), {
      deadlineMs: RELEASE_DEADLINE_MS,
    }).catch(() => false)
    return "skipped"
  }

  // "discarded" when the fence no longer matches: someone else owns the version.
  const fail = async (
    reason: string,
    response?: unknown
  ): Promise<ProcessOutcome> =>
    (await failAttempt(versionId, attempt, reason, response))
      ? "failed"
      : "discarded"

  const local = new AbortController()
  const signal = deps.shutdown
    ? AbortSignal.any([local.signal, deps.shutdown])
    : local.signal
  const deadline = setTimeout(
    () =>
      local.abort(
        new DeadlinePassed("the attempt passed its 5-minute deadline")
      ),
    deps.deadlineMs ?? 300_000
  )
  const beat = setInterval(() => {
    heartbeat(versionId, attempt)
      .then((alive) => alive || local.abort(new LeaseLost()))
      .catch(() => {})
  }, deps.heartbeatMs ?? 10_000)
  deps.inFlight?.set(versionId, attempt)

  try {
    let text = claimed.text
    if (text === null) {
      try {
        text = await deps.parse(claimed.pdf)
      } catch (err) {
        return await fail(`could not parse the PDF: ${errorMessage(err)}`)
      }
      if (normalize(text) === "") {
        return await fail("no text layer: scanned PDFs are not supported")
      }
      // Checked before the text is stored, so a failed giant never bloats the
      // detail response the UI polls.
      if (text.length > MAX_TEXT_CHARS) {
        return await fail(
          `the text is too long: ${text.length.toLocaleString("en-US")} characters, the limit is ${MAX_TEXT_CHARS.toLocaleString("en-US")}`
        )
      }
      // Fenced: a version taken over meanwhile isn't worth a model call.
      if (!(await saveText(versionId, attempt, text, sha256(normalize(text)))))
        return "discarded"
    }

    const call = await deps.extract(
      claimed.documentType,
      text,
      signal,
      claimed.untitled
    )
    await recordPrompt(versionId, attempt, call.prompt)
    if (!call.ok) {
      // A deadline, a lost lease or SIGTERM: the catch below decides.
      signal.throwIfAborted()
      return await fail(call.error, call.response)
    }

    const fields = call.fields
    const values: ExtractedValueInput[] = EXPECTED_FIELDS[
      claimed.documentType
    ].map(({ field, type }) => {
      const result = validateField(type, fields[field], text)
      return result.ok
        ? {
            field,
            type,
            value: result.value,
            quote: result.quote,
            gapReason: null,
          }
        : {
            field,
            type,
            value: null,
            quote: null,
            gapReason: gapReason(result),
          }
    })
    return (await commitExtraction(
      versionId,
      attempt,
      values,
      call.response,
      call.title
    ))
      ? "extracted"
      : "discarded"
  } catch (err) {
    if (deps.shutdown?.aborted) return "skipped"
    if (local.signal.reason instanceof LeaseLost) return "discarded"
    const reason =
      local.signal.reason instanceof DeadlinePassed
        ? local.signal.reason.message
        : `internal error: ${errorMessage(err)}`
    // If this write fails too, the lease expires and the sweeper takes over.
    return await fail(reason)
  } finally {
    clearInterval(beat)
    clearTimeout(deadline)
    deps.inFlight?.delete(versionId)
  }
}
