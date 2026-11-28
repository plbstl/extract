import {
  queryOptions,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query"
import type {
  DocumentSummary,
  DocumentView,
  ReviewStatus,
  UploadResult,
  ValueView,
} from "@workspace/core/api"

import { api, postJson } from "@/lib/api.ts"
import { isActive } from "@/lib/format.ts"

const POLL_MS = 2000

export const documentKeys = {
  all: ["documents"] as const,
  detail: (id: string) => ["documents", id] as const,
  progress: (id: string) => ["documents", id, "progress"] as const,
  version: (id: string, number: number) =>
    ["documents", id, "versions", number] as const,
}

// Poll only while something is queued or extracting; a document changes state a
// handful of times and only the worker knows when.
export const documentsQuery = () =>
  queryOptions({
    queryKey: documentKeys.all,
    queryFn: () => api<DocumentSummary[]>("/documents"),
    refetchInterval: (query) =>
      query.state.data?.some((d) => isActive(d.version.status))
        ? POLL_MS
        : false,
  })

export const documentQuery = (id: string) =>
  queryOptions({
    queryKey: documentKeys.detail(id),
    queryFn: () => api<DocumentView>(`/documents/${encodeURIComponent(id)}`),
    refetchInterval: (query) =>
      query.state.data && isActive(query.state.data.version.status)
        ? POLL_MS
        : false,
  })

export const versionQuery = (id: string, number: number) =>
  queryOptions({
    queryKey: documentKeys.version(id, number),
    queryFn: () =>
      api<DocumentView>(
        `/documents/${encodeURIComponent(id)}/versions/${number}`
      ),
  })

export function useUpload() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (input: { type: string; file: File }) => {
      const form = new FormData()
      form.set("type", input.type)
      form.set("file", input.file)
      return api<UploadResult>("/documents", { method: "POST", body: form })
    },
    onSettled: () => client.invalidateQueries({ queryKey: documentKeys.all }),
  })
}

export function useUploadVersion(id: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (file: File) => {
      const form = new FormData()
      form.set("file", file)
      return api<UploadResult>(
        `/documents/${encodeURIComponent(id)}/versions`,
        { method: "POST", body: form }
      )
    },
    onSettled: () => client.invalidateQueries({ queryKey: documentKeys.all }),
  })
}

export function useRetry(id: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: () =>
      api<unknown>(`/documents/${encodeURIComponent(id)}/retry`, {
        method: "POST",
      }),
    onSettled: () => client.invalidateQueries({ queryKey: documentKeys.all }),
  })
}

export type ReviewInput =
  | { action: "approve" }
  | { action: "correct"; value: string; note?: string }

const bucket: Record<
  ReviewStatus,
  "pending" | "approved" | "corrected" | "carriedOver"
> = {
  pending: "pending",
  approved: "approved",
  corrected: "corrected",
  carried_over: "carriedOver",
}

function applyReview(
  view: DocumentView,
  valueId: string,
  input: ReviewInput
): DocumentView {
  const progress = { ...view.progress }
  const values = view.values.map((v): ValueView => {
    if (v.id !== valueId) return v
    const status: ReviewStatus =
      input.action === "approve" ? "approved" : "corrected"
    progress[bucket[v.status]]--
    progress[bucket[status]]++
    if (v.status === "pending" && v.extracted.value === null) progress.gaps--
    const value = input.action === "approve" ? v.extracted.value : input.value
    return {
      ...v,
      status,
      effectiveValue: value,
      review: {
        action: input.action,
        value,
        note: input.action === "correct" ? (input.note ?? null) : null,
        carried: false,
        at: new Date().toISOString(),
      },
    }
  })
  return { ...view, values, progress }
}

// Approve and correct update the page at once and roll back if the API refuses.
export function useReview(
  documentId: string,
  options: { onApproved?: (valueId: string) => void } = {}
) {
  const client = useQueryClient()
  const key = documentKeys.detail(documentId)
  return useMutation({
    mutationFn: ({ valueId, input }: { valueId: string; input: ReviewInput }) =>
      postJson<{ value: ValueView }>(
        `/values/${encodeURIComponent(valueId)}/review`,
        input
      ),
    onMutate: async ({ valueId, input }) => {
      await client.cancelQueries({ queryKey: key })
      const previous = client.getQueryData<DocumentView>(key)
      if (previous)
        client.setQueryData(key, applyReview(previous, valueId, input))
      return { previous }
    },
    onError: (_err, _vars, context) => {
      if (context?.previous) client.setQueryData(key, context.previous)
    },
    // Here, not in mutate's options: an approved card moves to another section,
    // which unmounts it, and mutate's callbacks skip an unmounted caller.
    onSuccess: (_data, { valueId, input }) => {
      if (input.action === "approve") options.onApproved?.(valueId)
    },
    onSettled: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: key }),
        client.invalidateQueries({
          queryKey: documentKeys.progress(documentId),
        }),
        client.invalidateQueries({ queryKey: documentKeys.all, exact: true }),
      ])
    },
  })
}
