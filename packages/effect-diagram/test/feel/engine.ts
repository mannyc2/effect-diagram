/**
 * The hand-built engine as a session: one actor fiber owns the memory (`./memory.ts`); moves go through a one-slot
 * mailbox (latest wins), commands and landed renders through a queue taken before the move; renders run in a fiber set
 * and post what they drew; previews go out on a sliding PubSub. `driver(kernel)` is the engine as the suite's
 * `Driver`, a broken kernel a broken engine.
 */
import * as Drag from "effect-diagram/Drag"
import * as Units from "effect-diagram/Units"
import * as Data from "effect/Data"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as FiberSet from "effect/FiberSet"
import * as Option from "effect/Option"
import * as PubSub from "effect/PubSub"
import * as Queue from "effect/Queue"
import type * as Scope from "effect/Scope"
import * as Stream from "effect/Stream"
import type { Driver } from "../../../drag/src/internal/drag/feel/driver.ts"
import { feelOf } from "../../../drag/src/internal/drag/feel/driver.ts"
import { correct, type Kernel } from "./kernel.ts"
import * as Memory from "./memory.ts"
import { type Act, mainMarks, reach, type Slider, Spec } from "./slider.ts"

type Msg =
  | { readonly _tag: "Wake" }
  | {
    readonly _tag: "Landed"
    readonly epoch: number
    readonly key: string
    readonly scene: Option.Option<import("effect-diagram/Scene").Scene>
    readonly order: number
    readonly asked: number
  }
  | { readonly _tag: "Drop"; readonly reply: Deferred.Deferred<Option.Option<Act>> }
  | { readonly _tag: "Cancel"; readonly reply: Deferred.Deferred<void> }
  | {
    readonly _tag: "Rebase"
    readonly state: Slider
    readonly scene: import("effect-diagram/Scene").Scene
    readonly options: Drag.RebaseOptions<Act> | undefined
    readonly reply: Deferred.Deferred<Drag.Rebased<Act>>
  }

/** The mailbox's messages, taken each by its own case. */
const { $match: matchMsg } = /*#__PURE__*/ Data.taggedEnum<Msg>()

/** Whether a rebase ended the drag. */
const isAbort = /*#__PURE__*/ Data.taggedEnum<Drag.RebaseDecision>().$is("Abort")

/** The feel the engines drag with: Dragology's defaults. */
export const FEEL: Drag.FeelConfig = {
  admitPx: Units.ScreenPx.set(64),
  stickinessPx: Units.ScreenPx.set(8),
  farPx: Units.ScreenPx.set(48),
  jitterPx: Units.ScreenPx.set(2),
  admitMs: Units.Ms.set(120)
}

/** Starts a drag of the slider on the engine `kernel` makes. */
export const start = <R, E>(
  kernel: Kernel,
  target: Drag.Target<Slider, Act, R, E>,
  options: Drag.StartOptions<Slider, Act>
): Effect.Effect<Drag.Session<Slider, Act>, never, Scope.Scope | R> =>
  Effect.gen(function*() {
    const spec = options.spec ?? target.specAt(options.state, options.scene, options.part, options.pointer.at)
    if (!(spec instanceof Spec)) return yield* Effect.die("the slider's engines drag slider specs only")
    const m = Memory.make(kernel, feelOf(FEEL), spec, options)
    const mailbox = yield* Queue.unbounded<Msg>()
    const pubsub = yield* PubSub.sliding<Drag.Preview<Act>>({ capacity: 1, replay: 1 })
    const renders = yield* FiberSet.make()
    const box = { pending: 0, closed: false, next: undefined as Drag.PointerSample | undefined }
    let lagged: Drag.PointerSample | undefined
    let latest = Memory.preview(m, m.seq, 0)
    const publish = (stamp: number) =>
      Effect.suspend(() => {
        latest = Memory.preview(m, stamp, box.pending)
        return PubSub.publish(pubsub, latest)
      })
    const ask = Effect.suspend(() =>
      Effect.forEach(m.states, (st) => {
        if (st.askedIn === m.epoch) return Effect.void
        const state = Option.getOrUndefined(target.apply(m.base, st.act))
        if (state === undefined) return Effect.void
        st.askedIn = m.epoch
        st.asked = m.seq
        st.order = m.asks++
        box.pending++
        const epoch = m.epoch
        const key = st.key
        const order = st.order
        const asked = st.asked
        const from = kernel.rebaseFromOld && m.oldScene !== undefined ? m.oldScene : m.baseScene
        const job = Effect.exit(target.render(state, from)).pipe(
          Effect.flatMap((exit) =>
            Queue.offer(mailbox, {
              _tag: "Landed",
              epoch,
              key,
              order,
              asked,
              scene: Exit.isSuccess(exit) ? Option.some(exit.value) : Option.none()
            })
          ),
          Effect.onInterrupt(() => Effect.sync(() => box.pending--))
        )
        return Effect.asVoid(kernel.stopsRenders ? FiberSet.run(renders, job) : Effect.forkDetach(job))
      }, { concurrency: 1, discard: true })
    )
    const handle = (sample: Drag.PointerSample) =>
      Effect.gen(function*() {
        if (Memory.step(m, sample)) yield* ask
        yield* publish(sample.seq)
      })
    const wake = Effect.gen(function*() {
      const sample = box.next
      box.next = undefined
      if (sample === undefined || m.ended !== "") return
      if (!kernel.lags) return yield* handle(sample)
      const before = lagged
      lagged = sample
      if (before !== undefined) yield* handle(before)
    })
    const stop = kernel.stopsRenders ? FiberSet.clear(renders) : Effect.void
    const take = (msg: Msg) =>
      matchMsg(msg, {
        Wake: () => wake,
        Landed: (msg) =>
          Effect.gen(function*() {
            box.pending--
            if (m.ended !== "") return
            if (Option.isSome(msg.scene)) Memory.land(m, msg.epoch, msg.key, msg.scene.value, msg.order)
            return yield* publish(kernel.landingSeq(m.seq, msg.asked))
          }),
        Drop: (msg) =>
          Effect.gen(function*() {
            yield* wake
            const ended = m.ended !== ""
            const dropped = ended ? Option.none() : Memory.dropOf(m, target.apply)
            m.ended = "dropped"
            yield* stop
            // Once more at the end (drag-semantics §1).
            if (!ended) yield* publish(m.seq)
            return yield* Deferred.succeed(msg.reply, dropped)
          }),
        Cancel: (msg) =>
          Effect.gen(function*() {
            box.next = undefined
            if (m.ended === "") {
              m.ended = "cancelled"
              yield* stop
              if (kernel.cancelRestores) yield* publish(m.seq)
            }
            return yield* Deferred.succeed(msg.reply, undefined)
          }),
        Rebase: (msg) =>
          Effect.gen(function*() {
            if (m.ended !== "") {
              const held = { shown: Option.none(), choices: [] }
              return yield* Deferred.succeed(msg.reply, { held, decision: { _tag: "Abort" }, epoch: m.epoch })
            }
            const drawsHeld = mainMarks(msg.scene).has(m.part)
            const rebased = Memory.rebase(m, msg.state, msg.scene, msg.options, drawsHeld)
            if (!isAbort(rebased.decision)) yield* ask
            yield* publish(m.seq)
            return yield* Deferred.succeed(msg.reply, rebased)
          })
      })
    yield* ask
    yield* publish(m.seq)
    yield* Effect.forkScoped(Effect.forever(Effect.flatMap(Queue.takeAll(mailbox), (msgs) =>
      Effect.forEach(msgs, take, { concurrency: 1, discard: true }))))
    yield* Effect.addFinalizer(() =>
      Effect.sync(() => (box.closed = true))
    )
    const ask_ = <A>(make: (reply: Deferred.Deferred<A>) => Msg) =>
      Effect.gen(function*() {
        const reply = yield* Deferred.make<A>()
        yield* Queue.offer(mailbox, make(reply))
        return yield* Deferred.await(reply)
      })
    return {
      spec: Effect.sync(() => new Spec(m.knob, m.base, m.home, m.values, m.floating)),
      previews: Stream.fromPubSub(pubsub),
      latest: Effect.sync(() => latest),
      move: (sample) =>
        Effect.suspend(() => {
          box.next = sample
          return Effect.asVoid(Queue.offer(mailbox, { _tag: "Wake" }))
        }),
      rebase: (state, scene, rebaseOptions) =>
        ask_<Drag.Rebased<Act>>((reply) => ({ _tag: "Rebase", state, scene, options: rebaseOptions, reply })),
      towards: () => Option.none(),
      awaitSettled: Effect.gen(function*() {
        while (box.pending > 0 && !box.closed) yield* Effect.yieldNow
      }),
      drop: ask_<Option.Option<Act>>((reply) => ({ _tag: "Drop", reply })),
      cancel: ask_<void>((reply) => ({ _tag: "Cancel", reply }))
    }
  })

/**
 * An engine as the suite drives it: the slider's engine on `kernel`, its reach and main marks, its feel. A knob is
 * grabbed at the point of its box the press fell on, as the real drag grabs a box (`Drag.grabOf`, `Drag.grabPoint`).
 */
export const driver = (kernel: Kernel = correct): Driver => ({
  start: (target, options) =>
    // The suite is generic over the state; these engines drag the slider alone (a test's casts, not the suite's).
    start(
      kernel,
      target as unknown as Drag.Target<Slider, Act>,
      options as unknown as Drag.StartOptions<Slider, Act>
    ) as never,
  reach: (spec) => (spec instanceof Spec ? reach(spec) : []) as never,
  mainMarks,
  grabOf: Drag.grabOf,
  grabPoint: Drag.grabPoint,
  floats: (spec) => spec instanceof Spec && spec.floating,
  feel: Effect.succeed(FEEL)
})
