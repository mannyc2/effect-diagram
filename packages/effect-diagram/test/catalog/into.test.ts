/**
 * A move into a part (or out of one) in a list whose parts each come right after the part that holds them, as a
 * sequence's steps follow their block, carries the part and the run it holds to the nearest place where what it goes
 * in holds it: a block holds the steps right after it, so a step that moved its `in` alone would split a block, or
 * name one that holds no step there, and the model would refuse it.
 *
 * Worked by hand on two sequences. The first: POST /orders (web to api), the note Audit (no id, keyed by its place,
 * `#1`), the alt `alt1`, then in alt1 Authorise (api to bank), the note `later` (Invoice later) and the else
 * `otherwise`, and 201 Created (api to web). A step's run is itself and the steps right after it that it holds, at any
 * depth; what is open between two steps is each step from the first on that holds the steps after it, as the model
 * reads them (a step in a block closes the blocks opened inside that one; one in no block closes them all). A run may
 * go where what it goes in is open, and the step after it names that or a block around it, or none.
 *
 * - Audit into alt1 (Audit is before alt1, so alt1 holds no step where it stands): without Audit, alt1 is open from
 *   just after itself to just before 201 Created, and each step after a place there names alt1, so Audit may go before
 *   Authorise, the note, the else or 201 Created: the nearest its own place is right after alt1. It is alt1's first
 *   step, keyed by its new place, `#2`.
 * - Invoice later out of alt1 (it is in alt1's middle, the else after it): without it, a step in no block may go
 *   where the step after it names no block: before POST /orders, Audit or alt1, before 201 Created, or at the end.
 *   The nearest its place (4, between Authorise and the else) is before 201 Created (5): it goes after alt1's run,
 *   still keyed `later`.
 *
 * The second: the alt `outer` holding Pay (web to api), the alt `inner` holding Check (api to bank), the else
 * `otherwise` and Done (api to web). inner out of outer carries Check, the step it holds: without the two, a run in no
 * block may go before outer or at the end, each two places from inner's own; of two as near, the later. inner goes
 * after outer's run, Check still in it.
 *
 * Each is offered by `DragTarget.moves` and drawn, the part under the key the drawing gives it, and shown failing on the
 * move that writes the part's `in` alone, as the catalog wrote it: the model refuses each.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as DragTarget from "effect-diagram/DragTarget"
import * as Part from "effect-diagram/Part"
import type * as Patch from "effect-diagram/Patch"
import * as Testing from "effect-diagram/testing/text"
import { type Model_ as Model, Sequence } from "effect-diagram/types/sequence"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"

const PEOPLE: Model["participants"] = [{ id: "web", label: "Web app" }, { id: "api", label: "API" }, {
  id: "bank",
  label: "Bank"
}]

/** POST /orders, Audit, alt1 holding Authorise, Invoice later and the else, then 201 Created. */
const NOTES: Model = {
  participants: PEOPLE,
  steps: [
    { type: "message", from: "web", to: "api", text: "POST /orders", activate: true },
    { type: "note", side: "right", at: "web", text: "Audit" },
    { type: "alt", id: "alt1", label: "card" },
    { type: "message", from: "api", to: "bank", text: "Authorise", in: "alt1" },
    { type: "note", id: "later", side: "right", at: "api", text: "Invoice later", in: "alt1" },
    { type: "else", id: "otherwise", label: "invoice", in: "alt1" },
    { type: "message", from: "api", to: "web", text: "201 Created", line: "dotted", deactivate: true }
  ]
}

/** outer holding Pay, inner (holding Check), the else and Done. */
const NESTED: Model = {
  participants: PEOPLE,
  steps: [
    { type: "alt", id: "outer", label: "card" },
    { type: "message", from: "web", to: "api", text: "Pay", in: "outer" },
    { type: "alt", id: "inner", label: "3ds", in: "outer" },
    { type: "message", from: "api", to: "bank", text: "Check", in: "inner" },
    { type: "else", id: "otherwise", label: "invoice", in: "outer" },
    { type: "message", from: "api", to: "web", text: "Done", in: "outer" }
  ]
}

const target = DragTarget.make(Sequence)
const BODY = { _tag: "Body", u: 0.5, v: 0.5 } as const

/** A step as the answers name it: its text, else its id, else its type; and the block it is in. */
const named = (step: Model["steps"][number]): string => {
  const name = "text" in step ? step.text : ("id" in step ? step.id : undefined) ?? step.type
  return "in" in step && step.in !== undefined ? `${name} in ${step.in}` : name
}

/** The into moves `DragTarget.moves` offers a part: key, label, the steps once it lands, the part's key and its drawing. */
const intoMoves = (model: Model, part: Part.Ref) =>
  Effect.gen(function*() {
    const { scene } = yield* Diagram.drawTotal(Sequence, model)
    const offered = Array.filter(DragTarget.moves(Sequence, model, scene, part), (c) => c.gesture === "into")
    return yield* Effect.forEach(offered, (choice) =>
      Effect.gen(function*() {
        const next = Option.getOrThrow(target.apply(model, choice))
        const held = target.heldAfter?.(Part.key(part), choice, BODY, model) ?? Part.key(part)
        const drawn = yield* target.render(next, scene)
        return [
          choice.key,
          choice.label,
          Array.map(next.steps, named),
          held,
          Array.some(drawn.marks, (m) => m.part === held)
        ]
      }), { concurrency: 1 })
  })

/** A choice of `patch` alone. */
const choiceOf = (patch: Patch.Patch): Diagram.Choice => ({
  key: "into",
  gesture: "into",
  label: "",
  patch,
  layout: []
})
/**
 * Broken: the move writing the part's `in` alone where it stands, as the catalog wrote it (added where it had none,
 * removed to take the part out): whether the model refuses it.
 */
const refusedAlone = (model: Model, part: Part.Ref, to: string | undefined) => {
  const path = Part.pointer(["steps", part.id, "in"])
  const op: Patch.Operation = to === undefined ? { op: "remove", path } : { op: "add", path, value: to }
  return Option.isNone(target.apply(model, choiceOf([op])))
}

const AUDIT: Part.Ref = { collection: "steps", id: "#1" }
const LATER: Part.Ref = { collection: "steps", id: "later" }
const INNER: Part.Ref = { collection: "steps", id: "inner" }

describe("a move into a block, or out of one, carries the part and its run to where the block holds them", () => {
  it.effect("a note into a block it is not in front of: put right after the block, its first step", () =>
    Effect.gen(function*() {
      expect(yield* intoMoves(NOTES, AUDIT)).toEqual([[
        "into:in:steps/alt1",
        "Move Audit into alt1",
        [
          "POST /orders",
          "alt1",
          "Audit in alt1",
          "Authorise in alt1",
          "Invoice later in alt1",
          "otherwise in alt1",
          "201 Created"
        ],
        "steps/#2",
        true
      ]])
      expect(refusedAlone(NOTES, AUDIT, "alt1")).toBe(true)
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("a note out of a block's middle: put after the block's run, the nearest place in no block", () =>
    Effect.gen(function*() {
      expect(yield* intoMoves(NOTES, LATER)).toEqual([[
        "into:in:-",
        "Move Invoice later out of alt1",
        ["POST /orders", "Audit", "alt1", "Authorise in alt1", "otherwise in alt1", "Invoice later", "201 Created"],
        "steps/later",
        true
      ]])
      expect(refusedAlone(NOTES, LATER, undefined)).toBe(true)
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("a block out of a block's middle: carried with the step it holds, after the outer block's run", () =>
    Effect.gen(function*() {
      expect(yield* intoMoves(NESTED, INNER)).toEqual([[
        "into:in:-",
        "Move inner out of outer",
        ["outer", "Pay in outer", "otherwise in outer", "Done in outer", "inner", "Check in inner"],
        "steps/inner",
        true
      ]])
      expect(refusedAlone(NESTED, INNER, undefined)).toBe(true)
    }).pipe(Effect.provide(Testing.fixedText())))
})
