import { describe, expect, it } from "vitest"

import { loadEnv } from "./env.ts"

const base = {
  DATABASE_URL: "postgresql://postgres:postgres@localhost:5432/app",
  REDIS_URL: "redis://localhost:6379",
}

describe("loadEnv", () => {
  it("boots without a key when the variable is absent", () => {
    expect(loadEnv(base).ANTHROPIC_API_KEY).toBeUndefined()
  })

  it("boots without a key when compose passes an empty string", () => {
    expect(
      loadEnv({ ...base, ANTHROPIC_API_KEY: "" }).ANTHROPIC_API_KEY
    ).toBeUndefined()
    expect(
      loadEnv({ ...base, ANTHROPIC_API_KEY: "  " }).ANTHROPIC_API_KEY
    ).toBeUndefined()
  })

  it("keeps a real key", () => {
    expect(
      loadEnv({ ...base, ANTHROPIC_API_KEY: "sk-ant-test" }).ANTHROPIC_API_KEY
    ).toBe("sk-ant-test")
  })

  it("defaults the model when it is absent or empty", () => {
    expect(loadEnv(base).ANTHROPIC_MODEL).toBe("claude-sonnet-5-5")
    expect(loadEnv({ ...base, ANTHROPIC_MODEL: "" }).ANTHROPIC_MODEL).toBe(
      "claude-sonnet-5-5"
    )
  })
})
