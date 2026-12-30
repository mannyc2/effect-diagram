/**
 * Two of the first engine's session bugs as stand-ins: the slider's drag between stops with the first engine's
 * concurrency and nothing else, so a bug test runs one check against the real engine, which passes it, and against
 * the stand-in, which fails it. Neither is a drag engine: the match is the nearest stop to the pointer, with no
 * stickiness, admission, keyboard or previews stream.
 *
 * - `shared`: the memory is a `let` that every caller's fiber steps (the first engine's `move` ran on its caller's
 *   fiber), and the session yields where the first engine did: between a move's step and its preview (the first
 *   engine's `TxRef.set(idleRef, false)`), and in a drop before it reads the memory (the first engine's
 *   `Fiber.interrupt(rendering)`); and in a rebase between reading the pointer and pressing the new state there,
 *   where a rebase over shared memory waits for the render in flight to stop.
 * - `latched`: the first engine's renderer loop and its settle as the first engine wrote them (`latch.closeUnsafe()`,
 *   the settled preview, then `TxRef.set(idleRef, true)` and `latch.await`; a move sets `idleRef` false and opens the
 *   latch), with the first engine's yield before each render ("a frame may come before the render starts"), a yield
 *   where the settled preview is published (the first engine's `SubscriptionRef.set`), and one after the waiters are
 *   let go: the runtime may take the renderer off there, as it may any fiber once it has run its budget of ops, and
 *   the first engine's loop had no turn of its own before it looked again.
 */
import type * as Drag from "@effect-diagram/drag/Drag"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Latch from "effect/Latch"
import * as Option from "effect/Option"
import * as Ref from "effect/Ref"
import type * as Scope from "effect/Scope"
import * as Stream from "effect/Stream"
import * as TxRef from "effect/TxRef"
import { keyOf, type Slider } from "./slider.ts"

/** What starts a session on the slider: the real engine, a mutant of it, or a stand-in. */
export type Starter = (
  target: Drag.Target<Slider>,
  options: Drag.StartOptions<Slider>
) => Effect.Effect<Drag.Session<Slider>, never, Scope.Scope>

/** A stand-in's memory: the state pressed on, its scene, the pointer, and the stop shown (none: the start). */
interface Memory {
  readonly base: Slider
  readonly scene: Scene.Scene
  pointer: Scene.Point
  shown: number | undefined
}

/** The stop nearest the pointer; none where that is the start's own value. */
const matchAt = (stops: ReadonlyArray<number>, base: Slider, at: Scene.Point): number | undefined => {
  let best = base.value
  let gap = Infinity
  for (const value of stops) {
    const d = Math.abs(value - at.x)
    if (d < gap) {
      best = value
      gap = d
    }
  }
  return best === base.value ? undefined : best
}

const shownOf = (m: Memory): Option.Option<Slider> =>
  Option.map(Option.fromUndefinedOr(m.shown), (value) => ({ value }))

const previewOf = (m: Memory, pointerSeq: number, epoch: number, scene: Scene.Scene): Drag.Preview<Slider> => ({
  pointerSeq,
  epoch,
  matchId: m.shown === undefined ? "" : keyOf({ value: m.shown }),
  choice: shownOf(m),
  label: "",
  shown: shownOf(m),
  continuous: false,
  scene,
  pointer: m.pointer,
  velocity: { x: 0, y: 0 },
  drawn: 0,
  states: 0,
  settled: true
})

/** What a stand-in's session answers that no check asks of it. */
const unasked = (target: Drag.Target<Slider>, options: Drag.StartOptions<Slider>) => ({
  spec: Effect.sync(() => target.specAt(options.state, options.scene, options.part, options.pointer.at)),
  previews: Stream.empty,
  towards: () => Option.none(),
  cancel: Effect.void
})

/** the first engine's sharing: the memory a `let` every caller's fiber steps, with the first engine's yields between reading it and acting. */
export const shared = (stopsOf: (state: Slider) => ReadonlyArray<number>): Starter => (target, options) =>
  Effect.gen(function*() {
    let memory: Memory = { base: options.state, scene: options.scene, pointer: options.pointer.at, shown: undefined }
    let seq = options.pointer.seq
    let epoch = 0
    const latest = yield* Ref.make(previewOf(memory, seq, epoch, memory.scene))
    const show = Effect.suspend(() => Ref.set(latest, previewOf(memory, seq, epoch, memory.scene)))
    const session: Drag.Session<Slider> = {
      ...unasked(target, options),
      latest: Ref.get(latest),
      move: (sample) =>
        Effect.gen(function*() {
          if (sample.seq < seq) return
          seq = sample.seq
          memory.pointer = sample.at
          memory.shown = matchAt(stopsOf(memory.base), memory.base, sample.at)
          // the first engine: `yield* TxRef.set(idleRef, false)`, between the step and the preview of whatever memory is by then.
          yield* Effect.yieldNow
          yield* show
        }),
      rebase: (next, nextScene) =>
        Effect.gen(function*() {
          const at = memory.pointer
          const held: Drag.Held<Slider> = {
            shown: shownOf(memory),
            choices: Array.map(stopsOf(memory.base), (value) => ({ value }))
          }
          // The render in flight stops before the new state is pressed, at the pointer read before.
          yield* Effect.yieldNow
          memory = { base: next, scene: nextScene, pointer: at, shown: matchAt(stopsOf(next), next, at) }
          epoch++
          yield* show
          return { held, decision: { _tag: "Regenerate" }, epoch }
        }),
      awaitSettled: Effect.void,
      drop: Effect.gen(function*() {
        // the first engine: `yield* Fiber.interrupt(rendering)`, before the memory is read.
        yield* Effect.yieldNow
        return Option.filter(shownOf(memory), (action) => Option.isSome(target.apply(options.state, action)))
      })
    }
    return session
  })

/** the first engine's renderer and settle: the waiters let go by `idleRef`, which the renderer sets after a move has cleared it. */
export const latched = (stopsOf: (state: Slider) => ReadonlyArray<number>): Starter => (target, options) =>
  Effect.gen(function*() {
    const memory: Memory = { base: options.state, scene: options.scene, pointer: options.pointer.at, shown: undefined }
    const drawn = new Map<number, Scene.Scene>()
    let seq = options.pointer.seq
    const sceneNow = () => (memory.shown === undefined ? memory.scene : (drawn.get(memory.shown) ?? memory.scene))
    const latest = yield* Ref.make(previewOf(memory, seq, 0, memory.scene))
    const show = Effect.suspend(() => Ref.set(latest, previewOf(memory, seq, 0, sceneNow())))
    const idleRef = yield* TxRef.make(false)
    const latch = yield* Latch.make(true)
    const job = () => (memory.shown !== undefined && !drawn.has(memory.shown) ? memory.shown : undefined)
    yield* Effect.forkScoped(Effect.gen(function*() {
      for (;;) {
        const value = job()
        if (value !== undefined) {
          yield* TxRef.set(idleRef, false)
          // the first engine's renderOne: "a frame may come before the render starts".
          yield* Effect.yieldNow
          drawn.set(value, yield* target.render({ value }, memory.scene))
          yield* show
          continue
        }
        latch.closeUnsafe()
        yield* show
        // The settled preview published (the first engine: `SubscriptionRef.set`): a move may come now, unseen by the look above.
        yield* Effect.yieldNow
        yield* TxRef.set(idleRef, true)
        // The waiters let go; the renderer may be taken off before it looks again.
        yield* Effect.yieldNow
        yield* latch.await
      }
    }))
    const session: Drag.Session<Slider> = {
      ...unasked(target, options),
      latest: Ref.get(latest),
      move: (sample) =>
        Effect.gen(function*() {
          if (sample.seq < seq) return
          seq = sample.seq
          memory.pointer = sample.at
          memory.shown = matchAt(stopsOf(memory.base), memory.base, sample.at)
          yield* TxRef.set(idleRef, false)
          latch.openUnsafe()
          yield* show
        }),
      rebase: () => Effect.die("not asked of the stand-in"),
      awaitSettled: Effect.tx(Effect.flatMap(TxRef.get(idleRef), (idle) => (idle ? Effect.void : Effect.txRetry))),
      drop: Effect.succeedNone
    }
    return session
  })
