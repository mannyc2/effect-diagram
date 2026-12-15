/**
 * A sequence's branch (an alt's `else`) is a step, not a line: drawn as a dashed rule, it has no ends, so it is never
 * grabbed by them, and it is offered the moves a step is offered, each one the model takes (`Diagram.moves`).
 *
 * Worked by hand on the guide example. Its steps: POST /orders (a message from web to api), the alt `alt1`, Authorise
 * (api to bank, in alt1), the else (in alt1, keyed by its place, `#3`: it has no id and no ends), the note Invoice
 * later (`#4`, in alt1) and 201 Created (api to web). A step's name is its text, else its key: the else is `#3`.
 *
 * - The else's siblings are the steps in alt1, Authorise and the note: put before Authorise it goes to index 2, the
 *   alt's first part then empty and its second Authorise and the note; put after the note, to index 4, the first part
 *   both and the second empty. Between them is where it stands. Each is a branch in the alt that takes it while the
 *   alt is open, and the activation api took with POST /orders is still open for 201 Created to end: the type takes
 *   both. Once moved it is keyed by its new place, `#2` or `#4`, and drawn there.
 * - Into: its parent reference names a step, but only a block holds steps; every other step is a message or a note,
 *   which the type refuses (`sequence/not-a-block`), so none is offered. It is in alt1, and a branch's `in` is not
 *   optional, so there is no move out.
 * - Pressed where its rule ends, it is still pressed by its body: no end is offered, since it has neither.
 *
 * Checked on `Diagram.moves` and `Diagram.generate`, and shown failing on what offers every move the else's drags
 * reach, refusals and all.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Drag from "effect-diagram/Drag"
import * as Part from "effect-diagram/Part"
import type * as Scene from "effect-diagram/Scene"
import * as Testing from "effect-diagram/testing"
import { type Model_ as SequenceModel, Sequence } from "effect-diagram/types/sequence"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"

type Model = SequenceModel
type Moves = (model: Model, scene: Scene.Scene, part: Part.Ref) => ReadonlyArray<Diagram.Choice>

const MODEL: Model = Sequence.guide.example
const ELSE: Part.Ref = { collection: "steps", id: "#3" }
const target = Diagram.dragTarget(Sequence)

/** A step as the answers name it: its text, else its type. */
const named = (step: Model["steps"][number]): string => ("text" in step ? step.text : step.type)

/** The answers, by hand: each move offered, its label, the steps' order once it lands, the else's key and its drawing. */
const ANSWERS = [
  [
    "order:0",
    "Put #3 before Authorise",
    ["POST /orders", "alt", "else", "Authorise", "Invoice later", "201 Created"],
    "steps/#2",
    true
  ],
  [
    "order:2",
    "Put #3 after Invoice later",
    ["POST /orders", "alt", "Authorise", "Invoice later", "else", "201 Created"],
    "steps/#4",
    true
  ]
]

const real: Moves = (model, scene, part) => Diagram.moves(Sequence, model, scene, part)
/** Broken: every move the else's drags reach that edits something, the ones the model refuses among them. */
const everyReached: Moves = (model, scene, part) =>
  Array.filter(Drag.actionsOf(target, model, scene, Part.key(part)), (c) => c.patch.length > 0)

/** The moves `moves` offers the else, each with its label, the steps it leaves, the else's key there and its marks. */
const offered = (moves: Moves) =>
  Effect.gen(function*() {
    const { scene } = yield* Diagram.drawTotal(Sequence, MODEL)
    return yield* Effect.forEach(moves(MODEL, scene, ELSE), (choice) =>
      Effect.gen(function*() {
        const next = target.apply(MODEL, choice)
        if (Option.isNone(next)) return [choice.key, choice.label, "refused"] as const
        const held = target.heldAfter?.(Part.key(ELSE), choice, BODY, MODEL) ?? Part.key(ELSE)
        const drawn = yield* target.render(next.value, scene)
        const shown = Array.some(drawn.marks, (m) => m.part === held)
        return [choice.key, choice.label, Array.map(next.value.steps, named), held, shown] as const
      }), { concurrency: 1 })
  })

const BODY: Drag.Grab = { _tag: "Body", u: 0.5, v: 0.5 }

describe("Diagram.moves: a sequence's else is a step, pressed by its body and offered the moves the model takes", () => {
  it.effect("the guide example's else: never grabbed by ends, put before Authorise or after the note", () =>
    Effect.gen(function*() {
      expect([target.hasEnds?.("steps/#3"), target.hasEnds?.("steps/web->api")]).toEqual([false, true])
      expect(yield* offered(real)).toEqual(ANSWERS)
      expect(yield* offered(everyReached)).not.toEqual(ANSWERS)
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("pressed where its rule ends, the else is offered no end: it has none", () =>
    Effect.gen(function*() {
      const { scene } = yield* Diagram.drawTotal(Sequence, MODEL)
      const ends = Array.getSomes(
        Array.map(["from", "to"] as const, (end) =>
          Option.fromUndefinedOr(Drag.grabPoint(scene, Part.key(ELSE), { _tag: "End", end })))
      )
      expect(ends.length).toBe(2)
      for (const at of ends) {
        const grab = Drag.grabOf(scene, Part.key(ELSE), at, target.hasEnds?.(Part.key(ELSE)) ?? false)
        const generated = Diagram.generate(Sequence, MODEL, scene, ELSE, { at, grab })
        expect([grab._tag, generated.end]).toEqual(["Body", undefined])
        const byEnd = Diagram.generate(Sequence, MODEL, scene, ELSE, { at, grab: { _tag: "End", end: "from" } })
        expect(byEnd.end).toBeUndefined()
      }
    }).pipe(Effect.provide(Testing.fixedText())))
})
