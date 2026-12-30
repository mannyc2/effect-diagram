/**
 * A small talk for the board's own tests: people side by side, and lines from one to another under them, each with two
 * ends a hand can take. Placed by hand and at every width the same, so that a place is a number: person n's box is 60 by
 * 40 at (20 + 100 n, 20), and line i runs at y 100 + 40 i, from the middle of one person to that of the other.
 *
 * ```text
 *   20   80   120  180   220  280
 *   +----+     +----+     +----+   20
 *   | A  |     | B  |     | C  |
 *   +----+     +----+     +----+   60
 *      50        150        250
 *      |---one--->|                100
 *                 |---two--->|     140
 *      |<--------three-------|      180
 * ```
 */
import * as Diagram from "@effect-diagram/core/Diagram"
import * as M from "@effect-diagram/core/kit/Model"
import * as Part from "@effect-diagram/doc/Part"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"

const Step = M.struct({
  id: M.idOpt,
  from: Part.ref("participants", { end: "from" }),
  to: Part.ref("participants", { end: "to" }),
  text: Schema.String
}, "Step")

const Model = M.model({
  participants: Part.collection(M.struct({ id: Part.Id, label: Schema.String }, "Participant"), {
    role: "node",
    label: "label",
    order: true
  }),
  steps: Part.collection(Step, { role: "edge", label: "text", order: true })
}, { identifier: "Talk", title: "Talk" })

export interface Talk extends M.Of<typeof Model> {}

/** A part's words: with none, its mark has no label. */
const worded = (label: string) => (label === "" ? {} : { label })

const drawing: Diagram.Drawing<Talk> = (model) => {
  const people = Array.map(model.participants, ({ id, label }, n): Scene.Mark => ({
    _tag: "Rect",
    id: `participants/${id}`,
    part: `participants/${id}`,
    role: "node",
    ...worded(label),
    x: 20 + 100 * n,
    y: 20,
    width: 60,
    height: 40
  }))
  const middle = (id: string) =>
    50 + 100 * Option.getOrElse(Array.findFirstIndex(model.participants, (p) => p.id === id), () => 0)
  const lines = Array.map(Part.keyed(model, { key: "steps", ends: ["from", "to"] }), ([key], i): Scene.Mark => {
    const { from = "", text = "", to = "" } = model.steps[i] ?? {}
    const y = 100 + 40 * i
    const outline = Scene.polyline([{ x: middle(from), y }, { x: middle(to), y }])
    return {
      _tag: "Path",
      id: `steps/${key}`,
      part: `steps/${key}`,
      role: "edge",
      ...worded(text),
      outline,
      paint: { stroke: "edge" }
    }
  })
  const width = 20 + 100 * model.participants.length
  return Effect.succeed({
    ...Scene.empty(width, 100 + 40 * model.steps.length),
    type: "talk",
    marks: [...people, ...lines]
  })
}

export const Talk = Diagram.make(Model, {
  name: "talk",
  drawing,
  guide: {
    use: "Who says what to whom.",
    avoid: "Anything else.",
    example: {
      participants: [{ id: "a", label: "A" }, { id: "b", label: "B" }, { id: "c", label: "C" }],
      steps: [{ from: "a", to: "b", text: "one" }, { from: "b", to: "c", text: "two" }, {
        from: "c",
        to: "a",
        text: "three"
      }]
    }
  }
})
