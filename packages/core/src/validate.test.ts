import { describe, expect, it } from "vitest"

import { fixtureText } from "../test/fixtures.ts"
import { datesIn } from "./dates.ts"
import { validateField } from "./validate.ts"

const field = (
  value: string | null,
  quote: string | null,
  reason: string | null = null
) => ({ value, quote, reason })

describe("validateField on the lease", () => {
  const lease = fixtureText("lease-excerpt-001")

  it("keeps a value whose quote crosses a line break, storing the document's own characters", () => {
    const result = validateField(
      "number",
      field("24", "twenty-four (24) months"),
      lease
    )
    expect(result).toEqual({
      ok: true,
      value: "24",
      quote: "twenty-four (24)\nmonths",
    })
  })

  it("accepts the lease start written as March 1, 2025", () => {
    const result = validateField(
      "date",
      field("2025-03-01", "commencing on March 1, 2025"),
      lease
    )
    expect(result).toMatchObject({ ok: true, value: "2025-03-01" })
  })

  it("rejects a wrong-month date against the same quote", () => {
    const result = validateField(
      "date",
      field("2025-01-03", "commencing on March 1, 2025"),
      lease
    )
    expect(result).toMatchObject({ ok: false, gap: "value_not_in_quote" })
  })

  it("makes a gap of a quote that isn't in the text", () => {
    const result = validateField(
      "money",
      field("2500.00", "monthly rent of $2,500.00"),
      lease
    )
    expect(result).toMatchObject({ ok: false, gap: "quote_not_found" })
  })

  it("makes a gap of a real quote paired with another value", () => {
    const result = validateField(
      "money",
      field("3525.00", "monthly rent of $2,350.00"),
      lease
    )
    expect(result).toMatchObject({ ok: false, gap: "value_not_in_quote" })
  })

  it("canonicalizes money and tolerates curled quotes in the quote", () => {
    expect(
      validateField(
        "money",
        field("$2,350", "monthly rent of $2,350.00"),
        lease
      )
    ).toMatchObject({ ok: true, value: "2350.00" })
    expect(
      validateField(
        "string",
        field("Dana Okafor", "Dana Okafor (“Tenant”)"),
        lease
      )
    ).toMatchObject({ ok: true })
  })

  it("refuses an empty quote, which every string contains", () => {
    expect(
      validateField("string", field("Dana Okafor", "   "), lease)
    ).toMatchObject({ ok: false, gap: "no_quote" })
  })

  it("refuses a date that isn't ISO", () => {
    expect(
      validateField(
        "date",
        field("March 1, 2025", "commencing on March 1, 2025"),
        lease
      )
    ).toMatchObject({ ok: false, gap: "invalid_format" })
  })
})

describe("validateField on the market report", () => {
  const report = fixtureText("market-report-excerpt-001")

  it("keeps the model's reason for a field the report doesn't state", () => {
    const result = validateField(
      "money",
      field(null, null, "The report gives no household income."),
      report
    )
    expect(result).toEqual({
      ok: false,
      gap: "not_stated",
      detail: "The report gives no household income.",
    })
  })

  it("accepts a percent quoted across the report's line break", () => {
    const result = validateField(
      "percent",
      field("4.2", "declined to 4.2%, down from 4.9%"),
      report
    )
    expect(result).toMatchObject({ ok: true, value: "4.2" })
  })

  it("reports a field missing from the response", () => {
    expect(validateField("string", undefined, report)).toMatchObject({
      ok: false,
      gap: "missing_from_response",
    })
  })
})

describe("datesIn", () => {
  it("reads ambiguous numeric dates US month-first", () => {
    expect(datesIn("Paid on 01/03/2025")).toEqual([
      { year: 2025, month: 1, day: 3 },
    ])
  })

  it("ignores a date whose year it would have to imply", () => {
    expect(datesIn("due March 1")).toEqual([])
  })
})
