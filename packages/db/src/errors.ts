// Prisma's SQL family tags its driver errors with `kind`; the classes themselves
// aren't re-exported from @prisma/orm-postgres, so match on the tag.
const kindOf = (err: unknown): unknown =>
  typeof err === "object" && err !== null && "kind" in err
    ? err.kind
    : undefined
const sqlStateOf = (err: unknown): unknown =>
  typeof err === "object" && err !== null && "sqlState" in err
    ? err.sqlState
    : undefined

// Postgres is unreachable, as opposed to a query being wrong: the pool can't
// connect, or the server ended the connection (class 08, or 57P0x on shutdown).
export function isDatabaseUnavailable(err: unknown): boolean {
  if (kindOf(err) === "sql_connection") return true
  const state = sqlStateOf(err)
  return (
    kindOf(err) === "sql_query" &&
    typeof state === "string" &&
    (state.startsWith("08") || /^57P0[1-3]$/.test(state))
  )
}
