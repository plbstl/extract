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
