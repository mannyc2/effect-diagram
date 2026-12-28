/**
 * A live line: a line that grows while it plays, for facts learned as they come (an agent's actions, a docs tour, a
 * reader). One fiber plans it and draws it: before each frame it takes what was told since the last. A fact told before
 * the frame its move leaves on is planned as a film plans it, so a live line told a script's facts in time draws the
 * film's frames. Told later, taken back (its `tell` interrupted before its moment is drawn), or met by a new reading of
 * the page, what is still to come is planned again from the state on the next frame, its velocity kept. A `tell`
 * completes when its fact's own moment is drawn. Frames are paced on the `Clock` on one grid from the start, at the
 * film's `FrameRate`; the contacts due on a frame go to `Host.Input` after it, when the host takes input. Where a sink
 * in effect as the line is made takes `WIDE`, each plan is one `motion/replan` wide event: appended or planned again,
 * why, and how many moves it planned; one that fails, dies (an actor's defect) or is interrupted is not ok.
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
import { carriedTo, type HostError, Input } from "./hostTypes.ts"
import * as Lines from "./line.ts"
import * as Meter from "./meter.ts"
import * as Mixes from "./mix.ts"
import { Page, Snapshot } from "./pageTypes.ts"
import { begin, nextAt, onto } from "./plan.ts"
import { type Actor, type Contact, isFact, type Line, type Moment } from "./scriptTypes.ts"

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

/** What a live line hears: a fact told, or taken back (told again, once done with), or that the page may have changed. */
type News<F> = Told<F> | "page"

/** What plays: a plan of the facts told from `first`, and its line, live frame `base` (its time 0) to `last`. */
interface Playing<S, F, R> {
  readonly plan: Lines.Plan<S, F, R>
  readonly line: Line<S, R>
  readonly first: S
  readonly told: ReadonlyArray<Told<F>>
  readonly base: number
  readonly last: number
}

/** A live line as it runs: where it has come to, what it hears, and what it says. */
interface Running<S, F, R> {
  playing: Playing<S, F, R>
  /** The last live frame drawn. */
  drawn: number
  /** The contact holding a part, between its `Held` and its `Dropped`. */
  held: Contact | undefined
  /** Why the line takes no more facts, once it doesn't. */
  closed: string | undefined
  /** Each tell not answered yet, wherever its fact is: waiting for room, to be planned, or to be drawn. */
  readonly open: Set<Told<F>>
  /** The time since it began, in ms. */
  readonly now: Effect.Effect<number>
  readonly page: Page["Service"]
  readonly host: Input["Service"] | undefined
  readonly sink: Observe.Sink | undefined
  readonly news: Queue.Queue<News<F>>
  readonly current: SubscriptionRef.SubscriptionRef<S>
  readonly frames: PubSub.PubSub<S>
  readonly moments: PubSub.PubSub<Moment>
  readonly problems: PubSub.PubSub<Problem.Problem>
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

/** Fails every fact not drawn yet. */
const failAll = <F>(open: ReadonlySet<Told<F>>, reason: string) =>
  Effect.forEach(open, ({ done }) => Deferred.fail(done, new LiveError({ reason })), { concurrency: 1, discard: true })

/** Closes the line to facts: those not drawn yet fail, and so does any told later, for the first reason given. */
const close = <S, F, R>(self: Running<S, F, R>, reason: string) =>
  Effect.suspend(() => {
    self.closed ??= reason
    return Effect.andThen(failAll(self.open, self.closed), Queue.shutdown(self.news))
  })

/** The facts of a batch of news: of those told before, the ones whose moment is still to come and the ones taken back. */
interface Heard<F> {
  readonly coming: ReadonlyArray<Told<F>>
  readonly back: ReadonlyArray<Told<F>>
  readonly tells: ReadonlyArray<Told<F>>
}
const heardBy = <S, F, R>({ base, plan, told }: Playing<S, F, R>, batch: ReadonlyArray<Told<F>>, drawn: number) => {
  const comes = (k: number) => Option.exists(ownOf(plan, k), (m) => base + frameAtOrAfter(plan.rate, m.time) > drawn)
  const coming = Array.filter(told, (_, k) => comes(k))
  const heard: Heard<F> = {
    coming,
    back: Array.filter(coming, (k) => batch.includes(k)),
    tells: Array.filter(batch, (k) => !told.includes(k) && !Deferred.isDoneUnsafe(k.done))
  }
  return heard
}

/**
 * Why news asks for a plan to show from frame `next`, when it does: facts told in time (`told`) go onto the plan that
 * plays; for any other reason, what is still to come is planned again from there.
 */
const reasonOf = <S, F, R>({ base, plan }: Playing<S, F, R>, heard: Heard<F>, reread: boolean, next: number) => {
  if (reread) return "reread"
  if (heard.back.length > 0) return "withdrawn"
  if (heard.tells.length === 0) return undefined
  return nextAt(plan) >= frameMillis(plan.rate, next - base) ? "told" : "late"
}

/** What is still to come planned again from frame `next`, no fact on it yet: the state there its start, its velocity kept. */
const again = <S, F, R>(p: Playing<S, F, R>, { back, coming, tells }: Heard<F>, next: number) => {
  const { base, first, line, plan, told } = p
  const { actor, mixer, rate, seed, states } = plan
  // The state before the first fact still to come: after every fact, for none.
  const from = [first, ...states][coming[0] === undefined ? told.length : told.indexOf(coming[0])] ?? first
  const entries = [...Array.filter(coming, (k) => !back.includes(k)), ...tells]
  const t = frameMillis(rate, next - base)
  const dt = Math.min(4, frameLength(rate) / 4)
  return Effect.zip(line.at(t - dt), line.at(t)).pipe(
    Effect.flatMap(([a, at]) => begin(actor, from, seed, { at, velocity: Mixes.velocity(mixer, a, at, dt) })),
    Effect.map((plan) => ({ plan, first: from, told: entries, base: next, entries }))
  )
}

/** Fails each fact told to a plan that can't happen, for the last of the Problems the plan `found` at it. */
const failLost = <S, F, R>({ plan, told }: Playing<S, F, R>, found: ReadonlyArray<Problem.Problem>) =>
  Effect.forEach(told, ({ done }, k) => {
    if (Option.isSome(ownOf(plan, k))) return Effect.void
    const why = Array.findLast(found, ({ at }) => at === `/${k}`)
    const reason = Option.match(why, { onNone: () => "the fact can't happen", onSome: ({ message }) => message })
    return Deferred.fail(done, new LiveError({ reason }))
  }, { concurrency: 1, discard: true })

/**
 * Plans a batch, to show from frame `next`: onto the plan that plays while there is time, else again from there. Says
 * what it did, or nothing when the batch changes nothing.
 */
const planned = <S, F, R>(self: Running<S, F, R>, batch: ReadonlyArray<Told<F>>, next: number) =>
  Effect.gen(function*() {
    const p = self.playing
    const heard = heardBy(p, batch, self.drawn)
    // What the page reads now, though the reading's change may come later.
    const reason = reasonOf(p, heard, !same(yield* self.page.now, p.plan.snapshot), next)
    if (reason === undefined) return undefined
    const onward = reason === "told"
    const { base, entries, first, plan, told } = onward
      ? { ...p, told: [...p.told, ...heard.tells], entries: heard.tells }
      : yield* again(p, heard, next)
    const { rate } = plan
    const due = (ms: number | undefined) => ms === undefined ? undefined : ms - frameMillis(rate, base)
    yield* onto(plan, Array.map(entries, (k) => ({ fact: k.fact, deadline: due(k.due) })))
    const line = yield* Lines.make(plan)
    const last = base + frameAtOrAfter(rate, Duration.toMillis(line.duration))
    self.playing = { plan, line, first, told, base, last }
    if (!onward) self.drawn = next - 1
    const found = plan.problems.splice(0)
    yield* PubSub.publishAll(self.problems, found)
    yield* failLost(self.playing, found)
    const did: Meter.Replan = {
      mode: onward ? "append" : "again",
      reason,
      told: heard.tells.length,
      withdrawn: heard.back.length,
      moves: entries.length,
      frame: next,
      problems: found.length
    }
    return did
  })

/** How a plan that did not finish ended. */
const outcomeOf = <E>(cause: Cause.Cause<E>): Meter.Unplanned["outcome"] =>
  Cause.hasInterruptsOnly(cause) ? "interrupted" : Cause.hasDies(cause) ? "died" : "failed"

/** `planned`, told to a sink that takes it: what it did, or how it ended without. */
const replan = <S, F, R>(self: Running<S, F, R>, news: ReadonlyArray<News<F>>, next: number) =>
  Effect.suspend(() => {
    const batch = Array.filter(news, (n) => n !== "page")
    if (self.sink === undefined) return planned(self, batch, next)
    const withdrawn = Array.filter(batch, (k) => self.playing.told.includes(k)).length
    return Observe.told(planned(self, batch, next), self.sink, (exit, ms) => {
      if (Exit.isSuccess(exit)) return exit.value === undefined ? [] : Meter.replanned(ms, true, exit.value)
      return Meter.replanned(ms, false, { told: batch.length - withdrawn, withdrawn, outcome: outcomeOf(exit.cause) })
    })
  })

/** The input of a frame: the held part carried to the holder's point first (a drag's move), then each contact due. */
const send = <S, F, R>(self: Running<S, F, R>, host: Input["Service"], frame: number) => {
  /** A host's input that failed, as a Problem at the fact it was for (by its place in the plan): the line plays on. */
  const reported = (fact: number, effect: Effect.Effect<void, HostError>) =>
    Effect.catch(
      effect,
      ({ reason }) =>
        PubSub.publish(self.problems, Problem.make("script/input", `/${fact}`, `The host's input failed: ${reason}.`))
    )
  return Effect.gen(function*() {
    const { base, line, plan: { rate } } = self.playing
    if (self.held !== undefined) {
      const { index } = self.held
      const point = yield* carriedTo(line, self.held, frameMillis(rate, frame))
      if (Option.isSome(point)) yield* reported(index, host.move(point.value))
    }
    for (const c of Array.filter(line.contacts, (c) => c.frame === frame)) {
      const contact = shifted(c, rate, base)
      yield* reported(contact.index, host.perform(contact))
      if (isHeld(c.fact)) self.held = contact
      if (isDropped(c.fact)) self.held = undefined
    }
  })
}

/** Draws live frame `i`: the state out, the frame's input sent, each moment due out and the tells it lands done. */
const draw = <S, F, R>(self: Running<S, F, R>, i: number) =>
  Effect.gen(function*() {
    const { base, line, plan: { marks, rate }, told } = self.playing
    const frame = i - base
    const state = yield* line.at(frameMillis(rate, frame))
    // Told only when it changed: a hold draws one state frame after frame.
    if (!Equal.equals(SubscriptionRef.getUnsafe(self.current), state)) yield* SubscriptionRef.set(self.current, state)
    yield* PubSub.publish(self.frames, state)
    if (self.host !== undefined) yield* send(self, self.host, frame)
    for (const [j, m] of line.moments.entries()) {
      if (m.frame !== frame) continue
      const moment = shifted(m, rate, base)
      yield* PubSub.publish(self.moments, moment)
      const by = marks[j]?.own === undefined ? undefined : told[m.fact]
      if (by !== undefined) yield* Deferred.succeed(by.done, moment)
    }
    self.drawn = i
  }).pipe(Effect.uninterruptible)

/** Draws each frame when it is due, what was told since the last planned first; at rest, waits to be told more. */
const play = <S, F, R>(self: Running<S, F, R>) =>
  Effect.gen(function*() {
    const { news, now, playing: { plan: { rate } } } = self
    for (;;) {
      if (self.drawn >= self.playing.last) {
        yield* Queue.peek(news)
        const next = Math.max(self.drawn + 1, frameAtOrAfter(rate, yield* now))
        // What is told within a frame of it is planned with it.
        yield* Effect.sleep(Duration.millis(frameLength(rate)))
        yield* replan(self, yield* Queue.clear(news), next)
        continue
      }
      const next = self.drawn + 1
      const wait = Math.round(frameMillis(rate, next)) - (yield* now)
      if (wait > 0) yield* Effect.sleep(Duration.millis(wait))
      const batch = yield* Queue.clear(news)
      if (batch.length > 0) yield* replan(self, batch, next)
      yield* draw(self, next)
    }
  })

/** Tells the line a fact: done when its moment is drawn, taken back if interrupted before. */
const tell = <S, F, R>(self: Running<S, F, R>) => (fact: F, options?: TellOptions) =>
  Effect.gen(function*() {
    const within = options?.within === undefined ? undefined : Duration.fromInputUnsafe(options.within)
    const due = within === undefined ? undefined : (yield* self.now) + Duration.toMillis(within)
    const told: Told<F> = { fact, due, done: yield* Deferred.make<Moment, LiveError>() }
    if (self.closed !== undefined) return yield* new LiveError({ reason: self.closed })
    self.open.add(told)
    return yield* Queue.offer(self.news, told).pipe(
      Effect.andThen(Effect.onInterrupt(Deferred.await(told.done), () =>
        Effect.andThen(
          Deferred.fail(told.done, new LiveError({ reason: "the fact was taken back" })),
          Queue.offer(self.news, told)
        ))),
      Effect.ensuring(Effect.sync(() => self.open.delete(told)))
    )
  }).pipe(Effect.trackDuration(tellTime))

/**
 * A live line for an actor from its first state: facts told to it are planned as they come and drawn on the `Clock`.
 * Its fiber runs in the scope; closing it fails every fact not yet drawn with a `LiveError`.
 * @stability unstable
 */
export const live = /*#__PURE__*/ Effect.fn("effect-diagram/Script/live")(function*<S, F, R>(
  actor: Actor<S, F, R>,
  first: S
) {
  const start = yield* Clock.currentTimeMillis
  const plan = yield* begin(actor, first, Hash.string(`${actor.name}\u0000`))
  const self: Running<S, F, R> = {
    playing: { plan, line: yield* Lines.make(plan), first, told: [], base: 0, last: -1 },
    drawn: -1,
    held: undefined,
    closed: undefined,
    open: new Set(),
    now: Effect.map(Clock.currentTimeMillis, (ms) => ms - start),
    page: yield* Page,
    host: Option.getOrUndefined(yield* Effect.serviceOption(Input)),
    sink: yield* Observe.bound(Observe.WIDE),
    news: yield* Queue.bounded<News<F>>(WAITING),
    current: yield* SubscriptionRef.make(first),
    frames: yield* PubSub.sliding<S>(FRAMES),
    moments: yield* PubSub.sliding<Moment>(NEWS),
    problems: yield* PubSub.sliding<Problem.Problem>(NEWS)
  }
  yield* Effect.addFinalizer(() => close(self, "the line closed"))
  yield* play(self).pipe(
    Effect.tapCause((cause) =>
      close(self, Cause.hasInterruptsOnly(cause) ? "the line closed" : `the player failed: ${Cause.pretty(cause)}`)
    ),
    Effect.forkScoped
  )
  yield* self.page.changes.pipe(
    Stream.filter((snapshot) => !same(snapshot, self.playing.plan.snapshot)),
    Stream.runForEach(() => Queue.offer(self.news, "page")),
    Effect.catch((e) => failAll(self.open, `the page failed: ${e.reason}`)),
    Effect.forkScoped
  )
  const made: Live<S, F> = {
    tell: tell(self),
    frames: Stream.fromPubSub(self.frames),
    current: self.current,
    moments: Stream.fromPubSub(self.moments),
    problems: Stream.fromPubSub(self.problems)
  }
  return made
})
