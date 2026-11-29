import { describe, expect, it } from "vitest"

import {
  buildPrompt,
  cleanTitle,
  MAX_TITLE_CHARS,
  outputSchema,
  TITLE_KEY,
} from "./extraction.ts"
import { EXPECTED_FIELDS } from "./fields.ts"

describe("extraction prompt and schema", () => {
  it("requires every expected field in the model's output", () => {
    const schema = outputSchema("market_report")
    const fields = EXPECTED_FIELDS.market_report.map((f) => f.field)
    expect(Object.keys(schema.shape).toSorted()).toEqual(fields.toSorted())
    const missingOne = Object.fromEntries(
      fields.slice(1).map((f) => [f, { value: null, quote: null, reason: "x" }])
    )
    expect(schema.safeParse(missingOne).success).toBe(false)
  })

  it("asks for a title only when told to", () => {
    expect(Object.keys(outputSchema("invoice").shape)).not.toContain(TITLE_KEY)
    const schema = outputSchema("invoice", true)
    expect(Object.keys(schema.shape)).toContain(TITLE_KEY)
    expect(buildPrompt("invoice", "x").user).not.toContain(TITLE_KEY)
    expect(buildPrompt("invoice", "x", true).user).toContain(TITLE_KEY)
  })

  it("cleans a model title or rejects it", () => {
    expect(cleanTitle("  Invoice —\n Meridian  ")).toBe("Invoice — Meridian")
    expect(cleanTitle("   ")).toBeNull()
    expect(cleanTitle(42)).toBeNull()
    expect(cleanTitle("x".repeat(300))).toHaveLength(MAX_TITLE_CHARS)
  })

  it("sends the parsed text inside delimiters with every field and its format", () => {
    const { user } = buildPrompt("invoice", "Total Due: $5,230.29")
    expect(user).toContain("<document>\nTotal Due: $5,230.29\n</document>")
    expect(user).toContain("- total_amount: a plain decimal amount")
    expect(user).toContain("- issue_date: an ISO date")
  })
})
