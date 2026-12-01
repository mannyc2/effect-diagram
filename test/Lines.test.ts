// How much of each chart is its own once it's a preset of the chart kit (REWRITE.md at f57f40e5a, step 4, item 18): the lines of
// code below its model's surface, not blank, a comment or an import, read off its file. The pie's are held at 65, the
// xy chart's layout and look, all but its check and its words, at 45, the radar's at 132 and the quadrant chart's at
// 148, what each is as a preset, so no chart grows its own drawing back.
import { describe, expect, it } from "@effect/vitest"
import { readFileSync } from "node:fs"

/** A line that is code: not blank, not a comment, and not an import. */
const code = (line: string): boolean => {
  const text = line.trim()
  return text !== "" && !text.startsWith("//") && !text.startsWith("/*") && !text.startsWith("*") && !text.startsWith("import ")
}

/** A line that opens a declaration at the top of the file, exported or not. */
const opens = (line: string): RegExpExecArray | null => /^(export )?(?:const|type|function) (\w+)/.exec(line)

/**
 * A chart's file below its model's surface, which ends at the first declaration not exported after the last one
 * exported before its check; and the lines of code of each declaration there, by its name, each running to the next.
 */
const chart = (name: string): Readonly<{ below: number; of: (...names: ReadonlyArray<string>) => number }> => {
  const lines = readFileSync(new URL(`../src/types/${name}.ts`, import.meta.url), "utf8").split("\n")
  const check = lines.findIndex((line) => line.startsWith("const check "))
  const exported = lines.reduce((last, line, index) => (index < check && opens(line)?.[1] !== undefined ? index : last), -1)
  const surface = lines.findIndex((line, index) => index > exported && opens(line) !== null && opens(line)?.[1] === undefined)
  const starts = lines.flatMap((line, index) => (index >= surface && opens(line) !== null ? [index] : []))
  const count = (from: number, to: number): number => lines.slice(from, to).filter(code).length
  return {
    below: count(surface, lines.length),
    of: (...names) =>
      names.reduce((sum, wanted) => {
        const at = starts.findIndex((start) => opens(lines[start] ?? "")?.[2] === wanted)
        return at < 0 ? sum : sum + count(starts[at] ?? 0, starts[at + 1] ?? lines.length)
      }, 0)
  }
}

describe("each chart's own lines", () => {
  it("holds the pie to 65 lines below its model, its check and its words with them", () => {
    expect(chart("Pie").below).toBeLessThanOrEqual(65)
  })

  it("holds the xy chart's layout and look to 45 lines, all but its check and its words", () => {
    const xy = chart("XyChart")
    expect(xy.below - xy.of("unscaled", "check", "describe")).toBeLessThanOrEqual(45)
  })

  it("holds the radar to 132 lines below its model, what it is as a preset", () => {
    expect(chart("Radar").below).toBeLessThanOrEqual(132)
  })

  it("holds the quadrant chart to 148 lines below its model, what it is as a preset", () => {
    expect(chart("Quadrant").below).toBeLessThanOrEqual(148)
  })
})
