import { isoDate } from "./dates.ts"
import type { FieldType } from "./fields.ts"
import { normalize } from "./normalize.ts"

const DECIMAL = /^-?\d+(?:\.\d+)?$/
const NUMBER_IN_TEXT = /\d[\d,]*(?:\.\d+)?/g

function decimal(raw: string, noise: RegExp): number | null {
  const cleaned = normalize(raw).replace(noise, "").replaceAll(",", "")
  if (!DECIMAL.test(cleaned)) return null
  const n = Number(cleaned)
  return Number.isFinite(n) ? n : null
}

// The stored form of a value: what the prompt asks for, tolerant of the
// separators and symbols a model or a reviewer adds anyway.
export function canonicalize(type: FieldType, raw: string): string | null {
  switch (type) {
    case "string": {
      const value = normalize(raw)
      return value === "" ? null : value
    }
    case "date":
      return isoDate(raw)?.toString() ?? null
    case "money": {
      const n = decimal(raw, /\s|\$|usd/gi)
      return n === null ? null : n.toFixed(2)
    }
    case "percent": {
      const n = decimal(raw, /\s|%/g)
      return n === null ? null : String(n)
    }
    case "number": {
      const n = decimal(raw, /\s/g)
      return n === null ? null : String(n)
    }
  }
}

export const casefold = (value: string): string =>
  normalize(value).toLowerCase()

// Run-to-run variation (case, separators, trailing zeros) must not read as a change.
export function sameValue(
  type: FieldType,
  a: string | null,
  b: string | null
): boolean {
  if (a === null || b === null) return false
  switch (type) {
    case "string":
      return casefold(a) === casefold(b)
    case "date": {
      const x = isoDate(a)
      const y = isoDate(b)
      return x !== null && y !== null && x.equals(y)
    }
    default:
      return Number(a) === Number(b)
  }
}

export const numbersIn = (text: string): number[] =>
  [...normalize(text).matchAll(NUMBER_IN_TEXT)]
    .map((match) => Number(match[0].replaceAll(",", "")))
    .filter(Number.isFinite)
