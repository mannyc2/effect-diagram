/**
 * `TestSession`: the headless `Board` driven as a hand drives a view, with no Effect UI. Presses, drags, hovers,
 * keys and resizes go to `Board.input` and `Board.resize`, given in scene coordinates: each pointer event is sampled
 * where the board's view shows its point (`Board.toScreen`), stamped with the next `seq` and the TestClock's time, and
 * each settles before it returns:
 * every input handled, the drag's renders landed, a transition waiting for its next frame. Time moves only by
 * `frame`, on the TestClock (`it.effect` provides it), so a test steps a change frame by frame. Every event and frame
 * is recorded (`Board.makeRecorded`). `TestBoard` (`effect-diagram/ui/testing`) is the same recorded board plus the
 * DOM.
 *
 * @stability unstable
 * @since 1.0.0
 */
import * as Board from "@effect-diagram/board/Board"
import type * as Diagram from "@effect-diagram/core/Diagram"
import type * as Scene from "@effect-diagram/scene/Scene"
import type * as Text from "@effect-diagram/text/Text"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import type * as Scope from "effect/Scope"
import * as TestClock from "effect/testing/TestClock"
import { hands, middleOf } from "../internal/testing/interaction.ts"

/** A key a hand presses on a board. */
export type Key = Extract<Board.Input, { readonly _tag: "Key" }>["key"]

/** A board and the hands that drive it. */
export interface TestSession<M> {
  readonly board: Board.Board<M>
  /** A press and release at a point. */
  readonly press: (at: Scene.Point) => Effect.Effect<void>
  /** A pointer drag in `steps` moves (default 8), settled after each, then a release unless `release` is false. */
  readonly drag: (
    from: Scene.Point,
    to: Scene.Point,
    options?: { readonly steps?: number | undefined; readonly release?: boolean | undefined }
  ) => Effect.Effect<void>
  /** The pointer moves: a part held follows it, else the mouse hovers. */
  readonly move: (at: Scene.Point) => Effect.Effect<void>
  readonly release: (at: Scene.Point) => Effect.Effect<void>
  /** The pointer is cancelled (the page lost it), where it last was. */
  readonly cancel: Effect.Effect<void>
  readonly key: (key: Key, shift?: boolean) => Effect.Effect<void>
  /** The box resized, with the sizes the page measured its cards at. */
  readonly resize: (width: number, sizes?: Readonly<Record<string, Board.Size>>) => Effect.Effect<void>
  /** Animation frames: the TestClock moves `ms` (default 16), a frame every 16 ms of it, then the board settles. */
  readonly frame: (ms?: number) => Effect.Effect<void>
  /** Every input handled, the drag's renders landed, a transition waiting for its next frame. */
  readonly settle: Effect.Effect<void>
  readonly state: Effect.Effect<Board.State<M>>
  /** The middle of a part's main mark on the board's scene. */
  readonly at: (part: string) => Effect.Effect<Scene.Point>
  /** Every event and every frame so far, oldest first. */
  readonly events: Effect.Effect<ReadonlyArray<Board.Event>>
  readonly frames: Effect.Effect<ReadonlyArray<Scene.Scene>>
}

/** A board for a model, driven by a TestSession for the life of the scope. */
export const make = <M, E>(diagram: Diagram.Diagram<M, E>) =>
(
  model: M,
  options?: Board.Options<M>
): Effect.Effect<TestSession<M>, never, Scope.Scope | Text.TextMetrics> =>
  Effect.gen(function*() {
    const made = yield* Board.makeRecorded(diagram)(model, options)
    const { board, events, frames, settle } = made
    const hand = hands(made)
    let last: Scene.Point = { x: 0, y: 0 }
    const pointer = (tag: "Down" | "Move" | "Up" | "Cancel") => (at: Scene.Point) =>
      Effect.suspend(() => {
        last = at
        return Effect.asVoid(hand.pointer(tag, at))
      })
    const drag: TestSession<M>["drag"] = (from, to, o) =>
      Effect.gen(function*() {
        const steps = Math.max(1, o?.steps ?? 8)
        yield* pointer("Down")(from)
        for (let i = 1; i <= steps; i++) {
          const t = i / steps
          yield* pointer("Move")({ x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t })
        }
        if (o?.release !== false) yield* pointer("Up")(to)
      })
    return {
      board,
      press: (at) => Effect.andThen(pointer("Down")(at), pointer("Up")(at)),
      drag,
      move: pointer("Move"),
      release: pointer("Up"),
      cancel: Effect.suspend(() => pointer("Cancel")(last)),
      key: (key, shift) => Effect.asVoid(hand.key(key, shift)),
      resize: (width, sizes) => Effect.andThen(board.resize(width, sizes), settle),
      frame: (ms = 16) => Effect.andThen(TestClock.adjust(ms), settle),
      settle,
      state: hand.state,
      at: (part) =>
        Effect.flatMap(hand.state, (s) =>
          Option.match(middleOf(s.scene, part), {
            onNone: () => Effect.die(new Error(`${part} has no mark`)),
            onSome: Effect.succeed
          })),
      events,
      frames
    }
  })
