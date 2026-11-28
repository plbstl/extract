import { describe, expect, it } from "vitest"

import { loadEnv } from "./env.ts"

const base = {
  DATABASE_URL: "postgresql://postgres:postgres@localhost:5432/app",
  REDIS_URL: "redis://localhost:6379",
}

describe("loadEnv", () => {
  it("defaults PORT when unset", () => {
    expect(loadEnv(base).PORT).toBe(3001)
  })

  it("accepts PORT as the string a real environment provides", () => {
    expect(loadEnv({ ...base, PORT: "8080" }).PORT).toBe(8080)
  })

  it("rejects a PORT that is not an integer", () => {
    expect(() => loadEnv({ ...base, PORT: "http" })).toThrow(/PORT/)
  })
})
