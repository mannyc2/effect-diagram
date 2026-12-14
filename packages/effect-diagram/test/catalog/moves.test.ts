/**
 * `Diagram.moves` on the hand-drawn flowchart (`flow.ts`): every choice a part's drags reach that edits something, what
 * an agent and the keyboard are offered, with its key, words and patch listed by hand. A line is pressed at each end, as
 * a board grabs it there; any other part at its middle. A page's drags (`drag`) are what it offers when given.
 *
 * Each list is checked on `Diagram.moves` and shown failing on two broken ones: one that grabs a line at its middle
 * (no ends, so it offers nothing), and one that keeps `stay`, which edits nothing.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Drag from "effect-diagram/Drag"
import * as Part from "effect-diagram/Part"
import { Flowchart } from "effect-diagram/types/flowchart"
import * as Array from "effect/Array"
import * as String from "effect/String"
import { a, b, c, line, type Model, model, scene } from "./flow.ts"

type Moves = (part: Part.Ref) => ReadonlyArray<Diagram.Choice>

const target = Diagram.dragTarget(Flowchart)
const real: Moves = (part) => Diagram.moves(Flowchart, model, scene, part)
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

describe("Diagram.moves", () => {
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
    expect(Diagram.moves(Flowchart, model, scene, a, { drag: page })).toEqual([rename])
    expect(Flowchart.pipe(Diagram.moves(model, scene, b))).toEqual(real(b))
  })
})
