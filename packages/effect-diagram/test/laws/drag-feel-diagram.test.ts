/**
 * The feel laws (specs/04 §4.1) on a diagram's drags, by `Testing.dragFeel`: the catalog tests' small flowchart
 * (`../catalog/flow.ts`: nodes a, b and c laid out left to right, a line from a to c), its nodes and its line dragged
 * apart (a page's `drag` leaves the other parts still). M2's order (specs/FINISH.md): the slider passes first
 * (`drag-feel-real.test.ts`), then a diagram. A law holds, having checked something, where it reaches, and says it
 * checked nothing elsewhere. A law that finds a bug in the engine or the catalog is `it.fails` on the parts that show
 * it, naming the bug and its milestone; when the fix lands its entry goes, and the law runs there too. Then the same
 * chart laid out free, by the manual engine, where a node's move is a vary whose pin follows the pointer: the runs
 * that catch an engine that places the other nodes again once one is pinned (`blend` and `rebase` on its nodes, and
 * `chainRoundTrip`, which finds the start's own place pinned moving the line). Then how a law reads the held line,
 * which a moved end re-keys, once moved and once more after a switch.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Drag from "effect-diagram/Drag"
import type * as DragTesting from "effect-diagram/DragTesting"
import type * as Scene from "effect-diagram/Scene"
import * as Testing from "effect-diagram/testing"
import { Flowchart } from "effect-diagram/types/flowchart"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import { heldIn } from "../../../drag/src/internal/drag/feel/look.ts"
import { laws } from "../../../drag/src/internal/drag/feel/types.ts"
import { type Model, model } from "../catalog/flow.ts"

/** The parts dragged: the nodes, or the line. */
type Parts = "nodes" | "line"

const PARTS: ReadonlyArray<Parts> = ["nodes", "line"]

/** A page's drags that leave every part but `parts` still: a press elsewhere reaches nothing. */
const only = (parts: Parts): Diagram.Override<Model> => (generated, _model, part) =>
  part.collection === (parts === "line" ? "edges" : "nodes") ? generated.all : Drag.closest([])

/**
 * Where a law has something to check: a flowchart's drags have no continuous state (no free move on a layered
 * drawing), so the laws that read one have nothing on either; and every edit that reaches the line alone re-keys it,
 * which aborts a drag (`Rebased.decision`), so the line has nothing to rebase on.
 */
const reaches = (law: DragTesting.Law): ReadonlyArray<Parts> => {
  switch (law) {
    case "follow":
    case "blend":
    case "betweenExactAtVertices":
    case "betweenFarField":
      return []
    case "rebase":
      return ["nodes"]
    default:
      return PARTS
  }
}

/** A bug in the engine or the catalog that a law finds, on the parts that show it. */
interface Known {
  readonly law: DragTesting.Law
  readonly on: Parts
  readonly bug: string
}

const KNOWN: ReadonlyArray<Known> = []

/**
 * `law` on `parts` alone, on `drawing` (the chart laid out, else as given): where it reaches them it holds, having
 * checked something; elsewhere it checked nothing.
 */
const holdsOn = (law: DragTesting.Law, parts: Parts, drawing: Model = model, reached = reaches(law)) =>
  Effect.map(Testing.dragFeel(Flowchart, { models: [drawing], drag: only(parts), laws: [law] }), ([result]) => {
    if (!reached.includes(parts)) {
      return expect(result?.message).toBe(`${law} checked nothing: no case reached it`)
    }
    expect(result?.message).toBeUndefined()
    expect(result?.ok).toBe(true)
    expect(result?.checked).toBeGreaterThan(0)
  }).pipe(Effect.provide(Testing.TestTextMetrics.layer()))

describe("the feel laws on a flowchart's drags", () => {
  for (const law of laws) {
    for (const parts of PARTS) {
      const known = Array.findFirst(KNOWN, (k) => k.law === law && k.on === parts)
      if (Option.isSome(known)) {
        it.effect.fails(`${law} on the ${parts} fails: ${known.value.bug}`, () => holdsOn(law, parts))
      } else {
        it.effect(`${law} on the ${parts}`, () => holdsOn(law, parts))
      }
    }
  }
})

/** The chart laid out free: by the manual engine, each node in a grid until a drag pins it. */
const free: Model = { ...model, layout: { engine: "manual" } }

/**
 * Where a law has something to check on the free chart: a node's move is a vary, which the laws that read a
 * continuous state read, `betweenFarField` too: the grid sets a at the frame's corner and b on its top edge, where the
 * pin's floors hold them (x and y at least half the node), so a far point above or left of the frame draws the node
 * held there, past the vary's reach (drag-semantics §7), within what the nudges its spec lists draw. `zoomInvariance`
 * compares where discrete drops land, the line's; and the line's every edit re-keys it, as laid out, so it has nothing
 * to rebase on.
 */
const reachesFree = (law: DragTesting.Law): ReadonlyArray<Parts> => {
  switch (law) {
    case "follow":
    case "blend":
    case "betweenExactAtVertices":
    case "betweenFarField":
    case "rebase":
      return ["nodes"]
    case "zoomInvariance":
      return ["line"]
    default:
      return PARTS
  }
}

const SIDE_FLIPS =
  "as node a's pin moves 1 px on the free chart, the router turns the line a->c onto another side of " +
  "c, and its head jumps: pinned at -60, 20 the line enters c from its left, at -59, 20 from its top, the head 31.66 px " +
  "away (47.20 px between 61, 0 and 62, 0, from c's top to its bottom), b and c where they were; `blend`, which since " +
  "m2-feel-laws' round draws each state shown, reads it as the state jumping (packages/layout's routing, as " +
  "ROUTE_JUMPS; the layout's, moved to M5)"

const PAST_REACH = "past a vary's reach the engine draws the held part under the pointer, not where the state " +
  "shown puts it: the free chart's pin keeps a node's box in the engine's frame, and at zoom 0.5 follow's walk rests " +
  "40 screen px past node a's anchors, where the pin stops and the preview draws a 28.28 px from its render " +
  "(m2-diagnose's PAST_REACH, `../drag/diagnosed.test.ts`; view.ts placedOf, m2-drag's round 6 item 2, M2). With " +
  "the engine drawing a vary's part where its render does (a probe), follow holds here"

const KNOWN_FREE: ReadonlyArray<Known> = [
  { law: "follow", on: "nodes", bug: PAST_REACH },
  { law: "blend", on: "nodes", bug: SIDE_FLIPS }
]

describe("the feel laws on a free chart's drags", () => {
  for (const law of laws) {
    for (const parts of PARTS) {
      const known = Array.findFirst(KNOWN_FREE, (k) => k.law === law && k.on === parts)
      const run = () => holdsOn(law, parts, free, reachesFree(law))
      if (Option.isSome(known)) {
        it.effect.fails(`${law} on the free chart's ${parts} fails: ${known.value.bug}`, run)
      } else {
        it.effect(`${law} on the free chart's ${parts}`, run)
      }
    }
  }
})

describe("a law reads the held line where the preview draws it", () => {
  // The line a->c grabbed by its `from` end, moved to B: the catalog keys it b->c from then on (`heldAfter`, from the
  // state the move applies to).
  const target = Diagram.dragTarget(Flowchart)
  const held = { target, part: "edges/a->c", grab: { _tag: "End", end: "from" }, state: model } as const
  const toB: Diagram.Choice = {
    key: "end:from:nodes/b",
    gesture: "end",
    label: "Connect a->c from B",
    patch: [{ op: "replace", path: "/edges/a->c/from", value: "b" }],
    layout: []
  }
  // Then, the drag gone on from b->c (a switch), its `to` end moved to A: the preview shows both moves chained from
  // the press's state, b->c then b->a, so the line is keyed b->a there, not b->c, the key the first move gave it.
  const toA: Diagram.Choice = {
    key: "end:to:nodes/a",
    gesture: "end",
    label: "Connect b->c to A",
    patch: [{ op: "replace", path: "/edges/b->c/to", value: "a" }],
    layout: []
  }
  const both = target.chain?.(toB, toA) ?? toA
  const previewOf = (
    shown: Diagram.Choice,
    epoch: number
  ) =>
  (scene: Scene.Scene, settled: boolean): Drag.Preview<Diagram.Choice> => ({
    pointerSeq: 1,
    epoch,
    matchId: shown.key,
    choice: Option.some(shown),
    shown: Option.some(shown),
    continuous: false,
    scene,
    pointer: { x: 0, y: 0 },
    velocity: { x: 0, y: 0 },
    drawn: 0,
    states: 1,
    settled
  })
  const preview = previewOf(toB, 0)
  const scenes = Effect.gen(function*() {
    const { scene } = yield* Diagram.drawTotal(Flowchart, model)
    const moved = yield* target.render(Option.getOrThrow(target.apply(model, toB)), scene)
    const switched = yield* target.render(Option.getOrThrow(target.apply(model, both)), scene)
    return { scene, moved, switched }
  }).pipe(Effect.provide(Testing.TestTextMetrics.layer()))

  it.effect("under its new key once the moved end's render shows, settled or not", () =>
    Effect.gen(function*() {
      const { moved } = yield* scenes
      expect(heldIn(held, preview(moved, true))).toBe("edges/b->c")
      expect(heldIn(held, preview(moved, false))).toBe("edges/b->c")
    }))
  it.effect("under the press's key while an unsettled preview still shows the start's scene", () =>
    Effect.gen(function*() {
      const { scene } = yield* scenes
      expect(heldIn(held, preview(scene, false))).toBe("edges/a->c")
    }))
  it.effect("after a switch, under the key the moves chained from the press give it", () =>
    Effect.gen(function*() {
      const { switched } = yield* scenes
      expect(heldIn(held, previewOf(both, 1)(switched, true))).toBe("edges/b->a")
      expect(heldIn(held, previewOf(both, 1)(switched, false))).toBe("edges/b->a")
    }))
})
