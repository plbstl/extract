import * as chrono from "chrono-node"

// Server-side only: chrono-node must never reach the web bundle.

export type DateParts = { year: number; month: number; day: number }

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

export function isoDate(raw: string): Temporal.PlainDate | null {
  const value = raw.trim()
  if (!ISO_DATE.test(value)) return null
  try {
    return Temporal.PlainDate.from(value, { overflow: "reject" })
  } catch {
    return null
  }
}

// Only components chrono read in the text count; a year it implied from the
// reference date doesn't. Numeric dates read US month-first, chrono's default.
export function datesIn(text: string): DateParts[] {
  return chrono.parse(text, new Date(0)).flatMap((result) => {
    const found: DateParts[] = []
    for (const parts of [result.start, result.end]) {
      if (!parts) continue
      const year = parts.isCertain("year") ? parts.get("year") : null
      const month = parts.isCertain("month") ? parts.get("month") : null
      const day = parts.isCertain("day") ? parts.get("day") : null
      if (year !== null && month !== null && day !== null) {
        found.push({ year, month, day })
      }
    }
    return found
  })
}

export const dateInText = (value: Temporal.PlainDate, text: string): boolean =>
  datesIn(text).some(
    (d) =>
      d.year === value.year && d.month === value.month && d.day === value.day
  )
