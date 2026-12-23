/**
 * The diagram laws (spec 05 §3, laws 1, 2 and 4) on every built-in type, over its guide example, and each strengthened
 * law failing once on a planted mutant of the thing it checks (the old law passed each of them).
 */
import { describe, expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Kernel from "effect-diagram/Kernel"
import * as Look from "effect-diagram/Look"
import * as Mermaid from "effect-diagram/Mermaid"
import * as Scene from "effect-diagram/Scene"
import * as Testing from "effect-diagram/testing"
import * as Types from "effect-diagram/Types"
import { mermaid as c4 } from "effect-diagram/types/c4/mermaid"
import { Flowchart } from "effect-diagram/types/flowchart"
import * as Visual from "effect-diagram/Visual"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Equal from "effect/Equal"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import docs from "../corpus/c4-docs.json" with { type: "json" }
import { example, Toy } from "../toy.ts"

const { DiagramLaws } = Testing
const types = Array.map(Types.all, (codec) => codec.diagram)
const SceneJson = /*#__PURE__*/ Schema.fromJsonString(/*#__PURE__*/ Schema.toCodecJson(Scene.Schema))
const encodeScene = /*#__PURE__*/ Schema.encodeEffect(SceneJson)
const decodeScene = /*#__PURE__*/ Schema.decodeEffect(SceneJson)

/** `law` holds on each type; its failure names the type. */
const onEach = <R>(
  law: (d: Diagram.Any) => Effect.Effect<void, Testing.LawError, R>,
  over: ReadonlyArray<Diagram.Any> = types
) =>
  Effect.forEach(
    over,
    (d) =>
      Effect.mapError(law(d), ({ law, message }) => new Testing.LawError({ law, message: `${d.name}: ${message}` })),
    {
      concurrency: 1,
      discard: true
    }
  )

describe("the diagram laws", () => {
  it("covers every built-in type", () => {
    expect(types.length).toBe(33)
  })

  it.effect("diagramBuilderImmutableLaw: building from a diagram changes neither it nor its Schema", () =>
    onEach(DiagramLaws.diagramBuilderImmutableLaw, [...types, Toy]))

  it.effect("diagramUsesPublicVisualLaw: Visual.compile(Diagram.toVisual(d, m)) is Diagram.draw(d, m).scene", () =>
    Effect.gen(function*() {
      yield* DiagramLaws.diagramUsesPublicVisualLaw(Toy, example)
      yield* onEach((d) => DiagramLaws.diagramUsesPublicVisualLaw(d, d.guide.example))
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("visualFoldRoundTripLaw: a diagram's visual read back from JSON compiles to an equal scene", () =>
    onEach((d) => DiagramLaws.visualFoldRoundTripLaw(d, d.guide.example)).pipe(Effect.provide(Testing.fixedText())))

  it.effect("drawSeparatesDefectLaw: a throw dies, a draw past its units fails typed", () =>
    onEach((d) => DiagramLaws.drawSeparatesDefectLaw(d, d.guide.example)).pipe(Effect.provide(Testing.fixedText())))

  it.effect("every built-in type's drawing round-trips through Scene.Schema, in a look with a dark palette and one without", () =>
    Effect.gen(function*() {
      for (const look of [Look.standard, Look.mermaid]) {
        for (const d of types) {
          const { scene } = yield* Diagram.drawTotal(d, d.guide.example, { look })
          expect(yield* decodeScene(yield* encodeScene(scene)), `${d.name} in ${look.name}`).toEqual(scene)
        }
      }
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("Scene.Schema leaves an undefined key out of the JSON, as a title's part when it is written so", () =>
    Effect.gen(function*() {
      const { model } = yield* Effect.fromResult(Mermaid.read([c4])(docs[0]!))
      const drawn = yield* Diagram.drawUnknown(c4.diagram, model)
      const scene = {
        ...drawn.scene,
        marks: Array.map(drawn.scene.marks, (m) => (m.role === "title" ? { ...m, part: undefined } : m))
      }
      expect(Array.some(scene.marks, (m) => "part" in m && m.part === undefined)).toBe(true)
      const json = yield* encodeScene(scene)
      expect(json).not.toContain(`"part":null`)
      expect(yield* decodeScene(json)).toEqual(scene)
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("Scene.Schema takes a font whose weight is undefined, as Text.Font's type does", () =>
    Effect.gen(function*() {
      const words: Scene.Text = {
        _tag: "Text",
        id: "words",
        role: "label",
        x: 0,
        y: 0,
        lines: ["words"],
        widths: [40],
        font: { family: "Geist", size: 14, weight: undefined },
        anchor: "start"
      }
      const scene = Scene.overlay(Scene.empty(100, 100), [words])
      expect(yield* decodeScene(yield* encodeScene(scene))).toEqual(scene)
    }))

  it.effect("diagramUsesPublicVisualLaw fails on a visual that repeats the drawing as one leaf, which compiles to it", () =>
    Effect.gen(function*() {
      const { scene } = yield* Diagram.draw(Flowchart, Flowchart.guide.example)
      const opaque: Testing.DiagramLaws.ToVisual = () => Effect.succeed(Visual.fromScene(scene))
      expect(Equal.equals(yield* Visual.compile(Visual.fromScene(scene)), scene)).toBe(true)
      const r = yield* Effect.flip(
        DiagramLaws.diagramUsesPublicVisualLaw(Flowchart, Flowchart.guide.example, { toVisual: opaque })
      )
      expect(r.message).toContain("reaches every part by its key")
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("visualFoldRoundTripLaw fails on a JSON that leaves out the names a visual binds, its marks intact", () =>
    Effect.gen(function*() {
      const nameless = (visual: Visual.Visual) =>
        String.replaceAll(/"names":\["[^\]]*\]/g, `"names":[]`)(DiagramLaws.fold(visual))
      const r = yield* Effect.flip(
        DiagramLaws.visualFoldRoundTripLaw(Flowchart, Flowchart.guide.example, { write: nameless })
      )
      expect(r.message).toContain("by its key")
      const solverless = (visual: Visual.Visual) =>
        String.replaceAll(/,?"solver":"[^"]*"/g, "")(DiagramLaws.fold(visual))
      const s = yield* Effect.flip(
        DiagramLaws.visualFoldRoundTripLaw(Flowchart, Flowchart.guide.example, { write: solverless })
      )
      expect(s.message).toContain("audits the same")
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("drawSeparatesDefectLaw fails on a draw deaf to its budget, and on one that types a throw", () =>
    Effect.gen(function*() {
      const deaf: Testing.DiagramLaws.Draw = (d, m) =>
        Effect.provideService(Diagram.draw(d, m), Kernel.Budget, Kernel.limits())
      const r = yield* Effect.flip(
        DiagramLaws.drawSeparatesDefectLaw(Flowchart, Flowchart.guide.example, { draw: deaf })
      )
      expect(r.message).toContain("needs more than one unit")
      const typing: Testing.DiagramLaws.Draw = (d, m) =>
        Effect.catchDefect(
          Diagram.draw(d, m),
          (cause) => Effect.fail(new Diagram.DrawError({ reason: "LayoutFailed", diagram: d.name, cause }))
        )
      const t = yield* Effect.flip(
        DiagramLaws.drawSeparatesDefectLaw(Flowchart, Flowchart.guide.example, { draw: typing })
      )
      expect(t.message).toContain("throws dies")
    }).pipe(Effect.provide(Testing.fixedText())))
})
