/**
 * A flowchart board for the drag tests: the catalog's small flowchart (`../catalog/flow.ts`, nodes `a`, `b`, `c` and
 * one line `a->c`) drawn at width 480 with the standard look, as `test/catalog/target.test.ts` draws it, made by the
 * board's own `make` so a test can plant a mutant at the seams the board takes (`Options.target`, `Seams`). Its hand
 * path: `b` dragged from its middle to 4 px under the top of `c`'s middle in steps of at most 4 px, where the catalog
 * test drops "Move B to the rank of C, before C".
 */
import * as Board from "effect-diagram/Board"
import * as Diagram from "effect-diagram/Diagram"
import * as Drag from "effect-diagram/Drag"
import type * as Patch from "effect-diagram/Patch"
import * as Scene from "effect-diagram/Scene"
import type * as Text from "effect-diagram/Text"
import { Flowchart } from "effect-diagram/types/flowchart"
import * as Array from "effect/Array"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import type * as Scope from "effect/Scope"
import * as SubscriptionRef from "effect/SubscriptionRef"
import * as TxQueue from "effect/TxQueue"
import * as Boards from "../../../board/src/internal/board/board.ts"
import type { Live, Log } from "../../../board/src/internal/board/live.ts"
import { type Model, model } from "../catalog/flow.ts"

export { type Model, model }

/** The catalog's drop for the hand path: b to the rank of c, before c, as one new `/layout`. */
export const RANK_OF_C: Patch.Patch = [{
  op: "add",
  path: "/layout",
  value: {
    rules: [
      { _tag: "Rank", targets: ["b", "c"], rank: "same" },
      { _tag: "Order", targets: ["b", "c"], axis: "across" }
    ]
  }
}]
export const RANK_OF_C_LABEL = "Move B to the rank of C, before C"

/** A board under test: the board, its live context, every event told so far, and a hand that drives it. */
export interface Made {
  readonly board: Board.Board<Model>
  readonly live: Live<Model, unknown>
  readonly told: Effect.Effect<ReadonlyArray<Board.Event>>
  /** Every input handled, the drag's newest preview shown. */
  readonly settle: Effect.Effect<void>
  /** A pointer event at a view px, stamped with the next `seq` and the clock's time, then settled. */
  readonly send: (tag: "Down" | "Move" | "Up" | "Cancel", at: Scene.Point) => Effect.Effect<void>
  readonly key: (key: Extract<Board.Input, { readonly _tag: "Key" }>["key"]) => Effect.Effect<void>
  readonly state: Effect.Effect<Board.State<Model>>
}

/** The flowchart as a board at width 480 that plays no transitions, with `options` and the mutants planted at `seams`. */
export const made = (
  options: Board.Options<Model> = {},
  start: Model = model,
  seams: Boards.Seams = {}
): Effect.Effect<Made, never, Scope.Scope | Text.TextMetrics> =>
  Effect.gen(function*() {
    const log: Log = { events: yield* TxQueue.unbounded<Board.Event>(), told: [], frames: [] }
    const { board, live } = yield* Boards.make(Flowchart, start, { animate: false, width: 480, ...options }, log, seams)
    const told = Effect.map(TxQueue.clear(log.events), (fresh) => {
      log.told.push(...fresh)
      return [...log.told]
    })
    const settle = Effect.gen(function*() {
      for (let still = 0, n = 0; still < 2; n++) {
        if (n > 100_000) return yield* Effect.die(new Error("the board did not settle"))
        yield* live.settled.await
        const d = live.held?.phase
        if (d !== undefined && d._tag === "Dragging") yield* d.session.awaitSettled
        const latest = d !== undefined && d._tag === "Dragging" ? yield* d.session.latest : undefined
        const shown = d === undefined || d._tag !== "Dragging" || live.held?.phase !== d || d.preview === latest
        still = live.pending === 0 && !live.busy && shown ? still + 1 : 0
        yield* Effect.yieldNow
      }
    })
    let seq = 0
    const send = (tag: "Down" | "Move" | "Up" | "Cancel", at: Scene.Point) =>
      Effect.gen(function*() {
        yield* board.input({ _tag: tag, sample: Drag.sample(at, ++seq, yield* Clock.currentTimeMillis), pointer: 1 })
        yield* settle
      })
    const key = (k: Extract<Board.Input, { readonly _tag: "Key" }>["key"]) =>
      Effect.andThen(board.input({ _tag: "Key", key: k }), settle)
    return { board, live, told, settle, send, key, state: SubscriptionRef.get(board.state) }
  })

/** A part's main mark's box on a scene. */
export const boxOf = (scene: Scene.Scene, part: string): Scene.Box => {
  const mark = Drag.mainMarks(scene).get(part)
  return Scene.bounds(mark === undefined ? [] : [mark])
}
export const middleOf = (box: Scene.Box): Scene.Point => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 })

/** A path from `from` to `to` in steps of at most 4 px, both ends on it. */
export const walk = (from: Scene.Point, to: Scene.Point): ReadonlyArray<Scene.Point> => {
  const n = Math.max(1, Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) / 4))
  return Array.makeBy(n + 1, (i) => ({ x: from.x + ((to.x - from.x) * i) / n, y: from.y + ((to.y - from.y) * i) / n }))
}

/** The hand path on a scene: b's middle to 4 px under the top of c's middle. */
export const handPath = (scene: Scene.Scene): ReadonlyArray<Scene.Point> => {
  const c = boxOf(scene, "nodes/c")
  return walk(middleOf(boxOf(scene, "nodes/b")), { x: c.x + c.width / 2, y: c.y + 4 })
}

/** Drags along a path of view px: pressed at its first point, moved along the rest, each settled; not released. */
export const carry = (m: Made, path: ReadonlyArray<Scene.Point>) =>
  Effect.gen(function*() {
    const [first, ...rest] = path
    if (first === undefined) return
    yield* m.send("Down", first)
    for (const at of rest) yield* m.send("Move", at)
  })

/** The target a page passes for the flowchart's own drags. */
export const target = Diagram.dragTarget(Flowchart)
