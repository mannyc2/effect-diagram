/**
 * The drag engine (`Drag.start`): one fiber renders the states behind the pointer, nearest first, in the kernel's
 * slices; a render the pointer has left behind is interrupted, and ending the drag interrupts all. The memory is
 * plain (`match.ts`, `land.ts`, `view.ts`); this module only schedules and publishes previews. What draws and checks a
 * state is the target's (`Drag.Target`), so the engine knows nothing of a diagram, nor of what its states are.
 */
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Cause from "effect/Cause"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Fiber from "effect/Fiber"
import * as Latch from "effect/Latch"
import * as Option from "effect/Option"
import type * as Scope from "effect/Scope"
import * as Stream from "effect/Stream"
import * as SubscriptionRef from "effect/SubscriptionRef"
import * as TxRef from "effect/TxRef"
import type { Choice, PointerSample, Preview, Session, StartOptions, Target } from "./dragTypes.ts"
import * as Land from "./land.ts"
import * as Match from "./match.ts"
import * as Memory from "./memory.ts"
import * as Nodes from "./nodes.ts"
import { Feel, VarySolver } from "./services.ts"
import * as View from "./view.ts"

type Point = Scene.Point

/** The check a state passes before it is shown: the target's own. */
export const checkOf = <S, A, R, E>(target: Target<S, A, R, E>): Memory.Check<S, A> => (state, action) =>
  Option.match(target.apply(state, action), { onNone: () => undefined, onSome: (to) => ({ next: to }) })

/** The grab of a press at `at`: a line's end where the target grabs the part by its ends, else a point in its box. */
export const grabAt = <S, A, R, E>(target: Target<S, A, R, E>, scene: Scene.Scene, part: string, at: Point) =>
  Memory.grabOf(scene, part, at, target.hasEnds?.(part) ?? false)

/** The spec a press at `at` drags, keyed: the target's (`Target.specAt`). */
export const keyedAt = <S, A, R, E>(
  target: Target<S, A, R, E>,
  state: S,
  scene: Scene.Scene,
  part: string,
  at: Point
): Nodes.Keyed<S, A> => Nodes.resolve(Nodes.nodeOf(target.specAt(state, scene, part, at)), target)

const ENDS: ReadonlyArray<Memory.Grab> = [{ _tag: "End", end: "from" }, { _tag: "End", end: "to" }]

/**
 * Every state a part's drags reach (`Drag.moves`): a line pressed at each end, as a board grabs it there, any other
 * part at its centre; each key once, in the keyboard's order.
 */
export const moves = <S, A, R, E>(
  target: Target<S, A, R, E>,
  state: S,
  scene: Scene.Scene,
  part: string
): ReadonlyArray<Choice<A>> => {
  const out = new Map<string, Choice<A>>()
  for (const press of (target.hasEnds?.(part) ?? false) ? ENDS : [Memory.CENTER_GRAB]) {
    const spec = keyedAt(target, state, scene, part, Memory.grabIn(scene, part, press) ?? { x: 0, y: 0 })
    for (const c of Nodes.reach(spec)) if (!out.has(c.key)) out.set(c.key, c)
  }
  return [...out.values()]
}

export interface Started<S, A> extends Session<S, A> {
  /** The plain memory, for the engine's tests. */
  readonly memory: () => Memory.Memory<S, A>
}

export interface StartInput<S, A, R, E> {
  readonly target: Target<S, A, R, E>
  readonly state: S
  readonly scene: Scene.Scene
  readonly part: string
  readonly at: Point
  readonly options?: Pick<StartOptions<S, A>, "keep" | "spec" | "zoom"> | undefined
  readonly drew?: (() => void) | undefined
}

const isPriority = <S, A>(mem: Memory.Memory<S, A>, job: Land.Job<S, A>): boolean => {
  if ("vary" in job || "blend" in job) return true
  const a = mem.shown.active
  return (a._tag === "Leaf" && a.leaf === job.leaf) ||
    (a._tag === "Blended" && (a.leaf === job.leaf || Array.some(a.weights, ([l]) => l === job.leaf)))
}

/** The pointer's velocity in px per ms: a least-squares line through the samples of the last 100 ms. */
const velocityOf = (samples: ReadonlyArray<{ readonly at: Point; readonly t: number }>): Point => {
  const last = samples[samples.length - 1]
  const before = samples[samples.length - 2]
  if (last === undefined || before === undefined || last.t - before.t > 40) return { x: 0, y: 0 }
  const recent = Array.filter(samples, (s) => last.t - s.t <= 100)
  const n = recent.length
  if (n < 2) return { x: 0, y: 0 }
  let [st, sx, sy] = [0, 0, 0]
  for (const s of recent) [st, sx, sy] = [st + s.t, sx + s.at.x, sy + s.at.y]
  const [mt, mx, my] = [st / n, sx / n, sy / n]
  let [tt, tx, ty] = [0, 0, 0]
  for (const s of recent) {
    const dt = s.t - mt
    ;[tt, tx, ty] = [tt + dt * dt, tx + dt * (s.at.x - mx), ty + dt * (s.at.y - my)]
  }
  return tt <= 0 ? { x: 0, y: 0 } : { x: tx / tt, y: ty / tt }
}

export const launch = <S, A, R, E>(
  input: StartInput<S, A, R, E>
): Effect.Effect<Started<S, A>, never, Scope.Scope | R> =>
  Effect.gen(function*() {
    const { at, drew, options, part, scene, state, target } = input
    const grab = grabAt(target, scene, part, at)
    const respec = (s: S, sc: Scene.Scene, key: string) =>
      keyedAt(target, s, sc, key, Memory.grabIn(sc, key, grab) ?? at)
    const check = checkOf(target)
    const feelScreen = yield* Feel
    const solver = yield* VarySolver
    const feel = Memory.feelAt({
      scale: 1,
      admit: feelScreen.admitPx,
      stickiness: feelScreen.stickinessPx,
      far: feelScreen.farPx,
      jitter: feelScreen.jitterPx,
      admitMs: feelScreen.admitMs
    }, options?.zoom ?? 1)
    // The spec for this press and scene, when the caller built it already (a board, testing the press).
    const written = options?.spec ?? target.specAt(state, scene, part, at)
    const root = Nodes.resolve(Nodes.nodeOf(written), target)
    const pressed = (s: S, sc: Scene.Scene, key: string, p: Point, r: Nodes.Keyed<S, A>) =>
      Match.press({
        model: s,
        scene: sc,
        part: key,
        at: p,
        root: r,
        check,
        keep: options?.keep,
        grab,
        blend: target.blend,
        chain: target.chain,
        heldAfter: target.heldAfter,
        feel,
        solver
      })
    let memory = pressed(state, scene, part, at, root)
    // The start a drop is checked from and a cancel goes back to: the press's, till an edit from elsewhere rebases it.
    let [origin, originScene] = [state, scene]
    let [seq, epoch] = [0, 0]
    let samples: Array<{ readonly at: Point; readonly t: number }> = []
    let velocity: Point = { x: 0, y: 0 }
    const previewNow = (): Preview<A> =>
      View.previewOf(memory, View.frame(memory), { pointerSeq: seq, epoch, velocity })
    const startPreview = previewNow()
    const ref = yield* SubscriptionRef.make<Preview<A>>(startPreview)
    const idleRef = yield* TxRef.make(false)
    const latch = yield* Latch.make(true)
    const scope = yield* Effect.scope
    const prefetchCap = Math.max(32, (options?.keep ?? 8) * 4)
    let prefetched = 0
    // A render runs on the rendering fiber, which this one forks below: it reads this fiber's services.
    const draw = (next: S): Effect.Effect<Scene.Scene, E, R> =>
      Effect.map(target.render(next, scene), (s) => (drew?.(), s))
    let inFlight: { readonly leaf: Memory.Leaf<S, A>; readonly fiber: Fiber.Fiber<Scene.Scene, E> } | undefined
    const show = Effect.suspend(() => SubscriptionRef.set(ref, previewNow()))
    const rebased = (next: Memory.Memory<S, A> | undefined): void => {
      if (next === undefined) return
      memory = next
      epoch++
    }
    const nextJob = (): Land.Job<S, A> | undefined => {
      const job = Land.next(memory)
      if (job === undefined) return undefined
      return isPriority(memory, job) || prefetched < prefetchCap ? job : undefined
    }
    /** A vary's solution drawn: its slope read off it, and shown if the vary is. */
    const renderVary = (job: Land.VaryJob<A>) =>
      Effect.gen(function*() {
        const mem = memory
        const r = check(mem.model, job.vary.node.state(job.params).action)
        if (r === undefined) {
          if (mem === memory) Land.landVary(memory, job.vary, job.params, undefined)
          return
        }
        const exit = yield* Effect.exit(draw(r.next))
        if (mem !== memory) return
        if (!Exit.isSuccess(exit)) {
          if (!Cause.hasInterruptsOnly(exit.cause)) Land.landVary(memory, job.vary, job.params, undefined)
          return
        }
        Land.landVary(memory, job.vary, job.params, exit.value)
        if (memory.shown.active._tag === "Vary" && memory.shown.active.vary === job.vary) yield* show
      })
    /** A blend by the join drawn: shown from now on if its `between` is; a refused or failed one is let go. */
    const renderBlend = (job: Land.BlendJob<A>) =>
      Effect.gen(function*() {
        const mem = memory
        const r = check(mem.model, job.choice.action)
        const exit = r === undefined ? undefined : yield* Effect.exit(draw(r.next))
        if (mem !== memory || (exit !== undefined && Exit.isFailure(exit) && Cause.hasInterruptsOnly(exit.cause))) {
          return
        }
        Land.landBlend(job.blend, job.choice, exit !== undefined && Exit.isSuccess(exit) ? exit.value : undefined)
        const active = memory.shown.active
        if (active._tag === "Blended" && active.blend === job.blend) yield* show
      })
    const renderOne = (job: Land.Job<S, A>) =>
      Effect.gen(function*() {
        if ("blend" in job) return yield* renderBlend(job)
        if ("vary" in job) return yield* renderVary(job)
        const mem = memory
        const leaf = job.leaf
        const priority = isPriority(mem, job)
        const next = Land.nextModel(mem, leaf)
        if (next === undefined) return Land.land(mem, leaf, undefined)
        // The check was a slice of its own: a frame may come before the render starts.
        yield* Effect.yieldNow
        if (mem !== memory) return
        const fiber = yield* Effect.forkChild(draw(next))
        inFlight = { leaf, fiber }
        const exit = yield* Effect.exit(Fiber.join(fiber)).pipe(
          Effect.ensuring(Effect.sync(() => {
            if (inFlight?.fiber === fiber) inFlight = undefined
          }))
        )
        if (mem !== memory) return
        if (!Exit.isSuccess(exit)) {
          // A failed render refuses the state: it is marked `Bad`, so the loop never spins on it.
          if (!Cause.hasInterruptsOnly(exit.cause)) Land.land(memory, leaf, undefined)
          return
        }
        if (!priority) prefetched++
        Land.land(memory, leaf, exit.value)
        const active = memory.shown.active
        if (active._tag === "Leaf" && active.leaf === leaf) {
          rebased(Land.switched(memory, respec))
          yield* show
        } else if (active._tag === "Blended" && Array.some(active.weights, ([l]) => l === leaf)) {
          yield* show
        }
      })
    const rendering = yield* Effect.forkScoped(Effect.gen(function*() {
      while (true) {
        const job = nextJob()
        if (job !== undefined) {
          yield* TxRef.set(idleRef, false)
          yield* renderOne(job)
          yield* Effect.yieldNow
          continue
        }
        latch.closeUnsafe()
        // Settled: the preview as the drag stands, every render landed, then the waiters let go.
        yield* show
        yield* TxRef.set(idleRef, true)
        yield* latch.await
      }
    }))
    // A render the pointer has left behind: a state far nearer is still waiting.
    const stale = (): Fiber.Fiber<Scene.Scene, E> | undefined => {
      const job = Land.next(memory)
      if (inFlight === undefined || job === undefined || !("leaf" in job) || job.leaf === inFlight.leaf) return
      return Land.distance(memory, inFlight.leaf) > 2 * Land.distance(memory, job.leaf) + memory.feel.far
        ? inFlight.fiber
        : undefined
    }
    const move = (sample: PointerSample): Effect.Effect<Preview<A>> =>
      Effect.gen(function*() {
        // A sample older than one matched already is late: it changes nothing.
        if (sample.seq < seq) return yield* SubscriptionRef.get(ref)
        seq = sample.seq
        const path = [...(sample.coalesced ?? []), { at: sample.at, t: sample.t }]
        samples = [...Array.filter(samples, (s) => sample.t - s.t <= 100), ...path]
        velocity = velocityOf(samples)
        prefetched = 0
        for (const p of path) Match.step(memory, p.at)
        rebased(Land.switched(memory, respec))
        const left = stale()
        if (left !== undefined) yield* Effect.forkIn(Fiber.interrupt(left), scope)
        yield* TxRef.set(idleRef, false)
        latch.openUnsafe()
        const preview = previewNow()
        yield* SubscriptionRef.set(ref, preview)
        return preview
      })
    const drop: Effect.Effect<Option.Option<A>> = Effect.gen(function*() {
      yield* Fiber.interrupt(rendering)
      const choice = View.frame(memory).choice
      // A vary's newest state, or a chained action, is checked whole; a discrete state was checked when first shown.
      return choice === undefined || check(origin, choice.action) === undefined
        ? Option.none()
        : Option.some(choice.action)
    })
    const cancel = Effect.gen(function*() {
      yield* Fiber.interrupt(rendering)
      // Exactly the start: the state untouched and the scene on screen, not a copy shifted by nothing.
      yield* SubscriptionRef.set(ref, {
        ...startPreview,
        pointerSeq: seq,
        choice: Option.none(),
        shown: Option.none(),
        scene: originScene,
        pointer: at
      })
    })
    const rebase = (next: S, nextScene: Scene.Scene): Effect.Effect<boolean> =>
      Effect.gen(function*() {
        const held = memory.part
        if (Memory.mainMark(nextScene, held) === undefined) return false
        const p = memory.pointer
        rebased(pressed(next, nextScene, held, p, keyedAt(target, next, nextScene, held, p)))
        ;[origin, originScene] = [next, nextScene]
        const left = inFlight?.fiber
        if (left !== undefined) yield* Effect.forkIn(Fiber.interrupt(left), scope)
        yield* TxRef.set(idleRef, false)
        latch.openUnsafe()
        yield* show
        return true
      })
    const awaitSettled = Effect.tx(Effect.flatMap(TxRef.get(idleRef), (idle) => idle ? Effect.void : Effect.txRetry))
    return {
      spec: written,
      previews: Stream.buffer(SubscriptionRef.changes(ref), { capacity: 1, strategy: "sliding" }),
      latest: SubscriptionRef.get(ref),
      move,
      towards: (from, direction, big) => Option.fromUndefinedOr(View.towards(memory, from, direction, big === true)),
      awaitSettled,
      drop,
      cancel,
      rebase,
      memory: () => memory
    }
  })
