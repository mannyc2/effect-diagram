// Portions ported from Pele 1.13.0 (src/diagrams/common/generics.ts), Copyright (c) 2026 kepano, MIT License; the licence's text is in test/corpus/LICENSE-pele.

function tildes(text: string): number {
  let count = 0
  for (let i = text.indexOf("~"); i !== -1; i = text.indexOf("~", i + 1)) count++
  return count
}

// Pairs tildes from the outside in: the first with the last, the second with the one before it.
function pairTildes(text: string): string {
  const count = tildes(text)
  if (count <= 1) return text
  const lead = count % 2 !== 0 && text.startsWith("~")
  const chars = text.split("")
  const at: Array<number> = []
  for (let i = lead ? 1 : 0; i < chars.length; i++) if (chars[i] === "~") at.push(i)
  for (let lo = 0, hi = at.length - 1; lo < hi; lo++, hi--) {
    const left = at[lo]
    const right = at[hi]
    if (left !== undefined && right !== undefined) {
      chars[left] = "<"
      chars[right] = ">"
    }
  }
  return chars.join("")
}

// Turns `List~int~` into `List<int>`, with the quirks of Mermaid's parseGenericTypes around commas.
export function parseGenericTypes(input: string): string {
  if (!input.includes("~")) return input
  const sets = input.split(/(,)/)
  const output: Array<string> = []
  for (let i = 0; i < sets.length; i++) {
    let set = sets[i] ?? ""
    const prev = sets[i - 1]
    const next = sets[i + 1]
    if (set === "," && prev !== undefined && next !== undefined && tildes(prev) === 1 && tildes(next) === 1) {
      set = `${prev},${next}`
      i++
      output.pop()
    }
    output.push(pairTildes(set))
  }
  return output.join("")
}
