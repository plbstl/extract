import { sameValue } from "./canonical.ts"
import { normalize } from "./normalize.ts"
import type { FieldType, ReviewAction, ValueChange } from "./types.ts"

export type ReviewToCarry = {
  id: number
  action: ReviewAction
  value: string | null
  note: string | null
}

// A field of the latest earlier version whose status is extracted.
export type PreviousValue = {
  id: string
  field: string
  value: string | null
  quote: string | null
  latestReview: ReviewToCarry | null
}

export type NewValue = { field: string; type: FieldType; value: string | null }

export type CarryDecision = {
  change: ValueChange
  previousValueId: string | null
  carry: ReviewToCarry | null
}

// Carry only what can be proven unchanged: the old quote still occurs in the new
// text and the new extraction reads the same value. Quote presence alone can
// carry a review onto a different value (a short quote that reappears, or a
// correction that followed a wrong quote). Gaps have no quote, so they never carry.
// Each value comes back with its decision, so callers never pair them by index.
export function decideCarryOver<V extends NewValue>(
  newText: string,
  values: V[],
  previous: PreviousValue[] | null
): (V & CarryDecision)[] {
  const text = normalize(newText)
  const byField = new Map((previous ?? []).map((p) => [p.field, p]))
  return values.map((value) => {
    const prior = byField.get(value.field)
    if (!prior) {
      return { ...value, change: "new", previousValueId: null, carry: null }
    }
    const unchanged =
      prior.quote !== null &&
      text.includes(normalize(prior.quote)) &&
      sameValue(value.type, value.value, prior.value)
    return {
      ...value,
      change: unchanged ? "unchanged" : "changed",
      previousValueId: prior.id,
      carry: unchanged ? prior.latestReview : null,
    }
  })
}
