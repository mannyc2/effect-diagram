/**
 * The drag engine (`Drag.start`): one fiber renders the states behind the pointer, nearest first, in the kernel's
 * slices; a render the pointer has left behind is interrupted, and ending the drag interrupts all. The memory is
 * plain (`match.ts`, `land.ts`, `view.ts`); this module only schedules and publishes frames. What draws and checks a
 * state is the target's (`Drag.Target`), so the engine knows nothing of a diagram.
 */
import * as Part from "@effect-diagram/doc/Part"
import type * as Scene from "@effect-diagram/scene/Scene"
import type * as Text from "@effect-diagram/text/Text"
import * as Array from "effect/Array"
import * as Cause from "effect/Cause"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Fiber from "effect/Fiber"
import * as Latch from "effect/Latch"
import * as Option from "effect/Option"
import type * as Scope from "effect/Scope"
import * as SubscriptionRef from "effect/SubscriptionRef"
import * as Catalog from "./catalog/generate.ts"
import type { Choice, Draggable, Frame, Press, Session, StartOptions, Target } from "./dragTypes.ts"
import * as Land from "./land.ts"
import * as Match from "./match.ts"
import * as Memory from "./memory.ts"
import * as Nodes from "./nodes.ts"
import * as View from "./view.ts"

/** The check a state passes before it is shown: the target's own. */
export const checkOf = <M>(target: Target<M>): Memory.Check<M> => (model, patch) => {
  const next = target.apply(model, patch)
  return Option.match(next, { onNone: () => undefined, onSome: (to) => ({ next: to }) })
}

/**
 * The spec for a part: the type's drags over the generated ones, then the page's over the type's, each told where the
 * part was pressed: at `at`, or where the grab sits on the scene (a drag gone on from a switch's state, a centre).
 */
export const specFor =
  <M>(diagram: Draggable<M>, options: StartOptions<M> | undefined, grab: Memory.Grab, at?: Scene.Point) =>
  (model: M, scene: Scene.Scene, key: string): Nodes.Node<M> => {
    const ref = Option.getOrUndefined(Part.fromKey(key))
    if (ref === undefined) return Nodes.nodeOf(Nodes.make({ _tag: "Closest", nodes: [], stickiness: 8 }))
    const g = Catalog.generate(diagram, model, scene, ref, grab)
    const press: Press = { at: at ?? Memory.grabIn(scene, key, grab) ?? { x: 0, y: 0 }, grab }
    const own = diagram.drag === undefined ? g.all : diagram.drag(g, model, ref, press)
    return Nodes.nodeOf(options?.drag === undefined ? own : options.drag({ ...g, all: own }, model, ref, press))
  }

/** The grab of a press at `at`: a line's end where the part's collection has ends, else a point in its box. */
export const grabAt = <M>(diagram: Draggable<M>, scene: Scene.Scene, part: Part.Ref, at: Scene.Point): Memory.Grab =>
  Memory.grabOf(scene, Part.key(part), at, Catalog.hasEnds(diagram.catalog, part.collection))

/** The spec a press at `at` drags (`Drag.specAt`): the grab there, then the drags `specFor` gives that grab. */
export const specAt = <M>(
  diagram: Draggable<M>,
  model: M,
  scene: Scene.Scene,
  part: Part.Ref,
  at: Scene.Point,
  options?: StartOptions<M>
): Nodes.Node<M> => specFor(diagram, options, grabAt(diagram, scene, part, at), at)(model, scene, Part.key(part))

const ENDS: ReadonlyArray<Memory.Grab> = [{ _tag: "End", end: "from" }, { _tag: "End", end: "to" }]

/**
 * Every state a part's drags reach (`Drag.moves`): a line pressed at each end, as a board grabs it there, any other
 * part at its centre; each key once, in the keyboard's order.
 */
export const moves = <M>(
  diagram: Draggable<M>,
  model: M,
  scene: Scene.Scene,
  part: Part.Ref,
  options?: StartOptions<M>
): ReadonlyArray<Choice> => {
  const key = Part.key(part)
  const out = new Map<string, Choice>()
  for (const press of Catalog.hasEnds(diagram.catalog, part.collection) ? ENDS : [Memory.CENTER_GRAB]) {
    const spec = specAt(diagram, model, scene, part, Memory.grabIn(scene, key, press) ?? { x: 0, y: 0 }, options)
    for (const c of Nodes.reach(spec)) if (!out.has(c.key)) out.set(c.key, c)
  }
  return [...out.values()]
}

export interface Started<M> extends Session<M> {
  /** The plain memory, for the feel laws and the engine's tests. */
  readonly memory: () => Memory.Memory<M>
}

export interface StartInput<M> {
  readonly target: Target<M>
  readonly model: M
  readonly scene: Scene.Scene
  readonly part: Part.Ref
  readonly at: Scene.Point
  readonly options?: StartOptions<M> | undefined
  readonly drew?: (() => void) | undefined
}

const isPriority = <M>(mem: Memory.Memory<M>, job: Land.Job<M>): boolean => {
  if ("vary" in job || "blend" in job) return true
  const a = mem.shown.active
  return (a._tag === "Leaf" && a.leaf === job.leaf) ||
    (a._tag === "Blended" && (a.leaf === job.leaf || Array.some(a.weights, ([l]) => l === job.leaf)))
}

export const launch = <M>(input: StartInput<M>): Effect.Effect<Started<M>, never, Scope.Scope | Text.TextMetrics> =>
  Effect.gen(function*() {
    const { at, drew, model, options, part, scene, target } = input
    const key = Part.key(part)
    const grab = grabAt(target, scene, part, at)
    const respec = specFor(target, options, grab)
    const check = checkOf(target)
    // The spec for this press and scene, when the caller built it already (a board, testing the press).
    const root = options?.spec === undefined
      ? specFor(target, options, grab, at)(model, scene, key)
      : Nodes.nodeOf(options.spec)
    let memory = Match.press({
      model,
      scene,
      part: key,
      at,
      root,
      check,
      keep: options?.keep,
      grab,
      blend: target.blend
    })
    const startFrame = View.frame(memory)
    const ref = yield* SubscriptionRef.make(startFrame)
    const latch = yield* Latch.make(true)
    const scope = yield* Effect.scope
    const prefetchCap = Math.max(32, (options?.keep ?? 8) * 4)
    let prefetched = 0
    // A render runs on the rendering fiber, which this one forks below: it measures with this fiber's TextMetrics.
    const draw = (next: M): Effect.Effect<Scene.Scene, never, Text.TextMetrics> =>
      Effect.map(target.render(next, scene), (s) => (drew?.(), s))
    let inFlight: { readonly leaf: Memory.Leaf<M>; readonly fiber: Fiber.Fiber<Scene.Scene> } | undefined
    const show = Effect.suspend(() => SubscriptionRef.set(ref, View.frame(memory)))
    const nextJob = (): Land.Job<M> | undefined => {
      const job = Land.next(memory)
      if (job === undefined) return undefined
      return isPriority(memory, job) || prefetched < prefetchCap ? job : undefined
    }
    /** A vary's solution drawn: its slope read off it, and shown if the vary is. */
    const renderVary = (job: Land.VaryJob) =>
      Effect.gen(function*() {
        const mem = memory
        const r = check(mem.model, job.vary.node.state(job.params).patch)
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
    const renderBlend = (job: Land.BlendJob) =>
      Effect.gen(function*() {
        const mem = memory
        const r = check(mem.model, job.choice.patch)
        const exit = r === undefined ? undefined : yield* Effect.exit(draw(r.next))
        if (mem !== memory || (exit !== undefined && Exit.isFailure(exit) && Cause.hasInterruptsOnly(exit.cause))) {
          return
        }
        Land.landBlend(job.blend, job.choice, exit !== undefined && Exit.isSuccess(exit) ? exit.value : undefined)
        const active = memory.shown.active
        if (active._tag === "Blended" && active.blend === job.blend) yield* show
      })
    const renderOne = (job: Land.Job<M>) =>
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
          // Non-interrupt draw defects mark the leaf `Bad` so the loop never spins forever at 100% CPU.
          if (!Cause.hasInterruptsOnly(exit.cause)) Land.land(memory, leaf, undefined)
          return
        }
        if (!priority) prefetched++
        Land.land(memory, leaf, exit.value)
        const active = memory.shown.active
        if (active._tag === "Leaf" && active.leaf === leaf) {
          memory = Land.switched(memory, respec) ?? memory
          yield* show
        } else if (active._tag === "Blended" && Array.some(active.weights, ([l]) => l === leaf)) {
          yield* show
        }
      })
    let busy = false
    const rendering = yield* Effect.forkScoped(Effect.gen(function*() {
      while (true) {
        const job = nextJob()
        if (job !== undefined) {
          busy = true
          yield* Effect.ensuring(
            renderOne(job),
            Effect.sync(() => {
              busy = false
            })
          )
          yield* Effect.yieldNow
          continue
        }
        latch.closeUnsafe()
        yield* latch.await
      }
    }))
    // A render the pointer has left behind: a state far nearer is still waiting.
    const stale = (): Fiber.Fiber<Scene.Scene> | undefined => {
      const job = Land.next(memory)
      if (inFlight === undefined || job === undefined || !("leaf" in job) || job.leaf === inFlight.leaf) return
      return Land.distance(memory, inFlight.leaf) > 2 * Land.distance(memory, job.leaf) + 48
        ? inFlight.fiber
        : undefined
    }
    const move = (to: Scene.Point): Effect.Effect<Frame> =>
      Effect.gen(function*() {
        prefetched = 0
        Match.step(memory, to)
        memory = Land.switched(memory, respec) ?? memory
        const left = stale()
        if (left !== undefined) yield* Effect.forkIn(Fiber.interrupt(left), scope)
        latch.openUnsafe()
        const frame = View.frame(memory)
        yield* SubscriptionRef.set(ref, frame)
        return frame
      })
    const drop: Effect.Effect<Choice | undefined> = Effect.gen(function*() {
      yield* Fiber.interrupt(rendering)
      const choice = View.frame(memory).choice
      // A vary's newest state, or a switched patch, is checked whole; a discrete state was checked when first shown.
      return choice === undefined || check(model, choice.patch) === undefined ? undefined : choice
    })
    const cancel = Effect.gen(function*() {
      yield* Fiber.interrupt(rendering)
      // Exactly the start: the model untouched and the scene on screen, not a copy shifted by nothing.
      yield* SubscriptionRef.set(ref, { ...startFrame, choice: undefined, scene, pointer: at })
    })
    return {
      spec: Nodes.make(root),
      frame: ref,
      frames: SubscriptionRef.changes(ref),
      move,
      towards: (from, direction, big) => View.towards(memory, from, direction, big === true),
      drop,
      cancel,
      memory: () => memory,
      idle: () => !busy && nextJob() === undefined
    }
  })

/** Positional entry kept for bench scripts and direct tests. */
export const start = <M>(
  ...args: readonly [Target<M>, M, Scene.Scene, Part.Ref, Scene.Point, StartOptions<M>?]
): Effect.Effect<Started<M>, never, Scope.Scope | Text.TextMetrics> =>
  launch({ target: args[0], model: args[1], scene: args[2], part: args[3], at: args[4], options: args[5] })
