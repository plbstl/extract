import { describe, expect, it } from "vitest"

import { isDatabaseUnavailable } from "./errors.ts"

const driverError = (fields: Record<string, unknown>) =>
  Object.assign(new Error("driver"), fields)

describe("isDatabaseUnavailable", () => {
  it("is true when the pool can't connect", () => {
    expect(isDatabaseUnavailable(driverError({ kind: "sql_connection" }))).toBe(
      true
    )
  })

  it("is true when the server ends the connection", () => {
    for (const sqlState of ["08006", "57P01", "57P03"])
      expect(
        isDatabaseUnavailable(driverError({ kind: "sql_query", sqlState }))
      ).toBe(true)
  })

  it("is false for a query that is wrong", () => {
    expect(
      isDatabaseUnavailable(
        driverError({ kind: "sql_query", sqlState: "23505" })
      )
    ).toBe(false)
    expect(isDatabaseUnavailable(new Error("boom"))).toBe(false)
    expect(isDatabaseUnavailable(null)).toBe(false)
  })
})
