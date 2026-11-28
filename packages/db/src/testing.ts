// Integration tests get their own database and Redis index, never the dev
// ones: the flush test empties its Redis database and would wipe the dev queue.
export const integrationDefaults = {
  DATABASE_URL: "postgresql://postgres:postgres@localhost:5432/app_test",
  REDIS_URL: "redis://localhost:6379/1",
} as const

export function integrationEnv(source: NodeJS.ProcessEnv = process.env) {
  const DATABASE_URL =
    source["DATABASE_URL"] ?? integrationDefaults.DATABASE_URL
  const REDIS_URL = source["REDIS_URL"] ?? integrationDefaults.REDIS_URL

  const database = new URL(DATABASE_URL).pathname.slice(1)
  if (!database.endsWith("_test")) {
    throw new Error(
      `Refusing to run integration tests against database "${database}": its name must end in _test.`
    )
  }
  const redisDb = new URL(REDIS_URL).pathname.slice(1) || "0"
  if (redisDb !== "1") {
    throw new Error(
      `Refusing to run integration tests against Redis db ${redisDb}: use db 1.`
    )
  }
  return { DATABASE_URL, REDIS_URL }
}
