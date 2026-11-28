import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"

import { parsePdf } from "./parse.ts"

const fixture = (name: string) =>
  new URL(`../../../fixtures/documents/${name}.pdf`, import.meta.url)
const snapshot = (name: string) =>
  readFileSync(
    new URL(
      `../../../packages/core/test/fixtures/${name}.txt`,
      import.meta.url
    ),
    "utf8"
  )

describe("parsePdf", () => {
  // Core's tests run on these snapshots; this pins them to what the worker produces.
  for (const name of [
    "invoice-001",
    "invoice-001.v2",
    "lease-excerpt-001",
    "market-report-excerpt-001",
  ]) {
    it(`matches core's text snapshot for ${name}`, async () => {
      const bytes = new Uint8Array(readFileSync(fixture(name)))
      expect(await parsePdf(bytes)).toBe(snapshot(name))
    })
  }

  it("leaves the caller's buffer intact", async () => {
    const bytes = new Uint8Array(readFileSync(fixture("invoice-001")))
    await parsePdf(bytes)
    expect(bytes.byteLength).toBeGreaterThan(0)
  })
})
