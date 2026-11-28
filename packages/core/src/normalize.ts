// Typographic variants a model substitutes when it quotes; folding them changes no content.
const FOLD = new Map<string, string>([
  ["‘", "'"],
  ["’", "'"],
  ["‚", "'"],
  ["‛", "'"],
  ["′", "'"],
  ["“", '"'],
  ["”", '"'],
  ["„", '"'],
  ["‟", '"'],
  ["″", '"'],
  ["‐", "-"],
  ["‑", "-"],
  ["‒", "-"],
  ["–", "-"],
  ["—", "-"],
  ["―", "-"],
  ["−", "-"],
])

const WHITESPACE = /\s/u

export type NormalizedText = {
  text: string
  // For each UTF-16 unit of `text`, the [start, end) range of the original it came from.
  starts: number[]
  ends: number[]
}

// The one normalization behind validation, locate and carry-over: NFKC per code
// point, typographic folding, whitespace runs to one space, trimmed, case kept.
// Working per code point is what lets locate map a match back to the original.
export function normalizeWithMap(input: string): NormalizedText {
  let text = ""
  const starts: number[] = []
  const ends: number[] = []
  let space: [number, number] | null = null
  let i = 0
  while (i < input.length) {
    const original = String.fromCodePoint(input.codePointAt(i) ?? 0)
    const next = i + original.length
    for (const unit of original.normalize("NFKC")) {
      const folded = FOLD.get(unit) ?? unit
      if (WHITESPACE.test(folded)) {
        space = space ? [space[0], next] : [i, next]
        continue
      }
      if (space) {
        if (text.length > 0) {
          text += " "
          starts.push(space[0])
          ends.push(space[1])
        }
        space = null
      }
      text += folded
      for (let k = 0; k < folded.length; k++) {
        starts.push(i)
        ends.push(next)
      }
    }
    i = next
  }
  return { text, starts, ends }
}

export const normalize = (input: string): string => normalizeWithMap(input).text

export type TextRange = { start: number; end: number }

// The [start, end) range of the quote in the original text, for highlighting.
// Computed on read: ranges are never stored or compared across versions.
export function locate(quote: string, text: string): TextRange | null {
  const needle = normalize(quote)
  if (needle === "") return null
  const haystack = normalizeWithMap(text)
  const at = haystack.text.indexOf(needle)
  if (at < 0) return null
  const start = haystack.starts[at]
  const end = haystack.ends[at + needle.length - 1]
  return start === undefined || end === undefined ? null : { start, end }
}
