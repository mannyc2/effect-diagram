/**
 * A board with a hand on it: each input goes in and the board settles before the next, the clock never moving by itself. A
 * point is one of the drawing, sampled where the board shows it.
 */
import * as Board from "@effect-diagram/board/Board"
import type * as Diagram from "@effect-diagram/core/Diagram"
import * as Drag from "@effect-diagram/drag/Drag"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import * as SubscriptionRef from "effect/SubscriptionRef"
import * as TestClock from "effect/testing/TestClock"

export type Key = Extract<Board.Input, { readonly _tag: "Key" }>["key"]

/** The middle of a box. */
export const middle = (b: Scene.Box): Scene.Point => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 })

/** A board of `model`, 640 px wide and playing no transitions unless `options` says so, and a hand on it. */
export const handOn = <M, E, R = never>(
  diagram: Diagram.Diagram<M, E>,
  model: M,
  options: Board.Options<M, R> = {}
) =>
  Effect.gen(function*() {
    const recorded = yield* Board.makeRecorded(diagram)(model, { width: 640, animate: false, ...options })
    const { board, settle } = recorded
    const state = SubscriptionRef.get(board.state)
    const send = (input: Board.Input) => Effect.andThen(board.input(input), settle)
    let seq = 0
    let last: Scene.Point = { x: 0, y: 0 }
    const pointer = (tag: "Down" | "Move" | "Up" | "Cancel") => (at: Scene.Point) =>
      Effect.gen(function*() {
        last = at
        const sample = Drag.sample(Board.toScreen(yield* state, at), ++seq, yield* Clock.currentTimeMillis)
        yield* send({ _tag: tag, sample, pointer: 1 })
      })
    const down = pointer("Down")
    const move = pointer("Move")
    const up = pointer("Up")
    return {
      ...recorded,
      /** What the board shows now. */
      state,
      send,
      down,
      move,
      up,
      /** The browser takes the pointer away, where it was last. */
      cancel: Effect.suspend(() => pointer("Cancel")(last)),
      press: (at: Scene.Point) => Effect.andThen(down(at), up(at)),
      /** Pressed at `from` and moved to `to` in `steps` steps, still held. */
      carry: (from: Scene.Point, to: Scene.Point, steps = 8) =>
        Effect.andThen(
          down(from),
          Effect.forEach(
            Array.range(1, steps),
            (i) => move({ x: from.x + ((to.x - from.x) * i) / steps, y: from.y + ((to.y - from.y) * i) / steps }),
            { concurrency: 1, discard: true }
          )
        ),
      key: (key: Key, shift?: boolean) => send({ _tag: "Key", key, shift }),
      /** The clock moves `ms`, and the board settles. */
      after: (ms: number) => Effect.andThen(TestClock.adjust(ms), settle),
      /** The middle of a part, as it is drawn now. */
      at: (part: string) => Effect.map(state, ({ scene }) => middle(Scene.bounds(Scene.ofPart(scene, part))))
    }
  })
