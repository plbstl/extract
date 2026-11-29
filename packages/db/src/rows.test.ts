import { describe, expect, it } from "vitest"

import { oneOf, onlyRow } from "./rows.ts"

describe("oneOf", () => {
  it("returns a listed value and throws on any other", () => {
    const actions = ["approve", "correct"] as const
    expect(oneOf(actions, "correct")).toBe("correct")
    expect(() => oneOf(actions, "reject")).toThrow(
      'unexpected value "reject", expected one of: approve, correct'
    )
  })
})

describe("onlyRow", () => {
  it("returns the first row and throws when there is none", () => {
    expect(onlyRow([{ id: "a" }])).toEqual({ id: "a" })
    expect(() => onlyRow([])).toThrow("the statement returned no row")
  })
})
