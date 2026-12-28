/**
 * The drag algebra over any state `S` and the action `A` a drop commits (contract C2: `packages/effect-diagram/test/
 * contracts/drag.ts`, held by `test/types/drag-contract.type.test.ts`; specs/04 §3.1, specs/curation/04 §3.1), after
 * Dragology (Horowitz, Blinn and Heer). A spec (`Spec<S, A>`) says which actions a drag of a state reaches and how the
 * pointer is matched to them:
 *
 * - primitives: `state` and `fixed` (one action), `vary` (a continuous family the pointer solves for), `dropTarget`
 *   (one action over a part, and near where its state draws the held part);
 * - combinators: `closest`, `between`, `whenFar`, `switchToStateAndFollow`, and `custom`, an operator of one's own;
 * - modifiers: `withFloating`, `withSnapRadius`, `onDrop`, `onDropModel`, `during`, `withChaining`,
 *   `withDropTransition`, `withBranchTransition`. Each holds while a state of the spec it is written round is shown,
 *   and nowhere else; the two transitions are the whole drag's, the first of each its spec names.
 *
 * Distance is read from rendered states, as in the paper: an action's target is where the grabbed point sits when the
 * state it makes is drawn. A press off the grabbed point (a line pressed along it holds its nearer end, a small mark
 * pressed beside its box the box's nearest point) holds it the press's offset from the pointer, and every distance is
 * read there, the pointer less that offset: the match, a snap, a `vary`'s solve, where a held part is drawn, so a
 * pointer lands each action where `targetOf` says. What a drag drags is a `Target<S, A, R, E>`: how an action applies
 * to a state, how a state draws, and which spec a press drags (`target` makes one where a drag's actions are its
 * states).
 *
 * A session (`start`) is a single-owner actor: one fiber owns the drag's memory and takes a turn at a time, an ask
 * (`drop`, `cancel`, `rebase`) before a landed render, and that before the newest move (one it overtook is let go). The
 * renders run behind the pointer, nearest first, each on a fiber of its own that posts its result to the actor, and
 * the pointer pays for every change: a target read from a render glides from its guess at most a third of `admitPx` a
 * sample, and under hand tremor (`jitterPx`) by time instead (`admitMs`), never changing the match nor making the
 * first, so a press held still matches nothing. The feel's distances are screen px, read once at the press at the
 * camera's zoom (`StartOptions.camera`, fixed for the drag's life), so a drag feels the same at every zoom. Previews
 * are stamped with the sample they answer, the epoch and the match's id.
 *
 * Imports `scene` and `morph` alone: no `motion`, and no `Part`, `Patch`, `Layout` or `Text` (PAT-19). The clock
 * helpers (`solve`, `targetOf`) fail with the drag's own `Unreachable`.
 *
 * @since 1.0.0
 */
import type * as Transition from "@effect-diagram/morph/Transition"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import { dual } from "effect/Function"
import * as Option from "effect/Option"
import type * as Scope from "effect/Scope"
import type * as Stream from "effect/Stream"
import * as Clock from "./internal/drag/clock.ts"
import type {
  CustomView,
  Gaps,
  Grab,
  PointerSample,
  Preview,
  Session,
  Spec,
  StartOptions,
  Target,
  VaryOptions,
  Words,
  Written
} from "./internal/drag/dragTypes.ts"
import * as Engine from "./internal/drag/engine.ts"
import * as Memory from "./internal/drag/memory.ts"
import * as Nodes from "./internal/drag/nodes.ts"
import { isVary } from "./internal/drag/tags.ts"

export { Unreachable } from "./internal/drag/clock.ts"
export { SpecTypeId, tolerance } from "./internal/drag/dragTypes.ts"
export type {
  CustomView,
  FeelConfig,
  Gaps,
  Grab,
  Held,
  PointerSample,
  Press,
  Preview,
  Rebased,
  RebaseDecision,
  RebaseOptions,
  Session,
  Spec,
  StartOptions,
  Target,
  VaryOptions,
  VaryProblem,
  Words
} from "./internal/drag/dragTypes.ts"
export { Feel, layerCobyla, layerFeel, layerLevenbergMarquardt, VarySolver } from "./internal/drag/services.ts"

const node = <S, A>(spec: Spec<S, A>): Nodes.WrittenNode<S, A> => Nodes.nodeOf(spec)

const written = <A>(action: A, words?: Words): Written<A> => ({ action, key: words?.key, label: words?.label })

/** Whether a value is a drag spec: it carries the spec brand (`SpecTypeId`). Total: any value may be asked. */
export const isSpec: (u: unknown) => u is Spec<unknown, unknown> = Nodes.isSpec

// ── Targets ───────────────────────────────────────────────────────────────────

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
}): Target<S, S, R, E> => ({
  apply: options.apply ?? ((_, next) => Option.some(next)),
  render: (s, from) => {
    const r = options.render(s, from)
    return Effect.isEffect(r) ? r : Effect.succeed(r)
  },
  specAt: options.specAt,
  keyOf: options.keyOf,
  labelOf: options.labelOf
})

// ── Constructors ──────────────────────────────────────────────────────────────

/** One next state, the action being the state itself: `fixed` where a drag's actions are its states. */
export const state = <S>(next: S, options?: Words & { readonly guess?: Scene.Point | undefined }): Spec<S, S> =>
  fixed<S, S>(next, options)

/**
 * One action: its target is where the grabbed point sits when the state it makes is drawn; `guess`, where it is
 * expected till then.
 */
export const fixed = <S, A>(action: A, options?: Words & { readonly guess?: Scene.Point | undefined }): Spec<S, A> =>
  Nodes.make({ _tag: "Fixed", state: written(action, options), guess: options?.guess })

/**
 * A continuous family of actions, one for each value of some numbers: the numbers that put the grabbed point where the
 * pointer holds it (under it, less the press's offset from it), within `constraints` (each met where it is at most
 * `tolerance`), by the `VarySolver` on `guess`, corrected by the last landed render; with no `guess`, on the slope read
 * off landed renders, each number first nudged by its step. With no constraint the target's `apply` stands in: a
 * solution it refuses keeps the numbers before it. Its match id is its own, never its numbers. A drop lands nothing
 * where its numbers are drawn back where nothing one sees differs from the start's scene (no box, corner or path point
 * half a screen px off, no other words, no opacity or colour moved half a px as spec 04's `still` counts it): a solver
 * comes back only as near as it converges, and a drag out and back is no edit.
 */
export const vary = <S, A = S>(options: VaryOptions<A>): Spec<S, A> => {
  const { action, constraints } = options
  return Nodes.make({
    _tag: "Vary",
    id: "",
    params: options.params,
    state: (q) => ({ action: action(q) }),
    constraint: constraints === undefined || constraints.length === 0
      ? undefined
      : (q) => Array.map(constraints, (c) => c(q)),
    guess: options.guess,
    step: options.step,
    scale: options.scale
  })
}

/**
 * One action, over a part (`zone`): the convex hull of every mark that draws or shows it, as the action's state draws
 * it, or as the scene on screen does (`start`), so the corners a turned or slanted part leaves of its box are no part of
 * it. Its gap is 0 while the grabbed point, where the pointer holds it, is inside the hull, and past it the distance to
 * where the state draws the grabbed point, as a `fixed` action's there is. Shown, it holds on within the stickiness of
 * the hull. Of two zones that both hold the pointer, the smaller takes it; and an action whose state draws the grabbed
 * point within the stickiness of where the pointer holds it takes it from a zone that holds it by its hull.
 */
export const dropTarget = <S, A = S>(
  zone: string,
  action: A,
  options?: Words & { readonly in?: "state" | "start" | undefined }
): Spec<S, A> => Nodes.make({ _tag: "DropTarget", zone, state: written(action, options), in: options?.in ?? "state" })

/**
 * The spec whose target is nearest; the one shown keeps winning until another is `stickiness` screen px nearer (the
 * feel's `stickinessPx` unless given), and outright while it is within `lockPast` screen px of the pointer (0: never).
 */
export const closest = <S, A>(
  specs: ReadonlyArray<Spec<S, A>>,
  options?: { readonly stickiness?: number | undefined; readonly lockPast?: number | undefined }
): Spec<S, A> =>
  Nodes.make({
    _tag: "Closest",
    id: "",
    nodes: Array.map(specs, node),
    stickiness: options?.stickiness,
    lockPast: options?.lockPast
  })

/**
 * A blend of states, each exactly at its target. Inside the hull of their targets the grabbed point (where the pointer
 * holds it) weighs them by `interpolation`: `"delaunay"` (the default), its barycentric weights in the Delaunay triangle
 * it falls in, three states at most; or `"natural-neighbor"`, Sibson's, every state round it by how much of its Voronoi
 * cell the point would take, which turn smoothly where triangles meet. Two states weigh along their segment. Outside,
 * the point is projected onto the hull, so at most two states weigh. A `vary` among them is solved for it first and
 * weighs at its solution's point. `sharpness` (2) is the inverse-distance power used where a
 * zone is among them. With a `join` the states are mixed by it and that state drawn, and a drop lands on it; else the
 * states' marks are mixed (`Morph.blend`) and a drop lands on the heaviest. Where that is drawn back where nothing one
 * sees differs from the start's scene, a drop lands nothing, as a `vary`'s. Its match id is its own, never its weights.
 * A modifier written round one of the states holds while a drop would land on it: while it is the heaviest, or with a
 * `join` while it weighs anything.
 */
export const between = <S, A>(
  specs: ReadonlyArray<Spec<S, A>>,
  options?: {
    readonly interpolation?: "delaunay" | "natural-neighbor" | undefined
    readonly sharpness?: number | undefined
    readonly join?: ((from: S, weighted: ReadonlyArray<readonly [S, number]>) => A) | undefined
  }
): Spec<S, A> =>
  Nodes.make({
    _tag: "Between",
    id: "",
    nodes: Array.map(specs, node),
    sharpness: options?.sharpness ?? 2,
    natural: options?.interpolation === "natural-neighbor",
    join: options?.join
  })

/** When the drag reaches `action` it goes on from there: the start becomes its state and the spec `follow(state)`. */
export const switchToStateAndFollow = <S, A>(
  action: A,
  follow: (state: S) => Spec<S, A>,
  options?: Words
): Spec<S, A> => Nodes.make({ _tag: "Switch", state: written(action, options), follow: (s: S) => node(follow(s)) })

/**
 * An operator of one's own: it picks one of `specs` by what it sees on each move (`CustomView`: the pointer, each
 * child's distance in screen px, the child shown), or none. Checked under the same feel laws as the built-in ones.
 */
export const custom = <S, A>(operator: {
  readonly name: string
  readonly specs: ReadonlyArray<Spec<S, A>>
  readonly choose: (view: CustomView) => Option.Option<number>
}): Spec<S, A> =>
  Nodes.make({
    _tag: "Custom",
    id: "",
    name: operator.name,
    nodes: Array.map(operator.specs, node),
    choose: operator.choose
  })

// ── Combinators and modifiers ─────────────────────────────────────────────────

/** A spec under one more modifier: it holds while a state of the spec is shown (a transition, the whole drag). */
const modified = <S, A>(self: Spec<S, A>, mods: Partial<Nodes.Mods<S, A, Written<A>>>): Spec<S, A> =>
  Nodes.make({ _tag: "Modified", node: node(self), mods: { ...Nodes.unmodified, ...mods } })

/**
 * `background` while the pointer is far from the spec's nearest target: on past `gapOut` screen px, off again inside
 * `gapIn` (hysteresis, so a pointer on the boundary never chatters). A gap left out is the feel's in effect at the
 * press: `gapOut` its `farPx`, `gapIn` that less its `stickinessPx` (48 and 40 by default), so `{}` follows a host's
 * `layerFeel`. A modifier written round the spec does not hold over `background`: one for both goes round the
 * `whenFar`, as in `withFloating(whenFar(near, background, {}))`.
 */
export const whenFar: {
  <S, A>(background: Spec<S, A>, options: Gaps): (self: Spec<S, A>) => Spec<S, A>
  <S, A>(self: Spec<S, A>, background: Spec<S, A>, options: Gaps): Spec<S, A>
} = /*#__PURE__*/ dual(
  3,
  <S, A>(self: Spec<S, A>, background: Spec<S, A>, options: Gaps): Spec<S, A> =>
    Nodes.make({
      _tag: "WhenFar",
      id: "",
      node: node(self),
      background: node(background),
      gapIn: options.gapIn,
      gapOut: options.gapOut
    })
)

/**
 * Each `fixed` action the drag reaches becomes the start (`switchToStateAndFollow` on each), with the target's spec
 * there; the actions so far are composed by `Target.chain` (absent, the later stands), and a return to a start the
 * drag went through is that start again.
 */
export const withChaining = <S, A>(self: Spec<S, A>): Spec<S, A> => modified(self, { chaining: true })

/** The grabbed part drawn at the pointer over the state behind it, so it never leaves the pointer. */
export const withFloating = <S, A>(self: Spec<S, A>): Spec<S, A> => modified(self, { floating: true })

/**
 * A floating part whose grabbed point, where the pointer holds it, comes within `radiusPx` screen px of the winning
 * state's target snaps to its place in that state.
 */
export const withSnapRadius: {
  (radiusPx: number): <S, A>(self: Spec<S, A>) => Spec<S, A>
  <S, A>(self: Spec<S, A>, radiusPx: number): Spec<S, A>
} = /*#__PURE__*/ dual(
  2,
  <S, A>(self: Spec<S, A>, radiusPx: number): Spec<S, A> => modified(self, { floating: true, snap: radiusPx })
)

/** Maps the action a drop lands on (one more edit: a label, a tidy-up); still checked when it lands. */
export const onDrop: {
  <S, A>(f: (action: A, state: S) => A): (self: Spec<S, A>) => Spec<S, A>
  <S, A>(self: Spec<S, A>, f: (action: A, state: S) => A): Spec<S, A>
} = /*#__PURE__*/ dual(
  2,
  <S, A>(self: Spec<S, A>, f: (action: A, state: S) => A): Spec<S, A> =>
    modified(self, { onDrop: [(w, s) => ({ action: f(w.action, s) })] })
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
    modified(self, { during: [f] })
)

const transition = (which: "drop" | "branch") =>
  dual(
    2,
    <S, A>(self: Spec<S, A>, options: Transition.TransitionOptions): Spec<S, A> => modified(self, { [which]: options })
  )

/** How the drop plays (`Transition.between`'s options); the states are unchanged. */
export const withDropTransition: {
  (options: Transition.TransitionOptions): <S, A>(self: Spec<S, A>) => Spec<S, A>
  <S, A>(self: Spec<S, A>, options: Transition.TransitionOptions): Spec<S, A>
} = /*#__PURE__*/ transition("drop")

/** How each change of state plays while the drag lasts (`Transition.between`'s options); the states are unchanged. */
export const withBranchTransition: {
  (options: Transition.TransitionOptions): <S, A>(self: Spec<S, A>) => Spec<S, A>
  <S, A>(self: Spec<S, A>, options: Transition.TransitionOptions): Spec<S, A>
} = /*#__PURE__*/ transition("branch")

// ── Sessions ──────────────────────────────────────────────────────────────────

/**
 * Starts a drag of `part`, pressed at the sample, on the target's spec for that press (or `spec`, built already). The
 * first preview shows the start; the renders run behind the pointer, nearest first, until every state is drawn or the
 * drag ends. Asks for nothing but a scope and what the target's renders ask for; nothing at the start can fail.
 */
export const start: {
  <S, A>(
    options: StartOptions<S, A>
  ): <R, E>(target: Target<S, A, R, E>) => Effect.Effect<Session<S, A>, never, Scope.Scope | R>
  <S, A, R, E>(
    target: Target<S, A, R, E>,
    options: StartOptions<S, A>
  ): Effect.Effect<Session<S, A>, never, Scope.Scope | R>
} = /*#__PURE__*/ dual(
  2,
  <S, A, R, E>(target: Target<S, A, R, E>, options: StartOptions<S, A>) => Engine.start(target, options)
)

// ── Inspection ────────────────────────────────────────────────────────────────

/**
 * Every action a spec reaches, each key once (by `target.keyOf` where given, else each state's own key or place), in
 * the order the keyboard offers them; a `vary` offers its numbers nudged a step each way. Plain.
 */
export const reach = <S, A>(spec: Spec<S, A>, target?: Pick<Target<S, A>, "keyOf">): ReadonlyArray<A> => {
  const keys = target ?? {}
  return Array.map(Nodes.reach(Nodes.resolve(node(spec), keys), keys), (c) => c.action)
}

/** Whether a spec holds a `vary`, which takes its part through numbers that no list of actions (`reach`) holds. Plain. */
export const varies = <S, A>(spec: Spec<S, A>): boolean =>
  Array.some(Nodes.placedIn(node(spec)), (placed) => isVary(placed.node))

/** The transitions a spec asks for: the first `withDropTransition` and `withBranchTransition` its tree names. Plain. */
export const transitions = <S, A>(spec: Spec<S, A>): {
  readonly drop?: Transition.TransitionOptions | undefined
  readonly branch?: Transition.TransitionOptions | undefined
} => Nodes.transitions(node(spec))

/**
 * Every part's main mark on a scene, in the scene's order: the mark named as the part, else its first node or series
 * mark, as it is drawn (`Scene.placed`): its groups' maps and opacity are in its own, and no `group` or `pose` is left
 * on it. What a drag grabs, and where it reads each state's target. Plain.
 */
export const mainMarks: (scene: Scene.Scene) => ReadonlyMap<string, Scene.Mark> = Memory.mainMarks

// ── On a clock, for characters (not frozen by C2) ─────────────────────────────

/**
 * Where a press at `at` falls on the part keyed `part`: a line's nearer end where `ends` (the target grabs it by its
 * ends), unless `body` (it has a body a press moves, `Target.hasBody`) and the press is past both ends' zones (12 CSS
 * px of each, half the board's least target, read at the scene's fit); else that point of its main mark's box, 0 to 1
 * across and down. Plain.
 *
 * @stability unstable
 */
export const grabOf = (scene: Scene.Scene, part: string, at: Scene.Point, ends?: boolean, body?: boolean): Grab =>
  Memory.grabOf(scene, part, at, ends === true, body === true)

/**
 * The point a grab sits at on the part keyed `part` as `scene` draws it: an end of a line, or the point of its main
 * mark's box; undefined where the scene draws no such part. Plain.
 *
 * @stability unstable
 */
export const grabPoint = (scene: Scene.Scene, part: string, grab: Grab): Scene.Point | undefined =>
  Memory.grabIn(scene, part, grab)

/**
 * Every action a part's drags reach wherever a board grabs it: a line at each end, any other part at its centre; each
 * key once, in the keyboard's order, as a drop there lands it (`onDrop`'s maps applied). What an agent and the
 * keyboard are offered. Plain.
 *
 * @stability unstable
 */
export const actionsOf: <S, A, R, E>(
  target: Target<S, A, R, E>,
  state: S,
  scene: Scene.Scene,
  part: string
) => ReadonlyArray<A> = Clock.actionsOf

/**
 * A `vary`'s numbers solved so its grabbed point lands on `at`, within its constraints, by the `VarySolver` in
 * context, run from the vary's own numbers until they stop moving. Fails with `Unreachable` when the point comes no
 * nearer than `tolerance` px (0.5), when the spec is no vary, when its numbers start outside its constraints, or when
 * it has no `guess`.
 *
 * @stability unstable
 */
export const solve: {
  (
    at: Scene.Point,
    options?: { readonly tolerance?: number | undefined }
  ): <S, A>(self: Spec<S, A>) => Effect.Effect<ReadonlyArray<number>, Clock.Unreachable>
  <S, A>(
    self: Spec<S, A>,
    at: Scene.Point,
    options?: { readonly tolerance?: number | undefined }
  ): Effect.Effect<ReadonlyArray<number>, Clock.Unreachable>
} = /*#__PURE__*/ dual((args) => isSpec(args[0]), Clock.solve)

/**
 * Where the press at `at` sits once a drag of `part` lands on `action`: its state drawn from `scene` (one that gives
 * back the start is `scene` itself, as the drag reads it), the grabbed point read in it as the engine reads every
 * state's target, and the press as far from that as it was from the grabbed point at the press. The engine reads the
 * grabbed point there, the pointer less that offset, so a drag let go there lands `action` and draws the part where the
 * drop puts it (a `vary`'s solve puts its grabbed point there too). Fails with `Unreachable` where the target refuses
 * the action, or its state draws no such part.
 *
 * @stability unstable
 */
export const targetOf: <S, A, R, E>(
  target: Target<S, A, R, E>,
  state: S,
  scene: Scene.Scene,
  part: string,
  at: Scene.Point,
  action: A
) => Effect.Effect<Scene.Point, Clock.Unreachable | E, R> = Clock.targetOf

/**
 * A drag of `part` along `path`, pressed at its first point: one preview per point, each read once every render
 * behind it has landed, so a path gives the same previews whatever order its renders land in. The drag ends with the
 * stream; the last preview's `choice` is what a drop there lands on.
 *
 * @stability unstable
 */
export const play: <S, A, R, E>(
  target: Target<S, A, R, E>,
  state: S,
  scene: Scene.Scene,
  part: string,
  path: Iterable<Scene.Point>,
  options?: Pick<StartOptions<S, A>, "keep" | "spec" | "camera">
) => Stream.Stream<Preview<A>, never, R> = Clock.play

/**
 * A pointer sample at `at`, `seq` and `t` ms in: what `Session.move` takes.
 *
 * @stability unstable
 */
export const sample = (at: Scene.Point, seq: number, t: number): PointerSample => ({ at, seq, t })
