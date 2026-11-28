import {
  DOCUMENT_TYPES,
  FIELD_TYPES,
  REVIEW_ACTIONS,
  VALUE_CHANGES,
  VERSION_STATUSES,
} from "@workspace/core"
import { describe, expect, it } from "vitest"

import contract from "./prisma/contract.json" with { type: "json" }

// Core's lists are what the code branches on and what rows are parsed against;
// the contract is what Postgres accepts. Changing either side fails here until
// the other matches.
const enums = contract.domain.namespaces.public.enum

const shared: [keyof typeof enums, readonly string[]][] = [
  ["DocumentType", DOCUMENT_TYPES],
  ["FieldType", FIELD_TYPES],
  ["ReviewAction", REVIEW_ACTIONS],
  ["ValueChange", VALUE_CHANGES],
  ["VersionStatus", VERSION_STATUSES],
]

describe("contract enums", () => {
  it.each(shared)("%s matches core", (name, values) => {
    const members = enums[name].members.map((m) => m.value)
    expect(members.toSorted()).toEqual(values.toSorted())
  })

  // Attempt outcomes never leave the db package, so core has no list for them.
  it("are all compared with core, except AttemptOutcome", () => {
    expect(Object.keys(enums).toSorted()).toEqual(
      [...shared.map(([name]) => name), "AttemptOutcome"].toSorted()
    )
  })
})
