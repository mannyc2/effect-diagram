/**
 * `TestSession`: the headless `Board` driven as a hand drives a view, with no Effect UI. Presses, drags, hovers,
 * keys and resizes go to `Board.input` and `Board.resize` in scene coordinates, and each settles before it returns:
 * every input handled, the drag's renders landed, a transition waiting for its next frame. Time moves only by
 * `frame`, on the TestClock (`it.effect` provides it), so a test steps a change frame by frame. Every event and frame
 * is recorded. `TestBoard` (`effect-diagram/ui/testing`) is a TestSession plus the DOM.
 *
 * @stability unstable
 * @since 1.0.0
 */
import * as Effect from "effect/Effect"
import type * as Scope from "effect/Scope"
import * as SubscriptionRef from "effect/SubscriptionRef"
import * as TestClock from "effect/testing/TestClock"
import type * as Board from "../Board.ts"
import type * as Diagram from "../Diagram.ts"
import * as Live from "../internal/board/board.ts"
import * as Memory from "../internal/drag/memory.ts"
import * as Outlines from "../internal/scene/outline.ts"
import type * as Scene from "../Scene.ts"
import type * as Text from "../Text.ts"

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
    const log: Live.Log = { events: [], frames: [] }
    const { board, idle, settled } = yield* Live.make(diagram, model, options ?? {}, log)
    // Wait on the board's idle latch, then confirm twice after yielding so newly forked drag fibers suspend.
    const settle = Effect.gen(function*() {
      for (let quiet = 0, n = 0; quiet < 2; n++) {
        if (n > 100_000) return yield* Effect.die(new Error("the board did not settle"))
        yield* settled.await
        quiet = idle() ? quiet + 1 : 0
        yield* Effect.yieldNow
      }
    })
    let last: Scene.Point = { x: 0, y: 0 }
    const send = (input: Board.Input) =>
      Effect.suspend(() => {
        if (input._tag !== "Key") last = input.at
        return Effect.andThen(board.input(input), settle)
      })
    const pointer = (tag: "Down" | "Move" | "Up" | "Cancel") => (at: Scene.Point) => send({ _tag: tag, at, pointer: 1 })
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
      key: (key, shift) => send({ _tag: "Key", key, shift }),
      resize: (width, sizes) => Effect.andThen(board.resize(width, sizes), settle),
      frame: (ms = 16) => Effect.andThen(TestClock.adjust(ms), settle),
      settle,
      state: SubscriptionRef.get(board.state),
      at: (part) =>
        Effect.flatMap(SubscriptionRef.get(board.state), (s) => {
          const m = Memory.mainMark(s.scene, part)
          if (m === undefined) return Effect.die(new Error(`${part} has no mark`))
          const b = Outlines.bounds([m])
          return Effect.succeed({ x: b.x + b.width / 2, y: b.y + b.height / 2 })
        }),
      events: Effect.sync(() => log.events),
      frames: Effect.sync(() => log.frames)
    }
  })
