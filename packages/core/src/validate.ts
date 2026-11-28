import { canonicalize, casefold, numbersIn } from "./canonical.ts"
import { dateInText, isoDate } from "./dates.ts"
import type { FieldType } from "./fields.ts"
import { locate, normalize } from "./normalize.ts"

export const GAP_CODES = [
  "missing_from_response",
  "not_stated",
  "no_quote",
  "invalid_format",
  "quote_not_found",
  "value_not_in_quote",
] as const
export type GapCode = (typeof GAP_CODES)[number]

export type ModelField = {
  value: string | null
  quote: string | null
  reason: string | null
}

export type ValidatedField =
  | { ok: true; value: string; quote: string }
  | { ok: false; gap: GapCode; detail: string }

const short = (text: string) =>
  text.length > 120 ? `${text.slice(0, 117)}...` : text

function supports(type: FieldType, value: string, quote: string): boolean {
  switch (type) {
    case "string":
      return casefold(quote).includes(casefold(value))
    case "date": {
      const date = isoDate(value)
      return date !== null && dateInText(date, quote)
    }
    default: {
      const target = Math.abs(Number(value))
      return numbersIn(quote).some((n) => n === target)
    }
  }
}

// The hallucination defense. Checks run in order and the first failure makes the
// field a gap; a value whose quote isn't verbatim in this version's text is never kept.
export function validateField(
  type: FieldType,
  raw: ModelField | undefined,
  text: string
): ValidatedField {
  if (!raw) {
    return {
      ok: false,
      gap: "missing_from_response",
      detail: "The model returned nothing for this field.",
    }
  }
  if (raw.value === null || raw.value.trim() === "") {
    return {
      ok: false,
      gap: "not_stated",
      detail: raw.reason?.trim() || "The document does not state this field.",
    }
  }
  if (raw.quote === null || normalize(raw.quote) === "") {
    return {
      ok: false,
      gap: "no_quote",
      detail: `The value "${short(raw.value)}" came without a quote.`,
    }
  }
  const value = canonicalize(type, raw.value)
  if (value === null) {
    return {
      ok: false,
      gap: "invalid_format",
      detail: `"${short(raw.value)}" is not a valid ${type}.`,
    }
  }
  const range = locate(raw.quote, text)
  if (range === null) {
    return {
      ok: false,
      gap: "quote_not_found",
      detail: `The quote "${short(raw.quote)}" is not in this version's text.`,
    }
  }
  // Stored as the document's own characters, so the quote is a true substring of the text.
  const quote = text.slice(range.start, range.end)
  if (!supports(type, value, quote)) {
    return {
      ok: false,
      gap: "value_not_in_quote",
      detail: `"${value}" does not appear in the quote "${short(quote)}".`,
    }
  }
  return { ok: true, value, quote }
}

export const gapReason = (field: Extract<ValidatedField, { ok: false }>) =>
  `${field.gap}: ${field.detail}`
