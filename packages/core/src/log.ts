export const errorMessage = (err: unknown): string =>
  err instanceof Error ? err.message : String(err)

// node-redis emits "error" on every reconnect attempt, twice a second while Redis
// is down, through every client sharing the connection. Each source logs a message
// once until it changes, and `recovered` logs the end of the outage.
export function quietErrors(log: (line: string) => void) {
  const last = new Map<string, string>()
  return {
    error:
      (source: string) =>
      (err: unknown): void => {
        const message = errorMessage(err)
        if (last.get(source) === message) return
        last.set(source, message)
        log(`${source}: ${message}`)
      },
    recovered: (what: string): void => {
      if (last.size === 0) return
      last.clear()
      log(`${what}: reconnected`)
    },
  }
}
