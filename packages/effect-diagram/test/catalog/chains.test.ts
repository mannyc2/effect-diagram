/**
 * The held part's key once a choice is drawn (`DragTarget.heldAfter`) is read off the choice's whole patch, each
 * operation in turn as the patch applies it, from the state it applies to: what the drag's own previews give a part
 * after a switch (two moves chained as one, `chain`, from the press's state: `Drag.Preview.shown`), what a script
 * drives a drag to (`Drag.targetOf`), and what the feel laws look for in a preview. A wrong key finds another part
 * there, or none.
 *
 * Worked by hand on the flowchart of `repeats.test.ts` (four nodes, A to D, and six lines, told apart by their words):
 *
 * | # | line             | key      |
 * |---|------------------|----------|
 * | 0 | a to b, "1"      | `a->b`   |
 * | 1 | d to b, "2"      | `d->b`   |
 * | 2 | a to b, "3"      | `a->b#2` |
 * | 3 | c to b, "4"      | `c->b`   |
 * | 4 | `x`: c to d, "5" | `x`      |
 * | 5 | c to a, "6"      | `c->a`   |
 *
 * Two end moves chained, the second offered once the first has drawn, under the key the first gave the line:
 *
 * - `c->a` to B is `c->b#2` (3 before it); then from D: d to b, 1 before it, `d->b#2`.
 * - `c->a` to B, `c->b#2`; then to D: c to d, which 4 joins before it but keyed by its id, `x`: `c->d`.
 * - `a->b` from D is `d->b` (first of the two, 1 then `d->b#2`); then to C: `d->c`. Read off the first move alone it
 *   is `d->b`, which the drawing gives line 1, "2": another line.
 *
 * A page's choice that writes another line first: d to b's `to` set to C, then `c->a`'s to B. Line 1 is d to c then,
 * so line 5, c to b, has one line before it joining those ends, 3: `c->b#2`.
 *
 * And order moves on a sequence whose messages repeat: A, web to api; B, api to web; C, web to api again, keyed
 * `web->api`, `api->web` and `web->api#2`. A message is grabbed by its ends where the drag reads the press; pressed by
 * its body (`DragTarget.generate`'s press), it is put before each other message or after the last, and a message that
 * passes another joining the same ends swaps `#n` with it:
 *
 * | pressed      | move            | steps   | held         |
 * |--------------|-----------------|---------|--------------|
 * | `web->api`   | Put A before C  | B, A, C | `web->api`   |
 * | `web->api`   | Put A after C   | B, C, A | `web->api#2` |
 * | `api->web`   | Put B before A  | B, A, C | `api->web`   |
 * | `api->web`   | Put B after C   | A, C, B | `api->web`   |
 * | `web->api#2` | Put C before A  | C, A, B | `web->api`   |
 * | `web->api#2` | Put C before B  | A, C, B | `web->api#2` |
 *
 * Under each key the drawing shows the held part's own words. Checked on `DragTarget.make` and `Drag.targetOf`, and
 * shown failing on a target that reads a patch's first operation alone (as an end move's key was read, onto the held
 * line whatever line the operation named) and on one whose order move keeps a line's key (as a part not keyed by its
 * place did).
 */
import { describe, expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Drag from "effect-diagram/Drag"
import * as DragTarget from "effect-diagram/DragTarget"
import * as Part from "effect-diagram/Part"
import type * as Scene from "effect-diagram/Scene"
import * as Testing from "effect-diagram/testing/text"
import { Flowchart, type Model_ as FlowModel } from "effect-diagram/types/flowchart"
import { type Model_ as SequenceModel, Sequence } from "effect-diagram/types/sequence"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Result from "effect/Result"
import * as String from "effect/String"
import { isText } from "../tags.ts"

const FLOW: FlowModel = {
  nodes: Array.map(["a", "b", "c", "d"], (id) => ({ id, label: String.toUpperCase(id) })),
  edges: [
    { from: "a", to: "b", label: "1" },
    { from: "d", to: "b", label: "2" },
    { from: "a", to: "b", label: "3" },
    { from: "c", to: "b", label: "4" },
    { id: "x", from: "c", to: "d", label: "5" },
    { from: "c", to: "a", label: "6" }
  ]
}

/** A sequence whose first and third messages join web to api. */
const SEQ: SequenceModel = {
  participants: [{ id: "web", label: "Web" }, { id: "api", label: "API" }],
  steps: [
    { type: "message", from: "web", to: "api", text: "A" },
    { type: "message", from: "api", to: "web", text: "B" },
    { type: "message", from: "web", to: "api", text: "C" }
  ]
}

const BODY: Drag.Grab = { _tag: "Body", u: 0.5, v: 0.5 }

/** The words a drawing shows under a part's key. */
const wordsUnder = (scene: Scene.Scene, key: string): string =>
  Option.match(Array.findFirst(Array.filter(scene.marks, isText), (m) => m.part === key && m.role === "label"), {
    onNone: () => "nothing",
    onSome: (m) => Array.join(m.lines, " ")
  })

/** The grab of an end move: the end its key names. */
const endOf = (move: string): Drag.Grab => ({ _tag: "End", end: String.startsWith(move, "end:from") ? "from" : "to" })

/** The chains, by hand: the line pressed, its two moves, the held line's key once both draw, and its words. */
const CHAINS = [
  ["edges/c->a", "end:to:nodes/b", "end:from:nodes/d", "edges/d->b#2", "6"],
  ["edges/c->a", "end:to:nodes/b", "end:to:nodes/d", "edges/c->d", "6"],
  ["edges/a->b", "end:from:nodes/d", "end:to:nodes/c", "edges/d->c", "1"]
] as const

/** The order moves, by hand: the message pressed, the move, the steps it leaves, the held key and its words. */
const ORDERS = [
  ["steps/web->api", "Put A before C", ["B", "A", "C"], "steps/web->api", "A"],
  ["steps/web->api", "Put A after C", ["B", "C", "A"], "steps/web->api#2", "A"],
  ["steps/api->web", "Put B before A", ["B", "A", "C"], "steps/api->web", "B"],
  ["steps/api->web", "Put B after C", ["A", "C", "B"], "steps/api->web", "B"],
  ["steps/web->api#2", "Put C before A", ["C", "A", "B"], "steps/web->api", "C"],
  ["steps/web->api#2", "Put C before B", ["A", "C", "B"], "steps/web->api#2", "C"]
] as const

/** A move offered `part` in `model` drawn as `scene`, by its key. */
const offered = (model: FlowModel, scene: Scene.Scene, part: string, key: string) =>
  Option.flatMap(
    Part.fromKey(part),
    (ref) => Array.findFirst(DragTarget.moves(Flowchart, model, scene, ref), (c) => c.key === key)
  )

/**
 * Each chain worked through `target`: the first move offered the pressed line, the second offered the line under the
 * key the first gave it once drawn, the two chained from the start, the held key, its words in the chain's drawing,
 * and whether `Drag.targetOf` finds the grabbed end there.
 */
const chains = (target: Diagram.DragTarget<FlowModel>) =>
  Effect.gen(function*() {
    const { scene } = yield* Diagram.drawTotal(Flowchart, FLOW)
    return yield* Effect.forEach(CHAINS, ([part, first, then]) =>
      Effect.gen(function*() {
        const one = Option.getOrThrow(offered(FLOW, scene, part, first))
        const between = Option.getOrThrow(target.apply(FLOW, one))
        const midKey = target.heldAfter?.(part, one, endOf(first), FLOW) ?? part
        const two = offered(between, yield* target.render(between, scene), midKey, then)
        if (Option.isNone(two)) return [part, first, then, "not offered", "nothing", false]
        const chained = target.chain?.(one, two.value) ?? two.value
        const held = target.heldAfter?.(part, chained, endOf(then), FLOW) ?? part
        const drawn = yield* target.render(Option.getOrThrow(target.apply(FLOW, chained)), scene)
        const at = Option.getOrThrow(Option.fromUndefinedOr(Drag.grabPoint(scene, part, endOf(then))))
        const driven = yield* Effect.result(Drag.targetOf(target, FLOW, scene, part, at, chained))
        const there = Drag.grabPoint(drawn, held, endOf(then))
        const found = Result.isSuccess(driven) && there !== undefined &&
          Math.hypot(driven.success.x - there.x, driven.success.y - there.y) <= 0.5
        return [part, first, then, held, wordsUnder(drawn, held), found]
      }), { concurrency: 1 })
  })

/** A page's own choice: d to b's `to` set to C, then c to a's to B. */
const OTHER_FIRST: Diagram.Choice = {
  key: "page:two-lines",
  gesture: "end",
  label: "Connect 2 to C and 6 to B",
  patch: [
    { op: "replace", path: "/edges/d->b/to", value: "c" },
    { op: "replace", path: "/edges/c->a/to", value: "b" }
  ],
  layout: []
}

/** The page's choice worked through `target`: the held key and its words in the choice's drawing. */
const otherFirst = (target: Diagram.DragTarget<FlowModel>) =>
  Effect.gen(function*() {
    const { scene } = yield* Diagram.drawTotal(Flowchart, FLOW)
    const held = target.heldAfter?.("edges/c->a", OTHER_FIRST, endOf("end:to"), FLOW) ?? "edges/c->a"
    const drawn = yield* target.render(Option.getOrThrow(target.apply(FLOW, OTHER_FIRST)), scene)
    return [held, wordsUnder(drawn, held)]
  })

/** Each message pressed by its body, each order move it reaches that the model takes, worked through `target`. */
const orders = (target: Diagram.DragTarget<SequenceModel>) =>
  Effect.gen(function*() {
    const { scene } = yield* Diagram.drawTotal(Sequence, SEQ)
    const rows: Array<ReadonlyArray<unknown>> = []
    for (const part of ["steps/web->api", "steps/api->web", "steps/web->api#2"]) {
      const ref = Option.getOrThrow(Part.fromKey(part))
      const at = Option.getOrThrow(Option.fromUndefinedOr(Drag.grabPoint(scene, part, BODY)))
      const order = DragTarget.generate(Sequence, SEQ, scene, ref, { at, grab: BODY }).order
      for (const choice of order === undefined ? [] : Drag.reach(order)) {
        const next = target.apply(SEQ, choice)
        if (Option.isNone(next)) continue
        const held = target.heldAfter?.(part, choice, BODY, SEQ) ?? part
        const drawn = yield* target.render(next.value, scene)
        const steps = Array.map(next.value.steps, (s) => ("text" in s ? s.text : s.type))
        rows.push([part, choice.label, steps, held, wordsUnder(drawn, held)])
      }
    }
    return rows
  })

const flow = DragTarget.make(Flowchart)
const sequence = DragTarget.make(Sequence)

/** Broken: the held key read off the patch's first operation alone, as an end move's was. */
const firstOnly = <M>(real: Diagram.DragTarget<M>): Diagram.DragTarget<M> => ({
  ...real,
  heldAfter: (part, choice, grab, state) =>
    real.heldAfter?.(part, { ...choice, patch: Array.take(choice.patch, 1) }, grab, state) ?? part
})

/** Broken: an order move keeps the held part's key, as one not keyed by its place did. */
const orderKeeps = <M>(real: Diagram.DragTarget<M>): Diagram.DragTarget<M> => ({
  ...real,
  heldAfter: (part, choice, grab, state) =>
    choice.gesture === "order" ? part : real.heldAfter?.(part, choice, grab, state) ?? part
})

describe("DragTarget.heldAfter reads the choice's whole patch, from the state it applies to", () => {
  it.effect("two end moves chained: the line under the key both give it, which Drag.targetOf finds", () =>
    Effect.gen(function*() {
      const answers = Array.map(CHAINS, ([part, first, then, held, words]) => [part, first, then, held, words, true])
      expect(yield* chains(flow)).toEqual(answers)
      expect(yield* chains(firstOnly(flow))).not.toEqual(answers)
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("a choice that writes another line first: the held line under the key its own operation gives it", () =>
    Effect.gen(function*() {
      expect(yield* otherFirst(flow)).toEqual(["edges/c->b#2", "6"])
      expect(yield* otherFirst(firstOnly(flow))).not.toEqual(["edges/c->b#2", "6"])
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("a message put past another that joins the same ends takes its #n", () =>
    Effect.gen(function*() {
      expect(yield* orders(sequence)).toEqual(ORDERS)
      expect(yield* orders(orderKeeps(sequence))).not.toEqual(ORDERS)
    }).pipe(Effect.provide(Testing.fixedText())))
})
