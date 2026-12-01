/**
 * A problem's code is one kebab-case word, such as `missing-node`. Agents match a problem by its code, so a code
 * holds no space and no capital, whatever part, field or name the problem is about. Problems are plain objects,
 * made in hundreds of places, so this holds the rule where they come out: every type's reader and check, over
 * Mermaid's documented examples and the package's own diagrams, and over each of them slipped.
 *
 * A text slips as `mutations` slips it: a line dropped, doubled or swapped, or a character dropped or put in. A
 * model slips at one place at a time: an item of a list doubled or dropped, a number made -1, or a text made empty.
 * A slipped model is checked where its type's Schema still takes it. A model's slip reaches what no text can:
 * Mermaid's sankey reader keeps a node's width in range, and its use case reader makes one use case of two with
 * one id.
 */
import { describe, expect, it } from "@effect/vitest"
import { Effect, Schema } from "effect"
import { readdirSync } from "node:fs"
import { Format, type Problem } from "effect-diagram"
import { LabelsBank, Ptr, Where } from "effect-diagram/examples"
import { all } from "effect-diagram/mermaid"
import { Flowchart } from "effect-diagram/types"
import { corpus, mutations } from "./harness.ts"
import { NAMES, typeOf } from "./reading.ts"

/** One kebab-case word. */
const WORD = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

const ENDING = "-docs.json"

/** The corpus's files, each named for the type its examples are of. */
const names = readdirSync(new URL("./corpus/", import.meta.url))
  .filter((name) => name.endsWith(ENDING))
  .map((name) => name.slice(0, -ENDING.length))
  .sort()

/** How many slips of each documented example are read, as many as `holdsToOracle` reads. */
const SLIPS = 40

/** Each value one slip away from the one given: an item of a list doubled or dropped, a number made -1, or a text made empty. */
const slips = (value: unknown): ReadonlyArray<unknown> => {
  if (Array.isArray(value)) {
    return [
      ...value.flatMap((item, at) => [[...value.slice(0, at), item, ...value.slice(at)], [...value.slice(0, at), ...value.slice(at + 1)]]),
      ...value.flatMap((item, at) => slips(item).map((slipped) => value.map((each, other) => (other === at ? slipped : each))))
    ]
  }
  if (typeof value === "number") return value === -1 ? [] : [-1]
  if (typeof value === "string") return value === "" ? [] : [""]
  if (value !== null && typeof value === "object") return Object.entries(value).flatMap(([key, item]) => slips(item).map((slipped) => ({ ...value, [key]: slipped })))
  return []
}

/** The package's own diagrams, each a flowchart. */
const EXAMPLES: ReadonlyArray<unknown> = [
  LabelsBank.links,
  LabelsBank.flowing,
  LabelsBank.explained,
  Ptr.feeds,
  Where.everyRecord,
  ...Where.PAYMENT_IDS.flatMap((payment) => Where.entriesOf(payment).map((entry) => Where.recordsOf(payment, entry)))
]

/** Each code given, with where it was first given: the type or the text, and the problem's path or words. */
const given = new Map<string, string>()

/** The types whose check found a problem. */
const reached = new Set<string>()

const give = (where: string, problems: ReadonlyArray<Problem.Problem>): void => {
  for (const problem of problems) {
    if (!given.has(problem.code)) given.set(problem.code, `${where}: ${problem.path === "" ? problem.what : problem.path}`)
  }
}

const check = (name: string, model: unknown): void => {
  const problems = typeOf(name).type.check(model)
  if (problems.length > 0) reached.add(name)
  give(name, problems)
}

/** A model checked, with each of its slips that its type's Schema takes. */
const checkSlipped = (name: string, model: unknown): void => {
  const takes = Schema.is(typeOf(name).Model)
  for (const each of [model, ...slips(model)]) if (takes(each)) check(name, each)
}

/** Each documented example, then its slips, each with the name of its corpus file. */
const texts = names.flatMap((name) =>
  corpus(name).flatMap((text, index) => [text, ...mutations(text, 1 + index * 7919, SLIPS)].map((each, slip) => ({ name, text: each, slipped: slip > 0 })))
)

const founds = Effect.runSync(Effect.forEach(texts, ({ text }) => Format.read({ text, format: "mermaid" })).pipe(Effect.provide(Format.Formats.layer([all]))))

founds.forEach((found, index) => {
  const { name, slipped } = texts[index]!
  give(`${name} text`, found.problems)
  for (const entry of found.entries) {
    if (!NAMES.includes(entry.type.name)) continue
    if (slipped) check(entry.type.name, entry.model)
    else checkSlipped(entry.type.name, entry.model)
  }
})

for (const model of EXAMPLES) checkSlipped("flowchart", model)

describe("a problem's code", () => {
  it("is one kebab-case word, from every type's reader and check, over the corpus, the package's diagrams and their slips", () => {
    expect([...given].filter(([code]) => !WORD.test(code)).map(([code, where]) => `${code} (${where})`)).toEqual([])
  })

  it("comes from every type whose check can find a problem, and from each place that made a code from a name", () => {
    // The info diagram holds nothing that can be wrong, so its check finds nothing.
    expect(NAMES.filter((name) => !reached.has(name))).toEqual(["info"])
    expect([...given.keys()]).toEqual(expect.arrayContaining(["duplicate-use-case", "unknown-end", "sankey-node-width", "sankey-node-padding", "quadrant-syntax", "quadrant-unrecognized"]))
  })

  it("comes from the package's diagrams too, each a flowchart its Schema takes", () => {
    expect(EXAMPLES.filter((model) => !Schema.is(Flowchart.Model)(model))).toEqual([])
  })
})
