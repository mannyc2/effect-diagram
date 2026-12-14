/**
 * Driving a session the way a law does: a press through a gate, each sample sent and its preview awaited (so every
 * sample is answered: drag-semantics §2), renders let through one at a time, settling, and commands; every preview the
 * law sees kept in order. The engine is waited for by turns of the scheduler, never by the clock, so a law runs alike
 * under the TestClock and a live one; an engine that never answers fails the law instead of hanging it.
 */
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Equal from "effect/Equal"
import * as Option from "effect/Option"
import type * as Drag from "../../../Drag.ts"
import type { Ctx } from "./context.ts"
import * as Gate from "./gate.ts"
import { cameraAt, hyp, type Point, toScene, toScreen } from "./space.ts"

/** A law's finding: what failed, and the values that show it. */
export interface Failure {
  readonly _tag: "LawFailure"
  readonly message: string
  readonly counterexample: unknown
}

/** Fails the law run. */
export const fail = (message: string, counterexample?: unknown): Effect.Effect<never, Failure> =>
  Effect.fail({ _tag: "LawFailure", message, counterexample })

/** Fails the law run unless `ok`. */
export const check = (ok: boolean, message: string, counterexample?: () => unknown): Effect.Effect<void, Failure> =>
  ok ? Effect.void : fail(message, counterexample?.())

/** How many turns of the scheduler a law gives the engine to answer: far more than two frames of work. */
export const BUDGET = 4000

/** `n` turns of the scheduler. */
export const turns = (n: number): Effect.Effect<void> =>
  Effect.gen(function*() {
    for (let i = 0; i < n; i++) yield* Effect.yieldNow
  })

/** Asks `poll` once a turn until it answers, at most `budget` times. */
export const within = <A, E, R>(
  poll: Effect.Effect<Option.Option<A>, E, R>,
  budget: number = BUDGET
): Effect.Effect<Option.Option<A>, E, R> =>
  Effect.gen(function*() {
    for (let i = 0; i < budget; i++) {
      const found = yield* poll
      if (Option.isSome(found)) return found
      yield* Effect.yieldNow
    }
    return Option.none()
  })

/** An effect's value if it ends within the budget's turns; none if it does not. */
export const bounded = <A, E, R>(self: Effect.Effect<A, E, R>, budget: number = BUDGET) =>
  Effect.raceFirst(Effect.asSome(self), Effect.as(turns(budget), Option.none<A>()))

// ── A session in hand ─────────────────────────────────────────────────────────

/** What led to a preview the law saw: the press, a sample, a render let through, or a command. */
export type Why = "start" | "move" | "landing" | "command"

/** A preview as the law saw it: after what, with the newest sample sent then. */
export interface Seen<A> {
  readonly preview: Drag.Preview<A>
  readonly sample: Drag.PointerSample
  readonly why: Why
}

/** A session the law drives, its gate, and every preview it saw. */
export interface Run<S, A, R, E> {
  readonly session: Drag.Session<S, A>
  readonly gate: Gate.Gate<S, A, R, E>
  readonly seen: Array<Seen<A>>
  /** The newest sample sent. */
  sample: Drag.PointerSample
  /** The newest preview seen. */
  last: Drag.Preview<A>
}

/** The first sample's time: any will do, so long as time runs on from it. */
export const T0 = 1000
/** The press sample's `seq`. */
export const SEQ0 = 1
/** A frame at 120 Hz and at 60 Hz, in ms. */
export const HZ120 = 1000 / 120
export const HZ60 = 1000 / 60

/** How the start preview differs from drag-semantics §1 (pointerSeq the press's, epoch 0, nothing shown), if it does. */
const startFault = <A>(p: Drag.Preview<A>, press: Point): Option.Option<string> => {
  if (p.pointerSeq !== SEQ0) return Option.some(`the start preview answers sample ${p.pointerSeq}, not the press`)
  if (p.epoch !== 0) return Option.some(`the start preview is in epoch ${p.epoch}`)
  if (p.matchId !== "") return Option.some(`the start preview shows ${p.matchId}`)
  if (Option.isSome(p.choice) || Option.isSome(p.shown)) return Option.some("the start preview has a choice")
  if (hyp(p.pointer, press) > 1e-6 * Math.max(1, Math.abs(press.x), Math.abs(press.y))) {
    return Option.some("the start preview's pointer is not the press taken through the camera")
  }
  return Option.none()
}

/** What a run starts from: the case's state and scene unless given, pressed at the part's grip unless `at` says. */
export interface Begin<S> {
  readonly opened?: boolean | undefined
  readonly state?: S | undefined
  readonly scene?: Scene.Scene | undefined
}

/** Presses the part through a gate (holding renders unless `opened`) and checks the start preview. */
export const begin = <S, A, R, E>(ctx: Ctx<S, A, R, E>, options: Begin<S> = {}) =>
  Effect.gen(function*() {
    const gate = Gate.make(ctx.target, options.opened ?? false)
    const sample: Drag.PointerSample = { at: toScreen(ctx.zoom, ctx.press), t: T0, seq: SEQ0 }
    const session = yield* ctx.driver.start(gate.target, {
      state: options.state ?? ctx.state,
      scene: options.scene ?? ctx.scene,
      part: ctx.part,
      pointer: sample,
      camera: cameraAt(ctx.zoom),
      spec: ctx.spec
    })
    const first = yield* bounded(session.latest)
    if (Option.isNone(first)) return yield* fail("the session never published its start preview")
    const fault = startFault(first.value, toScene(ctx.zoom, sample.at))
    if (Option.isSome(fault)) return yield* fail(fault.value, { preview: summary(first.value) })
    const run: Run<S, A, R, E> = { session, gate, seen: [], sample, last: first.value }
    run.seen.push({ preview: first.value, sample, why: "start" })
    return run
  })

/** Reads the newest preview and keeps it if it is new. */
export const glance = <S, A, R, E>(run: Run<S, A, R, E>, why: Why) =>
  Effect.map(run.session.latest, (p) => {
    if (p !== run.last) {
      run.last = p
      run.seen.push({ preview: p, sample: run.sample, why })
    }
    return p
  })

/** Sends a sample at a screen point at time `t`, and waits for the preview that answers it. */
export const moveAt = <S, A, R, E>(
  run: Run<S, A, R, E>,
  at: Point,
  t: number,
  coalesced?: ReadonlyArray<{ readonly at: Point; readonly t: number }>
) =>
  Effect.gen(function*() {
    const sample: Drag.PointerSample = {
      at,
      t,
      seq: run.sample.seq + 1,
      ...(coalesced === undefined ? {} : { coalesced })
    }
    run.sample = sample
    yield* run.session.move(sample)
    const answered = yield* within(
      Effect.map(run.session.latest, (p) => (p.pointerSeq >= sample.seq ? Option.some(p) : Option.none()))
    )
    if (Option.isNone(answered)) {
      return yield* fail(`no preview answered sample ${sample.seq}`, { at, last: summary(run.last) })
    }
    run.last = answered.value
    run.seen.push({ preview: answered.value, sample, why: "move" })
    return answered.value
  })

/** Sends a sample `dt` ms after the last, at a screen point, and waits for the preview that answers it. */
export const move = <S, A, R, E>(run: Run<S, A, R, E>, at: Point, dt: number) => moveAt(run, at, run.sample.t + dt)

/** Sends samples at each point in turn, `dt` ms apart. */
export const walk = <S, A, R, E>(run: Run<S, A, R, E>, points: ReadonlyArray<Point>, dt: number) =>
  Effect.forEach(points, (p) => move(run, p, dt), { concurrency: 1, discard: true })

/** Sends `n` samples where the pointer is, `dt` ms apart. */
export const rest = <S, A, R, E>(run: Run<S, A, R, E>, n: number, dt: number) =>
  Effect.gen(function*() {
    for (let i = 0; i < n; i++) yield* move(run, run.sample.at, dt)
  })

/** How long a render the gate let through may take to end, in turns. */
const LANDING = 400

/** Lets one held render through (the one `pick` chooses), waits for it to end, and keeps what the drag shows then. */
export const land = <S, A, R, E>(run: Run<S, A, R, E>, pick: (waiting: number) => number) =>
  Effect.gen(function*() {
    const job = run.gate.release(pick)
    if (job === undefined) return false
    yield* within(Effect.sync(() => (Gate.over(job.status) ? Option.some(true) : Option.none())), LANDING)
    yield* turns(20)
    yield* glance(run, "landing")
    return true
  })

/** Lets the first held render `which` picks through, as `land` does; false, and none let through, where it picks none. */
export const landWhere = <S, A, R, E>(run: Run<S, A, R, E>, which: (job: Gate.Job<S>) => boolean) =>
  Effect.suspend(() =>
    Option.match(Array.findFirstIndex(run.gate.waiting(), which), {
      onNone: () => Effect.succeed(false),
      onSome: (i) => land(run, () => i)
    })
  )

/** Lets every render through, now and later, and waits for the drag to settle (`awaitSettled`). */
export const settle = <S, A, R, E>(run: Run<S, A, R, E>) =>
  Effect.gen(function*() {
    run.gate.open()
    const settled = yield* bounded(run.session.awaitSettled)
    if (Option.isNone(settled)) return yield* fail("awaitSettled did not return with every render let through")
    yield* glance(run, "landing")
  })

/**
 * Lets every render through, waits for the drag to settle, and keeps the settled preview: the one a law may compare
 * with what the drag shows, since an unsettled preview's scene need not stand for it yet (drag-semantics §5).
 */
export const settledPreview = <S, A, R, E>(run: Run<S, A, R, E>) =>
  Effect.gen(function*() {
    yield* settle(run)
    const found = yield* within(Effect.map(run.session.latest, (p) => (p.settled ? Option.some(p) : Option.none())))
    if (Option.isNone(found)) {
      return yield* fail("no preview is settled once awaitSettled has returned", { last: summary(run.last) })
    }
    if (found.value !== run.last) {
      run.last = found.value
      run.seen.push({ preview: found.value, sample: run.sample, why: "landing" })
    }
    return found.value
  })

/** Sends samples at each point in turn, `dt` ms apart, letting the drag settle after each. */
export const walkSettled = <S, A, R, E>(run: Run<S, A, R, E>, points: ReadonlyArray<Point>, dt: number) =>
  Effect.forEach(points, (p) => Effect.andThen(move(run, p, dt), settledPreview(run)), {
    concurrency: 1,
    discard: true
  })

/** Runs a command on the session within the budget, then keeps what the drag shows. */
export const command = <S, A, R, E, X>(run: Run<S, A, R, E>, name: string, self: Effect.Effect<X>) =>
  Effect.gen(function*() {
    const done = yield* bounded(self)
    if (Option.isNone(done)) return yield* fail(`${name} did not return`)
    yield* glance(run, "command")
    return done.value
  })

/** A preview's stamps and choice, for a counterexample. */
export const summary = <A>(p: Drag.Preview<A>) => ({
  pointerSeq: p.pointerSeq,
  epoch: p.epoch,
  matchId: p.matchId,
  choice: p.choice,
  continuous: p.continuous,
  pointer: p.pointer
})

/** Whether two options hold equal values (`Equal.equals`). */
export const sameOption = <A>(a: Option.Option<A>, b: Option.Option<A>): boolean =>
  Option.match(a, {
    onNone: () => Option.isNone(b),
    onSome: (x) => Option.match(b, { onNone: () => false, onSome: (y) => Equal.equals(x, y) })
  })
