/**
 * Conflict's decision (spec 04 §3.2) for a drag in hand when a change lands under it, on the catalog's small flowchart
 * (`../catalog/flow.ts`: nodes a, b, c and the line a->c), node b held. Each change and each choice is made by hand,
 * and a change is read as the board records it once it lands (`Conflict.edited`): its operations as positions, each
 * against the model as the operation found it, so `/nodes/b/label` lands as `/nodes/1/label`.
 *
 * b's drag listed four choices: where it stands, b moved to c's rank (it writes `/layout`), b renamed, and b and c
 * swapping names. The spec read every collection's members to list them, and b itself.
 *
 * Each rule is shown on a hand-made change with the decision worked out by hand, and shown failing on two broken
 * rules: one that rebases every change, keeping every choice, and one that leaves out what a choice reads beyond its
 * writes (the held part, and the nodes' membership for a choice that places b among them).
 */
import { describe, expect, it } from "@effect/vitest"
import type * as Diagram from "effect-diagram/Diagram"
import type * as Drag from "effect-diagram/Drag"
import * as Patch from "effect-diagram/Patch"
import { Flowchart } from "effect-diagram/types/flowchart"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Option from "effect/Option"
import * as Result from "effect/Result"
import * as Conflict from "../../../board/src/internal/board/conflict.ts"
import { model } from "../catalog/flow.ts"
import { RANK_OF_C, RANK_OF_C_LABEL } from "./flow.ts"

/** Whether a decision keeps the drag with the choices the changes leave alone. */
const isRebase = /*#__PURE__*/ Data.taggedEnum<Conflict.Decision>().$is("Rebase")

const choice = (key: string, patch: Patch.Patch): Diagram.Choice => ({
  key,
  gesture: "custom",
  label: key,
  patch,
  layout: []
})

const STAY = choice("stay", [])
const RANK: Diagram.Choice = { ...choice("rank", RANK_OF_C), gesture: "move", label: RANK_OF_C_LABEL }
const RENAME = choice("rename", [{ op: "replace", path: "/nodes/b/label", value: "Bee" }])
const SWAP = choice("swap", [
  { op: "replace", path: "/nodes/b/label", value: "C" },
  { op: "replace", path: "/nodes/c/label", value: "B" }
])

/** b's place among the nodes, as an ordered list's drag places it: one field, `order` (the flowchart's are unordered). */
const ORDER: Diagram.Choice = {
  ...choice("order", [{ op: "add", path: "/nodes/b/order", value: "a0" }]),
  gesture: "order",
  label: "Put B first"
}
const CHOICES = [STAY, RANK, RENAME, SWAP]

/** What b's drag held: the choice shown, if any, and the four it listed (a fifth when the one shown is none of them). */
const held = (shown?: Diagram.Choice): Drag.Held<Diagram.Choice> => ({
  shown: Option.fromUndefinedOr(shown),
  choices: shown === undefined || Array.some(CHOICES, (c) => c === shown) ? CHOICES : [...CHOICES, shown]
})

/**
 * The decision when `patch`, made on the model, lands under the drag of `part` (b's unless named) showing `shown`, as
 * `rule` decides it (the board's unless named): its tag, and a rebase's keep.
 */
const decided = (
  patch: Patch.Patch,
  shown?: Diagram.Choice,
  rule: Conflict.Rule = Conflict.decide,
  part = "nodes/b"
) => {
  const after = Result.getOrThrow(Patch.apply(Flowchart)(model, patch))
  const edits = [Conflict.edited(Flowchart, model, patch)]
  const decision = Conflict.decider({ diagram: Flowchart, part, origin: model, edits, after }, rule)(held(shown))
  return isRebase(decision) ? { _tag: "Rebase", keep: decision.keep } : { _tag: decision._tag }
}

/** Broken: every change rebased, every choice kept. */
const alwaysRebases: Conflict.Rule = (seen) => ({ _tag: "Rebase", keep: Array.map(seen.choices, (_, i) => i) })

/** Broken: what a choice reads beyond its writes left out. */
const ignoresReads: Conflict.Rule = (seen) => {
  const writesOnly = (c: Conflict.Footprint): Conflict.Footprint => ({ writes: c.writes, reads: [] })
  return Conflict.decide({
    ...seen,
    shown: Option.map(seen.shown, writesOnly),
    choices: Array.map(seen.choices, writesOnly)
  })
}

const D = { id: "d", label: "D" }

/** Each rule on a hand-made change, as `rule` decides it. */
const rules = (rule: Conflict.Rule) => [
  // b removed: the held part is gone.
  decided([{ op: "remove", path: "/nodes/b" }], undefined, rule),
  // The line a->c held and given b for its start: a line is known by its ends, so the line held is gone.
  decided([{ op: "replace", path: "/edges/a->c/from", value: "b" }], undefined, rule, "edges/a->c"),
  // c renamed while the swap is shown: the swap writes c's name.
  decided([{ op: "replace", path: "/nodes/c/label", value: "Cee" }], SWAP, rule),
  // b renamed while b's move to c's rank is shown: the move writes only the layout, but reads b.
  decided([{ op: "replace", path: "/nodes/b/label", value: "Bee" }], RANK, rule),
  // d added while b's place among the nodes is shown: the place reads the nodes' membership.
  decided([{ op: "add", path: "/nodes/-", value: D }], ORDER, rule),
  // d added while b's move to c's rank is shown: the move does not read the membership, but the spec did.
  decided([{ op: "add", path: "/nodes/-", value: D }], RANK, rule),
  // The line a->c given b for its start, b held: one line went and another came, and the spec read the lines.
  decided([{ op: "replace", path: "/edges/a->c/from", value: "b" }], undefined, rule),
  // c renamed with nothing shown: only the swap writes c's name, so the other three go on.
  decided([{ op: "replace", path: "/nodes/c/label", value: "Cee" }], undefined, rule),
  // b's move to c's rank landed by another hand with nothing shown: only that move writes the layout.
  decided(RANK_OF_C, undefined, rule)
]
const RULES = [
  { _tag: "Abort" },
  { _tag: "Abort" },
  { _tag: "Abort" },
  { _tag: "Abort" },
  { _tag: "Abort" },
  { _tag: "Regenerate" },
  { _tag: "Regenerate" },
  { _tag: "Rebase", keep: [0, 1, 2] },
  { _tag: "Rebase", keep: [0, 2, 3] }
]

describe("Conflict.decide, node b held", () => {
  it("aborts when the held part is gone or the shown choice is touched, lists the choices again when what the spec read is, and else keeps the choices left alone", () => {
    expect(rules(Conflict.decide)).toEqual(RULES)
    expect(rules(alwaysRebases)).not.toEqual(RULES)
    // Without what a choice reads, b renamed under the move and d added under b's place list the choices again.
    expect(rules(ignoresReads)).toEqual(Array.map(RULES, (r, i) => (i === 3 || i === 4 ? { _tag: "Regenerate" } : r)))
  })

  it("names each part by its id, though a change lands as positions", () => {
    expect([
      // c renamed (landed as /nodes/2/label): only the swap writes c's name, so the drag goes on with the other three.
      decided([{ op: "replace", path: "/nodes/c/label", value: "Cee" }]),
      // b renamed (landed as /nodes/1/label) while b's move to c's rank is shown, which reads b: the drag ends.
      decided([{ op: "replace", path: "/nodes/b/label", value: "Bee" }], RANK),
      // b removed (landed as a remove of /nodes/1): the held part is gone, so the drag ends.
      decided([{ op: "remove", path: "/nodes/b" }])
    ]).toEqual([{ _tag: "Rebase", keep: [0, 1, 2] }, { _tag: "Abort" }, { _tag: "Abort" }])
  })

  it("lists the choices again when the nodes are replaced as a whole and b is still among them", () => {
    // The nodes written as one value, reordered, b kept: b is not deleted, but the members the spec read to list its
    // choices were rewritten, so it lists them again with nothing shown.
    const reordered = [{ id: "b", label: "B" }, { id: "a", label: "A" }, { id: "c", label: "C" }]
    expect(decided([{ op: "replace", path: "/nodes", value: reordered }])).toEqual({ _tag: "Regenerate" })
  })

  it("lists the choices again when b itself changes and nothing is shown", () => {
    // The spec read b to list its choices (their labels name it), so b renamed lists them again, though no choice is
    // shown for the rename to touch.
    expect(decided([{ op: "replace", path: "/nodes/b/label", value: "Bee" }])).toEqual({ _tag: "Regenerate" })
  })
})
