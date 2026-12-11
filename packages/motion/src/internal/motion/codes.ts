/**
 * The codes a plan's Problems carry, a row each: what went wrong and what the plan did instead. The one table the
 * motion skill and the docs read, as `Problem.codes` is for a diagram's. Every one is a warning, as `Problem.make`
 * gives any namespaced code: the line is still planned, and still plays.
 */
import type * as Problem from "@effect-diagram/doc/Problem"
import * as Array from "effect/Array"

// dprint-ignore: a code and its meaning a row
const ROWS: ReadonlyArray<readonly [code: `script/${string}`, summary: string]> = [
  ["script/unknown-part", "A fact names a part the stage doesn't have: the fact doesn't happen. A camera that opens on one opens on the whole page."],
  ["script/unknown-pose", "A Posed fact names a pose the actor doesn't have (its facts' Schema lists its poses): the fact doesn't happen."],
  ["script/unknown-way", "A fact's `by` names a way of moving the actor's manner doesn't offer: the move is the plain blend instead."],
  ["script/unknown-fact", "The actor doesn't understand the fact: it isn't one of the actor's facts, or the actor takes no fact of its kind. The fact doesn't happen."],
  ["script/unreachable", "The state the fact asks for can't be reached, for the reason given: the fact doesn't happen, or its move is the plain blend."],
  ["script/invalid-state", "The fact makes a state that doesn't hold (a patch the actor's Schema refuses): the fact doesn't happen."],
  ["script/pin-order", "A fact is pinned to a time before the fact before it: its time is dropped, and it follows that fact instead."],
  ["script/no-room", "The move can't fit before the time its fact pins: its moment lands late, by `expected.late` ms. Give it more room, or pin another of its moments (`expected.keys`)."],
  ["script/late", "A live fact told `within` a time can't land by then: its moment lands late, by `expected.late` ms, and a host waiting on it (a presenter's lead) sends its input first. Tell it sooner, or give it longer."],
  ["script/unknown-moment", "The moment the actor pins a fact by isn't one its move has: the move's end is pinned instead."],
  ["script/input", "A live line's host failed to perform a contact or a held part's move, for the reason given: the line plays on without it."]
]

/** Every code a plan's Problems carry, with its severity and what it means. */
export const codes: ReadonlyArray<Problem.TypeCodeInfo> = /*#__PURE__*/ Array.map(
  ROWS,
  ([code, summary]): Problem.TypeCodeInfo => ({ code, severity: "warning", summary })
)
