# extract

PDF -> LLM field extraction with human review. Turborepo + pnpm workspaces. The brief is in docs/assignment.md.

## Layout

- `apps/api`: Express 5 API. `apps/worker`: BullMQ worker, sweeper, PDF parsing and the Claude call; the only app that depends on unpdf and the Anthropic SDK. `apps/web`: Vite + React SPA. Design and rationale: `docs/architecture.md`.
- `packages/core`: pure domain logic, no IO. `packages/db`: Prisma schema and client. `packages/config`: shared tsconfig. `packages/ui`: shadcn components.

## Commands

- Copy `.env.example` to `.env` (only when no `.env`), then `pnpm infra` starts postgres + redis and `pnpm dev` runs the apps.
- Before finishing any task: `pnpm lint && pnpm typecheck && pnpm test`. One package: `pnpm --filter <name> test`.
- Integration tests (`*.int.test.ts`): `pnpm infra`, then `pnpm turbo run test:integration --concurrency=1`. They run serially against `app_test` and Redis db 1 and refuse anything else.
- Add dependencies with `pnpm add -E` (exact versions). Versions shared by several packages go in the catalog in `pnpm-workspace.yaml`.

## Invariants (do not violate)

- Postgres is the queue of record. Redis jobs carry only `{ versionId }`.
- Evidence must be a verbatim quote found in that version's parsed text, else the field is a gap.
- `UNIQUE(versionId, field)` on `extracted_values`. Extraction must be idempotent.
- Carry-over compares quotes against text, never offsets.
- Reviews are append-only. Effective value = latest review, else the extracted value.
- Details and fixture traps: the `extraction-invariants` skill.

## Conventions

- Node runs TS natively (`erasableSyntaxOnly`): `.ts` import extensions, `import type` for types, no enums, decorators or parameter properties. No tsconfig paths: use `#lib/*` subpath imports inside the Node apps. `apps/web` is the exception: Vite resolves shadcn's `@/*` and `@workspace/ui/*` paths. It imports `@workspace/core/api` (types only), never the core root, which pulls chrono-node.
- Small conventional commits, one concern each.
- Comments explain why, never what.

## Gotchas

- Prisma 8 is an rc built around `prisma contract emit`. Read the `prisma-8` skill before touching `packages/db`.
- BullMQ 6 runs on node-redis. Pass `connection: createNodeRedisClient(redisClient)` to every Queue and Worker. A Worker without an explicit connection throws.

## Changing a column or enum

1. Edit `packages/db/src/prisma/contract.prisma`, re-emit the contract and plan a migration (the `prisma-8` skill).
2. Grep the raw SQL in `packages/db/src`: it names columns and enum values in strings the compiler can't check.
3. An enum's values also live in `packages/core/src/types.ts`. `pnpm --filter @workspace/db test` fails until both sides match.
4. Update the response shapes in `packages/core/src/api.ts`, then what `apps/web` renders from them (labels in `src/lib/format.ts`).
