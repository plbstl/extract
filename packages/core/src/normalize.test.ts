import { describe, expect, it } from "vitest"

import { fixtureText } from "../test/fixtures.ts"
import { locate, normalize } from "./normalize.ts"

describe("normalize", () => {
  it("collapses whitespace runs, including line breaks, and trims", () => {
    expect(normalize("  twenty-four (24)\nmonths \t ")).toBe(
      "twenty-four (24) months"
    )
  })

  it("folds typographic quotes and dashes but keeps case", () => {
    expect(normalize("Dana Okafor (“Tenant”) – Landlord’s")).toBe(
      'Dana Okafor ("Tenant") - Landlord\'s'
    )
  })

  it("applies NFKC to ligatures and non-breaking spaces", () => {
    expect(normalize("ﬁle name")).toBe("file name")
  })
})

describe("locate", () => {
  const lease = fixtureText("lease-excerpt-001")

  it("maps a quote that spans a line break back to the original text", () => {
    const range = locate("twenty-four (24) months", lease)
    expect(range).not.toBeNull()
    expect(lease.slice(range!.start, range!.end)).toBe(
      "twenty-four (24)\nmonths"
    )
  })

  it("finds a quote whose straight quotes the model curled", () => {
    const range = locate("Dana Okafor (“Tenant”)", lease)
    expect(lease.slice(range!.start, range!.end)).toBe('Dana Okafor ("Tenant")')
  })

  it("maps through a ligature to the original characters", () => {
    expect(locate("file", "a ﬁle here")).toEqual({ start: 2, end: 5 })
  })

  it("returns null for an empty or absent quote", () => {
    expect(locate("  ", lease)).toBeNull()
    expect(locate("Tenant pays all utilities", lease)).toBeNull()
  })
})
