/**
 * What the film tests cast: a dot, a type that moves by a manner of its own with three poses of its own, and a film of
 * two lines on a stage of two parts, a flowchart that grows a node at 1 s and a dot that hops to the shelf and then
 * the button.
 */
import type * as Agent from "effect-diagram/Agent"
import * as Diagram from "effect-diagram/Diagram"
import * as Kernel from "effect-diagram/Kernel"
import * as Manner from "effect-diagram/Manner"
import * as Scene from "effect-diagram/Scene"
import * as Script from "effect-diagram/Script"
import * as Stage from "effect-diagram/Stage"
import * as Effect from "effect/Effect"
import * as HashMap from "effect/HashMap"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"

/** A dot as a type that moves by a manner of its own, with three poses of its own. */
const Dot = Schema.Struct({ x: Schema.Finite, y: Schema.Finite, face: Schema.Literals(["rest", "happy", "wince"]) })
type Dot = typeof Dot.Type
const Posed = Schema.TaggedStruct("Posed", {
  name: Schema.Literals(["rest", "happy", "wince"]),
  toward: Schema.optionalKey(Schema.String),
  id: Schema.optionalKey(Schema.String)
})
const Facts = Schema.Union([Script.Arrived, Posed, Script.Pressed]).pipe(Schema.toTaggedUnion("_tag"))
type Facts = typeof Facts.Type

const boxOf = (part: string) =>
  Effect.gen(function*() {
    const snapshot = yield* (yield* Stage.Stage).now
    return yield* Option.match(HashMap.get(snapshot.parts, part), {
      onNone: () => Effect.fail(new Script.UnknownPart({ part })),
      onSome: (shape) => Effect.succeed(shape.box)
    })
  })

export const DotType = Dot.pipe(
  Diagram.make<Dot>({
    name: "dot",
    drawing: (dot: Dot) =>
      Kernel.done({
        ...Scene.empty(400, 300),
        marks: [{ _tag: "Ellipse", id: "dot", part: "dot", role: "node", cx: dot.x, cy: dot.y - 6, rx: 6, ry: 6 }]
      }),
    guide: { use: "A dot that hops between parts.", avoid: "Anything else.", example: { x: 20, y: 20, face: "rest" } }
  }),
  Diagram.moving({
    facts: Facts,
    update: (dot: Dot, fact: Facts) =>
      Facts.match(fact, {
        Arrived: (f) => Effect.map(boxOf(f.on), (box) => ({ ...dot, x: box.x + box.width / 2, y: box.y })),
        Posed: (f) => Effect.succeed({ ...dot, face: f.name }),
        Pressed: (f) => Effect.as(boxOf(f.part), dot)
      }),
    manner: Manner.blend<Dot>({ length: 300 })
  })
)

export const stage = {
  parts: { shelf: { x: 80, y: 40, width: 40, height: 20 }, button: { x: 260, y: 200, width: 60, height: 30 } },
  view: { x: 0, y: 0, width: 400, height: 300 }
}

/**
 * A flowchart that grows a node at 1 s, and a dot that hops to the shelf and then the button. The flowchart is drawn
 * 20 px left of the page's edge, so the frame cuts none of its labels: its frames show no problem (`Motion.audit`).
 */
export const film: Agent.FilmInput = {
  stage,
  cast: [
    {
      type: "flowchart",
      name: "flow",
      at: { x: -20, y: 0 },
      script: {
        entries: [{
          at: 1000,
          fact: {
            _tag: "Patched",
            patch: [
              { op: "add", path: "/nodes/-", value: { id: "ship", label: "Ship" } },
              { op: "add", path: "/edges/-", value: { from: "draw", to: "ship" } }
            ]
          }
        }]
      }
    },
    {
      type: "dot",
      script: {
        entries: [
          { at: 500, fact: { _tag: "Arrived", on: "shelf", id: "call-1" } },
          { fact: { _tag: "Posed", name: "happy" } },
          { at: 1600, fact: { _tag: "Arrived", on: "button" } }
        ]
      }
    }
  ],
  rate: 30
}
