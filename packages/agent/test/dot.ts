/**
 * An actor for the motion tools' tests: a dot 12 px across that stands on a point of the page and goes to the middle of a
 * part's top edge in 300 ms, landing on its foot (`base`), with two poses. And a page of three parts for it.
 */
import * as Diagram from "@effect-diagram/core/Diagram"
import * as Move from "@effect-diagram/motion/Move"
import * as Page from "@effect-diagram/motion/Page"
import * as Script from "@effect-diagram/motion/Script"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Effect from "effect/Effect"
import * as HashMap from "effect/HashMap"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"

const Pose = Schema.Literals(["rest", "happy"])
const Model = Schema.Struct({ x: Schema.Finite, y: Schema.Finite, face: Pose })
type Model = typeof Model.Type
const Posed = Schema.TaggedStruct("Posed", { name: Pose, id: Schema.optionalKey(Schema.String) })
const Facts = Schema.Union([Script.Arrived, Posed, Script.Pressed]).pipe(Schema.toTaggedUnion("_tag"))
type Facts = typeof Facts.Type

const boxOf = (part: string) =>
  Effect.gen(function*() {
    const { parts } = yield* (yield* Page.Page).now
    return yield* Option.match(HashMap.get(parts, part), {
      onNone: () => Effect.fail(new Script.UnknownPart({ part })),
      onSome: ({ box }) => Effect.succeed(box)
    })
  })

export const Dot = Model.pipe(
  Diagram.make<Model>({
    name: "dot",
    drawing: ({ x, y }) =>
      Effect.succeed({
        ...Scene.empty(400, 300),
        marks: [{ _tag: "Ellipse", id: "dot", part: "dot", role: "node", cx: x, cy: y - 6, rx: 6, ry: 6 }]
      }),
    guide: { use: "A dot that goes from part to part.", avoid: "Else.", example: { x: 20, y: 20, face: "rest" } }
  }),
  Diagram.moving({
    facts: Facts,
    update: (dot: Model, fact: Facts) =>
      Facts.match(fact, {
        Arrived: ({ on }) => Effect.map(boxOf(on), (box) => ({ ...dot, x: box.x + box.width / 2, y: box.y })),
        Posed: ({ name }) => Effect.succeed({ ...dot, face: name }),
        Pressed: ({ part }) => Effect.as(boxOf(part), dot)
      }),
    manner: (from: Model, to: Model) =>
      Effect.succeed(Move.make(from, [Move.key(to, { name: "land", length: 300, point: "base" })])),
    points: ({ x, y }: Model) => Effect.succeed(HashMap.make(["base", { x, y }]))
  })
)

/** The page: a shelf, a button and, in its far corner, a note no one goes to. */
export const page = {
  parts: {
    shelf: { x: 80, y: 40, width: 40, height: 20 },
    button: { x: 260, y: 200, width: 60, height: 30 },
    far: { x: 370, y: 280, width: 30, height: 20 }
  },
  view: { x: 0, y: 0, width: 400, height: 300 }
}

/** The dot's way: on the shelf at half a second, then happy, and on the button at 1.6 seconds. */
export const line = {
  type: "dot",
  script: {
    entries: [
      { at: 500, fact: { _tag: "Arrived", on: "shelf", id: "hop" } },
      { fact: { _tag: "Posed", name: "happy" } },
      { at: 1600, fact: { _tag: "Arrived", on: "button" } }
    ]
  }
}
