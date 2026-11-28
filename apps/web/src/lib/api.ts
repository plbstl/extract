export class ApiError extends Error {
  readonly status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

function errorMessage(body: unknown): string | null {
  if (typeof body !== "object" || body === null) return null
  if ("message" in body && typeof body.message === "string") return body.message
  if ("error" in body && typeof body.error === "string") return body.error
  return null
}

// The API serves the brief's paths; /api is the proxy prefix (Vite in dev, nginx in compose).
export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api${path}`, init)
  const body: unknown = await res.json().catch(() => null)
  if (!res.ok) {
    throw new ApiError(
      res.status,
      errorMessage(body) ?? `Request failed (${res.status})`
    )
  }
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the shapes in @workspace/core/api are the contract with the server
  return body as T
}

export const postJson = <T>(path: string, body: unknown) =>
  api<T>(path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  })
