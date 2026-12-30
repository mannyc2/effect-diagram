/**
 * `Agent.guide`: which types there are, in which order for a need told in words, and one type in full; and what the host
 * can do.
 */
import * as Agent from "@effect-diagram/agent/Agent"
import * as Diagram from "@effect-diagram/core/Diagram"
import * as Problem from "@effect-diagram/doc/Problem"
import * as Assets from "@effect-diagram/render/Assets"
import * as Png from "@effect-diagram/render/Png"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import { Boxes, host, LINES, named } from "./boxes.ts"

const isTypes = Data.taggedEnum<Agent.GuideResult>().$is("Types")

const PNG_OFF =
  "PNG drawing unavailable: no rasterizer provided (Png.layerWasm or Png.layerNative), so draw answers with SVG."
const PICTURES_OFF =
  "Pictures by address unavailable: no Assets service provided, so only data URLs load; other pictures " +
  "draw as placeholders, each a missing-image problem."

describe("what a host can do", () => {
  const rasterizer = Layer.succeed(
    Png.Rasterizer,
    Png.Rasterizer.of({ rasterize: () => Effect.succeed(new Uint8Array()) })
  )
  const hosts: ReadonlyArray<readonly [string, Layer.Layer<never>, png: boolean, assets: boolean, words: string]> = [
    ["neither", Layer.empty, false, false, `${PNG_OFF} ${PICTURES_OFF}`],
    ["PNGs", rasterizer, true, false, `PNG drawing available. ${PICTURES_OFF}`],
    ["pictures", Assets.layerMemory({}), false, true, `${PNG_OFF} Pictures by address available.`]
  ]
  for (const [name, services, png, assets, words] of hosts) {
    it.effect(`says so of ${name}, in fields and in words`, () =>
      Effect.gen(function*() {
        const can = yield* Agent.capabilities
        expect(can).toEqual({ services: [{ id: "png", active: png }, { id: "assets", active: assets }], types: 1 })
        expect(Agent.describeCapabilities(can)).toBe(`This host serves one diagram type. ${words}`)
      }).pipe(Effect.provide(Layer.merge(services, Diagram.register([Boxes])))))
  }

  it.effect("counts the types it serves, none where it registers none", () =>
    Effect.gen(function*() {
      const can = yield* Agent.capabilities
      expect(can.types).toBe(0)
      expect(Agent.describeCapabilities(can)).toMatch(/^This host serves 0 diagram types\. /)
      const two = yield* Agent.capabilities.pipe(Effect.provide(Diagram.register([Boxes, named("lanes")])))
      expect(Agent.describeCapabilities(two)).toMatch(/^This host serves 2 diagram types\. /)
    }))
})

describe("guide", () => {
  const ADVICE = `${Agent.instructions}\n\nThis host serves 2 diagram types. ${PNG_OFF} ${PICTURES_OFF}`
  const two = host([Boxes, named("lanes", "Work by who does it.", "Dates.")])

  it.effect("lists every type with what it is for, and says how to go about it and what the host can do", () =>
    Effect.gen(function*() {
      expect(yield* Agent.guide({})).toEqual({
        _tag: "Types",
        types: [
          { type: "boxes", use: "Boxes and the lines between them.", avoid: "Shares of a whole." },
          { type: "lanes", use: "Work by who does it.", avoid: "Dates." }
        ],
        advice: ADVICE
      })
    }).pipe(Effect.provide(two)))

  it.effect("gives one type in full: its Schema, its example as lines, and its codes after the library's", () =>
    Effect.gen(function*() {
      expect(yield* Agent.guide({ type: "boxes" })).toEqual({
        _tag: "Type",
        type: "boxes",
        advice: ADVICE,
        schema: Diagram.toJsonSchema(Boxes),
        example: LINES,
        codes: [...Problem.codes, { code: "boxes/alone", severity: "warning", summary: "A box no line touches." }]
      })
    }).pipe(Effect.provide(two)))

  it.effect("lists the types where none has the name asked for", () =>
    Effect.gen(function*() {
      const none = yield* Agent.guide({ type: "rings" })
      expect(none.advice).toBe("No type here is named rings: pick one of these.")
      expect(isTypes(none) && Array.map(none.types, (t) => t.type)).toEqual(["boxes", "lanes"])
    }).pipe(Effect.provide(two)))
})

describe("guide with a need", () => {
  const types = host([
    named("pie", "The shares of a whole.", "Tasks in order."),
    named("gantt", "Tasks on their dates.", "Shares of a whole."),
    named("flow", "Tasks in order, and the choices on the way.", "Dates of tasks."),
    named("boxes", "A category and what it holds, order aside.", "Glass.")
  ])
  /** What the answer says of its order, whatever the need: shared words are too weak to choose a type by. */
  const NO_CHOICE = "Those that share words with the need, if any do, come first, which is no choice yet: go by what " +
    "each is for. Where none fits, no diagram is an answer: prose or a table may say it better, and in code " +
    "effect-diagram/Visual draws a graphic of your own."
  const orderFor = (need: string) =>
    Effect.gen(function*() {
      const found = yield* Agent.guide({ need })
      expect(found.advice).toBe(NO_CHOICE)
      return isTypes(found) && Array.map(found.types, (t) => t.type)
    })
  // Four types, those alike as they are served. A word one type's use has weighs ln 5 (1.61), a word of two ln 2.5
  // (0.92); one a type's `avoid` alone has weighs as much against it; a type's own name weighs 3 ln 5 (4.83).
  const needs: ReadonlyArray<readonly [string, need: string, types: ReadonlyArray<string>]> = [
    ["the type whose use has the word first, and last the one it is not for", "a whole", [
      "pie",
      "flow",
      "boxes",
      "gantt"
    ]],
    ["first by a word in the plural for the one", "one share", ["pie", "flow", "boxes", "gantt"]],
    ["first by a word in the one for the plural", "categories", ["boxes", "pie", "gantt", "flow"]],
    ["first by a word whose plural has es", "a choice", ["flow", "pie", "gantt", "boxes"]],
    ["first by a word whatever its case", "SHARES", ["pie", "flow", "boxes", "gantt"]],
    ["the types that share a word first, in the order they are served", "tasks", ["gantt", "flow", "boxes", "pie"]],
    ["the type with more of the words first", "tasks and choices", ["flow", "gantt", "boxes", "pie"]],
    ["the type with the rarer word first", "tasks, by category", ["boxes", "gantt", "flow", "pie"]],
    ["later a type that is not for a word asked for", "shares in order", ["flow", "boxes", "pie", "gantt"]],
    ["the type named first, whatever else is asked", "a gantt of choices", ["gantt", "flow", "pie", "boxes"]],
    ["all of them, however many share a word", "a gantt, shares, choices and categories", [
      "gantt",
      "pie",
      "flow",
      "boxes"
    ]]
  ]
  for (const [name, need, expected] of needs) {
    it.effect(`lists ${name}`, () =>
      Effect.gen(function*() {
        expect(yield* orderFor(need)).toEqual(expected)
      }).pipe(Effect.provide(types)))
  }

  const none: ReadonlyArray<readonly [string, string]> = [
    ["no type's use has a word of it", "a map of the city"],
    ["it is glue words alone, though every type's use has them", "of the and it what on"],
    ["only what a type is not for has the word", "glass"],
    ["a word of its use weighs no more than one it is not for", "a category of glass"],
    ["it is empty", ""]
  ]
  for (const [name, need] of none) {
    it.effect(`lists them as they are served where ${name}`, () =>
      Effect.gen(function*() {
        expect(yield* orderFor(need)).toEqual(["pie", "gantt", "flow", "boxes"])
      }).pipe(Effect.provide(types)))
  }
})
