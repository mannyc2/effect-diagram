/**
 * A live line (DESIGN-3 §15, §16): a line that grows while it plays, for facts learned as they come (an agent's
 * actions, a docs tour, a reader). A told fact is appended, planned with the facts told in the same frame
 * (`Stream.groupedWithin`). Appended before the frame its move leaves on is drawn, it is planned as a film plans it,
 * so a live line told a script's facts in time draws the film's frames. Told later, taken back (its `tell` interrupted
 * before its moment is drawn), or met by a new reading of the page, what is still to come is planned again from the
 * state on the next frame, its velocity kept, as a `Motion.player`'s interrupt keeps what is on screen moving. A `tell`
 * completes when its fact's own moment is drawn. Frames are paced on the `Clock` on one grid from the start, at the
 * film's `FrameRate` (a player's `FrameClock` ticks at its own rate, so a line keeps its own grid); the contacts due on
 * a frame go to `Host.Input` after it, when the host takes input. Where a sink in effect as the line is made takes
 * `WIDE`, each plan a batch of messages makes is one `motion/replan` wide event: appended or planned again, why, and
 * how many moves it planned; a replan that fails, dies (an actor's defect) or is interrupted is one that is not ok.
 */
import * as Observe from "@effect-diagram/doc/Observe"
import * as Problem from "@effect-diagram/doc/Problem"
import * as Array from "effect/Array"
import * as Cause from "effect/Cause"
import * as Clock from "effect/Clock"
import * as Data from "effect/Data"
import * as Deferred from "effect/Deferred"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Equal from "effect/Equal"
import * as FiberHandle from "effect/FiberHandle"
import * as Hash from "effect/Hash"
import * as Metric from "effect/Metric"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as PubSub from "effect/PubSub"
import * as Queue from "effect/Queue"
import type * as Rational from "effect/Rational"
import * as Ref from "effect/Ref"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import * as SubscriptionRef from "effect/SubscriptionRef"
import * as SynchronizedRef from "effect/SynchronizedRef"
import { frameAtOrAfter, frameLength, frameMillis } from "./frames.ts"
import { Input } from "./hostTypes.ts"
import * as Lines from "./line.ts"
import type { State as Plan } from "./line.ts"
import * as Meter from "./meter.ts"
import * as Mixes from "./mix.ts"
import type { Mixer } from "./mix.ts"
import { Page, Snapshot } from "./pageTypes.ts"
import { appended, begin, foldEntries, type Planned } from "./plan.ts"
import { type Actor, type Contact, FrameRate, isFact, type Line, type Moment } from "./scriptTypes.ts"

/** A told fact that won't be drawn: the line closed, its page failed, or the fact can't happen. */
export class LiveError
  extends /*#__PURE__*/ Schema.TaggedError<LiveError, { readonly "~effect-diagram/motion/LiveError": unique symbol }>()(
    "LiveError",
    {
      reason: Schema.String
    }
  )
{
  override get message(): string {
    return this.reason
  }
}

/**
 * A line that grows while it plays: `Script.live` makes one.
 * @stability unstable
 */
export interface Live<S, F> {
  /**
   * Appends a fact, and completes with its own moment (the one its time would pin) when that moment is drawn. Taken
   * back when it is interrupted before then: to stop waiting and keep the fact, wait on a fork of it.
   */
  readonly tell: (fact: F, options?: TellOptions) => Effect.Effect<Moment, LiveError>
  /**
   * The state on each frame drawn from when it is read, paced on the `Clock`. A reader that falls 64 frames behind loses
   * the oldest; of `moments` and `problems`, 1024.
   */
  readonly frames: Stream.Stream<S>
  /** The state drawn last. */
  readonly current: SubscriptionRef.SubscriptionRef<S>
  /** Each named moment as it is drawn, on the live line's own frames and times: contacts, landings. */
  readonly moments: Stream.Stream<Moment>
  /**
   * Each Problem a plan finds, once, at its fact's place in that plan; and each input the host failed to perform
   * (`script/input`), at the place of the fact it was for.
   */
  readonly problems: Stream.Stream<Problem.Problem>
}

/**
 * How a fact is told to a live line.
 * @stability unstable
 */
export interface TellOptions {
  /**
   * How long from the tell its own moment may take at most: a host's input waiting on it, as a presenter's lead does.
   * Its manner is told the room, its keys give to fit, and a move that still can't make it lands late, `script/late`
   * at the fact. As soon as it can when not given.
   */
  readonly within?: Duration.Input | undefined
}

/** How long a told fact takes to be drawn. */
export const tellTime = /*#__PURE__*/ Metric.timer("effect-diagram/Script/tell", {
  description: "Time from telling a live line a fact to drawing its moment"
})

/**
 * How many messages may wait for the planner: a batch takes up to 64 a frame, and a `tell` past that waits its turn
 * rather than be lost.
 */
const MESSAGES = 256
/** How many frames a reader may fall behind by before it loses the oldest. */
const FRAMES = 64
/** How many moments, or Problems, a reader may fall behind by before it loses the oldest. */
const NEWS = 1024

interface Told<F> {
  readonly id: number
  readonly fact: F
  readonly done: Deferred.Deferred<Moment, LiveError>
  /** When its moment is due by, in ms on the live line's time; none when it may come as soon as it can. */
  readonly due: number | undefined
}

type Message<F> =
  | { readonly _tag: "Tell"; readonly told: Told<F>; readonly at: number }
  | { readonly _tag: "Withdraw"; readonly id: number }
  | { readonly _tag: "Reread"; readonly snapshot: Snapshot }

/** `Message` over any fact, for its guards. */
interface MessageOf extends Data.TaggedEnum.WithGenerics<1> {
  readonly taggedEnum: Message<this["A"]>
}

const { $is: isMessage } = /*#__PURE__*/ Data.taggedEnum<MessageOf>()
const isTell = /*#__PURE__*/ isMessage("Tell")
const isWithdraw = /*#__PURE__*/ isMessage("Withdraw")
const isReread = /*#__PURE__*/ isMessage("Reread")
const isHeld = /*#__PURE__*/ isFact("Held")
const isDropped = /*#__PURE__*/ isFact("Dropped")

/** What plays: a plan and its line, its time 0 on live frame `base`, and what of it has been drawn and done. */
interface Playing<S, F, R> {
  readonly plan: Plan<S, R>
  readonly line: Line<S, R>
  readonly first: S
  readonly told: ReadonlyArray<Told<F>>
  readonly base: number
  /** The last live frame drawn: −1 before the first. */
  readonly drawn: number
  /** Each told fact's own moment, by its id: an index into the line's moments. */
  readonly owns: ReadonlyMap<number, number>
  readonly announced: ReadonlySet<number>
  readonly performed: ReadonlySet<number>
  /** The contact holding a part, between its `Held` and its `Dropped`. */
  readonly held: Option.Option<Contact>
  /** The told facts done with, by id: drawn, taken back or failed. */
  readonly settled: ReadonlySet<number>
  /** How many of the plan's Problems are out. */
  readonly problems: number
}

/** A told fact as a plan whose time 0 is on live frame `base` takes it: its deadline on the plan's time. */
const entryOf = (rate: Rational.Rational, base: number) => <F>(told: Told<F>): Planned<F> => ({
  fact: told.fact,
  deadline: told.due === undefined ? undefined : told.due - frameMillis(rate, base)
})

/** Each told fact's own moment: the one its actor's `align` names, else its move's last. */
const ownsOf = <S, F, R>(actor: Actor<S, F, R>, line: Line<S, R>, told: ReadonlyArray<Told<F>>) => {
  const owns = new Map<number, number>()
  Array.forEach(told, (k, i) => {
    const mine = Array.filter(Array.map(line.moments, (m, j) => ({ m, j })), ({ m }) => m.fact === i)
    const asked = actor.align === undefined ? Option.none<string>() : actor.align(k.fact)
    const named = Option.flatMap(asked, (n) => Array.findFirst(mine, ({ m }) => m.name === n))
    const own = Option.orElse(named, () => Array.last(mine))
    if (Option.isSome(own)) owns.set(k.id, own.value.j)
  })
  return owns
}

/** A moment or a contact of a plan, on the live line's frames and times. */
const shifted = <A extends { readonly time: Duration.Duration; readonly frame: number }>(
  a: A,
  rate: Rational.Rational,
  base: number
): A => ({ ...a, time: Duration.sum(a.time, Duration.millis(frameMillis(rate, base))), frame: a.frame + base })

/** What a live line's planner and player share. */
interface Live0<S, F, R> {
  readonly actor: Actor<S, F, R>
  readonly rate: Rational.Rational
  readonly input: Option.Option<Input["Service"]>
  readonly page: Page["Service"]
  readonly mixer: Mixer<S>
  readonly hash: number
  /** The clock's time at the live line's frame 0. */
  readonly start: number
  readonly ref: SynchronizedRef.SynchronizedRef<Playing<S, F, R>>
  readonly current: SubscriptionRef.SubscriptionRef<S>
  readonly frames: PubSub.PubSub<S>
  readonly moments: PubSub.PubSub<Moment>
  readonly problems: PubSub.PubSub<Problem.Problem>
  readonly player: FiberHandle.FiberHandle<void, never>
  /** The sink in effect as the line was made, where it takes `WIDE`: told of each replan. */
  readonly sink: Observe.Sink | undefined
}

const same = /*#__PURE__*/ Schema.toEquivalence(Snapshot)

/** Fails each told fact not yet done with. */
const failAll = <S, F, R>(lv: Live0<S, F, R>, reason: string) =>
  SynchronizedRef.updateEffect(lv.ref, (p) => {
    const left = Array.filter(p.told, (k) => !p.settled.has(k.id))
    return Effect.as(
      Effect.forEach(left, (k) => Deferred.fail(k.done, new LiveError({ reason })), { concurrency: 1, discard: true }),
      { ...p, settled: new Set([...p.settled, ...Array.map(left, (k) => k.id)]) }
    )
  })

/** After a plan: its new Problems out, and each told fact with no moment (it can't happen) failed. */
const settle = <S, F, R>(lv: Live0<S, F, R>, p: Playing<S, F, R>) =>
  Effect.gen(function*() {
    const found = p.plan.rows.problems.slice(p.problems)
    if (found.length > 0) yield* PubSub.publishAll(lv.problems, found)
    const failed = Array.filter(p.told, (k) => !p.settled.has(k.id) && !p.owns.has(k.id))
    const reason = Option.match(Array.last(found), {
      onNone: () => "the fact can't happen",
      onSome: (problem) => problem.message
    })
    yield* Effect.forEach(failed, (k) => Deferred.fail(k.done, new LiveError({ reason })), {
      concurrency: 1,
      discard: true
    })
    return {
      ...p,
      problems: p.plan.rows.problems.length,
      settled: new Set([...p.settled, ...Array.map(failed, (k) => k.id)])
    }
  })

/** A host's input that failed, as a Problem at the fact it was for (by its place in the plan): the line plays on. */
const reported = <S, F, R>(
  lv: Live0<S, F, R>,
  fact: number,
  effect: Effect.Effect<void, { readonly reason: string }>
) =>
  Effect.catch(
    effect,
    (e) =>
      PubSub.publish(lv.problems, Problem.make("script/input", `/${fact}`, `The host's input failed: ${e.reason}.`))
  )

/** The input of a frame: the held part carried to the holder's point first (a drag's move), then each contact due. */
const sendInput = <S, F, R>(lv: Live0<S, F, R>, p: Playing<S, F, R>, i: number, t: number) =>
  Effect.gen(function*() {
    const performed = new Set(p.performed)
    const input = lv.input
    let held = p.held
    if (Option.isNone(input)) return { performed, held }
    if (Option.isSome(held) && held.value.frame < i) {
      const grip = held.value
      const point = grip.with === undefined
        ? grip.point
        : Option.getOrElse(yield* p.line.point(t, grip.with), () => grip.point)
      if (point !== undefined) yield* reported(lv, grip.index, input.value.move(point))
    }
    for (const [j, c] of p.line.contacts.entries()) {
      if (c.frame > i - p.base || performed.has(j)) continue
      performed.add(j)
      const contact = shifted(c, lv.rate, p.base)
      yield* reported(lv, contact.index, input.value.perform(contact))
      if (isHeld(c.fact)) held = Option.some(contact)
      if (isDropped(c.fact)) held = Option.none()
    }
    return { performed, held }
  })

/** Draws live frame `i`: the state out, the frame's input sent, each moment due out and the tells it lands done. */
const drawFrame = <S, F, R>(lv: Live0<S, F, R>, p: Playing<S, F, R>, i: number) =>
  Effect.gen(function*() {
    const t = frameMillis(lv.rate, i - p.base)
    const state = yield* p.line.at(t)
    // Told only when it changed: a hold draws one state frame after frame.
    if (!Equal.equals(SubscriptionRef.getUnsafe(lv.current), state)) yield* SubscriptionRef.set(lv.current, state)
    yield* PubSub.publish(lv.frames, state)
    const { held, performed } = yield* sendInput(lv, p, i, t)
    const announced = new Set(p.announced)
    const settled = new Set(p.settled)
    const owners = new Map(Array.map(p.told, (k) => [p.owns.get(k.id) ?? -1, k] as const))
    for (const [j, m] of p.line.moments.entries()) {
      if (m.frame > i - p.base || announced.has(j)) continue
      announced.add(j)
      const moment = shifted(m, lv.rate, p.base)
      yield* PubSub.publish(lv.moments, moment)
      const owner = owners.get(j)
      if (owner === undefined || settled.has(owner.id)) continue
      settled.add(owner.id)
      yield* Deferred.succeed(owner.done, moment)
    }
    return { ...p, drawn: i, performed, announced, settled, held }
  })

/** Draws each frame when it is due, until the line's last: a replan starts it again. */
const play = <S, F, R>(lv: Live0<S, F, R>): Effect.Effect<void, never, R> =>
  Effect.gen(function*() {
    for (;;) {
      const p = yield* SynchronizedRef.get(lv.ref)
      const i = p.drawn + 1
      if (i - p.base > frameAtOrAfter(lv.rate, Duration.toMillis(p.line.duration))) return
      const now = yield* Clock.currentTimeMillis
      const due = lv.start + Math.round(frameMillis(lv.rate, i))
      if (due > now) yield* Effect.sleep(Duration.millis(due - now))
      yield* SynchronizedRef.updateEffect(
        lv.ref,
        (q) => (q.drawn + 1 === i && q.base === p.base ? drawFrame(lv, q, i) : Effect.succeed(q))
      ).pipe(Effect.uninterruptible)
    }
  }).pipe(
    Effect.tapCause((cause) =>
      Cause.hasInterruptsOnly(cause) ? Effect.void : failAll(lv, `the player failed: ${Cause.pretty(cause)}`)
    )
  )

/** The velocity a line has at `t`, a second, in the state's shape: from the 4 ms (at most) before. */
const velocityAt = <S, F, R>(lv: Live0<S, F, R>, line: Line<S, R>, t: number, b: S) => {
  const h = Math.min(4, frameLength(lv.rate) / 4)
  return Effect.map(line.at(t - h), (a) => Mixes.velocity(lv.mixer, a, b, h))
}

/** The facts still to come planned again from live frame `next`: its state the start, its velocity kept. */
const again = <S, F, R>(
  lv: Live0<S, F, R>,
  p: Playing<S, F, R>,
  next: number,
  told: ReadonlyArray<Told<F>>,
  back: ReadonlyArray<number>
) =>
  Effect.gen(function*() {
    const t = frameMillis(lv.rate, next - p.base)
    const at = yield* p.line.at(t)
    const velocity = yield* velocityAt(lv, p.line, t, at)
    const from = Option.match(Array.findFirstIndex(p.told, (k) => !p.settled.has(k.id)), {
      onNone: () => p.plan.state,
      onSome: (i) => (i === 0 ? p.first : p.plan.rows.states[i - 1] ?? p.first)
    })
    const plan = yield* begin(lv.actor, from, lv.hash, { at, velocity })
    const entries = Array.map(told, entryOf(lv.rate, next))
    yield* foldEntries(plan, lv.actor, entries, 0, undefined)
    const line = yield* Lines.make(plan, lv.actor, entries, from)
    const fresh: Playing<S, F, R> = {
      plan,
      line,
      first: from,
      told,
      base: next,
      drawn: next - 1,
      owns: ownsOf(lv.actor, line, told),
      announced: new Set(),
      performed: new Set(),
      held: p.held,
      settled: new Set([...p.settled, ...back]),
      problems: 0
    }
    return fresh
  })

/**
 * Plans a batch of messages: appended as a film plans it when in time, else again from the next frame. Under a sink
 * that takes `WIDE`, a replan that fails, dies or is interrupted is told too, as a `motion/replan` that is not ok.
 */
const replan = <S, F, R>(lv: Live0<S, F, R>, batch: ReadonlyArray<Message<F>>) =>
  Effect.suspend(() => {
    const sink = lv.sink
    if (sink === undefined || (sink.mask & Observe.WIDE) === 0) return planned(lv, batch, 0)
    const began = Observe.clockOf(sink)()
    return Effect.onError(planned(lv, batch, began), (cause) =>
      Effect.sync(() =>
        Meter.unplanned(sink, Observe.clockOf(sink)() - began, {
          told: Array.reduce(batch, 0, (n, m) => (isTell(m) ? n + 1 : n)),
          withdrawn: Array.reduce(batch, 0, (n, m) => (isWithdraw(m) ? n + 1 : n)),
          outcome: Cause.hasInterruptsOnly(cause) ? "interrupted" : Cause.hasDies(cause) ? "died" : "failed"
        })
      ))
  })

/** `replan`'s planning, `began` when it began by the sink's clock (0 under none). */
const planned = <S, F, R>(lv: Live0<S, F, R>, batch: ReadonlyArray<Message<F>>, began: number) =>
  Effect.gen(function*() {
    const sink = lv.sink
    const told0 = Array.flatMap(batch, (m) => (isTell(m) ? [m.at] : []))
    const now = Math.min((yield* Clock.currentTimeMillis) - lv.start, ...told0)
    const restart = yield* SynchronizedRef.modifyEffect(lv.ref, (p) =>
      Effect.gen(function*() {
        const tells = Array.flatMap(batch, (m) => (isTell(m) ? [m.told] : []))
        const taken = new Set(Array.flatMap(batch, (m) => (isWithdraw(m) ? [m.id] : [])))
        // A fact told after a new reading of the page is planned on it, though the reading's change may come later.
        const read = tells.length === 0 ? Option.none() : Option.some(yield* lv.page.now)
        const reread = Array.some(batch, (m) => isReread(m) && !same(m.snapshot, p.plan.snapshot)) ||
          Option.exists(read, (snapshot) => !same(snapshot, p.plan.snapshot))
        const pending = Array.filter(p.told, (k) => !p.settled.has(k.id))
        const back = Array.filter(pending, (k) => taken.has(k.id))
        if (tells.length === 0 && back.length === 0 && !reread) return [false, p] as const
        const next = Math.max(p.drawn + 1, frameAtOrAfter(lv.rate, now))
        if (!reread && back.length === 0 && p.plan.lastEnd + p.plan.hold >= frameMillis(lv.rate, next - p.base)) {
          const plan = yield* appended(p.plan, lv.actor, Array.map(tells, entryOf(lv.rate, p.base)), p.told.length)
          const all = [...p.told, ...tells]
          const line = yield* Lines.make(plan, lv.actor, Array.map(all, entryOf(lv.rate, p.base)), p.first)
          const done = yield* settle(lv, { ...p, plan, line, told: all, owns: ownsOf(lv.actor, line, all) })
          if (sink !== undefined && (sink.mask & Observe.WIDE) !== 0) {
            Meter.replanned(sink, Observe.clockOf(sink)() - began, {
              mode: "append",
              reason: "told",
              told: tells.length,
              withdrawn: 0,
              moves: tells.length,
              frame: next,
              problems: done.problems - p.problems
            })
          }
          return [true, done] as const
        }
        const kept = [...Array.filter(pending, (k) => !taken.has(k.id)), ...tells]
        const fresh = yield* again(lv, p, next, kept, Array.map(back, (k) => k.id))
        const done = yield* settle(lv, fresh)
        if (sink !== undefined && (sink.mask & Observe.WIDE) !== 0) {
          Meter.replanned(sink, Observe.clockOf(sink)() - began, {
            mode: "again",
            reason: reread ? "reread" : back.length > 0 ? "withdrawn" : "late",
            told: tells.length,
            withdrawn: back.length,
            moves: kept.length,
            frame: next,
            problems: done.problems
          })
        }
        return [true, done] as const
      }))
    if (restart) yield* FiberHandle.run(lv.player, play(lv))
  })

/** Tells a live line a fact: queued for the planner, done when its moment is drawn, taken back if interrupted. */
const tellOf = <F>(start: number, queue: Queue.Queue<Message<F>>, ids: Ref.Ref<number>) =>
(
  fact: F,
  options?: TellOptions
) =>
  Effect.gen(function*() {
    const done = yield* Deferred.make<Moment, LiveError>()
    const id = yield* Ref.getAndUpdate(ids, Number.increment)
    const at = (yield* Clock.currentTimeMillis) - start
    const due = options?.within === undefined
      ? undefined
      : at + Duration.toMillis(Duration.fromInputUnsafe(options.within))
    const offered = yield* Queue.offer(queue, { _tag: "Tell", told: { id, fact, done, due }, at })
    if (!offered) return yield* new LiveError({ reason: "the line closed" })
    return yield* Deferred.await(done).pipe(Effect.onInterrupt(() => Queue.offer(queue, { _tag: "Withdraw", id })))
  }).pipe(Effect.trackDuration(tellTime))

/**
 * A live line for an actor from its first state: facts told to it are planned as they come and drawn on the `Clock`.
 * Its player and planner run in the scope; closing it fails every fact not yet drawn with a `LiveError`.
 * @stability unstable
 */
export const live = /*#__PURE__*/ Effect.fn("effect-diagram/Script/live")(function*<S, F, R>(
  actor: Actor<S, F, R>,
  first: S
) {
  const rate = yield* FrameRate
  const page = yield* Page
  const input = yield* Effect.serviceOption(Input)
  const hash = Hash.string(`${actor.name}\u0000`)
  const start = yield* Clock.currentTimeMillis
  const queue = yield* Queue.bounded<Message<F>>(MESSAGES)
  const ids = yield* Ref.make(0)
  const plan = yield* begin(actor, first, hash)
  const sink = yield* Observe.bound(Observe.WIDE)
  const lv: Live0<S, F, R> = {
    actor,
    rate,
    input,
    page,
    mixer: Mixes.fromSchema(actor.state),
    hash,
    start,
    ref: yield* SynchronizedRef.make<Playing<S, F, R>>({
      plan,
      line: yield* Lines.make(plan, actor, [], first),
      first,
      told: [],
      base: 0,
      drawn: -1,
      owns: new Map(),
      announced: new Set(),
      performed: new Set(),
      held: Option.none(),
      settled: new Set(),
      problems: 0
    }),
    current: yield* SubscriptionRef.make(first),
    frames: yield* PubSub.sliding<S>(FRAMES),
    moments: yield* PubSub.sliding<Moment>(NEWS),
    problems: yield* PubSub.sliding<Problem.Problem>(NEWS),
    player: yield* FiberHandle.make<void, never>(),
    sink
  }
  yield* Effect.addFinalizer(() => Effect.andThen(Queue.shutdown(queue), failAll(lv, "the line closed")))
  yield* Stream.fromQueue(queue).pipe(
    Stream.groupedWithin(64, Duration.millis(frameLength(rate))),
    Stream.runForEach((batch) => replan(lv, batch)),
    Effect.forkScoped
  )
  yield* page.changes.pipe(
    Stream.runForEach((snapshot) => Queue.offer(queue, { _tag: "Reread", snapshot })),
    Effect.catch((e) => failAll(lv, `the page failed: ${e.reason}`)),
    Effect.forkScoped
  )
  const made: Live<S, F> = {
    tell: tellOf(start, queue, ids),
    frames: Stream.fromPubSub(lv.frames),
    current: lv.current,
    moments: Stream.fromPubSub(lv.moments),
    problems: Stream.fromPubSub(lv.problems)
  }
  return made
})
