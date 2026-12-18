/**
 * The drag engine (`Drag.start`), built over a kernel (`./kernel.ts`): a press builds the memory, the actor
 * (`./actor.ts`) is forked into the session's scope to own it, and the session talks to the actor through its
 * queues. `makeEngine(kernel)` is how a test plants a mutant (one seam swapped) and drives it as it drives the real
 * engine; `start` is the engine over `defaultKernel`. What draws and checks a state is the target's, so the engine
 * knows nothing of a diagram, nor of what its states are.
 */
import * as Camera from "@effect-diagram/scene/Camera"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Clock from "effect/Clock"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as FiberHandle from "effect/FiberHandle"
import * as Option from "effect/Option"
import * as PubSub from "effect/PubSub"
import * as Queue from "effect/Queue"
import * as Ref from "effect/Ref"
import * as Result from "effect/Result"
import type * as Scope from "effect/Scope"
import * as Stream from "effect/Stream"
import * as TxRef from "effect/TxRef"
import { type Actor, type Channels, type Command, type Posted, run } from "./actor.ts"
import type { PointerSample, Preview, Rebased, Session, StartOptions, Target } from "./dragTypes.ts"
import { defaultKernel, type Kernel, type Status } from "./kernel.ts"
import { type Check, feelOf, grabIn, grabOf } from "./memory.ts"
import { nodeOf, resolve } from "./nodes.ts"
import { press } from "./press.ts"
import { Feel, levenbergMarquardt, VarySolver } from "./services.ts"
import { type Sample, track } from "./velocity.ts"
import { framedOf, keyboardOf, onScreenOf, previewOf, toScene, towards } from "./view.ts"

/** A drag engine: what `Drag.start` is, over some kernel. */
export type Engine = <S, A, R, E>(
  target: Target<S, A, R, E>,
  options: StartOptions<S, A>
) => Effect.Effect<Session<S, A>, never, Scope.Scope | R>

/**
 * The check a state passes before it is shown: the target's own `apply`. An `apply` that throws refuses the state,
 * its defect kept in `thrown` for the actor to log: a page's defect is never swallowed.
 */
export const checkOf =
  <S, A, R, E>(target: Target<S, A, R, E>, thrown: Array<unknown>): Check<S, A> => (state, action) => {
    const applied = Result.try(() => target.apply(state, action))
    if (Result.isFailure(applied)) return void thrown.push(applied.failure)
    return Option.match(applied.success, { onNone: () => undefined, onSome: (next) => ({ next }) })
  }

const ZERO: Scene.Point = { x: 0, y: 0 }

/**
 * The most an actor's fibers may post it before it takes one: past it a render's fiber or the timer waits its turn.
 * The actor alone takes from the mailbox and never posts to it, so it never waits on itself.
 */
const MAILBOX = 256

/** The engine over a kernel: `start` is `makeEngine(defaultKernel)`. */
export const makeEngine =
  (kernel: Kernel): Engine => <S, A, R, E>(target: Target<S, A, R, E>, options: StartOptions<S, A>) =>
    Effect.gen(function*() {
      const camera = options.camera ?? Camera.identity
      const { part, scene, state } = options
      const feel = feelOf(yield* Feel, camera.zoom, scene)
      const solver = Option.getOrElse(yield* Effect.serviceOption(VarySolver), () => levenbergMarquardt)
      const at = toScene(camera, options.pointer.at)
      const grab = grabOf(
        scene,
        part,
        at,
        target.hasEnds?.(part, state) ?? false,
        target.hasBody?.(part, state) ?? false
      )
      const spec = options.spec ?? target.specAt(state, scene, part, at)
      const thrown: Array<unknown> = []
      const memory = press({
        model: state,
        scene,
        part,
        at,
        t: options.pointer.t,
        root: resolve(nodeOf(spec), target),
        check: checkOf(target, thrown),
        keep: options.keep ?? 8,
        grab,
        feel,
        solver,
        kernel,
        chain: target.chain,
        heldAfter: target.heldAfter,
        decide: false
      })
      const framed = framedOf(memory)
      // The press is a sample the pointer passed: the velocity's first, its coalesced points before it.
      const ring: Array<Sample> = []
      for (const c of options.pointer.coalesced ?? []) track(ring, c)
      track(ring, options.pointer)
      const stamp = { pointerSeq: options.pointer.seq, epoch: 0, velocity: ZERO, settled: false }
      const first = previewOf(memory, stamp, framed.scene)
      const ch: Channels<S, A> = {
        moves: yield* Queue.sliding<PointerSample>(1),
        commands: yield* Queue.bounded<Command<S, A>>(64),
        mailbox: yield* Queue.bounded<Posted<S, A>>(MAILBOX),
        bell: yield* Queue.sliding<void>(1),
        previews: yield* PubSub.sliding<Preview<A>>({ capacity: 1, replay: 1 }),
        latest: yield* Ref.make(first),
        final: yield* Ref.make(Option.none<Preview<A>>()),
        keyboard: yield* Ref.make(keyboardOf(memory, camera)),
        spec: yield* Ref.make(spec),
        status: yield* TxRef.make<Status>("busy"),
        render: yield* FiberHandle.make<void>(),
        timer: yield* FiberHandle.make<void>(),
        died: yield* Ref.make(Option.none<unknown>())
      }
      const actor: Actor<S, A, R, E> = {
        target,
        kernel,
        camera,
        pressScene: scene,
        respec: (model, sc, key) => target.specAt(model, sc, key, grabIn(sc, key, grab) ?? at),
        keys: target,
        memory,
        stack: [],
        epoch: 0,
        origin: { state, scene },
        pointerSeq: options.pointer.seq,
        lastSeq: options.pointer.seq,
        sampleT: memory.t,
        sampleClock: yield* Clock.currentTimeMillis,
        ring,
        thrown,
        velocity: ZERO,
        recent: [],
        travel: 0,
        travelFrom: memory.pointer,
        running: undefined,
        nextId: 0,
        ewma: undefined,
        landedAt: Number.NEGATIVE_INFINITY,
        status: "busy",
        latest: first,
        framed: framed.scene,
        onScreen: onScreenOf(memory, framed),
        kept: undefined,
        keptGrab: undefined,
        reflow: undefined,
        ticker: undefined,
        current: undefined,
        done: false,
        trace: undefined
      }
      yield* PubSub.publish(ch.previews, first)
      yield* Effect.forkIn(run(actor, ch), yield* Effect.scope)
      return session(ch)
    })

/** The session over an actor's channels: each call a message to the actor, or a read of what it published. */
const session = <S, A>(ch: Channels<S, A>): Session<S, A> => {
  const ring = Effect.asVoid(Queue.offer(ch.bell, undefined))
  /** A command to the actor, answered by it, or as an ended drag answers it where the drag is over. */
  const ask = <X>(make: (reply: Deferred.Deferred<X>) => Command<S, A>, ended: Effect.Effect<X>): Effect.Effect<X> =>
    Effect.gen(function*() {
      const reply = yield* Deferred.make<X>()
      if (!(yield* Queue.offer(ch.commands, make(reply)))) {
        // An ended drag answers as it ended: with the defect that ended it, if one did.
        return yield* Effect.flatMap(Ref.get(ch.died), Option.match({ onNone: () => ended, onSome: Effect.die }))
      }
      yield* ring
      return yield* Deferred.await(reply)
    })
  const settled = Effect.tx(Effect.flatMap(TxRef.get(ch.status), (s) => (s === "busy" ? Effect.txRetry : Effect.void)))
  const abort = Effect.map(Ref.get(ch.latest), (p): Rebased<A> => ({
    held: { shown: p.choice, choices: [] },
    decision: { _tag: "Abort" },
    epoch: p.epoch
  }))
  return {
    spec: Ref.get(ch.spec),
    // The stream ends on the last preview, which an ended PubSub hands every take after the rest (`PubSub.end`); one
    // handed twice in a row (published, then handed again as the last) is read once.
    previews: Stream.takeUntil(
      Stream.fromPubSub(ch.previews),
      (p) => Option.exists(Ref.getUnsafe(ch.final), (last) => last === p)
    ).pipe(Stream.changesWith((a, b) => a === b)),
    latest: Ref.get(ch.latest),
    move: (sample) => Effect.andThen(Queue.offer(ch.moves, sample), ring),
    rebase: (state, scene, options) =>
      ask((reply) => ({ _tag: "Rebase", state, scene, decide: options?.decide, reply }), abort),
    towards: (from, direction, big) => towards(Ref.getUnsafe(ch.keyboard), from, direction, big === true),
    awaitSettled: Effect.andThen(ask((reply) => ({ _tag: "Sync", reply }), Effect.void), settled),
    drop: ask<Option.Option<A>>((reply) => ({ _tag: "Drop", reply }), Effect.succeedNone),
    cancel: ask((reply) => ({ _tag: "Cancel", reply }), Effect.void)
  }
}

/** The drag engine every caller gets. */
export const start: Engine = /*#__PURE__*/ makeEngine(defaultKernel)
