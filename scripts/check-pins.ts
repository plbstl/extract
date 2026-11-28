// devEngines in package.json is the one place Node and pnpm are pinned: local
// runs and CI (pnpm/setup) read it. The Dockerfile can't, so it repeats the
// versions, and this fails as soon as the two disagree.
import { readFileSync } from "node:fs"

import pkg from "../package.json" with { type: "json" }

const dockerfile = readFileSync(
  new URL("../Dockerfile", import.meta.url),
  "utf8"
)

const pins = [
  {
    name: "node",
    want: pkg.devEngines.runtime.version,
    // FROM [--flag] node:<version>[-<variant>][@digest]
    found: [...dockerfile.matchAll(/^FROM\s+(?:--\S+\s+)*node:([^\s@-]+)/gm)],
  },
  {
    name: "pnpm",
    want: pkg.devEngines.packageManager.version,
    found: [...dockerfile.matchAll(/\bpnpm@([^\s"']+)/g)],
  },
]

const problems = pins.flatMap(({ name, want, found }) => {
  if (found.length === 0) return [`Dockerfile pins no ${name} version`]
  return found
    .map((match) => match[1])
    .filter((version) => version !== want)
    .map(
      (version) => `Dockerfile has ${name} ${version}, devEngines has ${want}`
    )
})

if (problems.length > 0) {
  for (const problem of problems) console.error(problem)
  process.exitCode = 1
} else {
  console.log(
    `Dockerfile matches devEngines: ${pins.map((p) => `${p.name} ${p.want}`).join(", ")}`
  )
}
