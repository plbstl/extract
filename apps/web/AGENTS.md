# web

- Server state lives only in TanStack Query. No copies in React state, context or a global store. The API base is `/api`.
- Query keys and `queryOptions` live together in `src/queries/documents.ts`, shaped by domain: `["documents"]`, `["documents", id]`, `["documents", id, "versions", number]`.
- Poll with `refetchInterval` only while some document is queued or extracting. Stop on extracted or failed.
- After a review mutation, invalidate that document's keys and the list. Approve and correct update optimistically and roll back on error.
- Every query view handles loading, error, empty, and background-refetch (stale data stays visible) states.
- UI comes from `@workspace/ui` (shadcn). Add components with `pnpm dlx shadcn@latest add <name> -c apps/web`.
