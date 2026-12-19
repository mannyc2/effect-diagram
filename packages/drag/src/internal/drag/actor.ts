/**
 * The drag's actor (spec 04 §3.1): one fiber owns the kernel's memory, and each turn takes a command before anything
 * else (drop, cancel, rebase, a sync), then a landed render, then the newest move. A render runs on a fiber of its own
 * and posts its result, stamped with the epoch it started in, to the actor's mailbox: a result of an older epoch is
 * discarded, as a render let go is interrupted without waiting for its end (`FiberHandle`), which may come after the
 * next one's, or be a landing where it cannot be interrupted. One render runs at a time, nearest the pointer first; a newer, more urgent one interrupts it only where
 * the cost model allows (never with under a frame left or past half done, and never where the newer one, at what
 * renders cost, would land over 100 ms after the last landing: so under steady movement a render lands at least every
 * 100 ms). Previews go out on a sliding PubSub stamped with the sample they answer, the epoch and the match's id; the
 * status `awaitSettled` waits on is written only when it changes: busy while a render runs or waits. After a rebase
 * the scene on screen stays till the new epoch's own comes in, and then what the edit moved eases there (`reflow.ts`)
 * on the drag's time: the newest sample's `t`, run on by the `Clock` since it was handled, so that a reflow goes on
 * while the pointer sends nothing, and on the samples' time alone where the clock stands still (as the feel laws run
 * it). A timer posts the actor a tick a frame meanwhile; the reflow holds nothing unsettled. Where a sink
 * (`Observe.Current`) is in effect as the actor starts, what the session does is told to it, and where a tracer that
 * keeps spans is, the session, each pointer batch and each render are spans (`trace.ts`); with neither, each such site
 * is one comparison.
 */
import type * as Camera from "@effect-diagram/scene/Camera"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Cause from "effect/Cause"
import * as Clock from "effect/Clock"
import * as Data from "effect/Data"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import type * as Fiber from "effect/Fiber"
import * as FiberHandle from "effect/FiberHandle"
import * as Option from "effect/Option"
import * as PubSub from "effect/PubSub"
import * as Queue from "effect/Queue"
import * as Ref from "effect/Ref"
import * as Result from "effect/Result"
import * as TxRef from "effect/TxRef"
import type { Held, PointerSample, Preview, Rebased, RebaseDecision, Spec, Target } from "./dragTypes.ts"
import { heldGlides, restTill, step } from "./glide.ts"
import { FRAME_MS, type Kernel, type Status } from "./kernel.ts"
import { type Frame, type Job, land, landBlend, landVary, matchJob, next, nextModel, switched } from "./land.ts"
import { activeLeaf } from "./match.ts"
import { grabIn, huddled, hyp, mainMark, type Memory, type OnScreen } from "./memory.ts"
import type { Keys } from "./nodes.ts"
import { heldOf, rebased, regenerated } from "./rebase.ts"
import { holdOf, keptGrabOf, movesOutside, progressOf, type Reflow, reflowed } from "./reflow.ts"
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
  toScene
} from "./view.ts"

type Point = Scene.Point

/** What a session asks of its actor, each with the deferred it is answered on. */
export type Command<S, A> =
  | { readonly _tag: "Drop"; readonly reply: Deferred.Deferred<Option.Option<A>> }
  | { readonly _tag: "Cancel"; readonly reply: Deferred.Deferred<void> }
  | {
    readonly _tag: "Rebase"
    readonly state: S
    readonly scene: Scene.Scene
    readonly decide: ((held: Held<A>) => RebaseDecision) | undefined
    readonly reply: Deferred.Deferred<Rebased<A>>
  }
  | { readonly _tag: "Sync"; readonly reply: Deferred.Deferred<void> }

/** A render's result, posted by its fiber: the job, the epoch it started in, and how it went. */
export interface Landed<S, A> {
  readonly _tag: "Landed"
  readonly id: number
  readonly epoch: number
  readonly job: Job<S, A>
  readonly startedAt: number
  readonly exit: Exit.Exit<Scene.Scene, unknown>
}

/** A frame of a reflow, posted by its timer. */
export interface Tick {
  readonly _tag: "Tick"
}

/** What the actor's fibers post it. */
export type Posted<S, A> = Landed<S, A> | Tick

/** `Command` over the drag's state and action, for its matchers. */
interface CommandDef extends Data.TaggedEnum.WithGenerics<2> {
  readonly taggedEnum: Command<this["A"], this["B"]>
}

/** A command, told apart by tag. */
const { $match: matchCommand } = /*#__PURE__*/ Data.taggedEnum<CommandDef>()

/** `Posted` over the drag's state and action, for its matchers. */
interface PostedDef extends Data.TaggedEnum.WithGenerics<2> {
  readonly taggedEnum: Posted<this["A"], this["B"]>
}

/** What a fiber posted, told apart by tag. */
const { $is: isPosted, $match: matchPosted } = /*#__PURE__*/ Data.taggedEnum<PostedDef>()

/** A render's result. */
const isLanded = /*#__PURE__*/ isPosted("Landed")

/** Everything the actor and its session share: queues in, previews and status out. */
export interface Channels<S, A> {
  readonly moves: Queue.Queue<PointerSample>
  readonly commands: Queue.Queue<Command<S, A>>
  readonly mailbox: Queue.Queue<Posted<S, A>>
  /** Rung after every offer to the queues above: the actor sleeps on it when they are empty. */
  readonly bell: Queue.Queue<void>
  readonly previews: PubSub.PubSub<Preview<A>>
  readonly latest: Ref.Ref<Preview<A>>
  /** The last preview of all, once the drag is over: the previews stream ends on it. */
  readonly final: Ref.Ref<Option.Option<Preview<A>>>
  readonly keyboard: Ref.Ref<Keyboard>
  readonly spec: Ref.Ref<Spec<S, A>>
  readonly status: TxRef.TxRef<Status>
  /** The render running: one run over another interrupts it, and the session's scope ends it and any still ending. */
  readonly render: FiberHandle.FiberHandle<void>
  /** The timer (`ticker`), while one runs. */
  readonly timer: FiberHandle.FiberHandle<void>
  /** The defect a page's function threw in a turn, which ended the drag: every command after it dies with it. */
  readonly died: Ref.Ref<Option.Option<unknown>>
}

interface Running<S, A> {
  readonly id: number
  readonly job: Job<S, A>
  readonly startedAt: number
  readonly fiber: Fiber.Fiber<void>
}

/** The actor's own state: the kernel's memory and what the session stamps its previews with. Its fiber's alone. */
export interface Actor<S, A, R, E> {
  readonly target: Target<S, A, R, E>
  readonly kernel: Kernel
  readonly camera: Camera.Camera
  /** The scene the drag was pressed on. */
  readonly pressScene: Scene.Scene
  /** The spec the target gives a chained state. */
  readonly respec: (model: S, scene: Scene.Scene, part: string) => Spec<S, A>
  readonly keys: Keys<A>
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
  /** The command being answered, if any: an ended drag answers it in its stead. */
  current: Command<S, A> | undefined
  done: boolean
  /** The session's trace, where a sink or a tracer that keeps spans was in effect as the actor started (`trace.ts`). */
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

const emit = <S, A, R, E>(actor: Actor<S, A, R, E>, ch: Channels<S, A>, preview: Preview<A>) =>
  Effect.gen(function*() {
    actor.latest = preview
    yield* Ref.set(ch.latest, preview)
    yield* Ref.set(ch.keyboard, keyboardOf(actor.memory, actor.camera))
    yield* PubSub.publish(ch.previews, preview)
  })

/** The drag's time, ms: the newest sample's `t`, run on by the `Clock` since it was handled; never back. */
const dragNow = <S, A, R, E>(actor: Actor<S, A, R, E>): Effect.Effect<number> =>
  Effect.map(Clock.currentTimeMillis, (now) => Math.max(actor.memory.t, actor.sampleT + now - actor.sampleClock))

/** The frame the memory shows, the scene a rebase keeps standing in for one still to land, a reflow's where it runs. */
const show = <S, A, R, E>(actor: Actor<S, A, R, E>, ch: Channels<S, A>, settled: boolean) =>
  Effect.gen(function*() {
    const framed = framedOf(actor.memory, actor.kept)
    actor.onScreen = onScreenOf(actor.memory, framed)
    const r = actor.reflow
    const scene = r === undefined
      ? framed.scene
      : reflowed(r.from, framed.scene, framed.part, progressOf(r, yield* dragNow(actor)))
    actor.framed = scene
    const stamp = { pointerSeq: actor.pointerSeq, epoch: actor.epoch, velocity: actor.velocity, settled }
    yield* emit(actor, ch, previewOf(actor.memory, stamp, scene))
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
const mayInterrupt = <S, A, R, E>(actor: Actor<S, A, R, E>, job: Job<S, A>, now: number): boolean => {
  const r = actor.running
  if (r === undefined) return true
  if (!wanted(actor.memory, job) || wanted(actor.memory, r.job) || actor.ewma === undefined) return false
  return actor.kernel.interrupts(now - r.startedAt, actor.ewma, now - actor.landedAt)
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

const launch = <S, A, R, E>(actor: Actor<S, A, R, E>, ch: Channels<S, A>, job: Job<S, A>, state: S) =>
  Effect.gen(function*() {
    const id = actor.nextId++
    const epoch = actor.epoch
    const from = actor.kernel.drawFrom(actor.pressScene, actor.memory.scene)
    const startedAt = yield* Clock.currentTimeMillis
    const post = (exit: Exit.Exit<Scene.Scene, E>) =>
      Effect.andThen(
        Queue.offer(ch.mailbox, { _tag: "Landed", id, epoch, job, startedAt, exit }),
        Queue.offer(ch.bell, undefined)
      )
    // A render that throws when asked, before it is an effect, dies in its own fiber: refused, never the actor's end.
    const drawn = Effect.suspend(() => actor.target.render(state, from))
    const trace = actor.trace
    const spanned = trace === undefined ? drawn : Trace.render(trace, drawn, id, epoch, job._tag)
    const render = Effect.asVoid(Effect.flatMap(Effect.exit(spanned), post))
    const fiber = yield* FiberHandle.run(ch.render, render)
    actor.running = { id, job, startedAt, fiber }
  })

/** A render started where none runs (or one that gives way), the next nearest the pointer. */
const schedule = <S, A, R, E>(actor: Actor<S, A, R, E>, ch: Channels<S, A>): Effect.Effect<void, never, R> =>
  Effect.gen(function*() {
    while (!actor.done) {
      const job = next(actor.memory, actor.running?.job)
      if (job === undefined) return
      if (actor.running !== undefined) {
        const now = yield* Clock.currentTimeMillis
        if (!mayInterrupt(actor, job, now)) return
        if (actor.trace !== undefined) Trace.preempted(actor.trace, actor.running.id, now - actor.running.startedAt)
        yield* letGo(actor.running.fiber)
        actor.running = undefined
      }
      const state = modelOf(actor.memory, job)
      // A state the target refuses is out, and the next is tried.
      if (state === undefined) landJob(actor.memory, job, undefined)
      else return yield* launch(actor, ch, job, state)
    }
  })

const writeStatus = <S, A, R, E>(actor: Actor<S, A, R, E>, ch: Channels<S, A>, status: Status) =>
  Effect.suspend(() => {
    if (!actor.kernel.writeStatus(actor.status, status)) return Effect.void
    actor.status = status
    return TxRef.set(ch.status, status)
  })

/** The timer: a tick posted to the actor every `TICK_MS` of the `Clock`, till the actor stops it. */
const ticker = <S, A>(ch: Channels<S, A>): Effect.Effect<void> =>
  Effect.forever(
    Effect.andThen(
      Effect.sleep(TICK_MS),
      Effect.andThen(Queue.offer(ch.mailbox, { _tag: "Tick" }), Queue.offer(ch.bell, undefined))
    )
  )

/** The timer runs while a render fades in, a reflow is under way or a vary's held part glides, and only then. */
const ticking = <S, A, R, E>(actor: Actor<S, A, R, E>, ch: Channels<S, A>) =>
  Effect.gen(function*() {
    const m = actor.memory
    const wanted = actor.reflow !== undefined || m.display !== undefined || heldGlides(m)
    if (wanted && actor.ticker === undefined) actor.ticker = yield* FiberHandle.run(ch.timer, ticker(ch))
    const stale = actor.ticker
    if (wanted || stale === undefined) return
    actor.ticker = undefined
    yield* letGo(stale)
  })

/**
 * The time the pointer has rested with no sample, paid as tremor pays: once no sample has come for over a frame (a
 * pointer that sends samples is paid by them, its travel or its tremor), up to the drag's time now.
 */
const rested = <S, A, R, E>(actor: Actor<S, A, R, E>) =>
  Effect.map(dragNow(actor), (now) => {
    if (now - actor.sampleT > FRAME_MS) restTill(actor.memory, now)
  })

/**
 * A landing that changed the render the match draws fades it in over the scene on screen, or shows at once
 * (`landingFade`); not while a rebase keeps its scene (the reflow eases that).
 */
const fadeIn = <S, A, R, E>(actor: Actor<S, A, R, E>, before: Scene.Scene | undefined, still: boolean): void => {
  const m = actor.memory
  const after = drawnRender(m)
  if (!actor.kernel.fadeIn || actor.kept !== undefined || after === undefined || after === before) return
  const [diag, travel, from] = [m.feel.fade / m.feel.scale, actor.travel / m.feel.scale, actor.travelFrom]
  actor.travel = 0
  actor.travelFrom = m.pointer
  m.display = landingFade(m, actor.onScreen, { before, after, fading: m.display, travel, from, still, diag })
}

/**
 * Whether the pointer is at rest: its newest three samples all within half the jitter of each other (a walk passing
 * through, however short its steps, leaves them), or none came for a frame.
 */
const atRest = <S, A, R, E>(actor: Actor<S, A, R, E>) =>
  Effect.map(
    dragNow(actor),
    (now) =>
      (actor.recent.length === 3 && huddled(actor.recent, actor.memory.feel.jitter / 2)) ||
      now - actor.sampleT > FRAME_MS
  )

/**
 * After a rebase, once the new epoch's own scene comes in (a render of what is shown landed, or the start shown): the
 * kept scene let go, the held part kept where it was on it (`Memory.hold`, law 14(a)), and where the edit moved a mark
 * the drag does not hold, a reflow from the scene on screen begun.
 */
const reflowIn = <S, A, R, E>(actor: Actor<S, A, R, E>) =>
  Effect.gen(function*() {
    if (actor.kept === undefined) return
    const framed = framedOf(actor.memory, actor.kept)
    if (framed.standIn) return
    actor.kept = undefined
    actor.memory.display = undefined
    actor.memory.hold = holdOf(actor.keptGrab, grabIn(framed.scene, framed.part, actor.memory.grab))
    if (!movesOutside(actor.framed, framed.scene, framed.part)) return
    actor.reflow = { from: actor.framed, startedAt: yield* dragNow(actor) }
    if (actor.trace !== undefined) Trace.reflowed(actor.trace, "begin", actor.epoch, 0)
  })

/** The defects `apply` threw since the last turn ended, each refusing its state: logged, never swallowed. */
const logThrown = <S, A, R, E>(actor: Actor<S, A, R, E>) =>
  Effect.suspend(() =>
    Effect.forEach(
      actor.thrown.splice(0),
      (defect) => Effect.logError("A drag's apply threw: its state is refused", Cause.die(defect)),
      { concurrency: 1, discard: true }
    )
  )

/**
 * The end of a turn: a render started where none runs, a reflow begun or, its time up, ended, the timer running while
 * a fade, a reflow or a held part's glide is under way, the preview where asked (or settledness changed), the status:
 * settled once no render runs or waits. What `apply` threw meanwhile is logged.
 */
const settle = <S, A, R, E>(actor: Actor<S, A, R, E>, ch: Channels<S, A>, publish: boolean) =>
  Effect.gen(function*() {
    yield* schedule(actor, ch)
    yield* reflowIn(actor)
    const r = actor.reflow
    if (r !== undefined && progressOf(r, yield* dragNow(actor)) >= 1) {
      actor.reflow = undefined
      if (actor.trace !== undefined) Trace.reflowed(actor.trace, "end", actor.epoch, 1)
    }
    yield* ticking(actor, ch)
    const status: Status = actor.running === undefined ? "settled" : "busy"
    if (publish || actor.latest.settled !== (status === "settled")) yield* show(actor, ch, status === "settled")
    yield* writeStatus(actor, ch, status)
    yield* logThrown(actor)
  })

/** A frame of a fade, a reflow or a glide: the rest paid, drawn further along on the drag's time, or where it goes. */
const ticked = <S, A, R, E>(actor: Actor<S, A, R, E>, ch: Channels<S, A>) =>
  actor.ticker === undefined ? Effect.void : Effect.andThen(rested(actor), settle(actor, ch, true))

/** The render running belongs to an epoch that is over: interrupted, its result discarded when it posts. */
const abandon = <S, A, R, E>(actor: Actor<S, A, R, E>) =>
  Effect.suspend(() => {
    const running = actor.running
    actor.running = undefined
    if (running !== undefined && actor.trace !== undefined) Trace.abandoned(actor.trace)
    return running === undefined ? Effect.void : letGo(running.fiber)
  })

/** Where the shown state is a switch drawn (or the spec chains), the drag goes on from it, in a new epoch. */
const switchIfShown = <S, A, R, E>(actor: Actor<S, A, R, E>, ch: Channels<S, A>) =>
  Effect.gen(function*() {
    const sw = switched(actor.memory, actor.stack, actor.respec, actor.keys)
    if (sw === undefined) return
    actor.memory = sw.memory
    actor.stack = sw.stack
    actor.epoch++
    yield* Ref.set(ch.spec, sw.spec)
    yield* abandon(actor)
  })

const take = <S, A, R, E>(actor: Actor<S, A, R, E>, ch: Channels<S, A>, sample: PointerSample) =>
  Effect.gen(function*() {
    // A sample older than one handled already is late: it changes nothing.
    if (!(sample.seq >= actor.lastSeq)) return
    actor.lastSeq = sample.seq
    for (const c of sample.coalesced ?? []) track(actor.ring, c)
    track(actor.ring, sample)
    actor.velocity = velocityOf(actor.ring)
    const from = actor.memory.pointer
    const trace = actor.trace
    if (trace !== undefined) Trace.before(trace, actor.memory)
    const passed = actor.kernel.matched(sample)
    for (const p of passed) step(actor.memory, toScene(actor.camera, p.at), p.t)
    actor.recent = [...actor.recent.slice(-2), actor.memory.pointer]
    actor.travel += actor.kernel.admission(hyp(actor.memory.pointer, from), actor.memory.feel.admit)
    actor.sampleT = actor.memory.t
    actor.sampleClock = yield* Clock.currentTimeMillis
    actor.pointerSeq = actor.kernel.pointerSeq(sample, actor.pointerSeq)
    if (trace !== undefined) Trace.moved(trace, actor.memory, passed.length, actor.ewma)
    yield* switchIfShown(actor, ch)
    yield* settle(actor, ch, true)
  })

/** The newest move taken: traced, a pointer batch's turn, in its span if any (a late sample, none). Made as it runs. */
const moved = <S, A, R, E>(actor: Actor<S, A, R, E>, ch: Channels<S, A>, sample: PointerSample) => {
  const trace = actor.trace
  return trace === undefined || !(sample.seq >= actor.lastSeq)
    ? take(actor, ch, sample)
    : Trace.pointer(trace, sample.seq, take(actor, ch, sample))
}

const landed = <S, A, R, E>(actor: Actor<S, A, R, E>, ch: Channels<S, A>, msg: Landed<S, A>) =>
  Effect.gen(function*() {
    const now = yield* Clock.currentTimeMillis
    if (actor.running?.id === msg.id) actor.running = undefined
    const interrupted = Exit.isFailure(msg.exit) && Cause.hasInterruptsOnly(msg.exit.cause)
    // A page's defect is never swallowed: a render that died refuses its state (a failure is a refusal), and is logged.
    if (Exit.isFailure(msg.exit) && Cause.hasDies(msg.exit.cause)) {
      yield* Effect.logError("A drag's render died: its state is refused", msg.exit.cause)
    }
    if (!interrupted) {
      const cost = now - msg.startedAt
      actor.ewma = actor.ewma === undefined ? cost : actor.ewma + EWMA_ALPHA * (cost - actor.ewma)
      actor.landedAt = now
    }
    if (actor.trace !== undefined) {
      const how = interrupted
        ? "interrupted"
        : msg.epoch !== actor.epoch
        ? "discarded"
        : Exit.isSuccess(msg.exit)
        ? "landed"
        : "refused"
      Trace.posted(actor.trace, msg.id, how, actor.ewma)
    }
    // A render of an epoch that is over is discarded; an interrupted one refuses nothing.
    if (msg.epoch !== actor.epoch || interrupted) return yield* settle(actor, ch, false)
    yield* rested(actor)
    const [before, still] = [drawnRender(actor.memory), yield* atRest(actor)]
    landJob(actor.memory, msg.job, Exit.isSuccess(msg.exit) ? msg.exit.value : undefined)
    fadeIn(actor, before, still)
    yield* switchIfShown(actor, ch)
    yield* settle(actor, ch, true)
  })

/** The newest move not taken yet, taken now: a drop lands on it, a sync answers after it. */
const pendingMove = <S, A, R, E>(actor: Actor<S, A, R, E>, ch: Channels<S, A>) =>
  Effect.flatMap(
    Queue.poll(ch.moves),
    (move) => Option.match(move, { onNone: () => Effect.void, onSome: (sample) => moved(actor, ch, sample) })
  )

/** The start, exactly: the scene the drag goes back to, nothing chosen, nothing shown. */
const startPreview = <S, A, R, E>(actor: Actor<S, A, R, E>, scene: Scene.Scene): Preview<A> => ({
  ...actor.latest,
  matchId: "",
  choice: Option.none(),
  shown: Option.none(),
  continuous: false,
  scene,
  settled: true
})

const rebase = <S, A, R, E>(
  actor: Actor<S, A, R, E>,
  ch: Channels<S, A>,
  cmd: Extract<Command<S, A>, { readonly _tag: "Rebase" }>
) =>
  Effect.gen(function*() {
    const m = actor.memory
    const held = heldOf(m, actor.latest)
    const decision: RebaseDecision = mainMark(cmd.scene, m.part) === undefined
      ? ABORT
      : (cmd.decide?.(held) ?? { _tag: "Regenerate" })
    // The decision is traced before what it causes (a reflow, a render), so the trace reads in the order it happened.
    if (isAbort(decision)) {
      if (actor.trace !== undefined) Trace.rebased(actor.trace, decision._tag, actor.epoch, held.choices.length)
      yield* emit(actor, ch, startPreview(actor, cmd.scene))
      actor.done = true
    } else {
      // Where the held part's grabbed point is on screen, under the pointer: the drag keeps it there (law 14(a)).
      actor.keptGrab = keptGrabOf(m, actor.framed, framedOf(m, actor.kept).part)
      // A regenerated spec is asked at the drag's grab in the edit's scene, as a chained state's is.
      const respec = () =>
        actor.kernel.regrab
          ? actor.respec(cmd.state, cmd.scene, m.part)
          : actor.target.specAt(cmd.state, cmd.scene, m.part, m.pointer)
      actor.memory = isRegenerate(decision)
        ? regenerated(m, cmd.state, cmd.scene, respec(), actor.keys)
        : rebased(m, cmd.state, cmd.scene, decision.keep)
      if (isRegenerate(decision)) actor.stack = []
      actor.origin = { state: cmd.state, scene: cmd.scene }
      actor.epoch++
      if (actor.trace !== undefined) Trace.rebased(actor.trace, decision._tag, actor.epoch, held.choices.length)
      // The scene on screen stays till the new epoch's own comes in; a reflow under way stops where it is.
      if (actor.kernel.reflow) actor.kept = actor.framed
      if (actor.trace !== undefined && actor.reflow !== undefined) {
        Trace.reflowed(actor.trace, "cut", actor.epoch - 1, progressOf(actor.reflow, yield* dragNow(actor)))
      }
      actor.reflow = undefined
      yield* abandon(actor)
      yield* settle(actor, ch, true)
    }
    yield* Deferred.succeed(cmd.reply, { held, decision, epoch: actor.epoch })
  })

/** A drop lands on the latest preview's choice, the newest move taken first, checked from the start by `apply`. */
const drop = <S, A, R, E>(actor: Actor<S, A, R, E>, choice: Option.Option<A>): Option.Option<A> =>
  Option.filter(choice, (action) => Option.isSome(actor.target.apply(actor.origin.state, action)))

/** A drop: the newest move taken, the drag ended, and its choice applied from the start (`drop`), for its caller. */
const dropCommand = <S, A, R, E>(
  actor: Actor<S, A, R, E>,
  ch: Channels<S, A>,
  cmd: Extract<Command<S, A>, { readonly _tag: "Drop" }>
) =>
  Effect.gen(function*() {
    yield* pendingMove(actor, ch)
    const choice = Option.map(Option.fromUndefinedOr(choiceOf(actor.memory)), (c) => c.action)
    actor.done = true
    // An apply that throws at the drop ends the drag, the drop dying with the defect for its caller.
    const dropped = Result.try(() => drop(actor, choice))
    if (actor.trace !== undefined) {
      const applied = Result.isSuccess(dropped) && Option.isSome(dropped.success)
      Trace.dropped(actor.trace, actor.memory, actor.ewma, applied)
      if (Result.isFailure(dropped)) Trace.died(actor.trace)
    }
    yield* Deferred.done(
      cmd.reply,
      Result.isSuccess(dropped) ? Exit.succeed(dropped.success) : Exit.die(dropped.failure)
    )
  })

const command = <S, A, R, E>(actor: Actor<S, A, R, E>, ch: Channels<S, A>, cmd: Command<S, A>) =>
  Effect.gen(function*() {
    actor.current = cmd
    yield* matchCommand(cmd, {
      Drop: (c) => dropCommand(actor, ch, c),
      Cancel: (c) =>
        Effect.gen(function*() {
          if (actor.trace !== undefined) Trace.cancelled(actor.trace, actor.memory, actor.ewma)
          yield* emit(actor, ch, startPreview(actor, actor.origin.scene))
          actor.done = true
          yield* Deferred.succeed(c.reply, undefined)
        }),
      Rebase: (c) => rebase(actor, ch, c),
      Sync: (c) => Effect.andThen(pendingMove(actor, ch), Deferred.succeed(c.reply, undefined))
    })
    actor.current = undefined
  })

/** What an ended drag answers a command it will never take: no drop, nothing kept. */
const answerEnded = <S, A, R, E>(
  actor: Actor<S, A, R, E>,
  cmd: Command<S, A>,
  died: Exit.Exit<never> | undefined
): void => {
  const ended = (reply: Deferred.Deferred<void>) => void Deferred.doneUnsafe(reply, died ?? Exit.void)
  matchCommand(cmd, {
    Drop: (c) => void Deferred.doneUnsafe(c.reply, died ?? Exit.succeed(Option.none())),
    Cancel: (c) => ended(c.reply),
    Sync: (c) => ended(c.reply),
    Rebase: (c) => {
      if (died !== undefined) return void Deferred.doneUnsafe(c.reply, died)
      const rebased: Rebased<A> = { held: heldOf(actor.memory, actor.latest), decision: ABORT, epoch: actor.epoch }
      return void Deferred.doneUnsafe(c.reply, Exit.succeed(rebased))
    }
  })
}

/**
 * The drag over (dropped, cancelled, aborted, or its scope closed): every command still waiting is answered as an
 * ended drag answers it, in one step with closing the queues so none slips in between; the renders are interrupted
 * (the one running counted abandoned, its epoch over with the drag), the status ends, and the previews end on the last
 * one.
 */
const finish = <S, A, R, E>(actor: Actor<S, A, R, E>, ch: Channels<S, A>) =>
  Effect.gen(function*() {
    actor.done = true
    yield* logThrown(actor)
    const died = Option.getOrUndefined(Option.map(yield* Ref.get(ch.died), Exit.die))
    yield* Effect.sync(() => {
      if (actor.current !== undefined) answerEnded(actor, actor.current, died)
      for (
        let e = Queue.takeUnsafe(ch.commands);
        e !== undefined && Exit.isSuccess(e);
        e = Queue.takeUnsafe(ch.commands)
      ) {
        answerEnded(actor, e.value, died)
      }
      Queue.shutdownUnsafe(ch.commands)
      Queue.shutdownUnsafe(ch.moves)
      Queue.shutdownUnsafe(ch.mailbox)
      Queue.shutdownUnsafe(ch.bell)
      if (actor.running !== undefined && actor.trace !== undefined) Trace.abandoned(actor.trace)
    })
    yield* FiberHandle.clear(ch.render)
    yield* FiberHandle.clear(ch.timer)
    yield* TxRef.set(ch.status, "ended")
    yield* Ref.set(ch.final, Option.some(actor.latest))
    yield* PubSub.end(ch.previews, actor.latest)
    if (actor.trace !== undefined) Trace.ended(actor.trace, died === undefined, actor.epoch, actor.ewma)
  })

/** The first turn, the press's: traced, a pointer batch's turn, in its span if any. */
const pressed = <S, A, R, E>(actor: Actor<S, A, R, E>, ch: Channels<S, A>) => {
  const trace = actor.trace
  if (trace === undefined) return settle(actor, ch, false)
  return Trace.pointer(
    trace,
    actor.pointerSeq,
    Effect.andThen(Effect.sync(() => Trace.pressed(trace, actor.memory)), settle(actor, ch, false))
  )
}

/** The actor's life: its first turn, then a command, a landed render or the newest move a turn, till the drag is over. */
const life = <S, A, R, E>(actor: Actor<S, A, R, E>, ch: Channels<S, A>): Effect.Effect<void, never, R> =>
  Effect.gen(function*() {
    const clock = yield* Clock.Clock
    let sliceStart = clock.monotonicTimeNanosUnsafe()
    yield* pressed(actor, ch)
    while (!actor.done) {
      const cmd = yield* Queue.poll(ch.commands)
      if (Option.isSome(cmd)) {
        yield* command(actor, ch, cmd.value)
        continue
      }
      const posted = yield* Queue.poll(ch.mailbox)
      if (Option.isSome(posted)) {
        // Fast renders (< Kernel.Budget.sliceMs) finish synchronously inside FiberHandle.run and post straight back
        // without parking on ch.bell; yield before starting the next landed render once a slice has elapsed.
        if (isLanded(posted.value) && clock.monotonicTimeNanosUnsafe() - sliceStart >= SLICE_NS) {
          yield* Effect.yieldNow
          sliceStart = clock.monotonicTimeNanosUnsafe()
        }
        yield* matchPosted(posted.value, { Tick: () => ticked(actor, ch), Landed: (l) => landed(actor, ch, l) })
        continue
      }
      const move = yield* Queue.poll(ch.moves)
      if (Option.isSome(move)) {
        yield* moved(actor, ch, move.value)
        continue
      }
      yield* Queue.take(ch.bell)
      sliceStart = clock.monotonicTimeNanosUnsafe()
    }
  }).pipe(
    // A page's function that throws in a turn (specAt, keyOf or labelOf keying a spec's states, a spec's own) ends the
    // drag: the defect is logged, and every command still to be answered dies with it, never swallowed.
    Effect.catchDefect((defect) =>
      Effect.andThen(
        Effect.logError("A drag's turn died: the drag ends", Cause.die(defect)),
        Ref.set(ch.died, Option.some(defect))
      )
    ),
    Effect.ensuring(finish(actor, ch))
  )

/**
 * The actor's life, told where a sink is in effect as it starts, and in a session's span where a tracer that keeps spans
 * is (both read once: the actor's trace, `trace.ts`).
 */
export const run = <S, A, R, E>(actor: Actor<S, A, R, E>, ch: Channels<S, A>): Effect.Effect<void, never, R> =>
  Effect.withFiber((fiber) =>
    Trace.session(fiber, actor.memory.part, (trace) => {
      actor.trace = trace
      return life(actor, ch)
    })
  )
