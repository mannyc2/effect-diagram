/**
 * A player: a timeline playing live, in a scope (spec 03 §3.6). It plays on the `FrameClock` (60 frames a second on
 * the `Clock` unless a layer says otherwise, so a `TestClock` drives it in a test), keeps its state in a
 * `SubscriptionRef` (`idle`, `playing`, `paused`, `settled`; where it is, how long, how fast), sends every frame to every
 * reader of `frames` and what happens (a clip started, a label reached, an interrupt, the end) to every reader of
 * `events`. It can be played, paused, sought, sped up or slowed, grown (`append`) and cut into (`interrupt`): what
 * plays next starts from the scene on screen, each mark's velocity carried (position, opacity, rotation, scale and
 * colour), so nothing jumps or kinks. With `Preferences` asking for less motion, it draws the timeline's reduced form.
 * When its scope closes, its fiber stops and its streams end: nothing is left running.
 *
 * It reads the frame clock only while it plays: idle, paused or settled, it lets the clock go at its next tick and waits
 * for what plays it on, so it takes no ticks and sets no state. `state` is told only what changed.
 *
 * Where a sink in effect as it is made takes `INTERACTIVE`, each frame a tick draws while it plays is a `MotionFrame` of
 * `player` (its time since the last against the frame clock's frame, the frames dropped, the drift; timed by the `Clock`
 * as it is drawn, so a tick that wakes late shows, though the timeline plays to the tick's own time) and so is the frame
 * an interrupt draws (`interrupted`); where it takes `WIDE`, each play (till it settles, pauses or its scope closes) is
 * one `motion/player` wide event, with its frames, drops and interrupts.
 *
 * It replaces `Motion.live`: a live timeline's `append` and `interrupt`, with a scope instead of `close`.
 *
 * @since 1.0.0
 * @stability unstable
 */
import * as Observe from "@effect-diagram/doc/Observe"
import type * as Scene from "@effect-diagram/scene/Scene"
import type * as Viewport from "@effect-diagram/scene/Viewport"
import * as Array from "effect/Array"
import * as Clock from "effect/Clock"
import * as Deferred from "effect/Deferred"
import type * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import type * as Inspectable from "effect/Inspectable"
import * as Latch from "effect/Latch"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import type * as Pipeable from "effect/Pipeable"
import * as Predicate from "effect/Predicate"
import * as PubSub from "effect/PubSub"
import * as Record from "effect/Record"
import type * as Scope from "effect/Scope"
import * as Stream from "effect/Stream"
import * as SubscriptionRef from "effect/SubscriptionRef"
import * as SynchronizedRef from "effect/SynchronizedRef"
import { FrameClock, type FrameClockService } from "./FrameClock.ts"
import * as Carry from "./internal/motion/carry.ts"
import * as Clips from "./internal/motion/clip.ts"
import * as Meter from "./internal/motion/meter.ts"
import { Presets } from "./internal/motion/presets.ts"
import type * as Motion from "./internal/motion/step.ts"
import { type Clip, ms, protoOf } from "./internal/motion/step.ts"
import * as Timelines from "./internal/motion/timeline.ts"
import { Preferences } from "./Preferences.ts"

export const TypeId = "~effect-diagram/motion/Player" as const
export type TypeId = typeof TypeId

/** Where a player is: not started, playing, paused, or at its end; its time and length in ms, and its rate. */
export interface PlaybackState {
  readonly status: "idle" | "playing" | "paused" | "settled"
  readonly timeMs: number
  readonly durationMs: number
  readonly rate: number
}

/** What a player reports as it plays: a clip or a named group started, a label reached, an interrupt, the end. */
export type PlayerEvent =
  | { readonly _tag: "Started"; readonly clipId: string; readonly timeMs: number }
  | { readonly _tag: "LabelReached"; readonly label: string; readonly timeMs: number }
  | { readonly _tag: "Interrupted"; readonly timeMs: number }
  | { readonly _tag: "Settled"; readonly timeMs: number }

/** A timeline playing live, in a scope. */
export interface Player extends Pipeable.Pipeable, Inspectable.Inspectable {
  readonly [TypeId]: TypeId
  /** Where it is, told as it changes. It is there to be read: the player sets it from what it plays. */
  readonly state: SubscriptionRef.SubscriptionRef<PlaybackState>
  /**
   * Every frame drawn from when it is read (the last one first), to every reader; it ends with the scope. A reader that
   * falls 64 frames behind loses the oldest.
   */
  readonly frames: Stream.Stream<Scene.Scene>
  /**
   * What happens from when it is read, to every reader; it ends with the scope. A reader that falls 1024 events behind
   * loses the oldest.
   */
  readonly events: Stream.Stream<PlayerEvent>
  /** Plays on from where it stands; a settled player only once its rate is turned round. */
  readonly play: Effect.Effect<void>
  readonly pause: Effect.Effect<void>
  readonly seek: (time: Duration.Input) => Effect.Effect<void>
  /** Plays `rate` times as fast (negative plays backward); a rate that isn't a number is ignored. */
  readonly setRate: (rate: number) => Effect.Effect<void>
  /**
   * Adds a clip or a timeline after what is queued; a settled player plays on into it. A timeline plays by its own
   * narration and presets, here as in `interrupt`.
   */
  readonly append: (clip: Clip | Motion.Timeline) => Effect.Effect<void>
  /**
   * Cuts in: what plays next starts from the scene on screen, an animation from how the ones before have its target, each
   * mark's velocity carried. `initialVelocity`, by mark id, sets it instead, per second: `[x, y, opacity, rotation,
   * scale]`, then `[L, a, b]` of its fill.
   */
  readonly interrupt: (
    clip: Clip | Motion.Timeline,
    options?: { readonly initialVelocity?: ReadonlyMap<string, ReadonlyArray<number>> | undefined }
  ) => Effect.Effect<void>
  /** Completes once the player is at its end, or once its scope closes (it will never get there then). */
  readonly awaitSettled: Effect.Effect<void>
}

type Status = PlaybackState["status"]

/** How many frames a reader may fall behind by: about a second's. A reader that stalls holds no more scenes than that. */
const FRAMES = 64
/** How many events a reader may fall behind by. */
const EVENTS = 1024

interface Model {
  readonly timeline: Motion.Timeline
  readonly timeMs: number
  readonly rate: number
  readonly status: Status
  /** The frame time the last tick played to, while playing. */
  readonly last: number | undefined
  /** Clips started and labels reached, by id (`label:<name>` for a label). */
  readonly told: ReadonlySet<string>
  readonly carry: { readonly velocity: ReadonlyMap<string, Carry.Channels>; readonly settleMs: number } | undefined
}

const stateOf = (m: Model): PlaybackState => ({
  status: m.status,
  timeMs: m.timeMs,
  durationMs: m.timeline.durationMs,
  rate: m.rate
})

/** Whether two playback states say the same. */
const sameState = (a: PlaybackState, b: PlaybackState): boolean =>
  a.status === b.status && a.timeMs === b.timeMs && a.durationMs === b.durationMs && a.rate === b.rate

/** Every clip and label at or before `t` (strictly before, for a seek) not yet told, told, as events. */
const reached = (m: Model, t: number, strict: boolean): readonly [ReadonlySet<string>, ReadonlyArray<PlayerEvent>] => {
  const told = new Set(m.told)
  const out: Array<PlayerEvent> = []
  const due = (at: number) => (strict ? at < t : at <= t)
  for (const c of Timelines.insideOf(m.timeline).spots) {
    if (told.has(c.id) || !due(c.start)) continue
    told.add(c.id)
    if (!strict) out.push({ _tag: "Started", clipId: c.id, timeMs: c.start })
  }
  for (const [label, at] of m.timeline.labels) {
    if (told.has(`label:${label}`) || !due(at)) continue
    told.add(`label:${label}`)
    if (!strict) out.push({ _tag: "LabelReached", label, timeMs: at })
  }
  return [told, out.sort((a, b) => a.timeMs - b.timeMs)]
}

const atEnd = (m: Model, t: number): boolean => (m.rate >= 0 ? t >= m.timeline.durationMs : t <= 0)

/** What a tick or a command makes of the model, what that tells, and whether it draws a frame. */
type Change = readonly [Model, ReadonlyArray<PlayerEvent>, boolean]

/** One frame's worth of play to clock time `now`. */
const advance = (m: Model, now: number): Change => {
  if (m.status !== "playing") return [m, [], false]
  const dt = m.last === undefined ? 0 : Math.max(0, now - m.last)
  const t = Number.clamp(m.timeMs + dt * m.rate, { minimum: 0, maximum: m.timeline.durationMs })
  const [told, events] = reached(m, t, false)
  const done = atEnd(m, t)
  const next: Model = { ...m, timeMs: t, last: now, told, status: done ? "settled" : "playing" }
  return [next, done ? [...events, { _tag: "Settled", timeMs: t }] : events, true]
}

/** Plays on from clock time `now`. */
const played = (m: Model, now: number): Change => {
  const ended = atEnd(m, m.timeMs)
  if (m.status === "playing" || (m.status === "settled" && ended)) return [m, [], false]
  if (!ended) return [{ ...m, status: "playing", last: now }, [], false]
  // Nothing left to play: what starts here is told, then that it settled.
  const [told, out] = reached(m, m.timeMs, false)
  return [{ ...m, told, status: "settled" }, [...out, { _tag: "Settled", timeMs: m.timeMs }], false]
}

const paused = (m: Model): Change => [
  m.status === "playing" ? { ...m, status: "paused", last: undefined } : m,
  [],
  false
]

/** Stands at `to` ms, all that starts before it taken as told. */
const sought = (m: Model, now: number, to: number): Change => {
  const t = Number.clamp(to, { minimum: 0, maximum: m.timeline.durationMs })
  const [told] = reached({ ...m, told: new Set() }, t, true)
  const status: Status = m.status === "settled" && !atEnd(m, t) ? "paused" : m.status
  return [{ ...m, timeMs: t, told, status, last: now }, [], true]
}

const rated = (m: Model, rate: number): Change => [globalThis.Number.isFinite(rate) ? { ...m, rate } : m, [], false]

const added = (m: Model, now: number, more: Clip | Motion.Timeline): Change => {
  // Once settled, what follows starts where the player stands, not back at the last group's tail.
  const { step } = Clips.clipOf(more)
  const start = step.start ?? (m.status === "settled" ? { _tag: "At" as const, time: m.timeMs } : undefined)
  const next: Model = { ...m, timeline: Timelines.extended(m.timeline, [{ ...step, start }]) }
  const status: Status = m.status === "settled" ? (atEnd(next, m.timeMs) ? "settled" : "playing") : m.status
  return [{ ...next, status, last: status === "playing" && m.status !== "playing" ? now : m.last }, [], false]
}

/** The timeline a model is drawn from, whole or in its form with less motion. */
interface Shown {
  readonly timeline: Motion.Timeline
  readonly reduced: boolean
}
const reducedOf = /*#__PURE__*/ new WeakMap<Motion.Timeline, Motion.Timeline>()
const shownOf = ({ timeline }: Model, reduced: boolean): Shown => {
  if (!reduced) return { timeline, reduced }
  const known = reducedOf.get(timeline)
  const less = known ?? Timelines.reduced(timeline)
  if (known === undefined) reducedOf.set(timeline, less)
  return { timeline: less, reduced }
}

/** A scene of the model's with the velocity its marks carry, which less motion leaves out. */
const carriedIn = (m: Model, scene: Scene.Scene, { reduced }: Shown): Scene.Scene =>
  m.carry === undefined || reduced ? scene : Carry.carried(scene, m.carry.velocity, m.timeMs, m.carry.settleMs)
const draw = (m: Model, shown: Shown): Scene.Scene => carriedIn(m, shown.timeline.sample(m.timeMs), shown)

type Velocity = ReadonlyMap<string, Carry.Channels>

/**
 * How fast each mark of `now`, the scene on screen, moves as it is drawn. What plays next runs at `rate` and is carried
 * over its own time: a velocity per second of the timeline that played at `m.rate` is taken per second of the next one,
 * so the screen sees it go on as fast. It is read over the `h` ms before, or the `h` ms ahead when a step of no length
 * lies in those: a scene shown at once moves its marks at no speed.
 */
const velocityOf = (m: Model, shown: Shown, now: Scene.Scene, rate: number): Velocity => {
  const h = 4
  if (m.status !== "playing" || m.timeMs < h || shown.reduced) return new Map()
  const per = Option.getOrElse(Number.divide(m.rate, rate), () => 0)
  const from = m.timeMs - h
  const { spots } = Timelines.insideOf(shown.timeline)
  const jumped = Array.some(spots, (s) => s.end === s.start && s.start > from && s.start <= m.timeMs)
  const measured = jumped
    ? Carry.velocities(now, draw({ ...m, timeMs: m.timeMs + h }, shown), h)
    : Carry.velocities(draw({ ...m, timeMs: from }, shown), now, h)
  return new Map(Array.map([...measured], ([id, v]) => [id, Array.map(v, (x) => x * per)] as const))
}

/** Plays `more` from the scene on screen, each mark carried on at its velocity, or at the one `given`. */
const cut = (m: Model, at: number, more: Clip | Motion.Timeline, shown: Shown, given: Velocity | undefined): Change => {
  const now = draw(m, shown)
  const rate = m.rate < 0 ? 1 : m.rate
  // Measured as drawn (through the groups a step made), laid back on each mark in its own space.
  const velocity = Carry.ownVelocities(now, given ?? velocityOf(m, shown, now, rate))
  const { cutAt, options } = Timelines.insideOf(shown.timeline)
  const held = cutAt(m.timeMs)
  const next: Model = {
    timeline: Timelines.extended(Timelines.empty, [Clips.show(now).step, Clips.clipOf(more).step], {
      ...options,
      cut: { ...held, scene: carriedIn(m, held.scene, shown) }
    }),
    timeMs: 0,
    rate,
    status: "playing",
    last: at,
    told: new Set(),
    carry: velocity.size === 0
      ? undefined
      : { velocity, settleMs: Number.clamp(more.durationMs, { minimum: 150, maximum: 400 }) }
  }
  return [next, [{ _tag: "Interrupted", timeMs: m.timeMs }], true]
}

/**
 * Takes a clock's ticks while `playing` is open, and lets the clock go at the first that finds it closed. Opened again,
 * the clock is read afresh, from the first tick past the time play went on from (a paced clock's first is that time
 * itself: nothing has moved by then).
 */
const ticking = /*#__PURE__*/ Effect.fnUntraced(function*(
  { ticks }: FrameClockService,
  playing: Latch.Latch,
  tick: (now: number) => Effect.Effect<void>,
  playedFrom: Effect.Effect<number>
) {
  for (let from = -Infinity;;) {
    let stopped = false
    yield* ticks.pipe(
      Stream.dropWhile((now) => now <= from),
      Stream.runForEachWhile((now) =>
        Effect.map(tick(now), () => {
          stopped = !Latch.isOpen(playing)
          return !stopped
        })
      )
    )
    // A clock whose ticks end of themselves has no more to give.
    if (!stopped) return
    yield* Latch.await(playing)
    from = yield* playedFrom
  }
})

const json = (p: { readonly state: SubscriptionRef.SubscriptionRef<PlaybackState> }) => ({
  _id: "Player",
  state: p.state.value
})

const PlayerProto = /*#__PURE__*/ protoOf(json, { [TypeId]: TypeId })

/** Whether a value is a player. */
export const isPlayer = (u: unknown): u is Player => Predicate.hasProperty(u, TypeId) && u[TypeId] === TypeId

const timelineFor = (u: Clip | Motion.Timeline | undefined, options: Motion.TimelineOptions): Motion.Timeline =>
  Timelines.isTimeline(u)
    ? Timelines.extended(u, [], options)
    : Timelines.extended(Timelines.empty, u === undefined ? [] : [u.step], options)

/** Where a player tells what happens, and the latch its ticks wait on, open while it plays. */
interface Outlets {
  readonly state: SubscriptionRef.SubscriptionRef<PlaybackState>
  readonly frames: PubSub.PubSub<Scene.Scene>
  readonly events: PubSub.PubSub<PlayerEvent>
  readonly playing: Latch.Latch
  /** Whether less motion is asked for now. */
  readonly reduced: Effect.Effect<boolean>
}

/** Tells a change, and gives the model it makes. */
const tell = /*#__PURE__*/ Effect.fnUntraced(function*(to: Outlets, [next, out, drawn]: Change) {
  const said = stateOf(next)
  if (!sameState(SubscriptionRef.getUnsafe(to.state), said)) yield* SubscriptionRef.set(to.state, said)
  if (drawn) yield* PubSub.publish(to.frames, draw(next, shownOf(next, yield* to.reduced)))
  if (out.length > 0) yield* PubSub.publishAll(to.events, out)
  yield* next.status === "playing" ? Latch.open(to.playing) : Latch.close(to.playing)
  return next
})

/** The model a player starts with, before its first tick. */
const firstOf = (
  initial: Clip | Motion.Timeline | undefined,
  { autoplay = true, viewport }: NonNullable<Parameters<typeof make>[1]>,
  presets: NonNullable<Motion.TimelineOptions["presets"]>
): Model => ({
  timeline: timelineFor(initial, {
    ...(Record.isEmptyRecord(presets) ? {} : { presets }),
    ...(viewport === undefined ? {} : { viewport })
  }),
  timeMs: 0,
  rate: 1,
  status: autoplay ? "playing" : "idle",
  last: undefined,
  told: new Set(),
  carry: undefined
})

/**
 * A player for `initial` (nothing unless given), in the scope: playing from its start unless `autoplay` is false,
 * every scene in `viewport` when given, with the presets `Motion.register` offers.
 */
export const make: (
  initial?: Clip | Motion.Timeline,
  options?: { readonly viewport?: Viewport.Viewport | undefined; readonly autoplay?: boolean | undefined }
) => Effect.Effect<Player, never, Scope.Scope> = /*#__PURE__*/ Effect.fn("effect-diagram/Player/make")(
  function*(initial, options) {
    const clock = yield* FrameClock
    const sink = yield* Observe.bound(Observe.INTERACTIVE | Observe.WIDE)
    const meter = sink === undefined ? undefined : Meter.playMeter(sink, Observe.nowOf(yield* Clock.Clock), clock.fps)
    const preferences = yield* Effect.serviceOption(Preferences)
    const { presets } = yield* Presets
    const first = firstOf(initial, options ?? {}, presets)
    const frames = yield* PubSub.sliding<Scene.Scene>({ capacity: FRAMES, replay: 1 })
    const events = yield* PubSub.sliding<PlayerEvent>(EVENTS)
    const state = yield* SubscriptionRef.make(stateOf(first))
    const model = yield* SynchronizedRef.make(first)
    const closed = yield* Deferred.make<void>()
    const playing = yield* Latch.make(first.status === "playing")
    yield* Effect.addFinalizer(() =>
      Effect.andThen(
        Deferred.succeed(closed, undefined),
        Effect.andThen(PubSub.shutdown(frames), PubSub.shutdown(events))
      )
    )
    // Run after the ticks' fiber stops (finalizers run last first): a play under way ends as the scope closes.
    if (meter !== undefined) {
      yield* Effect.addFinalizer(() => Effect.sync(() => Meter.end(meter, meter.now(), "closed")))
    }
    const reduced = Option.match(preferences, {
      onNone: () => Effect.succeed(false),
      onSome: (p) => SubscriptionRef.get(p.reducedMotion)
    })
    const outlets = { state, frames, events, playing, reduced }
    /** Applies `f` to the model, `kind` what drew a frame. */
    const update = (f: (m: Model) => Change, kind?: Meter.Kind) =>
      SynchronizedRef.updateEffect(model, (m) => {
        const change = f(m)
        if (meter !== undefined) Meter.saw(meter, m.status, change[0], change[2], kind)
        return tell(outlets, change)
      })
    /** As `update`, told the clock's time: a command that starts play counts from now, not from the next tick. */
    const updateNow = (f: (m: Model, now: number) => Change, kind?: Meter.Kind) =>
      Effect.flatMap(Clock.currentTimeMillis, (now) => update((m) => f(m, now), kind))
    const started = yield* Clock.currentTimeMillis
    if (first.status === "playing") {
      yield* SynchronizedRef.set(model, { ...first, last: started })
      if (meter !== undefined) Meter.begin(meter, meter.now())
    }
    yield* PubSub.publish(frames, draw(first, shownOf(first, yield* reduced)))
    // The timeline plays to each tick's own time (when it was due); the meter times the frame as it is drawn.
    yield* ticking(
      clock,
      playing,
      (now) => update((m) => advance(m, now), "tick"),
      // Asked by way of the model's lock, so once the command that opened the latch is done.
      SynchronizedRef.modify(model, (m) => [m.last ?? -Infinity, m])
    ).pipe(Effect.forkScoped)
    const fields = {
      state,
      frames: Stream.fromPubSub(frames),
      events: Stream.fromPubSub(events),
      play: updateNow(played),
      pause: update(paused),
      seek: (time: Duration.Input) => updateNow((m, now) => sought(m, now, ms(time, "offset"))),
      setRate: (rate: number) => update((m) => rated(m, rate)),
      append: (more: Clip | Motion.Timeline) => updateNow((m, now) => added(m, now, more)),
      interrupt: (more: Clip | Motion.Timeline, o?: { readonly initialVelocity?: Velocity | undefined }) =>
        Effect.flatMap(
          reduced,
          (less) => updateNow((m, now) => cut(m, now, more, shownOf(m, less), o?.initialVelocity), "cut")
        ),
      awaitSettled: Effect.raceFirst(
        Effect.asVoid(Stream.runHead(Stream.filter(SubscriptionRef.changes(state), (s) => s.status === "settled"))),
        Deferred.await(closed)
      )
    }
    const player: Player = Object.assign(Object.create(PlayerProto), fields)
    return player
  }
)
