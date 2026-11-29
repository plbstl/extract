import { describe, expect, it } from "vitest"

import { claudeExtractor } from "./extract.ts"

describe("claudeExtractor", () => {
  it("returns an aborted call with its prompt instead of throwing", async () => {
    const extract = claudeExtractor({ apiKey: "test-key", model: "test-model" })
    const call = await extract("invoice", "Invoice", AbortSignal.abort())
    expect(call).toMatchObject({ ok: false, error: "aborted" })
    expect(call.prompt).toMatchObject({ model: "test-model" })
  })

  it("fails at once without an API key", async () => {
    const extract = claudeExtractor({ apiKey: undefined, model: "test-model" })
    const call = await extract(
      "invoice",
      "Invoice",
      new AbortController().signal
    )
    expect(call).toMatchObject({
      ok: false,
      error: "ANTHROPIC_API_KEY is not set",
    })
  })
})
