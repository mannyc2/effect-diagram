/**
 * The keys take a line as a pointer does (D7, FINISH.md): Space or Enter picks the selected part up at its middle,
 * where a press takes a message's body (its place among the steps); Shift with either picks a line up by its end
 * `from`, where a press within that end's zone takes it (re-pointing it). Driven through `TestSession`.
 *
 * Worked by hand on a board of the sequence A, B and C, 640 px wide, drawn at its own size (`catalog/grabs.test.ts`):
 * one (A to B) runs from (56, 121) to (119.9, 121), two (B to C) and three (C to A) on the rows below it, 47 px apart.
 *
 * - Space on one picks it up at its middle, (87.95, 121), by its body. Its places: before three, its middle then at
 *   (87.95, 168), and after it, at (87.95, 215); until their renders land each is guessed at its slot straight below
 *   (y 191.5, between two's row and three's, and 223, 8 px past three's), a line's slot lying across from the line
 *   itself, which its ends keep there. So ArrowDown goes to the nearer, before three, and Enter lands it: two, one,
 *   three.
 * - Space on two (B to C, from (128, 168) to (191.9, 168)) picks it up at its middle, (159.95, 168). Its places:
 *   before one (its middle then at (159.95, 121), guessed at y 113, 8 px above one's row) and after three; before
 *   three is where it stands. ArrowUp goes straight up to before one, and Enter lands it: two, one, three. Guessed
 *   across from one, the sibling it goes before, as a part's slot that is no line is, it would wait at (87.95, 113),
 *   72 px left for 55 up: past the 45° of straight up, so ArrowUp would find nothing.
 * - Shift+Space picks it up at its end `from`, (56, 121), by that end. Its places: from B and from C, at B's and C's
 *   boxes until drawn (centres (128, 52) and (200, 52)), then at their lifelines on one's row ((128, 121) and
 *   (200, 121)); either way within 45° of straight right, B the nearer. So ArrowRight goes to B, and Enter lands one
 *   from B to B.
 *
 * Shown failing on a board whose target takes a line by its nearer end wherever it is pressed, as the engine and the
 * catalog did (Space holds one's end `from`, and nothing lies below it, nor above two's), and on Space without Shift
 * for Shift+Space (one's body, whose places lie straight below, so ArrowRight finds none).
 */
import { describe, expect, it } from "@effect/vitest"
import type * as Board from "effect-diagram/Board"
import * as Diagram from "effect-diagram/Diagram"
import * as Drag from "effect-diagram/Drag"
import * as Part from "effect-diagram/Part"
import * as Testing from "effect-diagram/testing"
import type * as Text from "effect-diagram/Text"
import { type Model_ as Model, Sequence } from "effect-diagram/types/sequence"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Option from "effect/Option"
import type * as Scope from "effect/Scope"

const { TestSession } = Testing

const ABC: Model = {
  participants: [{ id: "a", label: "A" }, { id: "b", label: "B" }, { id: "c", label: "C" }],
  steps: [
    { type: "message", from: "a", to: "b", text: "one" },
    { type: "message", from: "b", to: "c", text: "two" },
    { type: "message", from: "c", to: "a", text: "three" }
  ]
}
const ONE = "steps/a->b"
const TWO = "steps/b->c"

const scoped = <A, E>(f: Effect.Effect<A, E, Scope.Scope | Text.TextMetrics>) =>
  f.pipe(Effect.scoped, Effect.provide(Testing.fixedText()))

/** Broken: a line taken by its nearer end wherever it is pressed, as the engine and the catalog read a press before. */
const nearerEnd: Diagram.DragTarget<Model> = {
  ...Diagram.dragTarget(Sequence),
  specAt: (state, scene, part, at) =>
    Option.match(Part.fromKey(part), {
      onNone: () => Drag.closest<Model, Diagram.Choice>([]),
      onSome: (ref) =>
        Diagram.generate(Sequence, state, scene, ref, { at, grab: Drag.grabOf(scene, part, at, true) }).all
    })
}
const broken = { ...nearerEnd, hasBody: () => false }

/** The key the board's drag shows now, "none" where it shows no edit. */
const shown = (s: Board.State<Model>) =>
  s.interaction._tag === "Dragging"
    ? Option.getOrElse(
      Option.map(Option.filter(s.interaction.preview.choice, (c) => c.patch.length > 0), (c) => c.key),
      () => "none"
    )
    : s.interaction._tag

/**
 * `part` picked up with Space (Shift held where `shift`), carried with `arrow` and dropped with Enter: where the keys
 * press it, the key the arrow shows, and the steps the drop leaves, each as from, to and words.
 */
const carried = (
  options: Board.Options<Model>,
  part: string,
  shift: boolean,
  arrow: "ArrowDown" | "ArrowRight" | "ArrowUp"
) =>
  scoped(Effect.gen(function*() {
    const s = yield* TestSession.make(Sequence)(ABC, { animate: false, width: 640, ...options })
    expect([yield* s.at(ONE), yield* s.at(TWO)]).toEqual([{ x: 87.95, y: 121 }, { x: 159.95, y: 168 }])
    yield* s.board.select([part])
    yield* s.key("Space", shift)
    const held = yield* s.state
    const pressed = held.interaction._tag === "Dragging" ? held.interaction.preview.pointer : undefined
    yield* s.key(arrow)
    const showing = shown(yield* s.state)
    yield* s.key("Enter")
    const after = yield* s.state
    return [
      pressed,
      showing,
      Array.map(after.model.steps, (m) => (m.type === "message" ? [m.from, m.to, m.text] : m.type))
    ]
  }))

/** A check that must fail. */
const rejects = <A, E, R>(check: Effect.Effect<A, E, R>) =>
  Effect.map(Effect.exit(check), (exit) => expect(Exit.isFailure(exit)).toBe(true))

describe("the keys take a line as a pointer does (D7)", () => {
  it.effect("Space picks a message up by its body: ArrowDown puts it among the steps", () =>
    Effect.gen(function*() {
      const byBody = [
        { x: 87.95, y: 121 },
        "order:1",
        [["b", "c", "two"], ["a", "b", "one"], ["c", "a", "three"]]
      ]
      expect(yield* carried({}, ONE, false, "ArrowDown")).toEqual(byBody)
      yield* rejects(
        Effect.map(carried({ target: broken }, ONE, false, "ArrowDown"), (got) => expect(got).toEqual(byBody))
      )
    }))

  it.effect("Space picks a message up by its body: ArrowUp puts it before the step above it", () =>
    Effect.gen(function*() {
      const byBody = [
        { x: 159.95, y: 168 },
        "order:0",
        [["b", "c", "two"], ["a", "b", "one"], ["c", "a", "three"]]
      ]
      expect(yield* carried({}, TWO, false, "ArrowUp")).toEqual(byBody)
      yield* rejects(
        Effect.map(carried({ target: broken }, TWO, false, "ArrowUp"), (got) => expect(got).toEqual(byBody))
      )
    }))

  it.effect("Shift+Space picks a line up by its end from: ArrowRight points it elsewhere", () =>
    Effect.gen(function*() {
      const byEnd = [
        { x: 56, y: 121 },
        "end:from:participants/b",
        [["b", "b", "one"], ["b", "c", "two"], ["c", "a", "three"]]
      ]
      expect(yield* carried({}, ONE, true, "ArrowRight")).toEqual(byEnd)
      // Broken: Shift+Space read as Space.
      yield* rejects(Effect.map(carried({}, ONE, false, "ArrowRight"), (got) => expect(got).toEqual(byEnd)))
    }))
})
