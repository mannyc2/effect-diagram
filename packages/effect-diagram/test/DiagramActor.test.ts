/**
 * Every diagram is an actor (DESIGN-3 §4, §19): `Actor.make` makes a script's actor of any type. A type with no
 * motion plays patches to its model by the thesis's blend, each change's frames `Transition.between`'s on the same two
 * drawings; a type made moving mixes its states by its own manner; a fact a type can't take is a Problem.
 */
import { expect, layer } from "@effect/vitest"
import * as Actor from "effect-diagram/Actor"
import * as Diagram from "effect-diagram/Diagram"
import * as Manner from "effect-diagram/Manner"
import * as Page from "effect-diagram/Page"
import * as Scene from "effect-diagram/Scene"
import * as Script from "effect-diagram/Script"
import * as Svg from "effect-diagram/Svg"
import * as Testing from "effect-diagram/testing/text"
import * as Transition from "effect-diagram/Transition"
import { Flowchart } from "effect-diagram/types/flowchart"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import { isEllipse } from "./tags.ts"

const isArrived = /*#__PURE__*/ Data.taggedEnum<Script.Fact>().$is("Arrived")

const page = Page.snapshotOf({ shelf: { x: 80, y: 40, width: 40, height: 20 } }, {
  x: 0,
  y: 0,
  width: 400,
  height: 300
})
const env = Layer.mergeAll(Testing.TestTextMetrics.layer(), Page.layerOf(page))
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
  it.effect("a type with no motion plays patches by the thesis's blend: each change is Transition.between's", () =>
    Effect.gen(function*() {
      const first = Flowchart.guide.example
      const add = Script.Patched.make({
        patch: [
          { op: "add", path: "/nodes/-", value: { id: "ship", label: "Ship" } },
          { op: "add", path: "/edges/-", value: { from: "draw", to: "ship" } }
        ]
      })
      const line = yield* Script.plan(Script.make([Script.at(1000, add)]), Actor.make(Flowchart), first)
      expect(codes(line)).toEqual([])
      const after = line.states[0]
      expect(after?.nodes.length).toBe(first.nodes.length + 1)
      // The blend is 400 ms, its end pinned at 1000: the change runs from 600. Each key is drawn after the one before.
      const from = (yield* Diagram.draw(Flowchart, first)).scene
      const to = (yield* Diagram.draw(Flowchart, after ?? first, { previous: from })).scene
      const change = Transition.between(from, to, { duration: 400 })
      for (const ms of [0, 599, 600, 700, 800, 950, 999]) {
        const shown = yield* line.scene(ms)
        expect(Svg.write(shown)).toBe(Svg.write(change.at(Number.clamp(ms - 600, { minimum: 0, maximum: 400 }))))
      }
      expect(Svg.write(yield* line.scene(1000))).toBe(Svg.write(to))
      expect(Svg.write(yield* line.scene(5000))).toBe(Svg.write(to))
    }))

  it.effect("a fact a plain type can't take is a Problem, and so is a patch that doesn't hold", () =>
    Effect.gen(function*() {
      const first = Flowchart.guide.example
      const bad = Script.Patched.make({ patch: [{ op: "replace", path: "/nodes/0/id", value: 42 }] })
      const line = yield* Script.plan(
        Script.make([Script.at(500, bad), Script.at(900, Script.Arrived.make({ on: "shelf" }))]),
        Actor.make(Flowchart),
        first
      )
      expect(codes(line)).toEqual(["script/invalid-state", "script/unknown-fact"])
      expect(line.states).toEqual([first, first])
    }))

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
