/**
 * `DragTarget.generate` on the hand-drawn flowchart (`flow.ts`): which gestures a node and a line's end have, worked out
 * from the flowchart's members by hand, and a part with none has only `stay`.
 *
 * The flowchart's members: `nodes` are unordered and have no value, and their one parent reference names `groups`,
 * which this model has none of, so a node has no `into`, `order` or `value`; it moves only where the layered engine
 * keeps it in place (another place in its rank, or a later rank before its lines' far ends). A line's ends name `nodes`
 * or `groups`, so a line pressed at an end may go to every other node, and a line pressed anywhere else has nothing.
 *
 * Each answer is checked on `DragTarget.generate` and shown failing on two broken ones: one that drops the press (every
 * press read at the middle of the part) and one that misreads the engine that drew the scene (a grid's).
 */
import { describe, expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Drag from "effect-diagram/Drag"
import * as DragTarget from "effect-diagram/DragTarget"
import type * as Part from "effect-diagram/Part"
import type * as Scene from "effect-diagram/Scene"
import { Flowchart } from "effect-diagram/types/flowchart"
import * as Array from "effect/Array"
import * as String from "effect/String"
import { a, c, FROM, line, middle, type Model, model, scene, TO } from "./flow.ts"

type Generate = (part: Part.Ref, press?: Drag.Press) => Diagram.Generated<Model>

const real: Generate = (part, press) => DragTarget.generate(Flowchart, model, scene, part, press)
/** Broken: the press dropped, so a line's end reads as its middle. */
const pressDropped: Generate = (part) => DragTarget.generate(Flowchart, model, scene, part)
/** Broken: the scene read as a grid's, whatever engine drew it. */
const engineMisread: Generate = (part, press) =>
  DragTarget.generate(Flowchart, model, { ...scene, engine: "grid" }, part, press)

const GESTURES = ["into", "order", "move", "value", "end"] as const

/** Every choice a spec reaches, in the keyboard's order. */
const reached = (spec: Drag.Spec<Model, Diagram.Choice> | undefined): ReadonlyArray<Diagram.Choice> =>
  spec === undefined ? [] : Drag.reach(spec)

/** What a part's generated drags offer: each gesture it has with what it reaches, and the keys `all` reaches. */
const offered = (g: Diagram.Generated<Model>) => ({
  stay: reached(g.stay),
  gestures: Array.flatMap(GESTURES, (k) => (g[k] === undefined ? [] : [[k, reached(g[k])] as const])),
  all: Array.map(reached(g.all), (choice) => choice.key),
  join: g.join
})

const STAY: Diagram.Choice = { key: "stay", gesture: "custom", label: "Put it back", patch: [], layout: [] }

const press = (at: Scene.Point, grab: Drag.Grab): Drag.Press => ({ at, grab })
const body: Drag.Grab = { _tag: "Body", u: 0.5, v: 0.5 }

/** A line's end moved to a node: the end's field replaced by the node's id. */
const connect = (end: "from" | "to", id: string): Diagram.Choice => ({
  key: `end:${end}:nodes/${id}`,
  gesture: "end",
  label: `Connect a->c ${end} ${String.toUpperCase(id)}`,
  patch: [{ op: "replace", path: `/edges/a->c/${end}`, value: id }],
  layout: []
})

/**
 * The answers, by hand. Ranks run along x: `a` and `b` (middles at x 36) are the first, `c` (x 124) the second.
 * `a` sits above `b`, so the one other place in its rank is after `b`: an `Order` of `b`, `a` across, keyed by its
 * rank's middle and the slot (`move:36.0:1`). The second rank holds `a`'s line's far end, so `a` may not move there.
 * `c` is alone in the last rank: no move at all. The line's `from` end (on `a`) may go to `b` or `c`, its `to` end
 * (on `c`) to `a` or `b`.
 */
const CASES: ReadonlyArray<{
  readonly name: string
  readonly part: Part.Ref
  readonly press: Drag.Press | undefined
  readonly answer: ReturnType<typeof offered>
}> = [
  {
    name: "node a, pressed at its middle",
    part: a,
    press: press(middle("a"), body),
    answer: {
      stay: [STAY],
      gestures: [[
        "move",
        [{
          key: "move:36.0:1",
          gesture: "move",
          label: "Move A after B",
          patch: [{
            op: "add",
            path: "/layout",
            value: { rules: [{ _tag: "Order", targets: ["b", "a"], axis: "across" }] }
          }],
          layout: [{ _tag: "Order", targets: ["b", "a"], axis: "across" }]
        }]
      ]],
      all: ["stay", "move:36.0:1"],
      join: undefined
    }
  },
  {
    name: "node c, alone in the last rank",
    part: c,
    press: undefined,
    answer: { stay: [STAY], gestures: [], all: ["stay"], join: undefined }
  },
  {
    name: "the line pressed at its from end",
    part: line,
    press: press(FROM, { _tag: "End", end: "from" }),
    answer: {
      stay: [STAY],
      gestures: [["end", [connect("from", "b"), connect("from", "c")]]],
      all: ["stay", "end:from:nodes/b", "end:from:nodes/c"],
      join: undefined
    }
  },
  {
    name: "the line pressed at its to end",
    part: line,
    press: press(TO, { _tag: "End", end: "to" }),
    answer: {
      stay: [STAY],
      gestures: [["end", [connect("to", "a"), connect("to", "b")]]],
      all: ["stay", "end:to:nodes/a", "end:to:nodes/b"],
      join: undefined
    }
  },
  {
    name: "the line pressed at its middle",
    part: line,
    press: undefined,
    answer: { stay: [STAY], gestures: [], all: ["stay"], join: undefined }
  }
]

/** What an implementation offers on every case, by name. */
const offeredBy = (generate: Generate) => Array.map(CASES, (k) => [k.name, offered(generate(k.part, k.press))])
const ANSWERS = Array.map(CASES, (k) => [k.name, k.answer])

describe("DragTarget.generate", () => {
  it("a node's and a line end's gestures are the flowchart's members', and a part with none has only stay", () => {
    expect(offeredBy(real)).toEqual(ANSWERS)
    expect(offeredBy(pressDropped)).not.toEqual(ANSWERS)
    expect(offeredBy(engineMisread)).not.toEqual(ANSWERS)
  })

  it("is the same diagram first or last", () => {
    const press = { at: FROM, grab: { _tag: "End", end: "from" } } as const
    const first = offered(DragTarget.generate(Flowchart, model, scene, line, press))
    expect(offered(Flowchart.pipe(DragTarget.generate(model, scene, line, press)))).toEqual(first)
  })
})
