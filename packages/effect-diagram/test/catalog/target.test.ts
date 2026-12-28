/**
 * `DragTarget.make`: a flowchart as a drag's target, its choices applied as their patches and drawn as `drawTotal`
 * draws them. A node dragged to a hand-chosen place lands the hand-written patch; `apply` refuses a choice whose patch
 * no longer applies; `chain` of two choices applies as both, and the held line follows its moved end; a drop where the
 * press stayed changes nothing; and a press moved at once, still nearest its own place, drops nothing, the start's own
 * state (`stay`) known from the press.
 *
 * Each is checked on the real target and shown failing on a target broken just so: one whose render ignores the state,
 * one whose `apply` keeps the model when a patch fails, one whose `chain` keeps only the later choice, one whose held
 * line keeps its old key, one whose `apply` writes the layout it found missing, and one whose `stay` has no guess.
 */
import { expect, layer } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Drag from "effect-diagram/Drag"
import * as DragTarget from "effect-diagram/DragTarget"
import * as Patch from "effect-diagram/Patch"
import * as Scene from "effect-diagram/Scene"
import * as Testing from "effect-diagram/testing/text"
import { Flowchart } from "effect-diagram/types/flowchart"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Result from "effect/Result"
import * as String from "effect/String"
import { type Model, model } from "./flow.ts"

const target = DragTarget.make(Flowchart)

/** A part's main mark's box on a scene. */
const boxOf = (scene: Scene.Scene, part: string): Scene.Box => {
  const mark = Drag.mainMarks(scene).get(part)
  return Scene.bounds(mark === undefined ? [] : [mark])
}
const middleOf = (box: Scene.Box): Scene.Point => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 })

/** A path from `from` to `to` in steps of at most 4 px, both ends on it. */
const walk = (from: Scene.Point, to: Scene.Point): ReadonlyArray<Scene.Point> => {
  const n = Math.max(1, Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) / 4))
  return Array.makeBy(n + 1, (i) => ({ x: from.x + ((to.x - from.x) * i) / n, y: from.y + ((to.y - from.y) * i) / n }))
}

/** A drag of `part` along `path`, pressed at its first point, every render landed after each move: what a drop lands. */
const dropAfter = (
  on: Diagram.DragTarget<Model>,
  scene: Scene.Scene,
  part: string,
  path: ReadonlyArray<Scene.Point>
) =>
  Effect.scoped(Effect.gen(function*() {
    const [first = { x: 0, y: 0 }, ...rest] = path
    const session = yield* Drag.start(on, { state: model, scene, part, pointer: Drag.sample(first, 0, 0) })
    yield* session.awaitSettled
    for (const [i, at] of rest.entries()) {
      yield* session.move(Drag.sample(at, i + 1, (i + 1) * 16))
      yield* session.awaitSettled
    }
    return yield* session.drop
  }))

/** A line's end moved to a node, keyed as the catalog keys it, on the line keyed `line`. */
const connect = (line: string, end: "from" | "to", id: string): Diagram.Choice => ({
  key: `end:${end}:nodes/${id}`,
  gesture: "end",
  label: `Connect ${line} ${end} ${String.toUpperCase(id)}`,
  patch: [{ op: "replace", path: `/edges/${line}/${end}`, value: id }],
  layout: []
})

layer(Testing.TestTextMetrics.layer())("DragTarget.make", (it) => {
  it.effect("a node dragged to a hand-chosen place lands the hand-written patch", () =>
    Effect.gen(function*() {
      // Drawn left to right: a and b in the first rank, c in the second. Over the top of c is where b stands once it
      // joins c's rank before it: a `Rank` with c, then an `Order` of b, c across.
      const { scene } = yield* Diagram.draw(Flowchart, model, { width: 480 })
      const c = boxOf(scene, "nodes/c")
      const path = walk(middleOf(boxOf(scene, "nodes/b")), { x: c.x + c.width / 2, y: c.y + 4 })
      const landed = (on: Diagram.DragTarget<Model>) =>
        Effect.map(dropAfter(on, scene, "nodes/b", path), Option.map((choice) => [choice.label, choice.patch]))
      const RANK_OF_C = [
        "Move B to the rank of C, before C",
        [{
          op: "add",
          path: "/layout",
          value: {
            rules: [
              { _tag: "Rank", targets: ["b", "c"], rank: "same" },
              { _tag: "Order", targets: ["b", "c"], axis: "across" }
            ]
          }
        }]
      ]
      expect(yield* landed(target)).toEqual(Option.some(RANK_OF_C))
      // Broken: every state drawn as the start, so no state's target is anywhere but where b was pressed.
      const stale: Diagram.DragTarget<Model> = { ...target, render: (_, from) => Effect.succeed(from) }
      expect(yield* landed(stale)).not.toEqual(Option.some(RANK_OF_C))
    }))

  it.effect("apply refuses a choice whose patch no longer applies, and applies one that does", () =>
    Effect.sync(() => {
      const toB = connect("a->c", "from", "b")
      const gone: Model = { ...model, edges: [] }
      const applied = (on: Diagram.DragTarget<Model>) => [on.apply(model, toB), on.apply(gone, toB)]
      const ANSWER = [Option.some({ ...model, edges: [{ from: "b", to: "c" }] }), Option.none()]
      expect(applied(target)).toEqual(ANSWER)
      // Broken: a patch that fails leaves the model as it was, as `Differ.patch` does, instead of refusing.
      const apply = Patch.apply(Flowchart)
      const lenient: Diagram.DragTarget<Model> = {
        ...target,
        apply: (m, choice) => Option.some(Result.getOrElse(apply(m, choice.patch), () => m))
      }
      expect(applied(lenient)).not.toEqual(ANSWER)
    }))

  it.effect("chain of two choices applies as both, and the held line follows its moved end", () =>
    Effect.sync(() => {
      // The line's from end to b (a->c becomes b->c), then that line's to end to a (b->c becomes b->a).
      const first = connect("a->c", "from", "b")
      const then = connect("b->c", "to", "a")
      const chained = (on: Diagram.DragTarget<Model>) => {
        const both = on.chain?.(first, then) ?? then
        return { key: on.keyOf?.(both), label: on.labelOf?.(both), applied: on.apply(model, both) }
      }
      const ANSWER = {
        key: "end:from:nodes/b>end:to:nodes/a",
        label: "Connect b->c to A",
        applied: Option.some({ ...model, edges: [{ from: "b", to: "a" }] })
      }
      expect(chained(target)).toEqual(ANSWER)
      // Broken: the later choice alone, which names a line the start does not have.
      expect(chained({ ...target, chain: (_, after) => after })).not.toEqual(ANSWER)
      // The line keyed by its ends is held under its new key once an end moves; any other part keeps its key. A second
      // line from a to c, told apart by its words, is keyed `a->c#2`.
      const twice: Model = { ...model, edges: [...model.edges, { from: "a", to: "c", label: "again" }] }
      const held = (on: Diagram.DragTarget<Model>) => [
        on.heldAfter?.("edges/a->c", first, { _tag: "End", end: "from" }, model),
        on.heldAfter?.("edges/a->c", connect("a->c", "to", "b"), { _tag: "End", end: "to" }, model),
        on.heldAfter?.("edges/a->c#2", connect("a->c#2", "from", "b"), { _tag: "End", end: "from" }, twice),
        on.heldAfter?.("nodes/a", first, { _tag: "Body", u: 0.5, v: 0.5 }, model)
      ]
      const HELD = ["edges/b->c", "edges/a->b", "edges/b->c", "nodes/a"]
      expect(held(target)).toEqual(HELD)
      expect(held({ ...target, heldAfter: (part) => part })).not.toEqual(HELD)
    }))

  it.effect("a drop where the press stayed changes nothing", () =>
    Effect.gen(function*() {
      const { scene } = yield* Diagram.draw(Flowchart, model, { width: 480 })
      const at = middleOf(boxOf(scene, "nodes/a"))
      // Out of the tremor radius (2 px) and back, so the pointer is matched, to the node's own place: a press held
      // within it matches nothing at all (drag-semantics 1), whatever the target.
      const still = [at, { x: at.x + 3, y: at.y }, at]
      expect(yield* dropAfter(target, scene, "nodes/a", still)).toEqual(Option.none())
      // Broken: every applied state given the empty layout it lacked, so the start's own state is no longer the start.
      const touched: Diagram.DragTarget<Model> = {
        ...target,
        apply: (m, choice) => Option.map(target.apply(m, choice), (next) => ({ ...next, layout: next.layout ?? {} }))
      }
      expect(yield* dropAfter(touched, scene, "nodes/a", still)).not.toEqual(Option.none())
    }))

  it.effect("a press moved at once, still nearest its own place, drops nothing: stay is known from the press", () =>
    Effect.gen(function*() {
      // A board starts a drag at the first move past its slop, so that move is matched before any render lands. Beside
      // b's own place, a page's choice guessed 24 px to its right: 4 px right of the press, b's own place is 4 px off
      // and the page's 20, so b stays where it is, and a drop there lands nothing.
      const { scene } = yield* Diagram.draw(Flowchart, model, { width: 480 })
      const at = middleOf(boxOf(scene, "nodes/b"))
      const rename: Diagram.Choice = {
        key: "rename",
        gesture: "custom",
        label: "Rename B",
        patch: [{ op: "replace", path: "/nodes/b/label", value: "Bee" }],
        layout: []
      }
      const beside = (stay: (generated: Diagram.Generated<Model>) => Drag.Spec<Model, Diagram.Choice>) =>
        DragTarget.make(Flowchart, {
          drag: (generated) => Drag.closest([stay(generated), Drag.fixed(rename, { guess: { x: at.x + 24, y: at.y } })])
        })
      const movedAtOnce = (on: Diagram.DragTarget<Model>) =>
        Effect.scoped(Effect.gen(function*() {
          const session = yield* Drag.start(on, {
            state: model,
            scene,
            part: "nodes/b",
            pointer: Drag.sample(at, 0, 0)
          })
          yield* session.move(Drag.sample({ x: at.x + 4, y: at.y }, 1, 16))
          yield* session.awaitSettled
          return yield* session.drop
        }))
      expect(yield* movedAtOnce(beside((generated) => generated.stay))).toEqual(Option.none())
      // Broken: the start's own state guessed away from the press, 40 px to its left: 36 to 44 px off at the move (it
      // glides from its guess toward the press once a check finds it the start) and the page's choice 20 at most, past
      // the 8 px of stickiness the first match holds the start for, so the page's choice shows and a drop lands it.
      // (With no guess at all it drops nothing too: the engine checks an unguessed start where it is at the press.)
      const STAY: Diagram.Choice = { key: "stay", gesture: "custom", label: "Put it back", patch: [], layout: [] }
      const away = beside(() => Drag.fixed<Model, Diagram.Choice>(STAY, { guess: { x: at.x - 40, y: at.y } }))
      expect(yield* movedAtOnce(away)).toEqual(Option.some(rename))
    }))
})
