/**
 * The drag engine (`Drag.start`): one fiber renders the states behind the pointer, nearest first, in the kernel's
 * slices; a render the pointer has left behind is interrupted, and ending the drag interrupts all. The memory is
 * plain (`drag.ts`); this module only schedules and publishes frames.
 */
import * as Cause from "effect/Cause"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Fiber from "effect/Fiber"
import * as Latch from "effect/Latch"
import * as Option from "effect/Option"
import * as Result from "effect/Result"
import type * as Scope from "effect/Scope"
import * as SubscriptionRef from "effect/SubscriptionRef"
import * as Diagram from "../../Diagram.ts"
import * as Part from "../../Part.ts"
import * as Patch from "../../Patch.ts"
import type * as Scene from "../../Scene.ts"
import type * as Text from "../../Text.ts"
import * as Core from "./drag.ts"
import * as Gen from "./dragGen.ts"
import type { Choice, Frame, Override, Session } from "./dragTypes.ts"

// Draggable and StartOptions name Diagram's types, so they live here, not in ./dragTypes.ts, which Diagram imports.

/** What a drag needs of a type: its Schema-free members and its catalog. A `Diagram.Diagram` is one. */
export interface Draggable<M> extends Diagram.Drawable<M> {
  readonly catalog: Part.Catalog
  /** The type's own drags; absent, `generated.all`. */
  readonly drag?: Override<M> | undefined
}

export interface StartOptions<M> {
  /** The draw's own options (look, width), since a scene records only its look's name. */
  readonly draw?: Diagram.DrawOptions | undefined
  /** A page's drags over the type's (`Board.Options.drag`). */
  readonly drag?: Override<M> | undefined
  /** Scenes kept beside the targets, the nearest the pointer; default 8. Targets are kept for every state. */
  readonly keep?: number | undefined
}

/** The check a state passes before it is shown: the diagram's own when it has a Schema, else the patch applies. */
export const checkOf = <M>(diagram: Draggable<M>): Core.Check<M> => {
  if (Diagram.isDiagram(diagram)) {
    const apply = Patch.apply(diagram)
    return (model, patch) => {
      const r = apply(model, patch)
      return Result.isSuccess(r) ? { next: r.success } : undefined
    }
  }
  return Gen.applies(diagram)
}

/** The spec for a part: the type's drags over the generated ones, then the page's over the type's. */
export const specFor =
  <M>(diagram: Draggable<M>, options: StartOptions<M> | undefined, grab: Core.Grab) =>
  (model: M, scene: Scene.Scene, key: string): Core.Node<M> => {
    const ref = Option.getOrUndefined(Part.fromKey(key))
    if (ref === undefined) return Core.nodeOf(Core.make({ _tag: "Closest", nodes: [], stickiness: 8 }))
    const g = Gen.generate(diagram, model, scene, ref, grab)
    const own = diagram.drag === undefined ? g.all : diagram.drag(g, model, ref)
    return Core.nodeOf(options?.drag === undefined ? own : options.drag({ ...g, all: own }, model, ref))
  }

/** The grab of a press at `at`: a line's end where the part's collection has ends, else a point in its box. */
export const grabAt = <M>(diagram: Draggable<M>, scene: Scene.Scene, part: Part.Ref, at: Scene.Point): Core.Grab =>
  Core.grabOf(scene, Part.key(part), at, Gen.hasEnds(diagram.catalog, part.collection))

export interface Started<M> extends Session<M> {
  /** The plain memory, for the feel laws and the engine's tests. */
  readonly memory: () => Core.Memory<M>
  /** No render running and none waiting within the current prefetch budget (for `TestSession`). */
  readonly idle: () => boolean
}

export interface StartInput<M> {
  readonly diagram: Draggable<M>
  readonly model: M
  readonly scene: Scene.Scene
  readonly part: Part.Ref
  readonly at: Scene.Point
  readonly options?: StartOptions<M> | undefined
  readonly built?: Core.Node<M> | undefined
  readonly drew?: (() => void) | undefined
}

const isPriority = <M>(mem: Core.Memory<M>, job: Core.Job<M>): boolean => {
  if ("vary" in job) return true
  const a = mem.shown.active
  return (a._tag === "Leaf" && a.leaf === job.leaf) ||
    (a._tag === "Blended" && (a.leaf === job.leaf || a.weights.some(([l]) => l === job.leaf)))
}

export const launch = <M>(input: StartInput<M>): Effect.Effect<Started<M>, never, Scope.Scope | Text.TextMetrics> =>
  Effect.gen(function*() {
    const { at, built, diagram, drew, model, options, part, scene } = input
    const key = Part.key(part)
    const grab = grabAt(diagram, scene, part, at)
    const respec = specFor(diagram, options, grab)
    const check = checkOf(diagram)
    // `built`: the spec for this press and scene, when the caller made it already (the board, testing the press).
    const root = built ?? respec(model, scene, key)
    let memory = Core.press({ model, scene, part: key, at, root, check, keep: options?.keep, grab })
    const startFrame = Core.frame(memory)
    const ref = yield* SubscriptionRef.make(startFrame)
    const latch = yield* Latch.make(true)
    const scope = yield* Effect.scope
    const services = yield* Effect.context<Text.TextMetrics>()
    const prefetchCap = Math.max(32, (options?.keep ?? 8) * 4)
    let prefetched = 0
    const draw = (next: M): Effect.Effect<Scene.Scene> =>
      Diagram.draw(diagram)(next, { width: scene.fit.given, previous: scene, ...options?.draw }).pipe(
        Effect.map((d) => (drew?.(), d.scene)),
        Effect.provideContext(services)
      )
    let inFlight: { readonly leaf: Core.Leaf<M>; readonly fiber: Fiber.Fiber<Scene.Scene> } | undefined
    const show = Effect.suspend(() => SubscriptionRef.set(ref, Core.frame(memory)))
    const nextJob = (): Core.Job<M> | undefined => {
      const job = Core.next(memory)
      if (job === undefined) return undefined
      return isPriority(memory, job) || prefetched < prefetchCap ? job : undefined
    }
    const renderOne = (job: Core.Job<M>) =>
      Effect.gen(function*() {
        const mem = memory
        if ("vary" in job) {
          const r = check(mem.model, job.vary.node.state(job.params).patch)
          if (r === undefined) {
            if (mem === memory) Core.landVary(memory, job.vary, job.params, undefined)
            return
          }
          const exit = yield* Effect.exit(draw(r.next))
          if (mem !== memory) return
          if (!Exit.isSuccess(exit)) {
            if (!Cause.hasInterruptsOnly(exit.cause)) Core.landVary(memory, job.vary, job.params, undefined)
            return
          }
          Core.landVary(memory, job.vary, job.params, exit.value)
          if (memory.shown.active._tag === "Vary" && memory.shown.active.vary === job.vary) yield* show
          return
        }
        const leaf = job.leaf
        const priority = isPriority(mem, job)
        const next = Core.nextModel(mem, leaf)
        if (next === undefined) return Core.land(mem, leaf, undefined)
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
          if (!Cause.hasInterruptsOnly(exit.cause)) Core.land(memory, leaf, undefined)
          return
        }
        if (!priority) prefetched++
        Core.land(memory, leaf, exit.value)
        const active = memory.shown.active
        if (active._tag === "Leaf" && active.leaf === leaf) {
          memory = Core.switched(memory, respec) ?? memory
          yield* show
        } else if (active._tag === "Blended" && active.weights.some(([l]) => l === leaf)) {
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
      const job = Core.next(memory)
      if (inFlight === undefined || job === undefined || !("leaf" in job) || job.leaf === inFlight.leaf) return
      return Core.distance(memory, inFlight.leaf) > 2 * Core.distance(memory, job.leaf) + 48
        ? inFlight.fiber
        : undefined
    }
    const move = (to: Scene.Point): Effect.Effect<Frame> =>
      Effect.gen(function*() {
        prefetched = 0
        Core.step(memory, to)
        memory = Core.switched(memory, respec) ?? memory
        const left = stale()
        if (left !== undefined) yield* Effect.forkIn(Fiber.interrupt(left), scope)
        latch.openUnsafe()
        const frame = Core.frame(memory)
        yield* SubscriptionRef.set(ref, frame)
        return frame
      })
    const drop: Effect.Effect<Choice | undefined> = Effect.gen(function*() {
      yield* Fiber.interrupt(rendering)
      const choice = Core.frame(memory).choice
      // A vary's newest state, or a switched patch, is checked whole; a discrete state was checked when first shown.
      return choice === undefined || check(model, choice.patch) === undefined ? undefined : choice
    })
    const cancel = Effect.gen(function*() {
      yield* Fiber.interrupt(rendering)
      // Exactly the start: the model untouched and the scene on screen, not a copy shifted by nothing.
      yield* SubscriptionRef.set(ref, { ...startFrame, choice: undefined, scene, pointer: at })
    })
    return {
      spec: Core.make(root),
      frame: ref,
      frames: SubscriptionRef.changes(ref),
      move,
      drop,
      cancel,
      memory: () => memory,
      idle: () => !busy && nextJob() === undefined
    }
  })

/** Positional entry kept for bench scripts and direct tests. */
export const start = <M>(
  ...args: readonly [Draggable<M>, M, Scene.Scene, Part.Ref, Scene.Point, StartOptions<M>?]
): Effect.Effect<Started<M>, never, Scope.Scope | Text.TextMetrics> =>
  launch({ diagram: args[0], model: args[1], scene: args[2], part: args[3], at: args[4], options: args[5] })
