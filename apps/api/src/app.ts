import express, { type ErrorRequestHandler } from "express"

export type HealthChecks = Record<string, () => Promise<unknown>>

export function createApp(deps: { checks: HealthChecks }) {
  const app = express()
  app.disable("x-powered-by")
  app.use(express.json())

  app.get("/health", async (_req, res) => {
    const results = await Promise.all(
      Object.entries(deps.checks).map(async ([name, check]) => {
        try {
          await check()
          return [name, "ok"] as const
        } catch (err) {
          return [name, err instanceof Error ? err.message : "failed"] as const
        }
      })
    )
    const checks = Object.fromEntries(results)
    const healthy = results.every(([, status]) => status === "ok")
    res
      .status(healthy ? 200 : 503)
      .json({ status: healthy ? "ok" : "degraded", checks })
  })

  const onError: ErrorRequestHandler = (err, _req, res, _next) => {
    console.error(err)
    res.status(500).json({ error: "internal_error" })
  }
  app.use(onError)

  return app
}
