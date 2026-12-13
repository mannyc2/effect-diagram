/** The diagram laws (spec 05 §3, laws 1, 2 and 4) on every built-in type, over its guide example. */
import { describe, expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Scene from "effect-diagram/Scene"
import * as Testing from "effect-diagram/testing"
import * as Types from "effect-diagram/Types"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Schema from "effect/Schema"
import { example, Toy } from "../toy.ts"

const { DiagramLaws } = Testing
const types = Array.map(Types.all, (codec) => codec.diagram)
const encodeScene = /*#__PURE__*/ Schema.encodeUnknownExit(Scene.Schema)

const holds = (r: Testing.LawResult, name: string) =>
  expect(r, `${name}: ${r.law}: ${r.message}`).toMatchObject({ ok: true })

describe("the diagram laws", () => {
  it("covers every built-in type", () => {
    expect(types.length).toBe(33)
  })

  it("diagramBuilderImmutableLaw: building from a diagram changes neither it nor its Schema", () => {
    for (const d of [...types, Toy]) holds(DiagramLaws.diagramBuilderImmutableLaw(d), d.name)
  })

  it.effect("diagramUsesPublicVisualLaw: Visual.compile(Diagram.toVisual(d, m)) is Diagram.draw(d, m).scene", () =>
    Effect.gen(function*() {
      holds(yield* DiagramLaws.diagramUsesPublicVisualLaw(Toy, example), Toy.name)
      for (const d of types) holds(yield* DiagramLaws.diagramUsesPublicVisualLaw(d, d.guide.example), d.name)
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("visualFoldRoundTripLaw: a diagram's visual read back from JSON compiles to an equal scene", () =>
    Effect.gen(function*() {
      for (const d of types) holds(yield* DiagramLaws.visualFoldRoundTripLaw(d, d.guide.example), d.name)
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("drawSeparatesDefectLaw: a throw dies, a draw past its units fails typed", () =>
    Effect.gen(function*() {
      for (const d of types) holds(yield* DiagramLaws.drawSeparatesDefectLaw(d, d.guide.example), d.name)
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("every built-in type's drawing encodes through Scene.Schema (a cynefin region of no domain once failed)", () =>
    Effect.gen(function*() {
      for (const d of types) {
        const { scene } = yield* Diagram.drawTotal(d, d.guide.example)
        expect(Exit.isSuccess(encodeScene(scene)), d.name).toBe(true)
      }
    }).pipe(Effect.provide(Testing.fixedText())))
})
