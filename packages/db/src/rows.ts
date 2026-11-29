import { param } from "@prisma/orm-postgres/relational-core/expression"

// Bare interpolations infer their codec from the value, which null has none of.
export const textParam = (value: string | null) =>
  param(value, { codecId: "pg/text@1" })
export const jsonParam = (value: unknown) =>
  param(value ?? null, { codecId: "pg/jsonb@1" })

// Column declarations for `.returnsRow()`.
export const nullableText = { codecId: "pg/text@1", nullable: true } as const
export const nullableInt = { codecId: "pg/int4@1", nullable: true } as const
export const nullableBool = { codecId: "pg/bool@1", nullable: true } as const
export const nullableDate = {
  codecId: "pg/timestamptz-date@1",
  nullable: true,
} as const

// Enum columns come back as plain text. A value outside core's list means the
// contract and core disagree (contract.test.ts compares them), so fail loudly
// instead of passing it on under a type it doesn't have.
export function oneOf<T extends string>(
  values: readonly T[],
  value: string
): T {
  const match = values.find((v) => v === value)
  if (match === undefined) {
    throw new Error(
      `unexpected value ${JSON.stringify(value)}, expected one of: ${values.join(", ")}`
    )
  }
  return match
}

// For a statement that returns a row whenever it succeeds, such as an INSERT
// ... RETURNING: no row means the driver and the SQL disagree.
export function onlyRow<T>(rows: readonly T[]): T {
  const [row] = rows
  if (row === undefined) throw new Error("the statement returned no row")
  return row
}
