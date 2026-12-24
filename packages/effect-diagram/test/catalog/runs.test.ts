/**
 * A part that holds the parts after it in its own collection moves with them (`DragTarget.moves`): a sequence's block
 * holds the steps right after it that name it in `in`, and ends at the first that does not, so a block put elsewhere
 * alone would leave its steps behind it, which the type refuses (a split block). An order move takes the block and
 * every step it holds, in their order, and puts them where the block goes.
 *
 * Worked by hand on the guide example. Its steps: POST /orders (0), the alt `alt1` (1), Authorise (2, in alt1), the
 * else (3, in alt1), the note Invoice later (4, in alt1) and 201 Created (5). alt1 holds the four steps from 1 to 4.
 * Its siblings, the steps in no block, are POST /orders and 201 Created:
 *
 * - before POST /orders: the four go to the front, `order:0`, "Put alt1 before POST /orders";
 * - between the two is where it stands;
 * - after 201 Created: the four go after it, `order:2`, "Put alt1 after 201 Created".
 *
 * The type takes both: each part of the alt still follows it, and the activation api takes with POST /orders still
 * ends at 201 Created. The block keeps its id, and the drawing shows it. Into: every other step is a message or a
 * note, which holds no step, so none is offered, and alt1 is in no block. A step that holds nothing moves alone: the
 * note's moves are its own.
 *
 * Shown failing on the catalog as it was, which put the block alone and so offered it nothing.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as DragTarget from "effect-diagram/DragTarget"
import * as Part from "effect-diagram/Part"
import * as Testing from "effect-diagram/testing/text"
import { type Model_ as SequenceModel, Sequence } from "effect-diagram/types/sequence"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"

type Model = SequenceModel

const MODEL: Model = Sequence.guide.example
const ALT: Part.Ref = { collection: "steps", id: "alt1" }
const target = DragTarget.make(Sequence)

/** A step as the answers name it: its text, else its type. */
const named = (step: Model["steps"][number]): string => ("text" in step ? step.text : step.type)

/** The answers, by hand: each move offered alt1, its label, the steps' order once it lands, its key and its drawing. */
const ANSWERS = [
  [
    "order:0",
    "Put alt1 before POST /orders",
    ["alt", "Authorise", "else", "Invoice later", "POST /orders", "201 Created"],
    ["alt1", "alt1", "alt1"],
    "steps/alt1",
    true
  ],
  [
    "order:2",
    "Put alt1 after 201 Created",
    ["POST /orders", "201 Created", "alt", "Authorise", "else", "Invoice later"],
    ["alt1", "alt1", "alt1"],
    "steps/alt1",
    true
  ]
]

/** The moves offered alt1: each one's label, the steps it leaves, what its three steps name, its key and its marks. */
const offered = Effect.gen(function*() {
  const { scene } = yield* Diagram.drawTotal(Sequence, MODEL)
  return yield* Effect.forEach(DragTarget.moves(Sequence, MODEL, scene, ALT), (choice) =>
    Effect.gen(function*() {
      const next = Option.getOrThrow(target.apply(MODEL, choice))
      const held = target.heldAfter?.(Part.key(ALT), choice, { _tag: "Body", u: 0.5, v: 0.5 }, MODEL) ?? Part.key(ALT)
      const drawn = yield* target.render(next, scene)
      const within = Array.flatMap(next.steps, (s) => ("in" in s && s.in !== undefined ? [s.in] : []))
      return [
        choice.key,
        choice.label,
        Array.map(next.steps, named),
        within,
        held,
        Array.some(drawn.marks, (m) => m.part === held)
      ]
    }), { concurrency: 1 })
})

describe("DragTarget.moves: a sequence's block moves with the steps it holds", () => {
  it.effect("the guide example's alt: put before POST /orders or after 201 Created, its three steps with it", () =>
    Effect.gen(function*() {
      expect(yield* offered).toEqual(ANSWERS)
    }).pipe(Effect.provide(Testing.fixedText())))
})
