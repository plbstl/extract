import { describe, expect, it } from "vitest"

import { quietErrors } from "./log.ts"

describe("quietErrors", () => {
  it("logs a repeated error once per source until it changes", () => {
    const lines: string[] = []
    const quiet = quietErrors((line) => lines.push(line))
    const redis = quiet.error("redis")
    const queue = quiet.error("queue")
    for (let i = 0; i < 5; i++) redis(new Error("ENOTFOUND"))
    queue(new Error("ENOTFOUND"))
    redis(new Error("ECONNREFUSED"))
    expect(lines).toEqual([
      "redis: ENOTFOUND",
      "queue: ENOTFOUND",
      "redis: ECONNREFUSED",
    ])
  })

  it("logs recovery once, then the next outage again", () => {
    const lines: string[] = []
    const quiet = quietErrors((line) => lines.push(line))
    quiet.recovered("redis")
    quiet.error("redis")(new Error("down"))
    quiet.recovered("redis")
    quiet.recovered("redis")
    quiet.error("redis")(new Error("down"))
    expect(lines).toEqual(["redis: down", "redis: reconnected", "redis: down"])
  })
})
