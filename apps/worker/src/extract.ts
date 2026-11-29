import Anthropic, { APIError } from "@anthropic-ai/sdk"
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod"

import {
  buildPrompt,
  outputSchema,
  type DocumentType,
  type ModelField,
} from "@workspace/core"

type ExtractionCall = { prompt: unknown; response: unknown } & (
  | { ok: true; fields: Record<string, ModelField> }
  | { ok: false; error: string }
)

export type Extractor = (
  type: DocumentType,
  text: string,
  signal: AbortSignal
) => Promise<ExtractionCall>

// No thinking, effort or temperature: the model's defaults. The SDK default
// timeout, retried, would hold a heartbeated lease for half an hour.
export function claudeExtractor(options: {
  apiKey: string | undefined
  model: string
}): Extractor {
  const client = options.apiKey
    ? new Anthropic({ apiKey: options.apiKey, timeout: 90_000, maxRetries: 2 })
    : null
  return async (type, text, signal) => {
    const { system, user } = buildPrompt(type, text)
    const format = zodOutputFormat(outputSchema(type))
    const request = {
      model: options.model,
      max_tokens: 16_000,
      system,
      messages: [{ role: "user" as const, content: user }],
      output_config: { format },
    }
    const prompt = { ...request, output_config: { format: format.schema } }
    if (!client) {
      return {
        prompt,
        response: null,
        ok: false,
        error: "ANTHROPIC_API_KEY is not set",
      }
    }
    try {
      const response = await client.messages.parse(request, { signal })
      const fail = (error: string): ExtractionCall => ({
        prompt,
        response,
        ok: false,
        error,
      })
      if (response.stop_reason === "refusal")
        return fail("the model declined the request")
      if (response.stop_reason === "max_tokens")
        return fail("the response hit max_tokens")
      if (!response.parsed_output)
        return fail("the response did not match the output schema")
      return { prompt, response, ok: true, fields: response.parsed_output }
    } catch (err) {
      // Returned, never thrown, so the worker records the prompt of every
      // attempt. An abort is reported by the signal's reason, not this error.
      return {
        prompt,
        response: null,
        ok: false,
        error: signal.aborted
          ? "aborted"
          : err instanceof APIError
            ? `Anthropic API error ${err.status ?? ""}: ${err.message}`.trim()
            : `internal error: ${err instanceof Error ? err.message : String(err)}`,
      }
    }
  }
}
