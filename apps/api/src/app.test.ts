import request from "supertest"
import { describe, expect, it } from "vitest"

import { createApp } from "./app.ts"

describe("GET /health", () => {
  it("200 when every dependency answers", async () => {
    const app = createApp({
      checks: { postgres: async () => 1, redis: async () => "PONG" },
    })
    const res = await request(app).get("/health")
    expect(res.status).toBe(200)
    expect(res.body).toEqual({
      status: "ok",
      checks: { postgres: "ok", redis: "ok" },
    })
  })

  it("503 within the check timeout when a dependency never answers", async () => {
    const app = createApp({
      checks: {
        postgres: async () => 1,
        redis: () => new Promise(() => {}),
      },
      checkTimeoutMs: 20,
    })
    const res = await request(app).get("/health")
    expect(res.status).toBe(503)
    expect(res.body.checks).toEqual({
      postgres: "ok",
      redis: "no answer within 20 ms",
    })
  })

  it("503 and names the failing dependency", async () => {
    const app = createApp({
      checks: {
        postgres: async () => 1,
        redis: async () => {
          throw new Error("ECONNREFUSED")
        },
      },
    })
    const res = await request(app).get("/health")
    expect(res.status).toBe(503)
    expect(res.body).toEqual({
      status: "degraded",
      checks: { postgres: "ok", redis: "ECONNREFUSED" },
    })
  })
})
