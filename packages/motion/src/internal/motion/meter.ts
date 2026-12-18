/**
 * What motion says of its frames when a sink asks (`Observe`): each tick of the frame clock and each frame a player
 * draws, by the fiber's `Clock`, against the frame's budget, with the frames dropped and how far the frames drifted from
 * an ideal schedule; one wide event a play (`motion/player`) and one a live line's replan (`motion/replan`). A clock or
 * a player reads the sink once where it starts; these are called only behind a check of it, so with no sink a frame
 * pays one comparison and makes nothing. Plain.
 */
import * as Observe from "@effect-diagram/doc/Observe"
import * as Units from "@effect-diagram/scene/Units"
import type * as Clock from "effect/Clock"
import * as Option from "effect/Option"

/** A frame's length at 60 frames a second, ms: the budget of a frame clock that keeps no rate (a display's frames). */
const DEFAULT_BUDGET_MS = 1000 / 60

/** A frame's length at `fps`, ms; a 60th of a second where there is no rate, or one that is not a rate. */
export const budgetOf = (fps: Units.Fps | undefined): number =>
  fps === undefined
    ? DEFAULT_BUDGET_MS
    : Option.match(Units.fpsRatio(fps), { onNone: () => DEFAULT_BUDGET_MS, onSome: ([num, den]) => (1000 * den) / num })

/** The `Clock`'s time in ms, finer than a millisecond where the clock keeps nanoseconds. */
export const millisOf = (clock: Clock.Clock): number => Number(clock.currentTimeNanosUnsafe()) / 1_000_000

/**
 * A tick of a paced frame clock, told: frame `frame` of the clock's own schedule, `skipped` frames past since the tick
 * before (each due while the stream was not read), now by `clock`, `last` the tick before's time (the start's, for the
 * first), `ideal` frame `frame`'s time on the schedule unrounded, both read by `millisOf(clock)` as the tick is (a start
 * by the whole ms would put its fraction of a ms in every drift). Its drift is how far the tick is from `ideal`, which
 * a clock that works each frame's time out from the start does not let add up: rounding to the clock's grain, a
 * sleep that wakes late. Returns the tick's time, the next tick's `last`.
 */
export const ticked = (
  sink: Observe.Sink,
  clock: Clock.Clock,
  budgetMs: number,
  frame: number,
  skipped: number,
  last: number,
  ideal: number
): number => {
  const at = millisOf(clock)
  sink.emit({
    _tag: "MotionFrame",
    source: "frameclock",
    frame,
    dtMs: at - last,
    budgetMs,
    dropped: skipped,
    driftMs: at - ideal
  })
  return at
}

/** What a meter reads of a player as an update leaves it: its status, where it is, how fast, whether it carries. */
export interface Played {
  readonly status: "idle" | "playing" | "paused" | "settled"
  readonly timeMs: number
  readonly rate: number
  readonly timeline: { readonly durationMs: number }
  readonly carry: unknown
}

/** What an update of a player was, for its meter: a tick of its frame clock, an interrupt, or a command. */
export type Kind = "tick" | "cut" | undefined

/**
 * A player's meter: made where a sink takes `INTERACTIVE` or `WIDE`, it counts the play under way (from when the
 * player goes to `playing` till it settles, pauses or its scope closes) and tells each frame and each play's end.
 */
export interface PlayMeter {
  readonly sink: Observe.Sink
  readonly clock: Clock.Clock
  readonly budgetMs: number
  playing: boolean
  /** When the play began, ms on the `Clock`. */
  startedAt: number
  /** The last tick drawn in the play (or its start, before one): what a tick's time is counted from. */
  last: number
  /** Whether a tick has been drawn in the play: the first sets where its schedule starts. */
  anchored: boolean
  frames: number
  dropped: number
  interrupts: number
  /** Interrupts that carried a velocity into what plays next. */
  carried: number
  /** The ticks' time less the frames' they took on a schedule of whole frames from the play's first tick, ms. */
  driftMs: number
  timeMs: number
  durationMs: number
  rate: number
}

/** A meter for a player under `sink`, on `clock`, at the frame clock's rate (`FrameClockService.fps`). */
export const playMeter = (sink: Observe.Sink, clock: Clock.Clock, fps: Units.Fps | undefined): PlayMeter => ({
  sink,
  clock,
  budgetMs: budgetOf(fps),
  playing: false,
  startedAt: 0,
  last: 0,
  anchored: false,
  frames: 0,
  dropped: 0,
  interrupts: 0,
  carried: 0,
  driftMs: 0,
  timeMs: 0,
  durationMs: 0,
  rate: 1
})

/** A play begins at `now`: every count from nought. */
export const begin = (meter: PlayMeter, now: number): void => {
  meter.playing = true
  meter.startedAt = now
  meter.last = now
  meter.anchored = false
  meter.frames = 0
  meter.dropped = 0
  meter.interrupts = 0
  meter.carried = 0
  meter.driftMs = 0
}

/**
 * A tick drawn at `now`: its time since the last (`dtMs`), the whole frames that is (a frame late is one dropped), and
 * what is left over added to the drift. The play's first tick sets where its schedule starts, its drift nought.
 */
const tick = (meter: PlayMeter, now: number): void => {
  const b = meter.budgetMs
  const dt = now - meter.last
  const slots = meter.anchored ? Math.max(1, Math.round(dt / b)) : Math.round(dt / b)
  const dropped = Math.max(0, slots - 1)
  if (meter.anchored) meter.driftMs += dt - slots * b
  meter.anchored = true
  meter.last = now
  meter.dropped += dropped
  meter.frames++
  if ((meter.sink.mask & Observe.INTERACTIVE) !== 0) {
    meter.sink.emit({
      _tag: "MotionFrame",
      source: "player",
      frame: meter.frames - 1,
      dtMs: dt,
      budgetMs: b,
      dropped,
      driftMs: meter.driftMs
    })
  }
}

/**
 * An interrupt at `now`: the frame it draws (the scene on screen, what plays next starting from it) told as
 * `interrupted`, off the frame clock's schedule, so it moves neither the ticks' time nor their drift.
 */
const cut = (meter: PlayMeter, now: number, carried: boolean): void => {
  meter.interrupts++
  if (carried) meter.carried++
  meter.frames++
  if ((meter.sink.mask & Observe.INTERACTIVE) !== 0) {
    meter.sink.emit({
      _tag: "MotionFrame",
      source: "player",
      frame: meter.frames - 1,
      dtMs: now - meter.last,
      budgetMs: meter.budgetMs,
      dropped: 0,
      driftMs: meter.driftMs,
      interrupted: true
    })
  }
}

/** The play under way ends at `now`, settled, paused or closed: its wide event, with all it counted. */
export const end = (meter: PlayMeter, now: number, outcome: string): void => {
  if (!meter.playing) return
  meter.playing = false
  if ((meter.sink.mask & Observe.WIDE) === 0) return
  meter.sink.emit({
    _tag: "WideEvent",
    unit: "motion/player",
    ms: now - meter.startedAt,
    ok: true,
    fields: {
      outcome,
      frames: meter.frames,
      dropped: meter.dropped,
      interrupts: meter.interrupts,
      carried: meter.carried,
      budgetMs: meter.budgetMs,
      driftMs: meter.driftMs,
      timeMs: meter.timeMs,
      durationMs: meter.durationMs,
      rate: meter.rate
    }
  })
}

/**
 * An update of the player, from status `from` to `next`, as the meter's clock reads it now: a play begun, a tick or an
 * interrupt drawn, a play ended. A tick is timed as it is drawn, not by the time it was due (which the timeline plays
 * to): a frame clock that wakes late, or a frame that takes long, shows in the frames' time and drift.
 */
export const saw = (meter: PlayMeter, from: Played["status"], next: Played, drawn: boolean, kind: Kind): void => {
  const now = millisOf(meter.clock)
  if (from !== "playing" && next.status === "playing") begin(meter, now)
  meter.timeMs = next.timeMs
  meter.durationMs = next.timeline.durationMs
  meter.rate = next.rate
  if (kind === "cut") cut(meter, now, next.carry !== undefined)
  else if (kind === "tick" && drawn && from === "playing") tick(meter, now)
  if (next.status !== "playing") end(meter, now, next.status)
}

/** What a live line's replan did, as its wide event tells it. */
export interface Replan {
  /** `append`: planned on, as a film plans it; `again`: what is still to come planned again from the next frame. */
  readonly mode: "append" | "again"
  /** Why: facts told in time, told late, taken back, or a new reading of the page. */
  readonly reason: "told" | "late" | "withdrawn" | "reread"
  readonly told: number
  readonly withdrawn: number
  /** The facts whose moves the plan made: those appended, or every one still to come planned again. */
  readonly moves: number
  /** The live frame the plan starts from. */
  readonly frame: number
  /** The Problems the plan found. */
  readonly problems: number
}

/** A live line's replan, told as a `motion/replan` wide event, `ms` the planning's time by the sink's clock. */
export const replanned = (sink: Observe.Sink, ms: number, replan: Replan): void =>
  sink.emit({ _tag: "WideEvent", unit: "motion/replan", ms, ok: true, fields: { ...replan } })

/** A live line's replan that did not finish: the messages its batch held, and how it ended. */
export interface Unplanned {
  readonly told: number
  readonly withdrawn: number
  /** `failed`: an error; `died`: a defect (an actor's that threw); `interrupted`: stopped before it was done. */
  readonly outcome: "failed" | "died" | "interrupted"
}

/** A live line's replan that did not finish, told as a `motion/replan` wide event that is not ok. */
export const unplanned = (sink: Observe.Sink, ms: number, failed: Unplanned): void =>
  sink.emit({ _tag: "WideEvent", unit: "motion/replan", ms, ok: false, fields: { ...failed } })
