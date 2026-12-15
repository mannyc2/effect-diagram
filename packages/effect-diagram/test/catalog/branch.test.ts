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
 * A step's id says nothing of its ends: a message with one is a line, an else or a note with one is not. So with an
 * id of its own, `otherwise`, the else is the same step: offered the same two moves, named by its id ("Put otherwise
 * before Authorise", "Put otherwise after Invoice later"), keyed by its id wherever it goes, and pressed by its body
 * where its rule ends (of what its press reaches, the model takes those two). The note, `later` (the note is a box, so its press was never read as an end): its siblings are
 * Authorise and the else, so it goes before Authorise (index 2) or before the else (index 3), and out of alt1, its
 * `in` being optional; keyed `later` throughout.
 *
 * Checked on `Diagram.moves` and `Diagram.generate`, and shown failing on what offers every move the else's drags
 * reach, refusals and all, and on a catalog that reads a press on a step with an id as an end wherever its collection
 * holds lines, as the catalog did (it offered the else with an id nothing).
 *
 * The engine reads the press as the catalog does: a pointer drag of the else with an id grabs it by its body. Worked
 * by hand on an alt `outer` (over Web, API and Bank) holding Pay (Web to API), an alt `inner` holding Check (API to
 * Bank), the else `otherwise` and Done (API to Web). The lifelines stand at x 66, 143 and 223.5. A block's frame
 * reaches 24 px past its outer lifelines, 10 more for each block nested in it: outer's from 32 to 257.5, inner's from
 * 119 to 247.5. The else's divider runs across the frame of the block that takes it: under outer, at y 272, inner's
 * frame closing above it at 258; moved into inner (inner then takes it, its run being inner, Check and the else), at
 * y 258.
 *
 * - Pressed at the middle of its divider, (144.75, 272), the else is held there: in the state where inner takes it,
 *   at the middle of inner's, (183.25, 258) (`Drag.targetOf`).
 * - Moved there in six even steps, 40.97 px: the move into inner is a drop zone over inner's frame as pressed, from
 *   (119, 173) to (247.5, 258) (`zones.test.ts`). The pointer, holding the else where it was pressed, is first inside
 *   it at the sixth step, on its foot; till then the start is nearest, 6.83 px further each step (34.14 at the fifth,
 *   within `whenFar`'s 40). So the drag shows the start five steps and the move into inner at the sixth, and its drop
 *   commits that move. (As a state, held at (183.25, 258), the move showed from the fourth step on, 4.67 px under the
 *   frame.)
 * - Grabbed by an end, as the engine read any step with an id where its collection holds lines, the press keeps
 *   112.75 px from the divider's nearer end, `from`; inner's divider starts at 119, so the move into inner is drawn
 *   for a pointer at (231.75, 258), 48.5 px past its middle, and the end the pointer holds runs from (32, 272) to
 *   (70.5, 258), left of inner's frame: the drag never shows the move, and a drop puts the else back.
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
/** The guide example with an id on its else, `otherwise`, and on its note, `later`. */
const IDS: Model = {
  ...MODEL,
  steps: Array.map(
    MODEL.steps,
    (step) =>
      step.type === "else" ? { ...step, id: "otherwise" } : step.type === "note" ? { ...step, id: "later" } : step
  )
}
const OTHERWISE: Part.Ref = { collection: "steps", id: "otherwise" }
const LATER: Part.Ref = { collection: "steps", id: "later" }
const target = Diagram.dragTarget(Sequence)

/** A step as the answers name it: its text, else its type. */
const named = (step: Model["steps"][number]): string => ("text" in step ? step.text : step.type)

/** The steps' order once the else goes before Authorise, or after the note. */
const ELSE_FIRST = ["POST /orders", "alt", "else", "Authorise", "Invoice later", "201 Created"]
const ELSE_LAST = ["POST /orders", "alt", "Authorise", "Invoice later", "else", "201 Created"]

/** The answers, by hand: each move offered, its label, the steps' order once it lands, the part's key and its drawing. */
const ANSWERS = [
  ["order:0", "Put #3 before Authorise", ELSE_FIRST, "steps/#2", true],
  ["order:2", "Put #3 after Invoice later", ELSE_LAST, "steps/#4", true]
]
const ANSWERS_OTHERWISE = [
  ["order:0", "Put otherwise before Authorise", ELSE_FIRST, "steps/otherwise", true],
  ["order:2", "Put otherwise after Invoice later", ELSE_LAST, "steps/otherwise", true]
]
const ANSWERS_LATER = [
  [
    "into:in:-",
    "Move Invoice later out of alt1",
    ["POST /orders", "alt", "Authorise", "else", "Invoice later", "201 Created"],
    "steps/later",
    true
  ],
  [
    "order:0",
    "Put Invoice later before Authorise",
    ["POST /orders", "alt", "Invoice later", "Authorise", "else", "201 Created"],
    "steps/later",
    true
  ],
  [
    "order:1",
    "Put Invoice later before otherwise",
    ["POST /orders", "alt", "Authorise", "Invoice later", "else", "201 Created"],
    "steps/later",
    true
  ]
]

const real: Moves = (model, scene, part) => Diagram.moves(Sequence, model, scene, part)
/** Broken: every move the else's drags reach that edits something, the ones the model refuses among them. */
const everyReached: Moves = (model, scene, part) =>
  Array.filter(Drag.actionsOf(target, model, scene, Part.key(part)), (c) => c.patch.length > 0)
/** A part keyed by its place (`#3`): what a key alone says has no ends, where its collection holds lines. */
const PLACED = /^#\d+$/
/**
 * Broken: a press read as an end wherever the part's collection holds lines and the part is not keyed by its place,
 * the catalog's drags generated for that grab (as the catalog read a step with an id), the model's refusals left out.
 */
const endsByKey: Moves = (model, scene, part) =>
  Diagram.moves(Sequence, model, scene, part, {
    drag: (_generated, state, pressed, press) =>
      Diagram.generate(Sequence, state, scene, pressed, {
        at: press.at,
        grab: Drag.grabOf(scene, Part.key(pressed), press.at, !PLACED.test(pressed.id))
      }).all
  })

/** The moves `moves` offers a part, each with its label, the steps it leaves, the part's key there and its marks. */
const offered = (moves: Moves, model: Model, part: Part.Ref) =>
  Effect.gen(function*() {
    const { scene } = yield* Diagram.drawTotal(Sequence, model)
    return yield* Effect.forEach(moves(model, scene, part), (choice) =>
      Effect.gen(function*() {
        const next = target.apply(model, choice)
        if (Option.isNone(next)) return [choice.key, choice.label, "refused"] as const
        const held = target.heldAfter?.(Part.key(part), choice, BODY, model) ?? Part.key(part)
        const drawn = yield* target.render(next.value, scene)
        const shown = Array.some(drawn.marks, (m) => m.part === held)
        return [choice.key, choice.label, Array.map(next.value.steps, named), held, shown] as const
      }), { concurrency: 1 })
  })

const BODY: Drag.Grab = { _tag: "Body", u: 0.5, v: 0.5 }

/** Where a part is pressed: at each end of its rule, when its main mark is one, and at its middle. */
const pressesOf = (scene: Scene.Scene, key: string): ReadonlyArray<Scene.Point> =>
  Array.getSomes(
    Array.map(
      [{ _tag: "End", end: "from" }, { _tag: "End", end: "to" }, BODY] as const,
      (grab) => Option.fromUndefinedOr(Drag.grabPoint(scene, key, grab))
    )
  )

describe("Diagram.moves: a sequence's else is a step, pressed by its body and offered the moves the model takes", () => {
  it.effect("the guide example's else: never grabbed by ends, put before Authorise or after the note", () =>
    Effect.gen(function*() {
      expect([target.hasEnds?.("steps/#3", MODEL), target.hasEnds?.("steps/web->api", MODEL)]).toEqual([false, true])
      expect(yield* offered(real, MODEL, ELSE)).toEqual(ANSWERS)
      expect(yield* offered(everyReached, MODEL, ELSE)).not.toEqual(ANSWERS)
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
        const grab = Drag.grabOf(scene, Part.key(ELSE), at, target.hasEnds?.(Part.key(ELSE), MODEL) ?? false)
        const generated = Diagram.generate(Sequence, MODEL, scene, ELSE, { at, grab })
        expect([grab._tag, generated.end]).toEqual(["Body", undefined])
        const byEnd = Diagram.generate(Sequence, MODEL, scene, ELSE, { at, grab: { _tag: "End", end: "from" } })
        expect(byEnd.end).toBeUndefined()
      }
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("with an id of its own, the else is the same step, and so is the note: each offered its moves", () =>
    Effect.gen(function*() {
      expect(yield* offered(real, IDS, OTHERWISE)).toEqual(ANSWERS_OTHERWISE)
      expect(yield* offered(real, IDS, LATER)).toEqual(ANSWERS_LATER)
      expect(yield* offered(endsByKey, IDS, OTHERWISE)).not.toEqual(ANSWERS_OTHERWISE)
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("the else with an id, pressed where its rule ends or at its middle, reaches its two moves", () =>
    Effect.gen(function*() {
      const { scene } = yield* Diagram.drawTotal(Sequence, IDS)
      const presses = pressesOf(scene, Part.key(OTHERWISE))
      expect(presses.length).toBe(3)
      const takes = (c: Diagram.Choice) => c.patch.length > 0 && Option.isSome(target.apply(IDS, c))
      for (const at of presses) {
        const reached = Drag.reach(target.specAt(IDS, scene, Part.key(OTHERWISE), at), target)
        expect(Array.map(Array.filter(reached, takes), (c) => c.key)).toEqual(["order:0", "order:2"])
      }
    }).pipe(Effect.provide(Testing.fixedText())))
})

/** An alt `outer` holding Pay, an alt `inner` holding Check, the else `otherwise` and Done. */
const NESTED: Model = {
  participants: [{ id: "web", label: "Web" }, { id: "api", label: "API" }, { id: "bank", label: "Bank" }],
  steps: [
    { type: "alt", id: "outer", label: "card" },
    { type: "message", from: "web", to: "api", text: "Pay", in: "outer" },
    { type: "alt", id: "inner", label: "3ds", in: "outer" },
    { type: "message", from: "api", to: "bank", text: "Check", in: "inner" },
    { type: "else", id: "otherwise", label: "invoice", in: "outer" },
    { type: "message", from: "api", to: "web", text: "Done", in: "outer" }
  ]
}
const INTO_INNER = "into:in:steps/inner"
/** The middle of the else's divider, where it is pressed; and of its divider once inner takes it. */
const PRESS: Scene.Point = { x: 144.75, y: 272 }
const HELD: Scene.Point = { x: 183.25, y: 258 }
/** From the press to where the move into inner holds the else, in six even steps. */
const PATH = Array.makeBy(7, (i): Scene.Point => ({
  x: PRESS.x + ((HELD.x - PRESS.x) * i) / 6,
  y: PRESS.y + ((HELD.y - PRESS.y) * i) / 6
}))
/** The answer, by hand: the start at the press and five steps on, the move into inner at the sixth, dropped on it. */
const LANDS = [["", "", "", "", "", "", INTO_INNER], INTO_INNER]

/** Broken: the engine grabbing the else by an end, as it read any step with an id where its collection holds lines. */
const byKey: Diagram.DragTarget<Model> = { ...target, hasEnds: () => true }

/** The else's divider's two ends in `scene`. */
const dividerIn = (scene: Scene.Scene) =>
  Array.map(["from", "to"] as const, (end) => Drag.grabPoint(scene, Part.key(OTHERWISE), { _tag: "End", end }))

/** A pointer drag of the else along `PATH`, through the engine: the key it shows at each point, and what it drops. */
const dragged = (t: Diagram.DragTarget<Model>, scene: Scene.Scene) =>
  Effect.scoped(Effect.gen(function*() {
    const pointer = { at: PRESS, t: 0, seq: 0 }
    const session = yield* Drag.start(t, { state: NESTED, scene, part: Part.key(OTHERWISE), pointer })
    const shown: Array<string> = []
    for (const [seq, at] of PATH.entries()) {
      if (seq > 0) yield* session.move({ at, t: seq * 16, seq })
      yield* session.awaitSettled
      shown.push((yield* session.latest).matchId)
    }
    const dropped = yield* session.drop
    return [shown, Option.getOrElse(Option.map(dropped, (c) => c.key), () => "none")]
  }))

describe("the engine: a sequence's else with an id is grabbed by its body, as the catalog reads its press", () => {
  it.effect("pressed at its divider's middle and dragged to inner's, it is moved into inner", () =>
    Effect.gen(function*() {
      const { scene } = yield* Diagram.drawTotal(Sequence, NESTED)
      expect([target.hasEnds?.(Part.key(OTHERWISE), NESTED), target.hasEnds?.("steps/web->api", NESTED)]).toEqual([
        false,
        true
      ])
      expect(dividerIn(scene)).toEqual([{ x: 32, y: 272 }, { x: 257.5, y: 272 }])
      const into = Option.getOrThrow(
        Array.findFirst(Drag.actionsOf(target, NESTED, scene, Part.key(OTHERWISE)), (c) => c.key === INTO_INNER)
      )
      const moved = Option.getOrThrow(target.apply(NESTED, into))
      expect(Array.map(moved.steps, (s) => ("in" in s ? s.in : undefined))).toEqual([
        undefined,
        "outer",
        "outer",
        "inner",
        "inner",
        "outer"
      ])
      expect(dividerIn(yield* target.render(moved, scene))).toEqual([{ x: 119, y: 258 }, { x: 247.5, y: 258 }])
      const there = (t: Diagram.DragTarget<Model>) => Drag.targetOf(t, NESTED, scene, Part.key(OTHERWISE), PRESS, into)
      expect(yield* there(target)).toEqual(HELD)
      expect(yield* dragged(target, scene)).toEqual(LANDS)
      expect(yield* there(byKey)).toEqual({ x: 231.75, y: 258 })
      expect(yield* dragged(byKey, scene)).not.toEqual(LANDS)
    }).pipe(Effect.provide(Testing.fixedText())))
})
