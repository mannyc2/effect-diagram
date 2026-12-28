/** JSON read as it streams in: what each chunk's answer holds, and what it says of the rest. */
import * as Data from "@effect-diagram/doc/Data"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import { example } from "./toy.ts"

const write = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown))
/** What a reader answers to each chunk, the problems by code and severity. */
const reads = (...chunks: ReadonlyArray<string>) => {
  const read = Data.partialJson()
  return Array.map(
    chunks,
    (c) => Array.map(read(c), (r) => [r.value, Array.map(r.problems, (p) => `${p.code} ${p.severity}`)])
  )
}

describe("Data.partialJson", () => {
  it("leaves a part half written for a later chunk, and closes what is open", () => {
    expect(reads("{\"nodes\":[{\"id\":\"a\"},{\"id\":\"b", "\"}],\"edges\":[]}")).toEqual([
      [[{ nodes: [{ id: "a" }] }, ["omitted warning"]]],
      [[{ nodes: [{ id: "a" }, { id: "b" }], edges: [] }, []]]
    ])
    // A brace, a bracket or a quote in a string is text; a number is whole only when something follows it.
    expect(reads("{\"title\":\"a } ] \\\" {\",\"n\":12", "3,")).toEqual([
      [[{ title: "a } ] \" {" }, ["omitted warning"]]],
      [[{ title: "a } ] \" {", n: 123 }, ["omitted warning"]]]
    ])
  })

  it.effect("answers only when the value or what it says changes, read chunk by chunk as at once", () =>
    Effect.gen(function*() {
      const text = yield* write(example)
      const read = Data.partialJson()
      const answers = Array.flatMap(Array.fromIterable(text), (c) => read(c))
      expect(answers.at(-1)).toEqual({ value: example, open: 0, problems: [] })
      expect(
        new Set(
          yield* Effect.forEach(answers, (a) => Effect.map(write(a.value), (w) => `${w} ${a.problems.length}`), {
            concurrency: 1
          })
        )
          .size
      ).toBe(answers.length)
      expect(reads(text)).toEqual([[[example, []]]])
    }))

  it("says what of the text lies outside the JSON, and stops where the JSON does not read", () => {
    expect(reads("Here:\n{\"a\":1}", "\n```", " ")).toEqual([[[{ a: 1 }, ["omitted warning"]]], [], []])
    expect(reads("{\"a\":1}", "\n```")).toEqual([[[{ a: 1 }, []]], [[{ a: 1 }, ["omitted warning"]]]])
    expect(reads("{\"a\":[1,", "2 3],\"b\":1}", "{")).toEqual([
      [[{ a: [1] }, ["omitted warning"]]],
      [[{ a: [1] }, ["syntax error"]]],
      []
    ])
  })

  it("gives a text still open by its whole lines, in a list too, and says how much is open", () => {
    const opens = (text: string) => Array.map(Data.partialJson()(text), (r) => [r.value, r.open])
    // The text and the object round it; and a list between the two.
    expect(opens("{\"title\":\"one\\ntwo")).toEqual([[{ title: "one\n" }, 2]])
    expect(opens("{\"tags\":[\"one\\ntw")).toEqual([[{ tags: ["one\n"] }, 3]])
    // No line has ended: none written yet, a backslash and then an n, and a key's.
    expect(opens("{\"title\":\"one")).toEqual([[{}, 1]])
    expect(opens("{\"title\":\"one\\\\ntwo")).toEqual([[{}, 1]])
    expect(opens("{\"one\\ntwo")).toEqual([[{}, 1]])
  })

  it("says how far it read", () => {
    const far = (text: string) =>
      Array.flatMap(Data.partialJson()(text), (r) => Array.map(r.problems, (p) => p.message))
    const said = (from: number, to: number, of: number) => [
      `characters ${from} to ${to} of ${of} read as JSON so far: drawn from their complete parts`
    ]
    // Right after a text's closing quote; after the brace, as no value is whole; and up to the comma.
    expect(far("{\"a\":\"b\"")).toEqual(said(0, 8, 8))
    expect(far("{\"a\":12")).toEqual(said(0, 1, 7))
    expect(far("so {\"a\":12, ")).toEqual(said(3, 10, 12))
  })

  it("reads the first object in the text, and nothing that is in none", () => {
    expect(reads("[{\"a\":1}", ",{\"a\":2}]")).toEqual([[[{ a: 1 }, ["omitted warning"]]], []])
    expect(reads("[1, 2]", " \"one\"", " 3")).toEqual([[], [], []])
  })
})
