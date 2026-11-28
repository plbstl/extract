import { describe, expect, it } from "vitest"

import { fixtureText } from "../test/fixtures.ts"
import { decideCarryOver, type PreviousValue } from "./carryover.ts"
import { EXPECTED_FIELDS } from "./fields.ts"

const v2 = fixtureText("invoice-001.v2")

const approved = (id: number, value: string) => ({
  id,
  action: "approve" as const,
  value,
  note: null,
})

// Invoice v1 as the prompt asks the model to quote it, every value approved.
const v1: PreviousValue[] = [
  {
    id: "p1",
    field: "invoice_number",
    value: "INV-2025-0847",
    quote: "Invoice Number: INV-2025-0847",
    latestReview: approved(1, "INV-2025-0847"),
  },
  {
    id: "p2",
    field: "issue_date",
    value: "2025-09-14",
    quote: "Issue Date: 2025-09-14",
    latestReview: approved(2, "2025-09-14"),
  },
  {
    id: "p3",
    field: "due_date",
    value: "2025-10-14",
    quote: "Due Date: 2025-10-14",
    latestReview: approved(3, "2025-10-14"),
  },
  {
    id: "p4",
    field: "vendor_name",
    value: "MERIDIAN OFFICE SUPPLIES LLC",
    quote: "MERIDIAN OFFICE SUPPLIES LLC",
    latestReview: approved(4, "MERIDIAN OFFICE SUPPLIES LLC"),
  },
  {
    id: "p5",
    field: "total_amount",
    value: "5230.29",
    quote: "Total Due: $5,230.29",
    latestReview: approved(5, "5230.29"),
  },
]

const v2Values = {
  invoice_number: "INV-2025-0847",
  issue_date: "2025-09-14",
  due_date: "2025-11-13",
  // The model's casing drifts between runs; that is not a change.
  vendor_name: "Meridian Office Supplies LLC",
  total_amount: "6126.45",
} as Record<string, string>

const values = EXPECTED_FIELDS.invoice.map(({ field, type }) => ({
  field,
  type,
  value: v2Values[field] ?? null,
}))

describe("decideCarryOver on the revised invoice", () => {
  it("brings back exactly the two changed fields and carries the rest", () => {
    const decisions = decideCarryOver(v2, values, v1)
    const changed = decisions
      .filter((d) => d.change === "changed")
      .map((d) => d.field)
    expect(changed.toSorted()).toEqual(["due_date", "total_amount"])
    const carried = decisions.filter((d) => d.carry).map((d) => d.carry!.id)
    expect(carried.toSorted((a, b) => a - b)).toEqual([1, 2, 4])
    expect(decisions.every((d) => d.previousValueId !== null)).toBe(true)
  })

  it("does not carry when the old quote survives but the value changed", () => {
    // A bare date quote still occurs in v2 ("supersedes the version issued on 2025-09-14").
    const bare = [{ ...v1[1]!, quote: "2025-09-14" }]
    const [decision] = decideCarryOver(
      v2,
      [{ field: "issue_date", type: "date", value: "2025-10-01" }],
      bare
    )
    expect(decision).toMatchObject({ change: "changed", carry: null })
  })

  it("never carries a gap, even one the reviewer filled in", () => {
    const gap = [
      {
        id: "g",
        field: "due_date",
        value: null,
        quote: null,
        latestReview: {
          id: 9,
          action: "correct" as const,
          value: "2025-10-14",
          note: null,
        },
      },
    ]
    const [decision] = decideCarryOver(
      v2,
      [{ field: "due_date", type: "date", value: null }],
      gap
    )
    expect(decision).toMatchObject({
      change: "changed",
      carry: null,
      previousValueId: "g",
    })
  })

  it("marks everything new when there is no earlier extracted version", () => {
    expect(
      decideCarryOver(v2, values, null).every((d) => d.change === "new")
    ).toBe(true)
  })
})
