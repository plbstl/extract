import { createHash } from "node:crypto"
import { readFile } from "node:fs/promises"

import { isDocumentType } from "@workspace/core"

import { db, seedDocument } from "../src/index.ts"

type Manifest = {
  id: string
  type: string
  title: string
  versions: { version: number; file: string }[]
}[]

// Version 1 of each fixture, as `queued`. Idempotent, so every `docker compose
// up` can run it. It never touches Redis: the worker's boot sweep enqueues.
const fixtures = new URL("../../../fixtures/", import.meta.url)
const manifest = JSON.parse(
  await readFile(new URL("documents.json", fixtures), "utf8")
) as Manifest

const results = await Promise.all(
  manifest.map(async (doc) => {
    const first = doc.versions.find((v) => v.version === 1)
    if (!first || !isDocumentType(doc.type)) {
      throw new Error(`bad manifest entry: ${doc.id}`)
    }
    const pdf = new Uint8Array(await readFile(new URL(first.file, fixtures)))
    const sha256 = createHash("sha256").update(pdf).digest("hex")
    const created = await seedDocument({
      id: doc.id,
      type: doc.type,
      title: doc.title,
      pdf,
      sha256,
    })
    return `${doc.id}: ${created ? "seeded version 1" : "already present"}`
  })
)
console.log(results.join("\n"))
await db.close()
