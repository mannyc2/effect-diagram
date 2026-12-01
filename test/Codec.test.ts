/**
 * The codec laws, counted (REWRITE.md at f57f40e5a, step 1): of 60 random models of each type, drawn from its Schema's Arbitrary,
 * how many its grammar's codec, `Mermaid.codec(grammar, Model)`, encodes as a text it decodes back to the same model,
 * compared as JSON. A writer that refuses a model, or throws on one, or a reader that reads its text as something
 * else or as a model its Schema refuses, counts it as not back.
 * `test/corpus/codec.json` keeps each grammar's count, and a count may only rise: a change that lowers one fails
 * here and names it, and one that raises it fails until the new count is written down, so a gain can't be spent:
 *
 *   UPDATE_CODEC=1 bun x vitest run test/Codec.test.ts
 *
 */
import { describe, expect, it } from "@effect/vitest"
import { Arbitrary, Effect, Result, Schema } from "effect"
import { readFileSync, writeFileSync } from "node:fs"
import { isDeepStrictEqual } from "node:util"
import { Mermaid } from "effect-diagram/mermaid"
import { GRAMMARS, typeOf } from "./reading.ts"

const FILE = new URL("./corpus/codec.json", import.meta.url)

/** How many models of each grammar's type are drawn, and how big. */
const COUNT = 60
const SIZE = 8

/** A model as JSON keeps it: no undefined fields, so a field left out and one written undefined are one. */
const plain = (value: unknown): unknown => JSON.parse(JSON.stringify(value))

/** How many of a grammar's random models come back unchanged through its writer and reader. */
const back = (grammar: (typeof GRAMMARS)[number]): number => {
  const name = grammar.type.name
  const Model = typeOf(name).Model
  const codec = Mermaid.codec(grammar, Model)
  const models = Effect.runSync(Arbitrary.sampleEffect(Arbitrary.schema(Model), { count: COUNT, seed: `codec-${name}`, size: SIZE }))
  return models.filter((model) => {
    try {
      const written = Schema.encodeUnknownResult(codec)(model)
      if (Result.isFailure(written)) return false
      const read = Schema.decodeResult(codec)(written.success)
      return Result.isSuccess(read) && isDeepStrictEqual(plain(read.success), plain(model))
    } catch {
      return false
    }
  }).length
}

const now: Readonly<Record<string, number>> = Object.fromEntries([...GRAMMARS].sort((a, b) => a.type.name.localeCompare(b.type.name)).map((grammar) => [grammar.type.name, back(grammar)]))
const kept: Readonly<Record<string, number>> = JSON.parse(readFileSync(FILE, "utf8"))

if (process.env["UPDATE_CODEC"] === "1") {
  const fell = Object.keys(now).filter((name) => (now[name] ?? 0) < (kept[name] ?? 0))
  if (fell.length > 0) throw new Error(`A count may only rise, and these fell: ${fell.join(", ")}`)
  writeFileSync(FILE, `${JSON.stringify(now, null, 1)}\n`)
}

describe("the codec laws, counted", () => {
  it("draws 60 random models of each of the 33 types", () => {
    expect(Object.keys(now)).toHaveLength(33)
    expect(Object.keys(kept).sort()).toEqual(Object.keys(now).sort())
  })

  it("reads back at least as many unchanged through Mermaid text as are kept, for every grammar", () => {
    expect(Object.keys(now).filter((name) => (now[name] ?? 0) < (kept[name] ?? 0)).map((name) => `${name}: ${now[name]} of ${COUNT}, ${kept[name]} kept`)).toEqual([])
  })

  it("keeps each count written down, so a gain is held", () => {
    expect(Object.keys(now).filter((name) => (now[name] ?? 0) > (kept[name] ?? 0)).map((name) => `${name}: ${now[name]} of ${COUNT}, ${kept[name]} kept; write it with UPDATE_CODEC=1`)).toEqual([])
  })

  it("reads back at least the 254 of 1,980 counted on Nov 23, 2026, at the rewrite's start", () => {
    expect(Object.keys(kept).length * COUNT).toBe(1980)
    expect(Object.values(kept).reduce((sum, count) => sum + count, 0)).toBeGreaterThanOrEqual(254)
  })
})
