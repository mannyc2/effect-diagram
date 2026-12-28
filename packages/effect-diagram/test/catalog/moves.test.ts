/**
 * `DragTarget.moves` on the hand-drawn flowchart (`flow.ts`): every choice a part's drags reach that edits something, what
 * an agent and the keyboard are offered, with its key, words and patch listed by hand. A line is pressed at each end, as
 * a board grabs it there; any other part at its middle. A page's drags (`drag`) are what it offers when given.
 *
 * Each list is checked on `DragTarget.moves` and shown failing on two broken ones: one that grabs a line at its middle
 * (no ends, so it offers nothing), and one that keeps `stay`, which edits nothing.
 *
 * A type leaves out a move its drawing gives the part no place in (`Diagram.Options.placeless`, PLACELESS): a Wardley
 * link's end onto its other end or a part's onto its own pipeline, a swimlane line's end onto a lane with no node.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Drag from "effect-diagram/Drag"
import * as DragTarget from "effect-diagram/DragTarget"
import * as Layout from "effect-diagram/Layout"
import * as Part from "effect-diagram/Part"
import * as Testing from "effect-diagram/testing/text"
import { Flowchart } from "effect-diagram/types/flowchart"
import { Swimlane } from "effect-diagram/types/swimlane"
import { Wardley } from "effect-diagram/types/wardley"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as String from "effect/String"
import { a, b, c, line, type Model, model, scene } from "./flow.ts"

type Moves = (part: Part.Ref) => ReadonlyArray<Diagram.Choice>

const target = DragTarget.make(Flowchart)
const real: Moves = (part) => DragTarget.moves(Flowchart, model, scene, part)
/** Broken: a line grabbed at its middle only, as any other part. */
const noEnds: Moves = (part) =>
  Array.filter(
    Drag.actionsOf({ ...target, hasEnds: () => false }, model, scene, Part.key(part)),
    (choice) => choice.patch.length > 0
  )
/** Broken: `stay` offered, though it edits nothing. */
const stayKept: Moves = (part) => Drag.actionsOf(target, model, scene, Part.key(part))

/** The two rules a layered move writes here, as plain data: an `Order` across, a `Rank` the same as another's. */
type Plain =
  | { readonly _tag: "Order"; readonly targets: ReadonlyArray<string>; readonly axis: "across" }
  | { readonly _tag: "Rank"; readonly targets: ReadonlyArray<string>; readonly rank: "same" }

/** A layered move: the rules it writes, which the patch adds as the model's first layout. */
const move = (key: string, label: string, rules: ReadonlyArray<Plain>): Diagram.Choice => ({
  key,
  gesture: "move",
  label,
  patch: [{ op: "add", path: "/layout", value: { rules } }],
  layout: rules
})
const order = (...targets: ReadonlyArray<string>): Plain => ({ _tag: "Order", targets, axis: "across" })
const sameRank = (...targets: ReadonlyArray<string>): Plain => ({ _tag: "Rank", targets, rank: "same" })
const connect = (end: "from" | "to", id: string): Diagram.Choice => ({
  key: `end:${end}:nodes/${id}`,
  gesture: "end",
  label: `Connect a->c ${end} ${String.toUpperCase(id)}`,
  patch: [{ op: "replace", path: `/edges/a->c/${end}`, value: id }],
  layout: []
})

/**
 * By hand. `a` (above `b` in the first rank) may go after `b`; its line's far end `c` keeps it out of the second rank.
 * `b` may go before `a`, or to `c`'s rank (it has no line of its own), before or after `c`: a `Rank` with `c`, then an
 * `Order` across. `c`, alone in the last rank, has nowhere. The line's `from` end may go to `b` or `c`, its `to` end
 * to `a` or `b`, the `from` end's first.
 */
const ANSWERS: ReadonlyArray<readonly [string, ReadonlyArray<Diagram.Choice>]> = [
  ["nodes/a", [move("move:36.0:1", "Move A after B", [order("b", "a")])]],
  ["nodes/b", [
    move("move:36.0:0", "Move B before A", [order("b", "a")]),
    move("move:124.0:0", "Move B to the rank of C, before C", [sameRank("b", "c"), order("b", "c")]),
    move("move:124.0:1", "Move B to the rank of C, after C", [sameRank("b", "c"), order("c", "b")])
  ]],
  ["nodes/c", []],
  ["edges/a->c", [connect("from", "b"), connect("from", "c"), connect("to", "a"), connect("to", "b")]]
]

const offeredBy = (moves: Moves) => Array.map([a, b, c, line], (part) => [Part.key(part), moves(part)] as const)

describe("DragTarget.moves", () => {
  it("lists every choice a part's drags reach that edits something, a line's from each end", () => {
    expect(offeredBy(real)).toEqual(ANSWERS)
    expect(offeredBy(noEnds)).not.toEqual(ANSWERS)
    expect(offeredBy(stayKept)).not.toEqual(ANSWERS)
  })

  it("offers a page's own drags where it has them, and is the same diagram first or last", () => {
    const rename: Diagram.Choice = {
      key: "rename",
      gesture: "custom",
      label: "Call A Start",
      patch: [{ op: "replace", path: "/nodes/a/label", value: "Start" }],
      layout: []
    }
    const page: Diagram.Override<Model> = (generated) => Drag.closest([generated.stay, Drag.fixed(rename)])
    expect(DragTarget.moves(Flowchart, model, scene, a, { drag: page })).toEqual([rename])
    expect(Flowchart.pipe(DragTarget.moves(model, scene, b))).toEqual(real(b))
  })
})

/** The keys `DragTarget.moves` offers a part, on the model as drawn. */
const keysOffered = <M, E>(diagram: Diagram.Diagram<M, E>, model: M, part: Part.Ref) =>
  Effect.map(
    Diagram.draw(diagram, model),
    ({ scene }) => Array.map(DragTarget.moves(diagram, model, scene, part), (choice) => choice.key)
  ).pipe(Effect.provide(Testing.fixedText()))

describe("DragTarget.moves leaves out the moves a type's drawing gives no place in (PLACELESS, M5)", () => {
  /**
   * By hand. Components `a`, `b`, and `p`, a part of `b`'s pipeline; one link, `p` to `a`. Its `from` end may go to
   * `a` or `b` (not `p`, where it is): `a` makes a loop, which the map draws not at all, so only `b`. Its `to` end may
   * go to `b` or `p` (not `a`): `p` makes a loop, and `b` is `p`'s own pipeline, drawn as the pipeline's box, not a
   * line: neither. Offered: `end:from:nodes/b` alone, where the catalog alone offers all four.
   */
  it.effect("Wardley: no link's end onto its other end, nor a part's onto its own pipeline", () =>
    Effect.map(
      keysOffered(Wardley, {
        nodes: [
          { id: "a", visibility: 80, evolution: 20 },
          { id: "b", visibility: 40, evolution: 60 },
          { id: "p", visibility: 30, evolution: 75, pipeline: "b" }
        ],
        links: [{ from: "p", to: "a" }]
      }, { collection: "links", id: "p->a" }),
      (keys) => expect(keys).toEqual(["end:from:nodes/b"])
    ))

  /**
   * By hand. Nodes `a` in lane `l1` and `b` in `l2`, lane `l3` empty; one line, `a` to `b`. Its `from` end may go to
   * `b`, `l1`, `l2` or `l3`, its `to` end to `a`, `l1`, `l2` or `l3` (each but where it is). A line to a lane goes to
   * its first node, and `l3` has none, so the lanes route no line to it: both ends' `l3` are left out.
   */
  it.effect("Swimlane: no line's end onto a lane with no node", () =>
    Effect.map(
      keysOffered(Swimlane, {
        nodes: [{ id: "a", group: "l1" }, { id: "b", group: "l2" }],
        edges: [{ from: "a", to: "b" }],
        groups: [{ id: "l1" }, { id: "l2" }, { id: "l3" }]
      }, { collection: "edges", id: "a->b" }),
      (keys) =>
        expect(keys).toEqual([
          "end:from:nodes/b",
          "end:from:groups/l1",
          "end:from:groups/l2",
          "end:to:nodes/a",
          "end:to:groups/l1",
          "end:to:groups/l2"
        ])
    ))
})

/**
 * By hand, B's moves on `flow.ts`'s drawing by each way of moving. Free: a pin a step (8 px) to each side of its middle,
 * 36, 100. Along the ranks: the answers above. In sequence: A, C, B read row by row, so before A, or between A and C.
 */
const WAYS = {
  free: ["move:pin:28:100", "move:pin:44:100", "move:pin:36:92", "move:pin:36:108"],
  ranks: ["move:36.0:0", "move:124.0:0", "move:124.0:1"],
  sequence: ["move:seq:0", "move:seq:1"]
} as const

/** What B is offered on the drawing said to be `engine`'s, by a type with these engines. */
const offeredB = (engine: string, engines: ReadonlyArray<Layout.Engine>) =>
  Array.map(DragTarget.moves({ ...Flowchart, engines }, model, { ...scene, engine }, b), (choice) => choice.key)

describe("DragTarget.moves asks the engine that drew the scene how its parts move (EngineMeta.moves)", () => {
  it("does as an engine of one's own says, whatever its name and the rules it honours", () => {
    const mine = (moves: Layout.EngineMeta["moves"]) =>
      offeredB("mine", [{ ...Layout.stress, name: "mine", meta: { ...Layout.stress.meta, moves } }])
    expect(mine("free")).toEqual(WAYS.free)
    expect(mine("ranks")).toEqual(WAYS.ranks)
    expect(mine("sequence")).toEqual(WAYS.sequence)
    expect(mine(undefined)).toEqual([])
  })

  it("does as the built-in of the name does where the engine says nothing or is the host's, not the type's", () => {
    expect(offeredB("manual", [])).toEqual(WAYS.free)
    expect(offeredB("layered", [])).toEqual(WAYS.ranks)
    expect(offeredB("grid", [])).toEqual(WAYS.sequence)
    expect(offeredB("tree", [Layout.tree])).toEqual(WAYS.sequence)
    expect(offeredB("stress", [Layout.stress])).toEqual([])
  })
})
