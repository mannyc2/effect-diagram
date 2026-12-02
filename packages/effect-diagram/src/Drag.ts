/**
 * One drag algebra (U-drag-algebra, after Dragology: Horowitz, Blinn and Heer, UIST 2026). Primitives (`fixed`,
 * `vary`, `dropTarget`), combinators over how zones and distance are derived (`closest`, `between`, `whenFar`,
 * `switchToStateAndFollow`) and modifiers (`withFloating`, `withSnapRadius`, `onDrop`, `during`, `withChaining`,
 * `withDropTransition`, `withBranchTransition`). Distance is read from rendered states: a state's target is where
 * the grabbed point sits when that state is drawn.
 *
 * The catalog's drags are specs in the algebra (`generate`), each state with a guess read from the scene on screen.
 * The engine (`start`) matches the first frames against the guesses and draws the states behind the pointer,
 * nearest first; each landed render is admitted at the pointer's pace, so nothing jumps when one lands.
 *
 * Effect where it adds value: the renderer fiber, its interruption, the frame's SubscriptionRef and Stream. The
 * specs, the match, the glide, the blend and the solve are plain (`internal/drag.ts`).
 *
 * @since 1.0.0
 */
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Fiber from "effect/Fiber"
import { dual } from "effect/Function"
import * as Latch from "effect/Latch"
import * as Option from "effect/Option"
import type * as Pipeable from "effect/Pipeable"
import * as Result from "effect/Result"
import type * as Scope from "effect/Scope"
import type * as Stream from "effect/Stream"
import * as SubscriptionRef from "effect/SubscriptionRef"
import * as Diagram from "./Diagram.ts"
import * as Core from "./internal/drag.ts"
import * as Gen from "./internal/dragGen.ts"
import * as Part from "./Part.ts"
import * as Patch from "./Patch.ts"
import type * as Scene from "./Scene.ts"
import type * as Text from "./Text.ts"

/** `end`: a line's end moves to another part. `custom`: a state an author wrote. */
export type Gesture = Core.Gesture

/** One reachable state: what a drop there does. */
export type Choice = Core.Choice

export const SpecTypeId = Core.SpecTypeId
export type SpecTypeId = typeof SpecTypeId

/** A drag's states and how the pointer is matched to them. Plain data; pipe it through the modifiers. */
export interface Spec<M> extends Pipeable.Pipeable {
  readonly [SpecTypeId]: (model: M) => M
}

/** A type's or a page's own drags, from the generated ones. */
export interface Override<M> {
  (generated: Generated<M>, model: M, part: Part.Ref): Spec<M>
}

/** What a drag needs of a type: its Schema-free members and its catalog. A `Diagram.Diagram` is one. */
export interface Draggable<M> extends Diagram.Drawable<M> {
  readonly catalog: Part.Catalog
  readonly drag?: Override<M> | undefined
}

const core = <M>(spec: Spec<M>): Core.Spec => spec as unknown as Core.Spec
const typed = <M>(spec: Core.Spec): Spec<M> => spec as unknown as Spec<M>

/** One state; `guess` is where its target is expected before its render lands. */
export const fixed = <M>(state: Choice, options?: { readonly guess?: Scene.Point | undefined }): Spec<M> =>
  typed(Core.make({ _tag: "Fixed", state, guess: options?.guess }))

/** A continuous family of states whose numbers the drag solves so the grabbed point sits under the pointer. */
export const vary = <M>(options: {
  readonly params: ReadonlyArray<number>
  readonly state: (params: ReadonlyArray<number>) => Choice
  readonly constraint?: ((params: ReadonlyArray<number>) => ReadonlyArray<number>) | undefined
  readonly guess?: ((params: ReadonlyArray<number>) => Scene.Point) | undefined
  readonly step?: ReadonlyArray<number> | undefined
}): Spec<M> =>
  typed(Core.make({
    _tag: "Vary",
    params: options.params,
    state: options.state,
    constraint: options.constraint,
    guess: options.guess,
    step: options.step
  }))

/** One state while the pointer is inside `zone`, as that state draws it (or as the scene on screen does). */
export const dropTarget = <M>(
  zone: string,
  state: Choice,
  options?: { readonly in?: "state" | "start" | undefined }
): Spec<M> => typed(Core.make({ _tag: "DropTarget", zone, state, in: options?.in ?? "state" }))

/** The spec whose target is nearest; the one shown keeps winning until another is `stickiness` px nearer. */
export const closest = <M>(
  specs: ReadonlyArray<Spec<M>>,
  options?: { readonly stickiness?: number | undefined }
): Spec<M> => typed(Core.make({ _tag: "Closest", specs: specs.map(core), stickiness: options?.stickiness ?? 8 }))

/** A blend of states weighted by inverse distance to the power `sharpness`; a drop lands on the heaviest. */
export const between = <M>(
  specs: ReadonlyArray<Spec<M>>,
  options?: { readonly sharpness?: number | undefined }
): Spec<M> => typed(Core.make({ _tag: "Between", specs: specs.map(core), sharpness: options?.sharpness ?? 2 }))

/** `background` while the pointer is more than `gap` px from the spec's nearest target. */
export const whenFar: {
  <M>(background: Spec<M>, options?: { readonly gap?: number | undefined }): (self: Spec<M>) => Spec<M>
  <M>(self: Spec<M>, background: Spec<M>, options?: { readonly gap?: number | undefined }): Spec<M>
} = dual(
  (args) => args.length >= 2 && Core.SpecTypeId in (args[1] as object),
  <M>(self: Spec<M>, background: Spec<M>, options?: { readonly gap?: number | undefined }): Spec<M> =>
    typed(Core.make({ _tag: "WhenFar", spec: core(self), background: core(background), gap: options?.gap ?? 48 }))
)

/** When the drag reaches `state` it goes on from there, with the spec `follow(model)`. */
export const switchToStateAndFollow = <M>(state: Choice, follow: (model: M) => Spec<M>): Spec<M> =>
  typed(Core.make({ _tag: "Switch", state, follow: (m) => core(follow(m as M)) }))

/** The grabbed part drawn at the pointer over the state behind it. */
export const withFloating = <M>(self: Spec<M>): Spec<M> =>
  typed(Core.make({ _tag: "Floating", spec: core(self), snap: undefined }))

/** Within `radius` px of the winning state's target, a floating part snaps to its place. */
export const withSnapRadius: {
  (radius: number): <M>(self: Spec<M>) => Spec<M>
  <M>(self: Spec<M>, radius: number): Spec<M>
} = dual(2, <M>(self: Spec<M>, radius: number): Spec<M> => {
  const s = core(self)
  return typed(Core.make(s._tag === "Floating" ? { ...s, snap: radius } : { _tag: "Floating", spec: s, snap: radius }))
})

/** Maps the state a drop lands on; still checked when it lands. */
export const onDrop: {
  <M>(f: (choice: Choice, model: M) => Choice): (self: Spec<M>) => Spec<M>
  <M>(self: Spec<M>, f: (choice: Choice, model: M) => Choice): Spec<M>
} = dual(
  2,
  <M>(self: Spec<M>, f: (choice: Choice, model: M) => Choice): Spec<M> =>
    typed(Core.make({ _tag: "OnDrop", spec: core(self), f: (c, m) => f(c, m as M) }))
)

/** Maps what the drag shows, never what a drop does. */
export const during: {
  <M>(f: (scene: Scene.Scene, frame: Frame) => Scene.Scene): (self: Spec<M>) => Spec<M>
  <M>(self: Spec<M>, f: (scene: Scene.Scene, frame: Frame) => Scene.Scene): Spec<M>
} = dual(
  2,
  <M>(self: Spec<M>, f: (scene: Scene.Scene, frame: Frame) => Scene.Scene): Spec<M> =>
    typed(Core.make({ _tag: "During", spec: core(self), f: (s, fr) => f(s, fr as Frame) }))
)

/** Each fixed state the drag reaches becomes the start, with the spec generated again from there. */
export const withChaining = <M>(self: Spec<M>): Spec<M> => typed(Core.make({ _tag: "Chaining", spec: core(self) }))

const transition = (which: "drop" | "branch") =>
  dual(
    2,
    <M>(self: Spec<M>, options: unknown): Spec<M> =>
      typed(Core.make({ _tag: "Transition", spec: core(self), which, options }))
  )

/** How the drop and a change of state play; the states are unchanged. */
export const withDropTransition: {
  (options: unknown): <M>(self: Spec<M>) => Spec<M>
  <M>(self: Spec<M>, options: unknown): Spec<M>
} = transition("drop")
export const withBranchTransition: {
  (options: unknown): <M>(self: Spec<M>) => Spec<M>
  <M>(self: Spec<M>, options: unknown): Spec<M>
} = transition("branch")

/** A part's drags from the catalog, one spec per gesture it has. */
export interface Generated<M> {
  readonly stay: Spec<M>
  readonly into: Spec<M> | undefined
  readonly order: Spec<M> | undefined
  readonly move: Spec<M> | undefined
  readonly value: Spec<M> | undefined
  readonly end: Spec<M> | undefined
  readonly all: Spec<M>
}

const generated = <M>(
  catalog: Part.Catalog,
  model: M,
  scene: Scene.Scene,
  part: Part.Ref,
  grab: Core.Grab,
  honors: ReadonlyArray<string>
): Generated<M> => Gen.generate(catalog, model, scene, part, grab, honors) as unknown as Generated<M>

/** What the engine that drew `scene` honours, so a generated move offers only what that engine can meet. */
const honorsOf = (
  diagram: { readonly engines: ReadonlyArray<{ readonly name: string; readonly honors: ReadonlyArray<string> }> },
  scene: Scene.Scene
): ReadonlyArray<string> => diagram.engines.find((e) => e.name === scene.engine)?.honors ?? []

/** A part's generated drags on the scene on screen, grabbed at its middle. Plain. */
export const generate = <M>(diagram: Draggable<M>) => (model: M, scene: Scene.Scene, part: Part.Ref): Generated<M> =>
  generated(diagram.catalog, model, scene, part, { u: 0.5, v: 0.5, end: undefined }, honorsOf(diagram, scene))

/** Every state a spec reaches, in the order the keyboard offers them. Plain. */
export const reach = <M>(spec: Spec<M>): ReadonlyArray<Choice> => Core.reach(core(spec))

/** What a drag shows on one frame. */
export type Frame = Core.Frame

/** A drag in progress. */
export interface Session<M> {
  readonly spec: Spec<M>
  readonly frame: SubscriptionRef.SubscriptionRef<Frame>
  readonly frames: Stream.Stream<Frame>
  readonly move: (at: Scene.Point) => Effect.Effect<Frame>
  readonly drop: Effect.Effect<Choice | undefined>
  readonly cancel: Effect.Effect<void>
  /** The plain memory, for the feel laws (spike only). */
  readonly memory: () => Core.Memory
}

export interface StartOptions<M> {
  readonly draw?: Diagram.DrawOptions | undefined
  readonly drag?: Override<M> | undefined
  readonly keep?: number | undefined
}

/** The check a state passes before it is shown: the diagram's own when it has a Schema, else the patch applies. */
export const checkOf = <M>(diagram: Draggable<M>): Core.Check =>
  Diagram.isDiagram(diagram)
    ? (model, patch) => {
      const r = Patch.apply(diagram)(model, patch)
      return Result.isSuccess(r) ? { next: r.success } : undefined
    }
    : Core.applies(diagram.catalog)

/** The spec for a part: the type's drags over the generated ones, then the page's over the type's. */
export const specFor =
  <M>(diagram: Draggable<M>, options: StartOptions<M> | undefined, grab: Core.Grab) =>
  (model: unknown, scene: Scene.Scene, key: string): Core.Spec => {
    const ref = Option.getOrThrow(Part.fromKey(key))
    const g = generated(diagram.catalog, model as M, scene, ref, grab, honorsOf(diagram, scene))
    const own = diagram.drag === undefined ? g.all : diagram.drag(g, model as M, ref)
    return core(options?.drag === undefined ? own : options.drag({ ...g, all: own }, model as M, ref))
  }

/**
 * Starts a drag of `part` grabbed at `at`. The first frame is matched against the guesses; the renders run behind
 * the pointer, nearest first, each admitted at the pointer's pace, until every state is drawn or the drag ends.
 */
export const start = <M>(diagram: Draggable<M>) =>
(
  model: M,
  scene: Scene.Scene,
  part: Part.Ref,
  at: Scene.Point,
  options?: StartOptions<M>
): Effect.Effect<Session<M>, never, Scope.Scope | Text.TextMetrics> =>
  Effect.gen(function*() {
    const key = Part.key(part)
    const grab = Core.grabOf(scene, key, at)
    const respec = specFor(diagram, options, grab)
    const check = checkOf(diagram)
    const spec = respec(model, scene, key)
    let memory = Core.press({ model, scene, part: key, at, spec, check, keep: options?.keep, grab })
    const startFrame = Core.frame(memory)
    const ref = yield* SubscriptionRef.make(startFrame)
    const latch = yield* Latch.make(true)
    const services = yield* Effect.context<Text.TextMetrics>()
    const draw = (next: unknown): Effect.Effect<Scene.Scene> =>
      Diagram.draw(diagram)(next as M, { width: scene.fit.given, previous: scene, ...options?.draw }).pipe(
        Effect.map((d) => d.scene),
        Effect.provideContext(services)
      )
    let inFlight: { readonly leaf: Core.Leaf; readonly fiber: Fiber.Fiber<Scene.Scene> } | undefined
    const show = Effect.suspend(() => SubscriptionRef.set(ref, Core.frame(memory)))
    const renderer = Effect.gen(function*() {
      while (true) {
        const job = Core.next(memory)
        if (job === undefined) {
          latch.closeUnsafe()
          yield* latch.await
          continue
        }
        const mem = memory
        if ("vary" in job) {
          const v = job.vary
          const params = v.wanted!
          const r = check(mem.model, v.node.state(params).patch)
          if (r === undefined) {
            if (v.wanted === params) v.wanted = undefined
            continue
          }
          const drawn = yield* draw(r.next)
          if (mem !== memory) continue
          Core.landVary(memory, v, params, drawn)
          if (memory.shown.vary === v) yield* show
          continue
        }
        const leaf = job.leaf
        const next = Core.nextModel(mem, leaf)
        if (next === undefined) {
          Core.land(mem, leaf, undefined)
          continue
        }
        const fiber = yield* Effect.forkChild(draw(next))
        inFlight = { leaf, fiber }
        const exit = yield* Effect.exit(Fiber.join(fiber))
        inFlight = undefined
        if (mem !== memory || !Exit.isSuccess(exit)) continue
        Core.land(memory, leaf, exit.value)
        const shown = memory.shown
        if (shown.leaf === leaf && shown.weights === undefined) {
          const switched = Core.switched(memory, respec)
          if (switched !== undefined) memory = switched
          yield* show
        }
      }
    })
    const rendering = yield* Effect.forkScoped(renderer)
    // A render the pointer has left behind: a state far nearer is still waiting.
    const stale = (): boolean => {
      if (inFlight === undefined) return false
      const job = Core.next(memory)
      if (job === undefined || !("leaf" in job) || job.leaf === inFlight.leaf) return false
      const far = Core.gapOf(inFlight.leaf, memory.pointer)
      const near = Core.gapOf(job.leaf, memory.pointer)
      return far > 2 * near + 48
    }
    const move = (to: Scene.Point): Effect.Effect<Frame> =>
      Effect.gen(function*() {
        Core.step(memory, to)
        const switched = Core.switched(memory, respec)
        if (switched !== undefined) memory = switched
        if (stale()) yield* Effect.forkDetach(Fiber.interrupt(inFlight!.fiber))
        latch.openUnsafe()
        const frame = Core.frame(memory)
        yield* SubscriptionRef.set(ref, frame)
        return frame
      })
    const drop = Effect.gen(function*() {
      yield* Fiber.interrupt(rendering)
      const frame = Core.frame(memory)
      const choice = frame.choice
      if (choice === undefined) return undefined
      // A vary's newest state, or a chained patch, is checked whole; a discrete state was checked when first shown.
      return check(model, choice.patch) === undefined ? undefined : choice
    })
    const cancel = Effect.gen(function*() {
      yield* Fiber.interrupt(rendering)
      // Exactly the start: the model untouched and the scene on screen, not a copy shifted by nothing.
      yield* SubscriptionRef.set(ref, { ...startFrame, choice: undefined, scene, pointer: at })
    })
    return {
      spec: typed<M>(spec),
      frame: ref,
      frames: SubscriptionRef.changes(ref),
      move,
      drop,
      cancel,
      memory: () => memory
    }
  })
