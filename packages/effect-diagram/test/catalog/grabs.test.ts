/**
 * Where a line is pressed says what the press takes (D7, FINISH.md): within an end's zone, the board's least target
 * (24 CSS px across: 12 of the end, as the board reads a press beside a line), that end; elsewhere on the line its
 * body, where its type moves it by its body (a sequence's message, among the steps); otherwise its nearer end, as
 * before (a flowchart's line). The engine reads a press as the catalog does, and `DragTarget.moves` offers what a press
 * on the body reaches beside what each end's does.
 *
 * Worked by hand on a sequence of A, B and C, drawn at its own size (scale 1): their lifelines stand at x 56, 128 and
 * 200, and its three messages, one (A to B), two (B to C) and three (C to A), are drawn one a row, 47 px apart from
 * y 121, each arrow stopping 8.1 px short of the lifeline it points to, where its head is drawn. So one runs from
 * (56, 121) to (119.9, 121).
 *
 * - Pressed at its middle, (87.95, 121), 31.95 px from either end: in neither end's zone, and a sequence's steps are
 *   ordered, so the press takes its body. Its body's moves: before three (two, one, three: one on the second row,
 *   y 168) and after it (two, three, one: one on the third, y 215); before two is where it stands, and into two or
 *   three, which hold no steps, the type refuses. Carried straight down to (87.95, 215), where the move after three
 *   draws its middle, in six even steps, then rested there and let go, it is shown after three and lands there.
 * - Pressed at (113, 121), 6.9 px from its arrow's end: within that end's zone, so the press takes the end `to`. Its
 *   moves: to A (one from A to A) and to C (one from A to C, its arrow drawn to (191.9, 121), 8.1 short of C's
 *   lifeline). Carried to (185, 121), as far short of that end as the press was of B's, and let go, it lands one
 *   pointed at C.
 * - `DragTarget.moves` offers one each end's moves, from B and from C, to A and to C (the ends', as before), then its
 *   body's two places, the model taking each.
 *
 * And on a flowchart of a, b and c laid out left to right: its one line, a to b, words "pays", runs from a's right
 * side, (51, 36), to (129.24, 36), short of b by its head. Pressed at (100, 36), 49 px from the end `from` and 29.24
 * from `to`, it is in neither zone (nor within 24 px of either), and a flowchart's lines keep no order and nothing
 * holds them, so its type offers no body moves: the press takes the nearer end, `to`, as before. Its moves: to a (a
 * loop) and to c. Carried to where the move to c draws that end, less the 29.24 px the press was short of it, and let
 * go, it lands the line a to c.
 *
 * Each drag is shown failing on a target that reads its press the other way, the engine and the catalog alike: a line
 * taken by its nearer end wherever it is pressed, as both did (the message pressed at its middle then holds its end
 * `from`, which reaches no place among the steps); one taken by its body wherever it is pressed (the press by the
 * message's arrow, or on the flowchart's line, then holds the body, which reaches no end).
 */
import { describe, expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Drag from "effect-diagram/Drag"
import * as DragTarget from "effect-diagram/DragTarget"
import * as Part from "effect-diagram/Part"
import type * as Scene from "effect-diagram/Scene"
import * as Testing from "effect-diagram/testing/text"
import type * as Text from "effect-diagram/Text"
import { Flowchart, type Model_ as FlowModel } from "effect-diagram/types/flowchart"
import { type Model_ as SequenceModel, Sequence } from "effect-diagram/types/sequence"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"

/** A, B and C, and three messages: one (A to B), two (B to C), three (C to A). */
const ABC: SequenceModel = {
  participants: [{ id: "a", label: "A" }, { id: "b", label: "B" }, { id: "c", label: "C" }],
  steps: [
    { type: "message", from: "a", to: "b", text: "one" },
    { type: "message", from: "b", to: "c", text: "two" },
    { type: "message", from: "c", to: "a", text: "three" }
  ]
}
const ONE = "steps/a->b"

/** a, b and c, and the line a to b, its words "pays". */
const PAYS: FlowModel = {
  nodes: [{ id: "a", label: "A" }, { id: "b", label: "B" }, { id: "c", label: "C" }],
  edges: [{ from: "a", to: "b", label: "pays" }]
}
const LINE = "edges/a->b"

const sequence = DragTarget.make(Sequence)
const flowchart = DragTarget.make(Flowchart)

/** The catalog's drags for a press read as `grabbed` reads it, the type's own over them as the target runs them. */
const readAs =
  <M, E>(diagram: Diagram.Diagram<M, E>, grabbed: (scene: Scene.Scene, part: string, at: Scene.Point) => Drag.Grab) =>
  (state: M, scene: Scene.Scene, part: string, at: Scene.Point): Drag.Spec<M, Diagram.Choice> =>
    Option.match(Part.fromKey(part), {
      onNone: () => Drag.closest<M, Diagram.Choice>([]),
      onSome: (ref) => DragTarget.generate(diagram, state, scene, ref, { at, grab: grabbed(scene, part, at) }).all
    })

/** Broken: a line taken by its nearer end wherever it is pressed, as the engine and the catalog read a press before. */
const nearerEnd = <M, E>(diagram: Diagram.Diagram<M, E>, real: Diagram.DragTarget<M>) => ({
  ...real,
  hasBody: () => false,
  specAt: readAs(diagram, (scene, part, at) => Drag.grabOf(scene, part, at, true))
})

/** Broken: a line taken by its body wherever it is pressed. */
const bodyAnywhere = <M, E>(diagram: Diagram.Diagram<M, E>, real: Diagram.DragTarget<M>) => ({
  ...real,
  hasEnds: () => false,
  specAt: readAs(diagram, (scene, part, at) => Drag.grabOf(scene, part, at, false))
})

/**
 * A pointer drag through the engine: pressed at `from`, carried to `to` in six even steps, then rested there eight
 * frames (128 ms, past the drag's `admitMs`), each sample a frame after the last and every render behind it landed;
 * the key shown at rest, and the key the drop lands ("none" where it lands nothing).
 */
const dragged = <M>(
  target: Drag.Target<M, Diagram.Choice, Text.TextMetrics>,
  state: M,
  scene: Scene.Scene,
  part: string,
  from: Scene.Point,
  to: Scene.Point
) =>
  Effect.scoped(Effect.gen(function*() {
    const session = yield* Drag.start(target, { state, scene, part, pointer: { at: from, t: 0, seq: 0 } })
    yield* session.awaitSettled
    let seq = 0
    const sample = (at: Scene.Point) =>
      Effect.andThen(Effect.suspend(() => session.move({ at, t: ++seq * 16, seq })), session.awaitSettled)
    for (let i = 1; i <= 6; i++) {
      yield* sample({ x: from.x + ((to.x - from.x) * i) / 6, y: from.y + ((to.y - from.y) * i) / 6 })
    }
    for (let i = 0; i < 8; i++) yield* sample(to)
    const shown = (yield* session.latest).matchId
    const dropped = yield* session.drop
    return [shown, Option.getOrElse(Option.map(dropped, (c) => c.key), () => "none")]
  }))

/** A choice's patch applied by the target: the model it makes. */
const applied = <M>(target: Diagram.DragTarget<M>, state: M, key: string, choices: ReadonlyArray<Diagram.Choice>) =>
  Option.getOrThrow(
    Option.flatMap(Array.findFirst(choices, (c) => c.key === key), (c) => target.apply(state, c))
  )

describe("a line pressed by its body or by an end (D7)", () => {
  it.effect("a message pressed at its middle takes its body, and is moved among the steps", () =>
    Effect.gen(function*() {
      const { scene } = yield* Diagram.drawTotal(Sequence, ABC)
      expect(Array.map(["from", "to"] as const, (end) => Drag.grabPoint(scene, ONE, { _tag: "End", end }))).toEqual([
        { x: 56, y: 121 },
        { x: 119.9, y: 121 }
      ])
      const press = { x: 87.95, y: 121 }
      const reached = Drag.reach(sequence.specAt(ABC, scene, ONE, press), sequence)
      expect(Array.map(reached, (c) => [c.key, c.label])).toEqual([
        ["stay", "Put it back"],
        ["into:in:steps/b->c", "Move one into two"],
        ["into:in:steps/c->a", "Move one into three"],
        ["order:1", "Put one before three"],
        ["order:2", "Put one after three"]
      ])
      const after = applied(sequence, ABC, "order:2", reached)
      expect(Array.map(after.steps, (s) => ("text" in s ? s.text : s.type))).toEqual(["two", "three", "one"])
      const drawn = yield* sequence.render(after, scene)
      expect(Drag.grabPoint(drawn, ONE, { _tag: "Body", u: 0.5, v: 0.5 })).toEqual({ x: 87.95, y: 215 })
      const there = { x: 87.95, y: 215 }
      expect(yield* dragged(sequence, ABC, scene, ONE, press, there)).toEqual(["order:2", "order:2"])
      expect(yield* dragged(nearerEnd(Sequence, sequence), ABC, scene, ONE, press, there)).not.toEqual([
        "order:2",
        "order:2"
      ])
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("a message pressed within an end's zone takes that end, and is pointed elsewhere", () =>
    Effect.gen(function*() {
      const { scene } = yield* Diagram.drawTotal(Sequence, ABC)
      const press = { x: 113, y: 121 }
      const reached = Drag.reach(sequence.specAt(ABC, scene, ONE, press), sequence)
      expect(Array.map(reached, (c) => [c.key, c.label])).toEqual([
        ["stay", "Put it back"],
        ["end:to:participants/a", "Connect one to A"],
        ["end:to:participants/c", "Connect one to C"]
      ])
      const after = applied(sequence, ABC, "end:to:participants/c", reached)
      expect(after.steps[0]).toEqual({ type: "message", from: "a", to: "c", text: "one" })
      const drawn = yield* sequence.render(after, scene)
      expect(Drag.grabPoint(drawn, "steps/a->c", { _tag: "End", end: "to" })).toEqual({ x: 191.9, y: 121 })
      const there = { x: 185, y: 121 }
      const lands = ["end:to:participants/c", "end:to:participants/c"]
      expect(yield* dragged(sequence, ABC, scene, ONE, press, there)).toEqual(lands)
      expect(yield* dragged(bodyAnywhere(Sequence, sequence), ABC, scene, ONE, press, there)).not.toEqual(lands)
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("a flowchart's line pressed mid-way still takes its nearer end", () =>
    Effect.gen(function*() {
      const { scene } = yield* Diagram.drawTotal(Flowchart, PAYS)
      expect(Array.map(["from", "to"] as const, (end) => Drag.grabPoint(scene, LINE, { _tag: "End", end }))).toEqual([
        { x: 51, y: 36 },
        { x: 129.24, y: 36 }
      ])
      const press = { x: 100, y: 36 }
      const reached = Drag.reach(flowchart.specAt(PAYS, scene, LINE, press), flowchart)
      expect(Array.map(reached, (c) => [c.key, c.label])).toEqual([
        ["stay", "Put it back"],
        ["end:to:nodes/a", "Connect pays to A"],
        ["end:to:nodes/c", "Connect pays to C"]
      ])
      const after = applied(flowchart, PAYS, "end:to:nodes/c", reached)
      expect(after.edges).toEqual([{ from: "a", to: "c", label: "pays" }])
      const drawn = yield* flowchart.render(after, scene)
      const end = Option.getOrThrow(
        Option.fromUndefinedOr(Drag.grabPoint(drawn, "edges/a->c", { _tag: "End", end: "to" }))
      )
      const there = { x: end.x - 29.24, y: end.y }
      const lands = ["end:to:nodes/c", "end:to:nodes/c"]
      expect(yield* dragged(flowchart, PAYS, scene, LINE, press, there)).toEqual(lands)
      expect(yield* dragged(bodyAnywhere(Flowchart, flowchart), PAYS, scene, LINE, press, there)).not.toEqual(lands)
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("DragTarget.moves offers a message its body's places beside its ends' moves", () =>
    Effect.gen(function*() {
      const { scene } = yield* Diagram.drawTotal(Sequence, ABC)
      const ref = Option.getOrThrow(Part.fromKey(ONE))
      const answer = [
        ["end:from:participants/b", "Connect one from B"],
        ["end:from:participants/c", "Connect one from C"],
        ["end:to:participants/a", "Connect one to A"],
        ["end:to:participants/c", "Connect one to C"],
        ["order:1", "Put one before three"],
        ["order:2", "Put one after three"]
      ]
      expect(Array.map(DragTarget.moves(Sequence, ABC, scene, ref), (c) => [c.key, c.label])).toEqual(answer)
      // Broken: the moves a press at each end reaches, alone, as the keyboard and an agent were offered.
      const takes = (c: Diagram.Choice) => c.patch.length > 0 && Option.isSome(sequence.apply(ABC, c))
      const byEnds = Array.filter(Drag.actionsOf(sequence, ABC, scene, ONE), takes)
      expect(Array.map(byEnds, (c) => [c.key, c.label])).not.toEqual(answer)
    }).pipe(Effect.provide(Testing.fixedText())))
})
