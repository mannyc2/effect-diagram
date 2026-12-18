/**
 * A drag session traced (spec 07). The drag may not import `@effect-diagram/doc` (LAY-02), so it says what it does as
 * a host's tracer tap reads `Observe`'s events back: span events named `ed.obs.<Tag>` whose attributes are exactly that
 * event's fields, on spans of its own. The session is a span (`effect-diagram/drag/session`); so is each pointer batch
 * its actor takes, the press and each move (`effect-diagram/drag/pointer`), and each render
 * (`effect-diagram/drag/render`), a child of the session linked to the pointer batch it answers: the newest when it
 * started. Each batch is a `DragFrame`: where the pointer is, the renders' cost (their moving average) against the
 * budget a render is held to (`PROGRESS_MS`), and the feel's state; a switch of the match, a render landed or given way,
 * a rebase and a reflow are `EngineRound`s; the session ends in one `WideEvent` (`drag/session`) of all it counted.
 *
 * A trace is made only where tracing is on and a tracer other than Effect's native one (which keeps nothing) is in
 * effect, as a host that observes installs: read once as the session's actor starts. Without one the actor carries no
 * trace, and each site pays one comparison and makes nothing. Plain, but for the spans.
 */
import type * as Scene from "@effect-diagram/scene/Scene"
import type * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import type * as Fiber from "effect/Fiber"
import * as References from "effect/References"
import * as Tracer from "effect/Tracer"
import type { RebaseDecision } from "./dragTypes.ts"
import { PROGRESS_MS } from "./kernel.ts"
import { isFinitePoint, type Memory } from "./memory.ts"

/** The spans the drag makes. */
const SESSION = "effect-diagram/drag/session"
const POINTER = "effect-diagram/drag/pointer"
const RENDER = "effect-diagram/drag/render"

/** Spans made at 120 Hz capture no stack. */
const NO_STACK = { captureStackTrace: false } as const

/** A session's trace: its spans, the clock its events are stamped by, and what it counted. The actor's fiber's alone. */
export interface Trace {
  readonly session: Tracer.Span
  readonly clock: Clock.Clock
  /** The session as its events name it: its span's id. */
  readonly id: string
  /** When the session began, ms by `clock`. */
  readonly startedAt: number
  /** The span the actor's turn runs in: a pointer batch's while it is taken, else the session's. */
  turn: Tracer.Span
  /** The newest pointer batch's span, which a render started from now on answers. */
  pointer: Tracer.Span | undefined
  /** Before a batch is matched: where the pointer last moved and the match's last switch, to tell what it did. */
  anchor: Scene.Point | undefined
  switched: unknown
  frames: number
  /** Points matched: each batch's coalesced points and its own. */
  samples: number
  launched: number
  landed: number
  /** Renders given way to a newer one the match wanted more. */
  preempted: number
  /** Renders interrupted as their epoch ended: by a rebase, a switch, or the drag's end. */
  abandoned: number
  /** Renders of an epoch that was over when they landed. */
  discarded: number
  /** Renders that failed or died: their states refused. */
  refused: number
  rebases: number
  reflows: number
  drops: number
  cancels: number
  outcome: "dropped" | "cancelled" | "aborted" | "closed" | "died"
}

/** Whether `fiber` traces to a backend: tracing on, and a tracer other than the native one. Read once a session. */
export const traced = (fiber: Fiber.Fiber<unknown, unknown>): boolean =>
  fiber.getRef(References.TracerEnabled) && fiber.getRef(Tracer.Tracer) !== Tracer.nativeTracer

/** The time on `clock`, ms, finer than a millisecond where it keeps nanoseconds. */
const millisOf = (clock: Clock.Clock): number => Number(clock.currentTimeNanosUnsafe()) / 1_000_000

/** An event on the turn's span, stamped now. */
const event = (trace: Trace, name: string, attributes: Record<string, unknown>): void =>
  trace.turn.event(name, trace.clock.currentTimeNanosUnsafe(), attributes)

/**
 * The actor's life (`self`, handed the session's trace) in the session's span, on the part `part`, its events stamped
 * by `clock`.
 */
export const session = <A, E, R>(
  clock: Clock.Clock,
  part: string,
  self: (trace: Trace) => Effect.Effect<A, E, R>
): Effect.Effect<A, E, R> =>
  Effect.useSpan(SESSION, { attributes: { "drag.part": part } }, (span) =>
    Effect.withParentSpan(
      self({
        session: span,
        clock,
        id: span.spanId,
        startedAt: millisOf(clock),
        turn: span,
        pointer: undefined,
        anchor: undefined,
        switched: undefined,
        frames: 0,
        samples: 0,
        launched: 0,
        landed: 0,
        preempted: 0,
        abandoned: 0,
        discarded: 0,
        refused: 0,
        rebases: 0,
        reflows: 0,
        drops: 0,
        cancels: 0,
        outcome: "closed"
      }),
      span,
      NO_STACK
    ))

/** A pointer batch's turn (`self`, the `seq`-th sample's) in a span of its own under the session: the newest batch. */
export const pointer = <A, E, R>(trace: Trace, seq: number, self: Effect.Effect<A, E, R>): Effect.Effect<A, E, R> =>
  Effect.useSpan(POINTER, { parent: trace.session, attributes: { "drag.seq": seq } }, (span) => {
    trace.pointer = span
    trace.turn = span
    return Effect.ensuring(
      Effect.withParentSpan(self, span, NO_STACK),
      Effect.sync(() => {
        trace.turn = trace.session
      })
    )
  })

/**
 * A render (`self`, the `id`-th, drawing a `job` of epoch `epoch`) in a span of its own under the session, linked to
 * the pointer batch it answers.
 */
export const render = <A, E, R>(
  trace: Trace,
  self: Effect.Effect<A, E, R>,
  id: number,
  epoch: number,
  job: string
): Effect.Effect<A, E, R> => {
  trace.launched++
  const cause = trace.pointer
  return Effect.withSpan(self, RENDER, {
    parent: trace.session,
    links: cause === undefined ? [] : [{ span: cause, attributes: { "drag.link": "pointer" } }],
    attributes: { "drag.render": id, "drag.epoch": epoch, "drag.job": job },
    captureStackTrace: false
  })
}

/** A `DragFrame` of `phase` at the pointer `at` (scene px), the renders' mean cost `ewma` and the feel's `state`. */
const frame = (trace: Trace, phase: string, at: Scene.Point, ewma: number | undefined, state: string): void => {
  if (!isFinitePoint(at)) return
  event(
    trace,
    "ed.obs.DragFrame",
    ewma === undefined
      ? { session: trace.id, phase, x: at.x, y: at.y, budgetMs: PROGRESS_MS, state }
      : { session: trace.id, phase, x: at.x, y: at.y, ewmaMs: ewma, budgetMs: PROGRESS_MS, state }
  )
}

/** An `EngineRound` of the drag's `engine` (`drag/feel`, ...): its `phase`, its `round` and its measure. */
const round = (trace: Trace, engine: string, phase: string, n: number, value: number): void =>
  event(trace, "ed.obs.EngineRound", { engine, phase, round: n, value })

/** The press: the pointer where the drag was pressed, nothing matched. */
export const pressed = <M, A>(trace: Trace, m: Memory<M, A>): void => {
  trace.frames++
  trace.samples++
  frame(trace, "press", m.pointer, undefined, "start")
}

/** Before a batch is matched: what tells, once it is, whether it moved the pointer past tremor and switched. */
export const before = <M, A>(trace: Trace, m: Memory<M, A>): void => {
  trace.anchor = m.anchor
  trace.switched = m.switched
}

/**
 * A batch of `samples` points matched: its `DragFrame`, the feel's state `start` (nothing matched yet), `switch` (the
 * match changed: an `EngineRound` of `drag/feel` too, its measure the stickiness the switch holds it by, scene px),
 * `tremor` (every point within the jitter: nothing shown gave way) or `hold` (it moved, and the match held).
 */
export const moved = <M, A>(trace: Trace, m: Memory<M, A>, samples: number, ewma: number | undefined): void => {
  const n = trace.frames++
  trace.samples += samples
  const switched = m.switched !== undefined && m.switched !== trace.switched ? m.switched : undefined
  const state = !m.matched ? "start" : switched !== undefined ? "switch" : m.anchor === trace.anchor ? "tremor" : "hold"
  frame(trace, "move", m.pointer, ewma, state)
  if (switched !== undefined) round(trace, "drag/feel", "switch", n, switched.within)
}

/** The running render (the `id`-th) given way `elapsed` ms in, to one the match wants more: by the cost model. */
export const preempted = (trace: Trace, id: number, elapsed: number): void => {
  trace.preempted++
  round(trace, "drag/ewma", "preempt", id, elapsed)
}

/** The running render interrupted as its epoch ended. */
export const abandoned = (trace: Trace): void => {
  trace.abandoned++
}

/**
 * The `id`-th render posted: landed in the epoch it started in (an `EngineRound` of `drag/ewma`, its measure the mean
 * cost after it, ms), refused, discarded as its epoch was over, or interrupted (counted where it was).
 */
export const posted = (
  trace: Trace,
  id: number,
  how: "landed" | "refused" | "discarded" | "interrupted",
  ewma: number | undefined
): void => {
  if (how === "landed") trace.landed++
  else if (how === "refused") trace.refused++
  else if (how === "discarded") trace.discarded++
  if (how !== "interrupted" && ewma !== undefined) round(trace, "drag/ewma", how, id, ewma)
}

/** A rebase's decision as its `EngineRound`'s phase names it. */
const DECISION = { Abort: "abort", Regenerate: "regenerate", Rebase: "rebase" } as const

/**
 * A rebase decided (`regenerate`, `rebase` or `abort`): an `EngineRound` of `drag/rebase`, its round the epoch the drag
 * goes on in, its measure the choices the drag held.
 */
export const rebased = (trace: Trace, decision: RebaseDecision["_tag"], epoch: number, held: number): void => {
  trace.rebases++
  if (decision === "Abort") trace.outcome = "aborted"
  round(trace, "drag/rebase", DECISION[decision], epoch, held)
}

/**
 * A reflow begun, done, or cut short by another rebase: an `EngineRound` of `drag/reflow`, its round the epoch, its
 * measure how far it had gone (0 to 1).
 */
export const reflowed = (trace: Trace, phase: "begin" | "end" | "cut", epoch: number, progress: number): void => {
  if (phase === "begin") trace.reflows++
  round(trace, "drag/reflow", phase, epoch, progress)
}

/** A drop, landing on a choice `apply` took or on none, at the pointer: its `DragFrame`. */
export const dropped = <M, A>(trace: Trace, m: Memory<M, A>, ewma: number | undefined, applied: boolean): void => {
  trace.drops++
  trace.outcome = "dropped"
  frame(trace, "drop", m.pointer, ewma, applied ? "applied" : "none")
}

/** A cancel, back to the start: its `DragFrame`. */
export const cancelled = <M, A>(trace: Trace, m: Memory<M, A>, ewma: number | undefined): void => {
  trace.cancels++
  trace.outcome = "cancelled"
  frame(trace, "cancel", m.pointer, ewma, "start")
}

/** A drop whose `apply` threw: the drag ends with the defect, as a turn's would end it. */
export const died = (trace: Trace): void => {
  trace.outcome = "died"
}

/**
 * The session's end: its `WideEvent`, on the session's span, `ok` unless a defect ended it (`alive` false: a turn
 * died) or a drop's `apply` threw (`died`).
 */
export const ended = (trace: Trace, alive: boolean, epoch: number, ewma: number | undefined): void => {
  const ok = alive && trace.outcome !== "died"
  const fields: Record<string, unknown> = {
    "fields.outcome": ok ? trace.outcome : "died",
    "fields.frames": trace.frames,
    "fields.samples": trace.samples,
    "fields.renders": trace.launched,
    "fields.landed": trace.landed,
    "fields.preempted": trace.preempted,
    "fields.abandoned": trace.abandoned,
    "fields.discarded": trace.discarded,
    "fields.refused": trace.refused,
    "fields.rebases": trace.rebases,
    "fields.reflows": trace.reflows,
    "fields.drops": trace.drops,
    "fields.cancels": trace.cancels,
    "fields.epoch": epoch,
    "fields.budgetMs": PROGRESS_MS
  }
  if (ewma !== undefined) fields["fields.ewmaMs"] = ewma
  trace.session.event("ed.obs.WideEvent", trace.clock.currentTimeNanosUnsafe(), {
    unit: "drag/session",
    ok,
    ms: millisOf(trace.clock) - trace.startedAt,
    ...fields
  })
}
