export class ApiError extends Error {
  readonly status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

// The API serves the brief's paths; /api is the proxy prefix (Vite in dev, nginx in compose).
export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api${path}`, init)
  const body = (await res.json().catch(() => null)) as {
    message?: string
    error?: string
  } | null
  if (!res.ok) {
    throw new ApiError(
      res.status,
      body?.message ?? body?.error ?? `Request failed (${res.status})`
    )
  }
  return body as T
}

export const postJson = <T>(path: string, body: unknown) =>
  api<T>(path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  })
