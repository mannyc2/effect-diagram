/**
 * A live line (DESIGN-3 §15, §16): a line that grows while it plays, for facts learned as they come (an agent's
 * actions, a docs tour, a reader). One fiber plans it and draws it: before each frame it takes what was told since the
 * last. A fact told before the frame its move leaves on is planned as a film plans it, so a live line told a script's
 * facts in time draws the film's frames. Told later, taken back (its `tell` interrupted before its moment is drawn), or
 * met by a new reading of the page, what is still to come is planned again from the state on the next frame, its
 * velocity kept. A `tell` completes when its fact's own moment is drawn. Frames are paced on the `Clock` on one grid
 * from the start, at the film's `FrameRate`; the contacts due on a frame go to `Host.Input` after it, when the host
 * takes input. Where a sink in effect as the line is made takes `WIDE`, each plan is one `motion/replan` wide event:
 * appended or planned again, why, and how many moves it planned; one that fails, dies (an actor's defect) or is
 * interrupted is not ok.
 */
import * as Observe from "@effect-diagram/doc/Observe"
import * as Problem from "@effect-diagram/doc/Problem"
import * as Array from "effect/Array"
import * as Cause from "effect/Cause"
import * as Clock from "effect/Clock"
import * as Deferred from "effect/Deferred"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Equal from "effect/Equal"
import * as Exit from "effect/Exit"
import * as Hash from "effect/Hash"
import * as Metric from "effect/Metric"
import * as Option from "effect/Option"
import * as PubSub from "effect/PubSub"
import * as Queue from "effect/Queue"
import type * as Rational from "effect/Rational"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import * as SubscriptionRef from "effect/SubscriptionRef"
import { frameAtOrAfter, frameLength, frameMillis } from "./frames.ts"
import { type HostError, Input } from "./hostTypes.ts"
import * as Lines from "./line.ts"
import * as Meter from "./meter.ts"
import * as Mixes from "./mix.ts"
import { Page, Snapshot } from "./pageTypes.ts"
import { begin, nextAt, onto } from "./plan.ts"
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

/** How many tells may wait to be planned: one past that waits its turn rather than be lost. */
const WAITING = 256
/** How many frames a reader may fall behind by before it loses the oldest. */
const FRAMES = 64
/** How many moments, or Problems, a reader may fall behind by before it loses the oldest. */
const NEWS = 1024

/** A fact as told: when its moment is due by, in ms on the live line's time, and what waits for that moment. */
interface Told<F> {
  readonly fact: F
  readonly due: number | undefined
  readonly done: Deferred.Deferred<Moment, LiveError>
}

/** What plays: a plan of the facts told from `first`, and its line, live frame `base` (its time 0) to `last`. */
interface Playing<S, F, R> {
  readonly plan: Lines.Plan<S, F, R>
  readonly line: Line<S, R>
  readonly first: S
  readonly told: ReadonlyArray<Told<F>>
  readonly base: number
  readonly last: number
}

const isHeld = /*#__PURE__*/ isFact("Held")
const isDropped = /*#__PURE__*/ isFact("Dropped")
const same = /*#__PURE__*/ Schema.toEquivalence(Snapshot)

/** The moment told fact `k` of a plan waits for, the one its time would pin: none when the fact can't happen. */
const ownOf = <S, F, R>(plan: Lines.Plan<S, F, R>, k: number) =>
  Array.findFirst(plan.marks, (m) => m.fact === k && m.own !== undefined)

/** A moment or a contact of a plan, on the live line's frames and times. */
const shifted = <A extends { readonly time: Duration.Duration; readonly frame: number }>(
  a: A,
  rate: Rational.Rational,
  base: number
): A => ({ ...a, time: Duration.sum(a.time, Duration.millis(frameMillis(rate, base))), frame: a.frame + base })

/**
 * A live line for an actor from its first state: facts told to it are planned as they come and drawn on the `Clock`.
 * Its fiber runs in the scope; closing it fails every fact not yet drawn with a `LiveError`.
 * @stability unstable
 */
export const live = /*#__PURE__*/ Effect.fn("effect-diagram/Script/live")(function*<S, F, R>(
  actor: Actor<S, F, R>,
  first: S
) {
  const rate = yield* FrameRate
  const page = yield* Page
  const input = yield* Effect.serviceOption(Input)
  const sink = yield* Observe.bound(Observe.WIDE)
  const start = yield* Clock.currentTimeMillis
  const now = Effect.map(Clock.currentTimeMillis, (ms) => ms - start)
  // A fact told, or taken back (told again, once done with); none, when the page may have changed.
  const news = yield* Queue.bounded<Option.Option<Told<F>>>(WAITING)
  const current = yield* SubscriptionRef.make(first)
  const frames = yield* PubSub.sliding<S>(FRAMES)
  const moments = yield* PubSub.sliding<Moment>(NEWS)
  const problems = yield* PubSub.sliding<Problem.Problem>(NEWS)
  const seed = Hash.string(`${actor.name}\u0000`)
  const opening = yield* begin(actor, first, seed)
  let p: Playing<S, F, R> = { plan: opening, line: yield* Lines.make(opening), first, told: [], base: 0, last: -1 }
  /** The last live frame drawn. */
  let drawn = -1
  /** The contact holding a part, between its `Held` and its `Dropped`. */
  let held = Option.none<Contact>()

  /** Each tell not answered yet, wherever its fact is: waiting for room, to be planned, or to be drawn. */
  const open = new Set<Told<F>>()
  /** Why the line takes no more facts, once it doesn't. */
  let closed: string | undefined

  /** Fails every fact not drawn yet. */
  const failAll = (reason: string) =>
    Effect.forEach(open, ({ done }) => Deferred.fail(done, new LiveError({ reason })), {
      concurrency: 1,
      discard: true
    })

  /** Closes the line to facts: those not drawn yet fail, and so does any told later, for the first reason given. */
  const close = (reason: string) =>
    Effect.suspend(() => {
      closed ??= reason
      return Effect.andThen(failAll(closed), Queue.shutdown(news))
    })

  /** The state before a told fact's: after every fact, for none. */
  const stateBefore = (k: Told<F> | undefined): S =>
    [p.first, ...p.plan.states][k === undefined ? p.told.length : p.told.indexOf(k)] ?? p.first

  /** The plan of what is still to come, from frame `next`: the state there its start, its velocity kept. */
  const again = (from: S, next: number) => {
    const t = frameMillis(rate, next - p.base)
    const dt = Math.min(4, frameLength(rate) / 4)
    return Effect.flatMap(
      Effect.zip(p.line.at(t - dt), p.line.at(t)),
      ([a, at]) => begin(actor, from, seed, { at, velocity: Mixes.velocity(p.plan.mixer, a, at, dt) })
    )
  }

  /**
   * Plans a batch, to show from frame `next`: onto the plan that plays while there is time, else again from there. Says
   * what it did, or nothing when the batch changes nothing.
   */
  const planned = (batch: ReadonlyArray<Told<F>>, next: number) =>
    Effect.gen(function*() {
      const comes = (k: number) => Option.exists(ownOf(p.plan, k), (m) => p.base + frameAtOrAfter(rate, m.time) > drawn)
      const coming = Array.filter(p.told, (_, k) => comes(k))
      const back = Array.filter(coming, (k) => batch.includes(k))
      const tells = Array.filter(batch, (k) => !p.told.includes(k) && !Deferred.isDoneUnsafe(k.done))
      // What the page reads now, though the reading's change may come later.
      const reread = !same(yield* page.now, p.plan.snapshot)
      if (tells.length === 0 && back.length === 0 && !reread) return undefined
      const onward = !reread && back.length === 0 && nextAt(p.plan) >= frameMillis(rate, next - p.base)
      const told = [...(onward ? p.told : Array.filter(coming, (k) => !back.includes(k))), ...tells]
      const base = onward ? p.base : next
      const first = onward ? p.first : stateBefore(coming[0])
      const plan = onward ? p.plan : yield* again(first, next)
      const entries = Array.map(onward ? tells : told, ({ due, fact }) => ({
        fact,
        deadline: due === undefined ? undefined : due - frameMillis(rate, base)
      }))
      yield* onto(plan, entries)
      const line = yield* Lines.make(plan)
      p = { plan, line, first, told, base, last: base + frameAtOrAfter(rate, Duration.toMillis(line.duration)) }
      if (!onward) drawn = next - 1
      const found = plan.problems.splice(0)
      yield* PubSub.publishAll(problems, found)
      const reason = found.at(-1)?.message ?? "the fact can't happen"
      for (const [k, { done }] of told.entries()) {
        if (Option.isNone(ownOf(plan, k))) yield* Deferred.fail(done, new LiveError({ reason }))
      }
      const did: Meter.Replan = {
        mode: onward ? "append" : "again",
        reason: onward ? "told" : reread ? "reread" : back.length > 0 ? "withdrawn" : "late",
        told: tells.length,
        withdrawn: back.length,
        moves: entries.length,
        frame: next,
        problems: found.length
      }
      return did
    })

  /** `planned`, told to a sink that takes it: what it did, or how it ended without. */
  const replan = (batch: ReadonlyArray<Told<F>>, next: number) =>
    Effect.suspend(() => {
      if (sink === undefined) return planned(batch, next)
      const clock = Observe.clockOf(sink)
      const began = clock()
      const withdrawn = Array.filter(batch, (k) => p.told.includes(k)).length
      return Effect.onExit(planned(batch, next), (exit) =>
        Effect.sync(() => {
          const ms = clock() - began
          if (Exit.isSuccess(exit)) return exit.value === undefined ? undefined : Meter.replanned(sink, ms, exit.value)
          Meter.unplanned(sink, ms, {
            told: batch.length - withdrawn,
            withdrawn,
            outcome: Cause.hasInterruptsOnly(exit.cause) ? "interrupted" : Cause.hasDies(exit.cause) ? "died" : "failed"
          })
        }))
    })

  /** A host's input that failed, as a Problem at the fact it was for (by its place in the plan): the line plays on. */
  const reported = (fact: number, effect: Effect.Effect<void, HostError>) =>
    Effect.catch(
      effect,
      ({ reason }) =>
        PubSub.publish(problems, Problem.make("script/input", `/${fact}`, `The host's input failed: ${reason}.`))
    )

  /** The input of a frame: the held part carried to the holder's point first (a drag's move), then each contact due. */
  const send = (host: Input["Service"], frame: number) =>
    Effect.gen(function*() {
      if (Option.isSome(held)) {
        const grip = held.value
        const by = grip.with === undefined
          ? Option.none()
          : yield* p.line.point(frameMillis(rate, frame), grip.with)
        const point = Option.getOrElse(by, () => grip.point)
        if (point !== undefined) yield* reported(grip.index, host.move(point))
      }
      for (const c of Array.filter(p.line.contacts, (c) => c.frame === frame)) {
        const contact = shifted(c, rate, p.base)
        yield* reported(contact.index, host.perform(contact))
        if (isHeld(c.fact)) held = Option.some(contact)
        if (isDropped(c.fact)) held = Option.none()
      }
    })

  /** Draws live frame `i`: the state out, the frame's input sent, each moment due out and the tells it lands done. */
  const draw = (i: number) =>
    Effect.gen(function*() {
      const frame = i - p.base
      const state = yield* p.line.at(frameMillis(rate, frame))
      // Told only when it changed: a hold draws one state frame after frame.
      if (!Equal.equals(SubscriptionRef.getUnsafe(current), state)) yield* SubscriptionRef.set(current, state)
      yield* PubSub.publish(frames, state)
      if (Option.isSome(input)) yield* send(input.value, frame)
      for (const [j, m] of p.line.moments.entries()) {
        if (m.frame !== frame) continue
        const moment = shifted(m, rate, p.base)
        yield* PubSub.publish(moments, moment)
        const told = p.plan.marks[j]?.own === undefined ? undefined : p.told[m.fact]
        if (told !== undefined) yield* Deferred.succeed(told.done, moment)
      }
      drawn = i
    }).pipe(Effect.uninterruptible)

  /** Draws each frame when it is due, what was told since the last planned first; at rest, waits to be told more. */
  const play = Effect.gen(function*() {
    for (;;) {
      if (drawn >= p.last) {
        yield* Queue.peek(news)
        const next = Math.max(drawn + 1, frameAtOrAfter(rate, yield* now))
        // What is told within a frame of it is planned with it.
        yield* Effect.sleep(Duration.millis(frameLength(rate)))
        yield* replan(Array.getSomes(yield* Queue.clear(news)), next)
        continue
      }
      const next = drawn + 1
      const wait = Math.round(frameMillis(rate, next)) - (yield* now)
      if (wait > 0) yield* Effect.sleep(Duration.millis(wait))
      const batch = yield* Queue.clear(news)
      if (batch.length > 0) yield* replan(Array.getSomes(batch), next)
      yield* draw(next)
    }
  })

  /** Tells the line a fact: done when its moment is drawn, taken back if interrupted before. */
  const tell = (fact: F, options?: TellOptions) =>
    Effect.gen(function*() {
      const within = options?.within === undefined ? undefined : Duration.fromInputUnsafe(options.within)
      const due = within === undefined ? undefined : (yield* now) + Duration.toMillis(within)
      const told: Told<F> = { fact, due, done: yield* Deferred.make<Moment, LiveError>() }
      if (closed !== undefined) return yield* new LiveError({ reason: closed })
      open.add(told)
      return yield* Queue.offer(news, Option.some(told)).pipe(
        Effect.andThen(Effect.onInterrupt(Deferred.await(told.done), () =>
          Effect.andThen(
            Deferred.fail(told.done, new LiveError({ reason: "the fact was taken back" })),
            Queue.offer(news, Option.some(told))
          ))),
        Effect.ensuring(Effect.sync(() => open.delete(told)))
      )
    }).pipe(Effect.trackDuration(tellTime))

  yield* Effect.addFinalizer(() => close("the line closed"))
  yield* play.pipe(
    Effect.tapCause((cause) =>
      close(Cause.hasInterruptsOnly(cause) ? "the line closed" : `the player failed: ${Cause.pretty(cause)}`)
    ),
    Effect.forkScoped
  )
  yield* page.changes.pipe(
    Stream.filter((snapshot) => !same(snapshot, p.plan.snapshot)),
    Stream.runForEach(() => Queue.offer(news, Option.none())),
    Effect.catch((e) => failAll(`the page failed: ${e.reason}`)),
    Effect.forkScoped
  )
  const made: Live<S, F> = {
    tell,
    frames: Stream.fromPubSub(frames),
    current,
    moments: Stream.fromPubSub(moments),
    problems: Stream.fromPubSub(problems)
  }
  return made
})
