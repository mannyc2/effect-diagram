/**
 * The drag engine (`Drag.start`), built over a kernel (`./kernel.ts`; spec 04 §3.1): a press builds the drag's memory,
 * and one fiber in the session's scope owns it, a turn at a time. Each turn takes an ask before anything else (a drop, a
 * cancel, a rebase, a wait to settle), in the order they were made; then what the drag's own fibers posted, a landed
 * render or a tick; then the newest move, one it overtook never matched. A session's calls only put work beside the
 * rest and wake the fiber.
 *
 * A render runs on a fiber of its own and posts its result, stamped with the epoch it started in: a result of an older
 * epoch is discarded, as a render let go is interrupted without waiting for its end (`FiberHandle`), which may come
 * after the next one's, or be a landing where it cannot be interrupted. One render runs at a time, nearest the pointer
 * first; a newer, more urgent one interrupts it only where the cost model allows (never with under a frame left or past
 * half done, and never where the newer one, at what renders cost, would land over 100 ms after the last landing: so
 * under steady movement a render lands at least every 100 ms). Previews go out on a sliding PubSub stamped with the
 * sample they answer, the epoch and the match's id; the status `awaitSettled` waits on is written only when it changes:
 * busy while a render runs or waits. After a rebase the scene on screen stays till the new epoch's own comes in, and
 * then what the edit moved eases there (`reflow.ts`) on the drag's time: the newest sample's `t`, run on by the `Clock`
 * since it was handled, so that a reflow goes on while the pointer sends nothing, and on the samples' time alone where
 * the clock stands still (as the feel laws run it). A timer posts a tick a frame meanwhile; the reflow holds nothing
 * unsettled. Where a sink (`Observe.Current`) is in effect as the drag starts, what it does is told to it, and where a
 * tracer that keeps spans is, the session, each pointer batch and each render are spans (`trace.ts`); with neither,
 * each such site is one comparison.
 *
 * `makeEngine(kernel)` is how a test plants a mutant (one seam swapped) and drives it as it drives the real engine;
 * `start` is the engine over `defaultKernel`. What draws and checks a state is the target's, so the engine knows
 * nothing of a diagram, nor of what its states are.
 */
import * as Camera from "@effect-diagram/scene/Camera"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Cause from "effect/Cause"
import * as Clock from "effect/Clock"
import * as Data from "effect/Data"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import type * as Fiber from "effect/Fiber"
import * as FiberHandle from "effect/FiberHandle"
import * as Function from "effect/Function"
import * as Latch from "effect/Latch"
import * as Option from "effect/Option"
import * as PubSub from "effect/PubSub"
import * as Result from "effect/Result"
import type * as Scope from "effect/Scope"
import * as Stream from "effect/Stream"
import * as TxRef from "effect/TxRef"
import type { Held, PointerSample, Preview, RebaseDecision, Session, Spec, StartOptions, Target } from "./dragTypes.ts"
import { heldGlides, restTill, step } from "./glide.ts"
import { defaultKernel, FRAME_MS, type Kernel, type Status } from "./kernel.ts"
import { type Frame, type Job, land, landBlend, landVary, matchJob, next, nextModel, switched } from "./land.ts"
import { activeLeaf } from "./match.ts"
import { type Check, feelOf, grabIn, grabOf, huddled, hyp, mainMark, type Memory, type OnScreen } from "./memory.ts"
import { nodeOf, resolve } from "./nodes.ts"
import { press } from "./press.ts"
import { heldOf, rebased, regenerated } from "./rebase.ts"
import { holdOf, keptGrabOf, movesOutside, progressOf, type Reflow, reflowed } from "./reflow.ts"
import { Feel, levenbergMarquardt, VarySolver } from "./services.ts"
import { isLeaf, isVary } from "./tags.ts"
import * as Trace from "./trace.ts"
import { type Sample, track, velocityOf } from "./velocity.ts"
import {
  choiceOf,
  drawnRender,
  framedOf,
  type Keyboard,
  keyboardOf,
  landingFade,
  onScreenOf,
  previewOf,
  toScene,
  towards
} from "./view.ts"

type Point = Scene.Point

/** What a session asked of its drag: the turn that answers it, and its answer where the drag ends first. */
interface Asked<R> {
  readonly turn: Effect.Effect<void, never, R>
  readonly end: (over: Exit.Exit<void>) => void
}

interface Running<S, A> {
  readonly id: number
  readonly job: Job<S, A>
  readonly startedAt: number
  readonly fiber: Fiber.Fiber<void>
}

/**
 * A drag in hand: what waits on it, what it publishes, the kernel's memory, and what its previews are stamped with. Its
 * turns' alone, but for what waits (`asked`, `posted`, `pending`), which anyone adds to, and what a session reads.
 */
interface Drag<S, A, R, E> {
  /** What a session asked, in order: the first is being answered, or is next. */
  readonly asked: Array<Asked<R>>
  /** The turns its own fibers posted: a landed render's, a tick's. */
  readonly posted: Array<Effect.Effect<void, never, R>>
  /** The newest move not taken yet: one that comes meanwhile takes its place. */
  pending: PointerSample | undefined
  /** Open while anything waits: the drag's fiber sleeps on it. */
  readonly bell: Latch.Latch
  readonly previews: PubSub.PubSub<Preview<A>>
  /** The status `awaitSettled` waits on. */
  readonly settling: TxRef.TxRef<Status>
  /** The render running: one run over another interrupts it, and the session's scope ends it and any still ending. */
  readonly render: FiberHandle.FiberHandle<void>
  /** The timer (`ticker`), while one runs. */
  readonly timer: FiberHandle.FiberHandle<void>
  /** How the drag ended, once it is over: with the defect a page's function threw in a turn, or well. */
  over: Exit.Exit<void> | undefined
  /** When the drag's fiber last gave way to the host, or woke, ns: what a run of fast renders is held to (`SLICE_NS`). */
  slice: bigint
  /** What the newest preview was drawn from, for the keys (`Session.towards`). */
  keyboard: Keyboard
  spec: Spec<S, A>
  readonly target: Target<S, A, R, E>
  readonly kernel: Kernel
  readonly camera: Camera.Camera
  /** The scene the drag was pressed on. */
  readonly pressScene: Scene.Scene
  /** The spec the target gives a chained state. */
  readonly respec: (model: S, scene: Scene.Scene, part: string) => Spec<S, A>
  memory: Memory<S, A>
  stack: ReadonlyArray<Frame<S, A>>
  epoch: number
  /** The start a drop is checked from and a cancel goes back to: the press's, till a rebase moves it. */
  origin: { readonly state: S; readonly scene: Scene.Scene }
  pointerSeq: number
  lastSeq: number
  /** The newest sample's time, ms (the memory's then), and the `Clock` when it was handled: the drag's time runs on. */
  sampleT: number
  sampleClock: number
  readonly ring: Array<Sample>
  /** Defects `apply` threw as the drag checked a state, each refusing it: logged at the end of the turn. */
  readonly thrown: Array<unknown>
  velocity: Point
  /** Where the newest three samples put the pointer, newest last: within half the jitter of each other, it rests. */
  recent: ReadonlyArray<Point>
  /** How far the pointer went since the render drawn last changed, scene px, a third of `admitPx` a frame at most. */
  travel: number
  /** Where the pointer was when the render drawn last changed, scene px: where `travel` set out from. */
  travelFrom: Point
  running: Running<S, A> | undefined
  nextId: number
  /** A render's cost, ms: an exponentially weighted mean of those landed. */
  ewma: number | undefined
  landedAt: number
  status: Status
  latest: Preview<A>
  /** The scene on screen, before the spec's `during`: what a rebase keeps showing and a reflow starts from. */
  framed: Scene.Scene
  /** The match's own scene in it, before a reflow, as it was on screen: what a render landing next fades in over. */
  onScreen: OnScreen
  /** After a rebase, the scene kept on screen till the new epoch's own comes in. */
  kept: Scene.Scene | undefined
  /** And where the held part's grabbed point was on it, which the drag keeps it at (`Memory.hold`). */
  keptGrab: Point | undefined
  /** The reflow under way. */
  reflow: Reflow | undefined
  /** The timer that carries a fade, a reflow or a held part's glide on while one is under way, a tick a frame. */
  ticker: Fiber.Fiber<void> | undefined
  done: boolean
  /** The session's trace, where a sink or a tracer that keeps spans was in effect as the drag started (`trace.ts`). */
  trace: Trace.Trace | undefined
}

/** Continuous synchronous budget (2 ms) before a landed background render yields to the host event loop. */
const SLICE_NS = 2_000_000n

/** How much a new cost moves the mean. */
const EWMA_ALPHA = 0.3

/** A drag ended, by a rebase or as an ended drag answers one. */
const ABORT: RebaseDecision = { _tag: "Abort" }

/** A rebase's decision, told apart by tag. */
const { $is: isDecision } = /*#__PURE__*/ Data.taggedEnum<RebaseDecision>()

/** The drag ends. */
const isAbort = /*#__PURE__*/ isDecision("Abort")

/** The spec is asked again at the drag's grab in the edit's scene. */
const isRegenerate = /*#__PURE__*/ isDecision("Regenerate")

/** How often the timer ticks a fade, a reflow or a glide on, ms: at least once a frame. */
const TICK_MS = 16

/** A turn one of the drag's own fibers asks, put after those posted already. Its fiber wakes on the host's next task. */
const post = <S, A, R, E>(d: Drag<S, A, R, E>, turn: Effect.Effect<void, never, R>): Effect.Effect<void> =>
  Effect.suspend(() => {
    d.posted.push(turn)
    return Effect.asVoid(d.bell.open)
  })

const emit = <S, A, R, E>(d: Drag<S, A, R, E>, preview: Preview<A>) =>
  Effect.suspend(() => {
    d.latest = preview
    d.keyboard = keyboardOf(d.memory, d.camera)
    return PubSub.publish(d.previews, preview)
  })

/** The drag's time, ms: the newest sample's `t`, run on by the `Clock` since it was handled; never back. */
const dragNow = <S, A, R, E>(d: Drag<S, A, R, E>): Effect.Effect<number> =>
  Effect.map(Clock.currentTimeMillis, (now) => Math.max(d.memory.t, d.sampleT + now - d.sampleClock))

/** The frame the memory shows, the scene a rebase keeps standing in for one still to land, a reflow's where it runs. */
const show = <S, A, R, E>(d: Drag<S, A, R, E>, settled: boolean) =>
  Effect.gen(function*() {
    const framed = framedOf(d.memory, d.kept)
    d.onScreen = onScreenOf(d.memory, framed)
    const r = d.reflow
    const scene = r === undefined
      ? framed.scene
      : reflowed(r.from, framed.scene, framed.part, progressOf(r, yield* dragNow(d)))
    d.framed = scene
    const stamp = { pointerSeq: d.pointerSeq, epoch: d.epoch, velocity: d.velocity, settled }
    yield* emit(d, previewOf(d.memory, stamp, scene))
  })

/** Whether a job still answers the match: the shown leaf's, the newest numbers a vary or a blend wants. */
const wanted = <S, A>(m: Memory<S, A>, job: Job<S, A>): boolean =>
  matchJob(job, {
    Leaf: (j) => activeLeaf(m.shown.active) === j.leaf,
    Vary: (j) => j.vary.wanted === j.params,
    Blend: (j) => j.blend.wanted === j.choice
  })

/**
 * Whether the running render gives way to `job`: only for a job the match wants, over one it no longer does, and
 * only where the cost model says the running one is not nearly done and renders are landing.
 */
const mayInterrupt = <S, A, R, E>(d: Drag<S, A, R, E>, job: Job<S, A>, now: number): boolean => {
  const r = d.running
  if (r === undefined) return true
  if (!wanted(d.memory, job) || wanted(d.memory, r.job) || d.ewma === undefined) return false
  return d.kernel.interrupts(now - r.startedAt, d.ewma, now - d.landedAt)
}

/** The model a job draws, checked; undefined where the target refuses it. */
const modelOf = <S, A>(m: Memory<S, A>, job: Job<S, A>): S | undefined => {
  // Told apart by guards: through `matchJob` the answer's type, unified, would no longer be `S`.
  if (isLeaf(job)) return nextModel(m, job.leaf)
  const action = isVary(job) ? job.vary.node.state(job.params).action : job.choice.action
  return m.check(m.model, action)?.next
}

/** A job's render landed, or failed (`undefined`), into the memory. */
const landJob = <S, A>(m: Memory<S, A>, job: Job<S, A>, scene: Scene.Scene | undefined): void =>
  matchJob(job, {
    Leaf: (j) => land(m, j.leaf, scene),
    Vary: (j) => landVary(m, j.vary, j.params, scene),
    Blend: (j) => landBlend(j.blend, j.choice, scene)
  })

/**
 * A fiber let go: interrupted at once, its end never waited for, so a render that cannot be interrupted (or is slow to
 * clean up) holds up no turn. Its handle keeps it till it ends, and what it posts meanwhile is told by its id and epoch.
 */
const letGo = (fiber: Fiber.Fiber<void>): Effect.Effect<void> => Effect.sync(() => fiber.interruptUnsafe())

const launch = <S, A, R, E>(d: Drag<S, A, R, E>, job: Job<S, A>, state: S) =>
  Effect.gen(function*() {
    const id = d.nextId++
    const epoch = d.epoch
    const from = d.kernel.drawFrom(d.pressScene, d.memory.scene)
    const startedAt = yield* Clock.currentTimeMillis
    // A render that throws when asked, before it is an effect, dies in its own fiber: refused, never the drag's end.
    const drawn = Effect.suspend(() => d.target.render(state, from))
    const spanned = d.trace === undefined ? drawn : Trace.render(d.trace, drawn, id, epoch, job._tag)
    const render = Effect.flatMap(
      Effect.exit(spanned),
      (exit) => post(d, landed(d, { id, epoch, job, startedAt, exit }))
    )
    const fiber = yield* FiberHandle.run(d.render, render)
    d.running = { id, job, startedAt, fiber }
  })

/** A render started where none runs (or one that gives way), the next nearest the pointer. */
const schedule = <S, A, R, E>(d: Drag<S, A, R, E>): Effect.Effect<void, never, R> =>
  Effect.gen(function*() {
    while (!d.done) {
      const job = next(d.memory, d.running?.job)
      if (job === undefined) return
      if (d.running !== undefined) {
        const now = yield* Clock.currentTimeMillis
        if (!mayInterrupt(d, job, now)) return
        if (d.trace !== undefined) Trace.preempted(d.trace, d.running.id, now - d.running.startedAt)
        yield* letGo(d.running.fiber)
        d.running = undefined
      }
      const state = modelOf(d.memory, job)
      // A state the target refuses is out, and the next is tried.
      if (state === undefined) landJob(d.memory, job, undefined)
      else return yield* launch(d, job, state)
    }
  })

const writeStatus = <S, A, R, E>(d: Drag<S, A, R, E>, status: Status) =>
  Effect.suspend(() => {
    if (!d.kernel.writeStatus(d.status, status)) return Effect.void
    d.status = status
    return TxRef.set(d.settling, status)
  })

/** The timer: a tick posted every `TICK_MS` of the `Clock`, till the drag stops it. */
const ticker = <S, A, R, E>(d: Drag<S, A, R, E>): Effect.Effect<void> =>
  Effect.forever(Effect.andThen(Effect.sleep(TICK_MS), post(d, Effect.suspend(() => ticked(d)))))

/** The timer runs while a render fades in, a reflow is under way or a vary's held part glides, and only then. */
const ticking = <S, A, R, E>(d: Drag<S, A, R, E>) =>
  Effect.gen(function*() {
    const m = d.memory
    const wanted = d.reflow !== undefined || m.display !== undefined || heldGlides(m)
    if (wanted && d.ticker === undefined) d.ticker = yield* FiberHandle.run(d.timer, ticker(d))
    const stale = d.ticker
    if (wanted || stale === undefined) return
    d.ticker = undefined
    yield* letGo(stale)
  })

/**
 * The time the pointer has rested with no sample, paid as tremor pays: once no sample has come for over a frame (a
 * pointer that sends samples is paid by them, its travel or its tremor), up to the drag's time now.
 */
const rested = <S, A, R, E>(d: Drag<S, A, R, E>) =>
  Effect.map(dragNow(d), (now) => {
    if (now - d.sampleT > FRAME_MS) restTill(d.memory, now)
  })

/**
 * A landing that changed the render the match draws fades it in over the scene on screen, or shows at once
 * (`landingFade`); not while a rebase keeps its scene (the reflow eases that).
 */
const fadeIn = <S, A, R, E>(d: Drag<S, A, R, E>, before: Scene.Scene | undefined, still: boolean): void => {
  const m = d.memory
  const after = drawnRender(m)
  if (!d.kernel.fadeIn || d.kept !== undefined || after === undefined || after === before) return
  const diag = m.feel.fade / m.feel.scale
  const travel = d.travel / m.feel.scale
  const from = d.travelFrom
  d.travel = 0
  d.travelFrom = m.pointer
  m.display = landingFade(m, d.onScreen, { before, after, fading: m.display, travel, from, still, diag })
}

/**
 * Whether the pointer is at rest: its newest three samples all within half the jitter of each other (a walk passing
 * through, however short its steps, leaves them), or none came for a frame.
 */
const atRest = <S, A, R, E>(d: Drag<S, A, R, E>) =>
  Effect.map(
    dragNow(d),
    (now) =>
      (d.recent.length === 3 && huddled(d.recent, d.memory.feel.jitter / 2)) ||
      now - d.sampleT > FRAME_MS
  )

/**
 * After a rebase, once the new epoch's own scene comes in (a render of what is shown landed, or the start shown): the
 * kept scene let go, the held part kept where it was on it (`Memory.hold`, law 14(a)), and where the edit moved a mark
 * the drag does not hold, a reflow from the scene on screen begun.
 */
const reflowIn = <S, A, R, E>(d: Drag<S, A, R, E>) =>
  Effect.gen(function*() {
    if (d.kept === undefined) return
    const framed = framedOf(d.memory, d.kept)
    if (framed.standIn) return
    d.kept = undefined
    d.memory.display = undefined
    d.memory.hold = holdOf(d.keptGrab, grabIn(framed.scene, framed.part, d.memory.grab))
    if (!movesOutside(d.framed, framed.scene, framed.part)) return
    d.reflow = { from: d.framed, startedAt: yield* dragNow(d) }
    if (d.trace !== undefined) Trace.reflowed(d.trace, "begin", d.epoch, 0)
  })

/** The defects `apply` threw since the last turn ended, each refusing its state: logged, never swallowed. */
const logThrown = <S, A, R, E>(d: Drag<S, A, R, E>) =>
  Effect.suspend(() =>
    Effect.forEach(
      d.thrown.splice(0),
      (defect) => Effect.logError("A drag's apply threw: its state is refused", Cause.die(defect)),
      { concurrency: 1, discard: true }
    )
  )

/**
 * The end of a turn: a render started where none runs, a reflow begun or, its time up, ended, the timer running while
 * a fade, a reflow or a held part's glide is under way, the preview where asked (or settledness changed), the status:
 * settled once no render runs or waits. What `apply` threw meanwhile is logged.
 */
const settle = <S, A, R, E>(d: Drag<S, A, R, E>, publish: boolean) =>
  Effect.gen(function*() {
    yield* schedule(d)
    yield* reflowIn(d)
    const r = d.reflow
    if (r !== undefined && progressOf(r, yield* dragNow(d)) >= 1) {
      d.reflow = undefined
      if (d.trace !== undefined) Trace.reflowed(d.trace, "end", d.epoch, 1)
    }
    yield* ticking(d)
    const status: Status = d.running === undefined ? "settled" : "busy"
    if (publish || d.latest.settled !== (status === "settled")) yield* show(d, status === "settled")
    yield* writeStatus(d, status)
    yield* logThrown(d)
  })

/** A frame of a fade, a reflow or a glide: the rest paid, drawn further along on the drag's time, or where it goes. */
const ticked = <S, A, R, E>(d: Drag<S, A, R, E>) =>
  d.ticker === undefined ? Effect.void : Effect.andThen(rested(d), settle(d, true))

/** The render running belongs to an epoch that is over: interrupted, its result discarded when it posts. */
const abandon = <S, A, R, E>(d: Drag<S, A, R, E>) =>
  Effect.suspend(() => {
    const running = d.running
    d.running = undefined
    if (running !== undefined && d.trace !== undefined) Trace.abandoned(d.trace)
    return running === undefined ? Effect.void : letGo(running.fiber)
  })

/** Where the shown state is a switch drawn (or the spec chains), the drag goes on from it, in a new epoch. */
const switchIfShown = <S, A, R, E>(d: Drag<S, A, R, E>) =>
  Effect.gen(function*() {
    const sw = switched(d.memory, d.stack, d.respec, d.target)
    if (sw === undefined) return
    d.memory = sw.memory
    d.stack = sw.stack
    d.epoch++
    d.spec = sw.spec
    yield* abandon(d)
  })

const take = <S, A, R, E>(d: Drag<S, A, R, E>, sample: PointerSample) =>
  Effect.gen(function*() {
    d.lastSeq = sample.seq
    for (const c of sample.coalesced ?? []) track(d.ring, c)
    track(d.ring, sample)
    d.velocity = velocityOf(d.ring)
    const from = d.memory.pointer
    const trace = d.trace
    if (trace !== undefined) Trace.before(trace, d.memory)
    const passed = d.kernel.matched(sample)
    for (const p of passed) step(d.memory, toScene(d.camera, p.at), p.t)
    d.recent = [...d.recent.slice(-2), d.memory.pointer]
    d.travel += d.kernel.admission(hyp(d.memory.pointer, from), d.memory.feel.admit)
    d.sampleT = d.memory.t
    d.sampleClock = yield* Clock.currentTimeMillis
    d.pointerSeq = d.kernel.pointerSeq(sample, d.pointerSeq)
    if (trace !== undefined) Trace.moved(trace, d.memory, passed.length, d.ewma)
    yield* switchIfShown(d)
    yield* settle(d, true)
  })

/**
 * The newest move not taken yet, taken now, a pointer batch's turn, in its span if any: a drop lands on it, a sync
 * answers after it. One older than a sample handled already is late: it changes nothing.
 */
const moved = <S, A, R, E>(d: Drag<S, A, R, E>) =>
  Effect.suspend(() => {
    const { pending: sample, trace } = d
    d.pending = undefined
    if (sample === undefined || !(sample.seq >= d.lastSeq)) return Effect.void
    return trace === undefined ? take(d, sample) : Trace.pointer(trace, sample.seq, take(d, sample))
  })

/** A render's result, posted by its fiber: the job, the epoch it started in, and how it went. */
interface Landing<S, A> {
  readonly id: number
  readonly epoch: number
  readonly job: Job<S, A>
  readonly startedAt: number
  readonly exit: Exit.Exit<Scene.Scene, unknown>
}

/**
 * A render's result taken. A fast render ends inside its own launch and posts straight back, the drag's fiber never
 * asleep between: once a slice has gone by, the host goes first.
 */
const landed = <S, A, R, E>(d: Drag<S, A, R, E>, msg: Landing<S, A>): Effect.Effect<void, never, R> =>
  Effect.gen(function*() {
    const clock = yield* Clock.Clock
    if (clock.monotonicTimeNanosUnsafe() - d.slice >= SLICE_NS) {
      yield* Effect.yieldNow
      d.slice = clock.monotonicTimeNanosUnsafe()
    }
    const now = yield* Clock.currentTimeMillis
    if (d.running?.id === msg.id) d.running = undefined
    const interrupted = Exit.isFailure(msg.exit) && Cause.hasInterruptsOnly(msg.exit.cause)
    // A page's defect is never swallowed: a render that died refuses its state (a failure is a refusal), and is logged.
    if (Exit.isFailure(msg.exit) && Cause.hasDies(msg.exit.cause)) {
      yield* Effect.logError("A drag's render died: its state is refused", msg.exit.cause)
    }
    if (!interrupted) {
      const cost = now - msg.startedAt
      d.ewma = d.ewma === undefined ? cost : d.ewma + EWMA_ALPHA * (cost - d.ewma)
      d.landedAt = now
    }
    if (d.trace !== undefined) {
      const how = interrupted
        ? "interrupted"
        : msg.epoch !== d.epoch
        ? "discarded"
        : Exit.isSuccess(msg.exit)
        ? "landed"
        : "refused"
      Trace.posted(d.trace, msg.id, how, d.ewma)
    }
    // A render of an epoch that is over is discarded; an interrupted one refuses nothing.
    if (msg.epoch !== d.epoch || interrupted) return yield* settle(d, false)
    yield* rested(d)
    const before = drawnRender(d.memory)
    const still = yield* atRest(d)
    landJob(d.memory, msg.job, Exit.isSuccess(msg.exit) ? msg.exit.value : undefined)
    fadeIn(d, before, still)
    yield* switchIfShown(d)
    yield* settle(d, true)
  })

/** The start, exactly: the scene the drag goes back to, nothing chosen, nothing shown. */
const startPreview = <S, A, R, E>(d: Drag<S, A, R, E>, scene: Scene.Scene): Preview<A> => ({
  ...d.latest,
  matchId: "",
  choice: Option.none(),
  shown: Option.none(),
  continuous: false,
  scene,
  settled: true
})

const rebase = <S, A, R, E>(
  d: Drag<S, A, R, E>,
  state: S,
  scene: Scene.Scene,
  decide: ((held: Held<A>) => RebaseDecision) | undefined
) =>
  Effect.gen(function*() {
    const m = d.memory
    const held = heldOf(m, d.latest)
    const decision: RebaseDecision = mainMark(scene, m.part) === undefined
      ? ABORT
      : (decide?.(held) ?? { _tag: "Regenerate" })
    // The decision is traced before what it causes (a reflow, a render), so the trace reads in the order it happened.
    if (isAbort(decision)) {
      if (d.trace !== undefined) Trace.rebased(d.trace, decision._tag, d.epoch, held.choices.length)
      yield* emit(d, startPreview(d, scene))
      d.done = true
    } else {
      // Where the held part's grabbed point is on screen, under the pointer: the drag keeps it there (law 14(a)).
      d.keptGrab = keptGrabOf(m, d.framed, framedOf(m, d.kept).part)
      // A regenerated spec is asked at the drag's grab in the edit's scene, as a chained state's is.
      const respec = () =>
        d.kernel.regrab
          ? d.respec(state, scene, m.part)
          : d.target.specAt(state, scene, m.part, m.pointer)
      d.memory = isRegenerate(decision)
        ? regenerated(m, state, scene, respec(), d.target)
        : rebased(m, state, scene, decision.keep)
      if (isRegenerate(decision)) d.stack = []
      d.origin = { state, scene }
      d.epoch++
      if (d.trace !== undefined) Trace.rebased(d.trace, decision._tag, d.epoch, held.choices.length)
      // The scene on screen stays till the new epoch's own comes in; a reflow under way stops where it is.
      if (d.kernel.reflow) d.kept = d.framed
      if (d.trace !== undefined && d.reflow !== undefined) {
        Trace.reflowed(d.trace, "cut", d.epoch - 1, progressOf(d.reflow, yield* dragNow(d)))
      }
      d.reflow = undefined
      yield* abandon(d)
      yield* settle(d, true)
    }
    return { held, decision, epoch: d.epoch }
  })

/**
 * A drop: the newest move taken, the drag ended, and the choice of what it shows checked from the start by `apply`. An
 * `apply` that throws ends the drag too, the drop dying with the defect for its caller.
 */
const drop = <S, A, R, E>(d: Drag<S, A, R, E>) =>
  Effect.gen(function*() {
    yield* moved(d)
    const choice = Option.map(Option.fromUndefinedOr(choiceOf(d.memory)), (c) => c.action)
    d.done = true
    const dropped = Result.try(() =>
      Option.filter(choice, (action) => Option.isSome(d.target.apply(d.origin.state, action)))
    )
    if (d.trace !== undefined) {
      Trace.dropped(d.trace, d.memory, d.ewma, Result.isSuccess(dropped) && Option.isSome(dropped.success))
      if (Result.isFailure(dropped)) Trace.died(d.trace)
    }
    return Result.isSuccess(dropped) ? Exit.succeed(dropped.success) : Exit.die(dropped.failure)
  })

const cancel = <S, A, R, E>(d: Drag<S, A, R, E>) =>
  Effect.gen(function*() {
    if (d.trace !== undefined) Trace.cancelled(d.trace, d.memory, d.ewma)
    yield* emit(d, startPreview(d, d.origin.scene))
    d.done = true
  })

// ── Its life ────────────────────────────────────────────────────────────────────

/**
 * The drag over (dropped, cancelled, aborted, dead of a defect, or its scope closed): every ask still waiting is
 * answered as an ended drag answers it, in the same step as none is taken from then on; the renders are interrupted
 * (the one running counted abandoned, its epoch over with the drag), the status ends, and the previews end on the last
 * one. Once.
 */
const finish = <S, A, R, E>(d: Drag<S, A, R, E>, over: Exit.Exit<void>) =>
  Effect.uninterruptible(Effect.gen(function*() {
    if (d.over !== undefined) return
    d.done = true
    yield* logThrown(d)
    d.over = over
    for (const asked of d.asked.splice(0)) asked.end(over)
    if (d.running !== undefined && d.trace !== undefined) Trace.abandoned(d.trace)
    yield* FiberHandle.clear(d.render)
    yield* FiberHandle.clear(d.timer)
    yield* TxRef.set(d.settling, "ended")
    yield* PubSub.end(d.previews, d.latest)
    if (d.trace !== undefined) Trace.ended(d.trace, Exit.isSuccess(over), d.epoch, d.ewma)
  }))

/** The first turn, the press's: traced, a pointer batch's turn, in its span if any. */
const pressed = <S, A, R, E>(d: Drag<S, A, R, E>) => {
  const trace = d.trace
  if (trace === undefined) return settle(d, false)
  const told = Effect.andThen(Effect.sync(() => Trace.pressed(trace, d.memory)), settle(d, false))
  return Trace.pointer(trace, d.pointerSeq, told)
}

/** The drag's turns: the press's, then an ask, else what its fibers posted, else the newest move, till it is over. */
const turns = <S, A, R, E>(d: Drag<S, A, R, E>) =>
  Effect.gen(function*() {
    const clock = yield* Clock.Clock
    d.slice = clock.monotonicTimeNanosUnsafe()
    yield* pressed(d)
    while (!d.done) {
      const asked = d.asked[0]
      const posted = d.posted[0]
      if (asked !== undefined) {
        // Answered before it is off the list: one whose turn dies is answered with the rest, by the drag's end.
        yield* asked.turn
        d.asked.shift()
      } else if (posted !== undefined) {
        d.posted.shift()
        yield* posted
      } else if (d.pending !== undefined) yield* moved(d)
      else {
        d.bell.closeUnsafe()
        yield* d.bell.await
        d.slice = clock.monotonicTimeNanosUnsafe()
      }
    }
  })

/**
 * The drag's life on its own fiber, told where a sink is in effect as it starts, and in a session's span where a tracer
 * that keeps spans is (both read once: its trace, `trace.ts`). A page's function that throws in a turn (`specAt`,
 * `keyOf` or `labelOf` keying a spec's states, a spec's own) ends the drag: the defect is logged, and every ask still
 * to be answered dies with it, never swallowed.
 */
const life = <S, A, R, E>(d: Drag<S, A, R, E>): Effect.Effect<void, never, R> =>
  Effect.withFiber((fiber) =>
    Trace.session(fiber, d.memory.part, (trace) => {
      d.trace = trace
      return turns(d).pipe(
        Effect.catchDefect((defect) =>
          Effect.andThen(
            Effect.logError("A drag's turn died: the drag ends", Cause.die(defect)),
            finish(d, Exit.die(defect))
          )
        ),
        Effect.ensuring(finish(d, Exit.void))
      )
    })
  )

/**
 * An ask of the drag's, answered by its turn, or as an ended drag answers it (`ended`, or the defect that ended it):
 * taken once it is made, whoever made it gone.
 */
const ask = <S, A, R, E, X>(d: Drag<S, A, R, E>, work: Effect.Effect<X, never, R>, ended: () => X): Effect.Effect<X> =>
  Effect.suspend(() => {
    if (d.over !== undefined) return Effect.map(d.over, ended)
    const reply = Deferred.makeUnsafe<X>()
    d.asked.push({
      turn: Effect.asVoid(Effect.flatMap(work, (x) => Deferred.succeed(reply, x))),
      end: (over) => Deferred.doneUnsafe(reply, Exit.map(over, ended))
    })
    return Effect.andThen(d.bell.open, Deferred.await(reply))
  })

const session = <S, A, R, E>(d: Drag<S, A, R, E>): Session<S, A> => {
  const settled = Effect.tx(Effect.flatMap(TxRef.get(d.settling), (s) => (s === "busy" ? Effect.txRetry : Effect.void)))
  return {
    spec: Effect.sync(() => d.spec),
    // The stream ends on the last preview, which an ended PubSub hands every take after the rest (`PubSub.end`); one
    // handed twice in a row (published, then handed again as the last) is read once.
    previews: Stream.takeUntil(Stream.fromPubSub(d.previews), (p) => d.over !== undefined && d.latest === p).pipe(
      Stream.changesWith((a, b) => a === b)
    ),
    latest: Effect.sync(() => d.latest),
    move: (sample) =>
      Effect.suspend(() => {
        d.pending = sample
        return Effect.asVoid(d.bell.open)
      }),
    rebase: (state, scene, options) =>
      ask(d, rebase(d, state, scene, options?.decide), () => ({
        held: heldOf(d.memory, d.latest),
        decision: ABORT,
        epoch: d.epoch
      })),
    towards: (from, direction, big) => towards(d.keyboard, from, direction, big === true),
    awaitSettled: Effect.andThen(ask(d, moved(d), Function.constVoid), settled),
    drop: Effect.flatten(ask(d, drop(d), () => Exit.succeed(Option.none<A>()))),
    cancel: ask(d, cancel(d), Function.constVoid)
  }
}

// ── A press ─────────────────────────────────────────────────────────────────────

/** A drag engine: what `Drag.start` is, over some kernel. */
export type Engine = <S, A, R, E>(
  target: Target<S, A, R, E>,
  options: StartOptions<S, A>
) => Effect.Effect<Session<S, A>, never, Scope.Scope | R>

/**
 * The check a state passes before it is shown: the target's own `apply`. An `apply` that throws refuses the state,
 * its defect kept in `thrown` for the drag to log: a page's defect is never swallowed.
 */
export const checkOf =
  <S, A, R, E>(target: Target<S, A, R, E>, thrown: Array<unknown>): Check<S, A> => (state, action) => {
    const applied = Result.try(() => target.apply(state, action))
    if (Result.isFailure(applied)) return void thrown.push(applied.failure)
    return Option.match(applied.success, { onNone: () => undefined, onSome: (next) => ({ next }) })
  }

const ZERO: Scene.Point = { x: 0, y: 0 }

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
        pointer: at,
        t: options.pointer.t,
        root: resolve(nodeOf(spec), target),
        check: checkOf(target, thrown),
        keep: options.keep ?? 8,
        grab,
        feel,
        solver,
        kernel,
        before: undefined,
        beforeKeys: [],
        chain: target.chain,
        heldAfter: target.heldAfter
      })
      const framed = framedOf(memory)
      // The press is a sample the pointer passed: the velocity's first, its coalesced points before it.
      const ring: Array<Sample> = []
      for (const c of options.pointer.coalesced ?? []) track(ring, c)
      track(ring, options.pointer)
      const stamp = { pointerSeq: options.pointer.seq, epoch: 0, velocity: ZERO, settled: false }
      const first = previewOf(memory, stamp, framed.scene)
      const d: Drag<S, A, R, E> = {
        asked: [],
        posted: [],
        pending: undefined,
        bell: yield* Latch.make(),
        previews: yield* PubSub.sliding<Preview<A>>({ capacity: 1, replay: 1 }),
        settling: yield* TxRef.make<Status>("busy"),
        render: yield* FiberHandle.make<void>(),
        timer: yield* FiberHandle.make<void>(),
        over: undefined,
        slice: 0n,
        keyboard: keyboardOf(memory, camera),
        spec,
        target,
        kernel,
        camera,
        pressScene: scene,
        respec: (model, sc, key) => target.specAt(model, sc, key, grabIn(sc, key, grab) ?? at),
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
        done: false,
        trace: undefined
      }
      yield* PubSub.publish(d.previews, first)
      // A fiber interrupted before its first turn ends nothing itself: the scope does, once it is stopped.
      yield* Effect.addFinalizer(() => finish(d, Exit.void))
      yield* Effect.forkIn(life(d), yield* Effect.scope)
      return session(d)
    })

/** The drag engine every caller gets. */
export const start: Engine = /*#__PURE__*/ makeEngine(defaultKernel)
