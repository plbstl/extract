import { describe, expect, it } from "vitest"

import { oneOf } from "./rows.ts"

describe("oneOf", () => {
  it("returns a listed value and throws on any other", () => {
    const actions = ["approve", "correct"] as const
    expect(oneOf(actions, "correct")).toBe("correct")
    expect(() => oneOf(actions, "reject")).toThrow(
      'unexpected value "reject", expected one of: approve, correct'
    )
  })
})
