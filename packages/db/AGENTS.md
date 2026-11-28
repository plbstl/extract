# db

## Changing a column or enum

1. Edit `packages/db/src/prisma/contract.prisma`, re-emit the contract and plan a migration (the `prisma-8` skill).
2. Grep the raw SQL in `packages/db/src`: it names columns and enum values in strings the compiler can't check.
3. An enum's values also live in `packages/core/src/types.ts`. `pnpm --filter @workspace/db test` fails until both sides match.
4. Update the response shapes in `packages/core/src/api.ts`, then what `apps/web` renders from them (labels in `apps/web/src/lib/format.ts`).
