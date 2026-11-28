import { execFileSync } from "node:child_process"
import { join } from "node:path"
import { Client } from "pg"

import { integrationEnv } from "../src/testing.ts"

// Creates the integration database when missing, then applies the committed
// migrations to it, exactly as the compose migrate service does for the dev one.
const { DATABASE_URL } = integrationEnv()
const name = new URL(DATABASE_URL).pathname.slice(1)
const maintenance = new URL(DATABASE_URL)
maintenance.pathname = "/postgres"

const client = new Client({ connectionString: maintenance.toString() })
await client.connect()
const found = await client.query(
  "SELECT 1 FROM pg_database WHERE datname = $1",
  [name]
)
if (found.rowCount === 0) await client.query(`CREATE DATABASE "${name}"`)
await client.end()

const root = join(import.meta.dirname, "..")
execFileSync(
  join(root, "node_modules/.bin/prisma"),
  ["db", "migrate", "--no-advance-ref"],
  { cwd: root, stdio: "inherit", env: { ...process.env, DATABASE_URL } }
)
