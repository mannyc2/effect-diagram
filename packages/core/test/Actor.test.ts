/** `Actor.make`: a diagram type as a script's actor, moving by its own manner or by the blend of its drawings. */
import * as Actor from "@effect-diagram/core/Actor"
import * as Diagram from "@effect-diagram/core/Diagram"
import * as Manner from "@effect-diagram/motion/Manner"
import * as Page from "@effect-diagram/motion/Page"
import * as Script from "@effect-diagram/motion/Script"
import * as Scene from "@effect-diagram/scene/Scene"
import { expect, layer } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import { isEllipse, measured } from "./fixtures.ts"

const isArrived = /*#__PURE__*/ Data.taggedEnum<Script.Fact>().$is("Arrived")

const page = Page.snapshotOf({ shelf: { x: 80, y: 40, width: 40, height: 20 } }, {
  x: 0,
  y: 0,
  width: 400,
  height: 300
})
const env = Layer.mergeAll(measured, Page.layerOf(page))
const codes = <S, R>(line: Script.Line<S, R>) => Array.map(line.problems, (p) => p.code)

/** A dot as a diagram type of its own: a Schema, a drawing, a guide. */
const Dot = Schema.Struct({ x: Schema.Finite, y: Schema.Finite })
type Dot = typeof Dot.Type
const DotType = Dot.pipe(Diagram.make({
  name: "dot",
  drawing: (dot: Dot) =>
    Effect.succeed({
      ...Scene.empty(400, 300),
      marks: [{ _tag: "Ellipse", id: "dot", part: "dot", role: "node", cx: dot.x, cy: dot.y, rx: 6, ry: 6 }]
    }),
  guide: { use: "A dot.", avoid: "Anything else.", example: { x: 0, y: 0 } }
}))

layer(env)("Actor.make", (it) => {
  it.effect("a type made moving mixes its states by its own manner, and the type itself is left as it was", () =>
    Effect.gen(function*() {
      const Moving = DotType.pipe(Diagram.moving({
        facts: Script.Fact,
        update: (_: Dot, fact: Script.Fact) =>
          isArrived(fact)
            ? Effect.succeed({ x: 100, y: 50 })
            : Effect.fail(new Script.UnknownFact({ fact: fact._tag })),
        manner: Manner.blend<Dot>({ length: 300 })
      }))
      expect("motion" in DotType).toBe(false)
      expect(Moving.name).toBe("dot")
      expect(Diagram.isDiagram(Moving)).toBe(true)
      const actor = Actor.make(Moving)
      expect(actor.drawn).toBeUndefined()
      const line = yield* Script.plan(
        Script.make([Script.at(300, Script.Arrived.make({ on: "shelf" }))]),
        actor,
        { x: 0, y: 0 }
      )
      expect(codes(line)).toEqual([])
      const mid = yield* line.at(150)
      expect(mid.x).toBeCloseTo(50, 6)
      const shown = yield* line.scene(150)
      const dot = Array.findFirst(shown.marks, (m) => m.id === "dot")
      expect(Option.isSome(dot) && isEllipse(dot.value) ? dot.value.cx : undefined).toBeCloseTo(50, 6)
    }))
})
