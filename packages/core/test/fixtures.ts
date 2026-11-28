import { readFileSync } from "node:fs"

// unpdf's output for each fixture PDF; the worker's parsePdf test pins these snapshots.
export const fixtureText = (
  name:
    | "invoice-001"
    | "invoice-001.v2"
    | "lease-excerpt-001"
    | "market-report-excerpt-001"
): string =>
  readFileSync(new URL(`./fixtures/${name}.txt`, import.meta.url), "utf8")
