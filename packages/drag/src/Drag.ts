/**
 * One drag algebra (U-drag-algebra, after Dragology: Horowitz, Blinn and Heer, UIST 2026), over any state. A spec
 * (`Spec<S, A>`) says which actions a drag of a state `S` can reach and how the pointer is matched to them:
 *
 * - primitives: `state` and `fixed` (one action), `vary` (a continuous family the pointer solves for), `dropTarget`
 *   (one action while the pointer is inside a mark);
 * - combinators, over how zones and distance are derived: `closest`, `between`, `whenFar`, `switchToStateAndFollow`,
 *   and `custom`, an operator of one's own;
 * - modifiers: `withFloating`, `withSnapRadius`, `onDrop`, `onDropModel`, `during`, `withChaining`,
 *   `withDropTransition`, `withBranchTransition`.
 *
 * Distance is read from rendered states, as in the paper: an action's target is where the grabbed point sits when the
 * state it makes is drawn. Reflow (a list that grows when an item joins it) and nested zones come out right by
 * construction, with no zone geometry written per kind of state.
 *
 * What a drag drags is a `Target<S, A, R, E>`: how an action applies to a state, how a state draws, and which spec a
 * press drags. A widget's target is a few lines (`target`); a diagram's is `Diagram.dragTarget` in
 * `@effect-diagram/core`, whose generated drags (`Diagram.generate`) are specs in this algebra. The drag knows nothing
 * of parts, patches, layouts or text: a target that measures text asks for `TextMetrics` in its own `R`.
 *
 * The engine (`start`) renders the states optimistically:
 *
 * - The first frames draw nothing. Every state carries a guess of its target where its spec gives one.
 * - Behind the pointer a fiber draws the states, nearest the pointer first, in the kernel's slices so no frame waits.
 *   A render the pointer has left behind is interrupted; ending the drag interrupts all.
 * - The pointer pays for every change: a target read from a render glides from its guess at most as far as the
 *   pointer travels (a third of the admission per sample at most, so a flick never lands a render whole), and a
 *   newly drawn state's weight in a blend fades in the same way. Nothing the drag shows moves while the pointer is
 *   still, nor under hand tremor (`Feel`'s `jitterPx`).
 *
 * The feel's distances are screen px (`Feel`, a reference with Dragology's defaults), divided by the camera's zoom
 * (`StartOptions.zoom`), so a drag feels the same at every zoom. A `vary` is solved by `VarySolver`: damped least
 * squares by default (`layerLevenbergMarquardt`), or derivative-free (`layerCobyla`). The feel laws are checked over
 * the previews alone by `DragTesting.feel`, for any target and either solver.
 *
 * @since 1.0.0
 */
import type * as Transition from "@effect-diagram/morph/Transition"
import type * as Script from "@effect-diagram/motion/Script"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import { dual } from "effect/Function"
import * as Option from "effect/Option"
import type * as Scope from "effect/Scope"
import type * as Stream from "effect/Stream"
import * as Clock from "./internal/drag/clock.ts"
import type {
  Grab,
  PointerSample,
  Preview,
  Session,
  Spec,
  StartOptions,
  Target,
  Written
} from "./internal/drag/dragTypes.ts"
import * as Engine from "./internal/drag/engine.ts"
import * as Memory from "./internal/drag/memory.ts"
import * as Nodes from "./internal/drag/nodes.ts"

export { SpecTypeId } from "./internal/drag/dragTypes.ts"
export type {
  Grab,
  Played,
  PointerSample,
  Press,
  Preview,
  Session,
  Spec,
  StartOptions,
  Target
} from "./internal/drag/dragTypes.ts"
export type { CustomView } from "./internal/drag/nodes.ts"
export {
  Feel,
  layerCobyla,
  layerFeel,
  layerLevenbergMarquardt,
  tolerance,
  VarySolver
} from "./internal/drag/services.ts"
export type { FeelConfig, VaryProblem, VarySolverService } from "./internal/drag/services.ts"

const node = Nodes.nodeOf
/** Whether a value is a drag spec: it carries the spec brand (`SpecTypeId`). Total: any value may be asked. */
export const isSpec = (u: unknown): u is Spec<unknown, unknown> => Nodes.isSpec(u)

/** The words a state goes by: its key (one state per key) and its label, where the target's own would not do. */
export interface Words {
  readonly key?: string | undefined
  readonly label?: string | undefined
}

const written = <A>(action: A, words?: Words): Written<A> => ({ action, key: words?.key, label: words?.label })

/**
 * One action: its target is where the grabbed point sits when the state it makes is drawn; `guess`, where it is
 * expected till then.
 */
export const fixed = <S, A>(action: A, options?: Words & { readonly guess?: Scene.Point | undefined }): Spec<S, A> =>
  Nodes.make({ _tag: "Fixed", state: written(action, options), guess: options?.guess })

/** One next state, the action being the state itself: `fixed` where a drag's actions are its states. */
export const state = <S>(next: S, options?: Words & { readonly guess?: Scene.Point | undefined }): Spec<S, S> =>
  fixed<S, S>(next, options)

/** A `vary`'s numbers, the action they make, and how the drag solves them. */
export interface VaryOptions<A> {
  readonly params: ReadonlyArray<number>
  /** The action some numbers make. */
  readonly action: (params: ReadonlyArray<number>) => A
  /** Constraints, each met where it is at most `tolerance` (numbers held at an edge slide along it). */
  readonly constraints?: ReadonlyArray<(params: ReadonlyArray<number>) => number> | undefined
  /** The grabbed point for some numbers, when it is known without drawing (a pinned node sits at its pin). */
  readonly guess?: ((params: ReadonlyArray<number>) => Scene.Point) | undefined
  /** The keyboard's nudge per number; default 8 (40 with Shift). */
  readonly step?: ReadonlyArray<number> | undefined
  /** The words some numbers' state goes by, where the target's own would not do. */
  readonly words?: ((params: ReadonlyArray<number>) => Words) | undefined
}

/**
 * A continuous family of actions whose numbers the drag solves each frame so the grabbed point sits under the
 * pointer, within `constraints`: by `VarySolver` on `guess`, corrected by the last landed render, or with no `guess`
 * on the slope read from landed renders (Broyden), each number first nudged by its step. With no constraint the
 * target's `apply` stands in: a solution it refuses keeps the numbers before it, so a drop is one it takes.
 */
export const vary = <S, A = S>(options: VaryOptions<A>): Spec<S, A> => {
  const { action, constraints, words } = options
  return Nodes.make({
    _tag: "Vary",
    params: options.params,
    state: (q) => written(action(q), words?.(q)),
    constraint: constraints === undefined || constraints.length === 0
      ? undefined
      : (q) => Array.map(constraints, (c) => c(q)),
    guess: options.guess,
    step: options.step
  })
}

/** One action while the pointer is inside `zone` as its state draws it, or as the scene on screen does (`start`). */
export const dropTarget = <S, A = S>(
  zone: string,
  action: A,
  options?: Words & { readonly in?: "state" | "start" | undefined }
): Spec<S, A> => Nodes.make({ _tag: "DropTarget", zone, state: written(action, options), in: options?.in ?? "state" })

/**
 * The spec whose target is nearest; the one shown keeps winning until another is `stickiness` screen px nearer (8),
 * and outright while it is within `lockPast` screen px of the pointer (0: never).
 */
export const closest = <S, A>(
  specs: ReadonlyArray<Spec<S, A>>,
  options?: { readonly stickiness?: number | undefined; readonly lockPast?: number | undefined }
): Spec<S, A> =>
  Nodes.make({
    _tag: "Closest",
    nodes: Array.map(specs, node),
    stickiness: options?.stickiness ?? 8,
    lockPast: options?.lockPast
  })

/**
 * A blend of states. Inside the hull of their targets, the pointer's barycentric weights in the Delaunay triangle it
 * falls in (two states: along their segment), so the blend equals each state exactly at its target; outside, the
 * pointer projected onto the hull, so at most two states weigh. `sharpness` (2) is the inverse-distance power used
 * while fewer than three targets are known. On a target with a join of its own (`Target.blend`) the states are mixed
 * by it and that state drawn; else the states' marks are mixed (`Morph.blend`) and a drop lands on the heaviest.
 */
export const between = <S, A>(
  specs: ReadonlyArray<Spec<S, A>>,
  options?: { readonly sharpness?: number | undefined }
): Spec<S, A> => Nodes.make({ _tag: "Between", nodes: Array.map(specs, node), sharpness: options?.sharpness ?? 2 })

/** The thresholds of `whenFar`, screen px: the background comes on past `gapOut`, and goes off again inside `gapIn`. */
export interface Gaps {
  readonly gapIn: number
  readonly gapOut: number
}

/**
 * `background` while the pointer is far from the spec's nearest target: on past `gapOut` screen px, off again inside
 * `gapIn` (hysteresis, so a pointer on the boundary never chatters).
 */
export const whenFar: {
  <S, A>(background: Spec<S, A>, options: Gaps): (self: Spec<S, A>) => Spec<S, A>
  <S, A>(self: Spec<S, A>, background: Spec<S, A>, options: Gaps): Spec<S, A>
} = /*#__PURE__*/ dual(
  3,
  <S, A>(self: Spec<S, A>, background: Spec<S, A>, options: Gaps): Spec<S, A> =>
    Nodes.make({
      _tag: "WhenFar",
      node: node(self),
      background: node(background),
      gapIn: Math.min(options.gapIn, options.gapOut),
      gapOut: Math.max(options.gapIn, options.gapOut)
    })
)

/** When the drag reaches `action` it goes on from there: the start becomes its state and the spec `follow(state)`. */
export const switchToStateAndFollow = <S, A>(
  action: A,
  follow: (state: S) => Spec<S, A>,
  options?: Words
): Spec<S, A> =>
  Nodes.make({ _tag: "Switch", state: written(action, options), follow: (s: S) => node(follow(s)) })

/**
 * An operator of one's own: it picks one of `specs` by what it sees on each move (`CustomView`: the pointer, each
 * child's distance in screen px, the child shown), or none. Checked under the same feel laws as the built-in ones.
 */
export const custom = <S, A>(operator: {
  readonly name: string
  readonly specs: ReadonlyArray<Spec<S, A>>
  readonly choose: (view: Nodes.CustomView) => number | undefined
}): Spec<S, A> =>
  Nodes.make({ _tag: "Custom", name: operator.name, nodes: Array.map(operator.specs, node), choose: operator.choose })

/** The grabbed part drawn at the pointer over the state behind it, so it never leaves the pointer. */
export const withFloating = <S, A>(self: Spec<S, A>): Spec<S, A> => Nodes.make({ _tag: "Floating", node: node(self) })

/** Within `radius` screen px of the winning state's target, a floating part snaps to its place in that state. */
export const withSnapRadius: {
  (radius: number): <S, A>(self: Spec<S, A>) => Spec<S, A>
  <S, A>(self: Spec<S, A>, radius: number): Spec<S, A>
} = /*#__PURE__*/ dual(2, <S, A>(self: Spec<S, A>, radius: number): Spec<S, A> => {
  const s = node(self)
  return Nodes.make(s._tag === "Floating" ? { ...s, snap: radius } : { _tag: "Floating", node: s, snap: radius })
})

/** Maps the action a drop lands on (one more edit: a label, a tidy-up); still checked when it lands. */
export const onDrop: {
  <S, A>(f: (action: A, state: S) => A): (self: Spec<S, A>) => Spec<S, A>
  <S, A>(self: Spec<S, A>, f: (action: A, state: S) => A): Spec<S, A>
} = /*#__PURE__*/ dual(
  2,
  <S, A>(self: Spec<S, A>, f: (action: A, state: S) => A): Spec<S, A> =>
    Nodes.make<S, A>({ _tag: "OnDrop", node: node(self), f: (w, s) => ({ action: f(w.action, s) }) })
)

/** Maps the state a drop makes, from the state the drag started on, where a drag's actions are its states. */
export const onDropModel: {
  <S>(f: (next: S, prev: S) => S): (self: Spec<S, S>) => Spec<S, S>
  <S>(self: Spec<S, S>, f: (next: S, prev: S) => S): Spec<S, S>
} = /*#__PURE__*/ dual(2, <S>(self: Spec<S, S>, f: (next: S, prev: S) => S): Spec<S, S> => onDrop(self, f))

/** Maps what the drag shows (a highlighted target, a measuring line), never what a drop does. */
export const during: {
  <S, A>(f: (scene: Scene.Scene, preview: Preview<A>) => Scene.Scene): (self: Spec<S, A>) => Spec<S, A>
  <S, A>(self: Spec<S, A>, f: (scene: Scene.Scene, preview: Preview<A>) => Scene.Scene): Spec<S, A>
} = /*#__PURE__*/ dual(
  2,
  <S, A>(self: Spec<S, A>, f: (scene: Scene.Scene, preview: Preview<A>) => Scene.Scene): Spec<S, A> =>
    Nodes.make<S, A>({ _tag: "During", node: node(self), f })
)

/**
 * Each `fixed` action the drag reaches becomes the start (`switchToStateAndFollow` on each), with the same spec; the
 * actions so far are composed by `Target.chain` (absent, the later stands).
 */
export const withChaining = <S, A>(self: Spec<S, A>): Spec<S, A> => Nodes.make({ _tag: "Chaining", node: node(self) })

const transition = (which: "drop" | "branch") =>
  dual(
    2,
    <S, A>(self: Spec<S, A>, options: Transition.TransitionOptions): Spec<S, A> =>
      Nodes.make({ _tag: "Transition", node: node(self), which, options })
  )

/**
 * How the drop and a change of state play (`Transition.between`'s options); the states are unchanged. A target that
 * plays a change as its move (`Target.move`) takes none of them into the move: its lengths and joins are its own.
 */
export const withDropTransition: {
  (options: Transition.TransitionOptions): <S, A>(self: Spec<S, A>) => Spec<S, A>
  <S, A>(self: Spec<S, A>, options: Transition.TransitionOptions): Spec<S, A>
} = /*#__PURE__*/ transition("drop")
export const withBranchTransition: {
  (options: Transition.TransitionOptions): <S, A>(self: Spec<S, A>) => Spec<S, A>
  <S, A>(self: Spec<S, A>, options: Transition.TransitionOptions): Spec<S, A>
} = /*#__PURE__*/ transition("branch")

/**
 * A target whose actions are its states, from how a state draws and which spec a press drags: `apply` takes the next
 * state as it is unless given. `render` may answer a scene outright or an Effect.
 */
export const target = <S, R = never, E = never>(options: {
  readonly render: (state: S, from: Scene.Scene) => Scene.Scene | Effect.Effect<Scene.Scene, E, R>
  readonly specAt: (state: S, scene: Scene.Scene, part: string, at: Scene.Point) => Spec<S, S>
  readonly apply?: ((state: S, action: S) => Option.Option<S>) | undefined
  readonly keyOf?: ((action: S) => string) | undefined
  readonly labelOf?: ((action: S) => string) | undefined
  readonly unchanged?: ((action: S) => boolean) | undefined
}): Target<S, S, R, E> => ({
  apply: options.apply ?? ((_, next) => Option.some(next)),
  render: (s, from) => {
    const r = options.render(s, from)
    return Effect.isEffect(r) ? r : Effect.succeed(r)
  },
  specAt: options.specAt,
  keyOf: options.keyOf,
  labelOf: options.labelOf,
  unchanged: options.unchanged
})

/**
 * Every action a spec reaches, each key once, in the order the keyboard offers them; a `vary` offers its numbers
 * nudged. Keyed by `keys` (a target's `keyOf`, `labelOf`, `unchanged`), else by each state's place. Plain.
 */
export const reach = <S, A>(
  spec: Spec<S, A>,
  keys?: Pick<Target<S, A, unknown, unknown>, "keyOf" | "labelOf" | "unchanged">
): ReadonlyArray<A> => Array.map(Nodes.reach(Nodes.resolve(node(spec), keys ?? {})), (c) => c.action)

/**
 * The transitions a spec asks for (`withDropTransition`, `withBranchTransition`), the first of each its tree names,
 * outermost first: how a page plays the drop, and each change of state while the drag lasts, where the target plays
 * no move of its own (`Target.move`). Plain.
 * @stability unstable
 */
export const transitions = <S, A>(
  spec: Spec<S, A>
): { readonly drop?: Transition.TransitionOptions; readonly branch?: Transition.TransitionOptions } =>
  Nodes.transitions(node(spec))

/**
 * Every part's main mark on a scene, in the scene's order: the mark named as the part, else its first node or series
 * mark (a commit's dot, a bar), where it is drawn, as `Scene.hit` sees it. What a drag grabs, and where it reads each
 * state's target; a board walks the parts in this order. Kept per scene. Plain.
 * @stability unstable
 */
export const mainMarks: (scene: Scene.Scene) => ReadonlyMap<string, Scene.Mark> = Memory.mainMarks

/**
 * Where a press at `at` falls on the part keyed `part`: a line's nearer end where `ends` (the target grabs it by its
 * ends), else that point of its main mark's box, 0 to 1 across and down. Plain.
 * @stability unstable
 */
export const grabOf = (scene: Scene.Scene, part: string, at: Scene.Point, ends?: boolean): Grab =>
  Memory.grabOf(scene, part, at, ends === true)

/**
 * The point a grab sits at on the part keyed `part` as `scene` draws it: an end of a line, or the point of its main
 * mark's box; undefined where the scene draws no such part. Plain.
 * @stability unstable
 */
export const grabPoint = (scene: Scene.Scene, part: string, grab: Grab): Scene.Point | undefined =>
  Memory.grabIn(scene, part, grab)

/**
 * Every action a part's drags reach wherever a board grabs it: a line at each end, any other part at its centre;
 * each key once, in the keyboard's order. What an agent and the keyboard are offered. Plain.
 * @stability unstable
 */
export const actionsOf = <S, A, R, E>(
  target: Target<S, A, R, E>,
  state: S,
  scene: Scene.Scene,
  part: string
): ReadonlyArray<A> => Array.map(Engine.moves(target, state, scene, part), (c) => c.action)

/**
 * Starts a drag of `part`, pressed at the sample on `scene`, on the target's spec for that press (or `spec`, built
 * already). The first preview is matched against the guesses; the renders run behind the pointer, nearest first,
 * until every state is drawn or the drag ends. Asks for nothing but a scope and what the target's renders ask for.
 */
export const start: {
  <S, A>(options: StartOptions<S, A>): <R, E>(target: Target<S, A, R, E>) => Effect.Effect<Session<S, A>, never, Scope.Scope | R>
  <S, A, R, E>(target: Target<S, A, R, E>, options: StartOptions<S, A>): Effect.Effect<Session<S, A>, never, Scope.Scope | R>
} = /*#__PURE__*/ dual(
  2,
  <S, A, R, E>(target: Target<S, A, R, E>, options: StartOptions<S, A>): Effect.Effect<Session<S, A>, never, Scope.Scope | R> =>
    Engine.launch({
      target,
      state: options.state,
      scene: options.scene,
      part: options.part,
      at: options.pointer.at,
      options
    })
)

/**
 * A `vary`'s numbers solved so its grabbed point lands on `at`, within its constraints: the solve a drag runs under
 * the pointer each frame, by the `VarySolver` in context, run from the vary's own numbers until they stop moving.
 * Fails with `Unreachable` when the point comes no nearer than `tolerance` px (0.5), when the spec is no vary, when
 * its numbers start outside its constraints, or when it has no `guess`.
 * @stability unstable
 */
export const solve: {
  (
    at: Scene.Point,
    options?: { readonly tolerance?: number | undefined }
  ): <S, A>(self: Spec<S, A>) => Effect.Effect<ReadonlyArray<number>, Script.Unreachable>
  <S, A>(
    self: Spec<S, A>,
    at: Scene.Point,
    options?: { readonly tolerance?: number | undefined }
  ): Effect.Effect<ReadonlyArray<number>, Script.Unreachable>
} = /*#__PURE__*/ dual((args) => isSpec(args[0]), Clock.solve)

/**
 * Where the point of `part` grabbed at `at` sits once a drag of it lands on `action`: its state drawn from `scene`, as
 * the engine reads every state's target. Fails with `Unreachable` where the target refuses the action, or its state
 * draws no such part.
 * @stability unstable
 */
export const targetOf = <S, A, R, E>(
  target: Target<S, A, R, E>,
  state: S,
  scene: Scene.Scene,
  part: string,
  at: Scene.Point,
  action: A
): Effect.Effect<Scene.Point, Script.Unreachable | E, R> => Clock.targetOf(target, state, scene, part, at, action)

/**
 * A drag of `part` along `path`, pressed at its first point: one preview per point, each read once every render
 * behind it has landed, so a path gives the same previews whatever order its renders land in. The drag ends with
 * the stream; the last preview's `choice` is what a drop there lands on.
 * @stability unstable
 */
export const play = <S, A, R, E>(
  target: Target<S, A, R, E>,
  state: S,
  scene: Scene.Scene,
  part: string,
  path: Iterable<Scene.Point>,
  options?: Pick<StartOptions<S, A>, "keep" | "spec" | "zoom">
): Stream.Stream<Preview<A>, never, R> => Clock.play(target, state, scene, part, path, options)

/** A pointer sample at `at`, `seq` and `t` ms in: what `Session.move` takes. */
export const sample = (at: Scene.Point, seq: number, t: number): PointerSample => ({ at, seq, t })
