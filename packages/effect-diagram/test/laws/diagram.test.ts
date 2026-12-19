/**
 * The diagram laws (spec 05 §3, laws 1, 2 and 4) on every built-in type, over its guide example, and each strengthened
 * law failing once on a planted mutant of the thing it checks (the old law passed each of them).
 */
import { describe, expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Kernel from "effect-diagram/Kernel"
import * as Scene from "effect-diagram/Scene"
import * as Testing from "effect-diagram/testing"
import * as Types from "effect-diagram/Types"
import { Flowchart } from "effect-diagram/types/flowchart"
import * as Visual from "effect-diagram/Visual"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Equal from "effect/Equal"
import * as Exit from "effect/Exit"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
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

  it.effect("diagramUsesPublicVisualLaw fails on a visual that repeats the drawing as one leaf, which compiles to it", () =>
    Effect.gen(function*() {
      const { scene } = yield* Diagram.draw(Flowchart, Flowchart.guide.example)
      const opaque: Testing.DiagramLaws.ToVisual = () => Effect.succeed(Visual.fromScene(scene))
      expect(Equal.equals(yield* Visual.compile(Visual.fromScene(scene)), scene)).toBe(true)
      const r = yield* DiagramLaws.diagramUsesPublicVisualLaw(Flowchart, Flowchart.guide.example, { toVisual: opaque })
      expect(r.ok).toBe(false)
      expect(r.message).toContain("reaches every part by its key")
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("visualFoldRoundTripLaw fails on a JSON that leaves out the names a visual binds, its marks intact", () =>
    Effect.gen(function*() {
      const nameless = (visual: Visual.Visual) =>
        String.replaceAll(/"names":\["[^\]]*\]/g, `"names":[]`)(DiagramLaws.fold(visual))
      const r = yield* DiagramLaws.visualFoldRoundTripLaw(Flowchart, Flowchart.guide.example, { write: nameless })
      expect(r.ok).toBe(false)
      expect(r.message).toContain("by its key")
      const solverless = (visual: Visual.Visual) =>
        String.replaceAll(/,?"solver":"[^"]*"/g, "")(DiagramLaws.fold(visual))
      const s = yield* DiagramLaws.visualFoldRoundTripLaw(Flowchart, Flowchart.guide.example, { write: solverless })
      expect(s.message).toContain("audits the same")
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("drawSeparatesDefectLaw fails on a draw deaf to its budget, and on one that types a throw", () =>
    Effect.gen(function*() {
      const deaf: Testing.DiagramLaws.Draw = (d, m) =>
        Effect.provideService(Diagram.draw(d, m), Kernel.Budget, Kernel.limits())
      const r = yield* DiagramLaws.drawSeparatesDefectLaw(Flowchart, Flowchart.guide.example, { draw: deaf })
      expect(r.message).toContain("needs more than one unit")
      const typing: Testing.DiagramLaws.Draw = (d, m) =>
        Effect.catchDefect(
          Diagram.draw(d, m),
          (cause) => Effect.fail(new Diagram.DrawError({ reason: "LayoutFailed", diagram: d.name, cause }))
        )
      const t = yield* DiagramLaws.drawSeparatesDefectLaw(Flowchart, Flowchart.guide.example, { draw: typing })
      expect(t.message).toContain("throws dies")
    }).pipe(Effect.provide(Testing.fixedText())))
})
