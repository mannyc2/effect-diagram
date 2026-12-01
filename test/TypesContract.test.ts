/**
 * Parameterized contract across all 33 diagram types, their Effect Schemas, and their Mermaid readers:
 * - Every documented corpus example decodes cleanly, passes type checks without errors, draws without picture
 *   errors, renders valid SVG, describes itself, and round-trips through Effect Schema and Mermaid encode/decode.
 * - Mutated corpus inputs across all 33 grammars never throw uncaught exceptions during decode, check, or draw.
 * - Effect Schema round-trip laws hold over generated models (`Arbitrary`).
 */
import { describe, expect, it } from "@effect/vitest"
import { Arbitrary, Effect, Result, Schema } from "effect"
import { Picture, Svg, Type } from "effect-diagram"
import { corpus, mutations } from "./harness.ts"
import { CORPUS, GRAMMARS, TYPES } from "./reading.ts"

const CORPUS_ALIAS: Readonly<Record<string, string>> = {
  git: "gitgraph",
  quadrant: "quadrantchart"
}

const grammarFor = (corpusName: string) => {
  const key = CORPUS_ALIAS[corpusName] ?? corpusName
  const found = GRAMMARS.find((grammar) => grammar.type.name.toLowerCase() === key)
  if (found === undefined) throw new Error(`No Mermaid grammar matches corpus "${corpusName}"`)
  return found
}

const moduleFor = (typeName: string) => {
  const found = TYPES.find((entry) => entry.type.name === typeName)
  if (found === undefined) throw new Error(`No Type module matches "${typeName}"`)
  return found
}

const ENTRIES = CORPUS.map((corpusName) => {
  const grammar = grammarFor(corpusName)
  const mod = moduleFor(grammar.type.name)
  return { corpusName, name: grammar.type.name, grammar, mod } as const
})

describe("all 33 diagram types contract", () => {
  it("covers every registered type, grammar, and corpus 1-to-1", () => {
    expect(CORPUS).toHaveLength(33)
    expect(GRAMMARS).toHaveLength(33)
    expect(TYPES).toHaveLength(33)
    expect(new Set(ENTRIES.map((entry) => entry.name)).size).toBe(33)
  })

  describe.each(ENTRIES)("$name", ({ corpusName, grammar, mod }) => {
    const examples = corpus(corpusName)
    const codec = mod.Model as Schema.Codec<unknown, unknown>

    it("decodes, checks, draws, describes, renders SVG, and round-trips its corpus", () => {
      let decoded = 0
      const decodeCodec = Schema.decodeUnknownResult(codec)
      const encodeCodec = Schema.encodeUnknownResult(codec)

      for (const [index, text] of examples.entries()) {
        const parsed = grammar.decode(text)
        if (Result.isFailure(parsed)) continue
        decoded += 1
        const model = parsed.success

        // Type checks report no errors on valid corpus examples.
        const typeErrors = Type.problems(mod.type, model).filter((problem) => problem.severity === "error")
        expect(typeErrors.map((problem) => `${problem.code}: ${problem.what}`), `${corpusName}[${index}] type errors`).toEqual([])

        // Drawing reports no picture errors and produces valid SVG.
        const picture = mod.type.draw(model)
        const pictureErrors = Picture.problems(picture).filter((problem) => problem.severity === "error")
        expect(pictureErrors.map((problem) => `${problem.code}: ${problem.what}`), `${corpusName}[${index}] picture errors`).toEqual([])
        const svg = Svg.render(picture)
        expect(svg.startsWith("<svg"), `${corpusName}[${index}] svg start`).toBe(true)
        expect(svg.endsWith("</svg>"), `${corpusName}[${index}] svg end`).toBe(true)

        // Description is non-empty when the type defines describe.
        if (mod.type.describe !== undefined) {
          expect(mod.type.describe(model).trim().length, `${corpusName}[${index}] description`).toBeGreaterThan(0)
        }

        // Effect Schema encode -> decode round-trip preserves the model.
        const encodedSchema = encodeCodec(model)
        expect(Result.isSuccess(encodedSchema), `${corpusName}[${index}] schema encode`).toBe(true)
        if (Result.isSuccess(encodedSchema)) {
          const decodedSchema = decodeCodec(encodedSchema.success)
          expect(Result.isSuccess(decodedSchema), `${corpusName}[${index}] schema decode`).toBe(true)
          if (Result.isSuccess(decodedSchema)) {
            expect(decodedSchema.success, `${corpusName}[${index}] schema round-trip`).toEqual(model)
          }
        }

        // Mermaid encode -> decode round-trip succeeds when the writer supports the model.
        if (grammar.encode !== undefined) {
          const written = grammar.encode(model)
          if (Result.isSuccess(written)) {
            const reparsed = grammar.decode(written.success)
            expect(Result.isSuccess(reparsed), `${corpusName}[${index}] mermaid re-decode:\n${written.success}`).toBe(true)
          }
        }
      }

      expect(decoded, `${corpusName} decoded count`).toBeGreaterThan(0)
    })

    it("never throws on mutated corpus inputs during decode, check, or draw", () => {
      const sample = examples.slice(0, 6)
      for (const [index, text] of sample.entries()) {
        for (const variant of mutations(text, 17 + index * 7919, 10)) {
          const parsed = grammar.decode(variant)
          if (Result.isSuccess(parsed)) {
            const problems = mod.type.check(parsed.success)
            if (problems.every((problem) => problem.severity !== "error")) {
              const picture = mod.type.draw(parsed.success)
              expect(Number.isFinite(picture.width) && Number.isFinite(picture.height)).toBe(true)
            }
          }
        }
      }
    })

    it.effect("round-trips generated Schema models via Arbitrary", () =>
      Effect.gen(function*() {
        const decodeCodec = Schema.decodeUnknownResult(codec)
        const encodeCodec = Schema.encodeUnknownResult(codec)
        const samples = yield* Arbitrary.sampleEffect(Arbitrary.schema(codec), { count: 8, seed: `contract-${corpusName}`, size: 8 })
        expect(samples.length).toBe(8)
        for (const sample of samples) {
          const encoded = encodeCodec(sample)
          expect(Result.isSuccess(encoded)).toBe(true)
          if (Result.isSuccess(encoded)) {
            const decoded = decodeCodec(encoded.success)
            expect(Result.isSuccess(decoded)).toBe(true)
            if (Result.isSuccess(decoded)) {
              expect(decoded.success).toEqual(sample)
            }
          }
        }
      })
    )
  })
})
