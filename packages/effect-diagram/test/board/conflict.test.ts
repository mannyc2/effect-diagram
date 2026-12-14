/**
 * Conflict's decision (spec 04 §3.2) for a drag in hand when a change lands under it, on the catalog's small flowchart
 * (`../catalog/flow.ts`: nodes a, b, c and the line a->c), node b held. Each change and each choice is made by hand,
 * and a change is read as the board records it once it lands (`Conflict.edited`): its operations as positions, each
 * against the model as the operation found it, so `/nodes/b/label` lands as `/nodes/1/label`.
 *
 * b's drag listed four choices: where it stands, b moved to c's rank (it writes `/layout`), b renamed, and b and c
 * swapping names. The spec read every collection's members to list them, and b itself.
 */
import { describe, expect, it } from "@effect/vitest"
import type * as Diagram from "effect-diagram/Diagram"
import type * as Drag from "effect-diagram/Drag"
import * as Patch from "effect-diagram/Patch"
import { Flowchart } from "effect-diagram/types/flowchart"
import * as Option from "effect/Option"
import * as Result from "effect/Result"
import * as Conflict from "../../../board/src/internal/board/conflict.ts"
import { model } from "../catalog/flow.ts"
import { RANK_OF_C, RANK_OF_C_LABEL } from "./flow.ts"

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

/** What b's drag held: the choice shown, if any, and the four it listed. */
const held = (shown?: Diagram.Choice): Drag.Held<Diagram.Choice> => ({
  shown: Option.fromUndefinedOr(shown),
  choices: [STAY, RANK, RENAME, SWAP]
})

/** The decision when `patch`, made on the model, lands under b's drag showing `shown`: its tag, and a rebase's keep. */
const decided = (patch: Patch.Patch, shown?: Diagram.Choice) => {
  const after = Result.getOrThrow(Patch.apply(Flowchart)(model, patch))
  const edits = [Conflict.edited(Flowchart, model, patch)]
  const decision = Conflict.decider({ diagram: Flowchart, part: "nodes/b", origin: model, edits, after })(held(shown))
  return decision._tag === "Rebase" ? { _tag: "Rebase", keep: decision.keep } : { _tag: decision._tag }
}

describe("Conflict.decide, node b held", () => {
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
