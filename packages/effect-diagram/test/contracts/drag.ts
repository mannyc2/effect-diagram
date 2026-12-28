/**
 * Contract C2, `effect-diagram/Drag` (`@effect-diagram/drag/Drag`), frozen for M2 (specs/FINISH.md): declarations
 * only, type-checked by the test project and held by `test/types/drag-board.type.test.ts`. Nothing here runs. M2 builds
 * the real module to these signatures; where this file and specs/curation/04 §3.1 differ, this file wins and the sheet
 * has been edited to match. Each decision the sheet left open, or got wrong, carries a `Why:` line.
 *
 * Not frozen here (M2 keeps them as they are, retyped over `<S, A>` as `v2/p4-drag` has them): the clock helpers
 * DESIGN-3's characters use (`solve`, `targetOf`, `play`, `grabOf`, `grabPoint`, `actionsOf`, `sample`).
 */
import type * as Camera from "effect-diagram/Camera"
import type * as Scene from "effect-diagram/Scene"
import type * as Transition from "effect-diagram/Transition"
import type * as Units from "effect-diagram/Units"
import type * as Context from "effect/Context"
import type * as Effect from "effect/Effect"
import type * as Inspectable from "effect/Inspectable"
import type * as Layer from "effect/Layer"
import type * as Option from "effect/Option"
import type * as Pipeable from "effect/Pipeable"
import type * as Scope from "effect/Scope"
import type * as Stream from "effect/Stream"
import type * as Types from "effect/Types"

// ── Specs ─────────────────────────────────────────────────────────────────────

export declare const SpecTypeId: "~effect-diagram/drag/Spec"
export type SpecTypeId = typeof SpecTypeId

/**
 * A drag's states over a state `S`, the action `A` a drop commits, and how the pointer is matched to them. Plain data;
 * pipe it through the modifiers.
 */
export interface Spec<S, A = S> extends Pipeable.Pipeable, Inspectable.Inspectable {
  // Why: invariant in S, so specs over unrelated states never mix (T5, B1); covariant in A, as a spec only yields A.
  readonly [SpecTypeId]: { readonly _S: Types.Invariant<S>; readonly _A: Types.Covariant<A> }
}

export declare const isSpec: (u: unknown) => u is Spec<unknown, unknown>

/** The tolerance a constraint is held to, by a `vary`'s solve and by what a spec reaches alike. */
export declare const tolerance: 1e-6

// ── Feel, pointer samples and the solver ──────────────────────────────────────

/**
 * The feel's distances in screen px, read once at the press, at the press's `Camera.zoom`, so a drag feels the same at
 * any zoom; a session's camera is fixed for the drag's life (M2).
 * Why (T2): each is a `Units.ScreenPx` (and `admitMs` a `Units.Ms`), so a world length or a frame count does not
 * compile here. A spec's own distances (`closest`'s `stickiness`, `whenFar`'s gaps) stay plain numbers in screen px:
 * G3 writes them as literals.
 */
export interface FeelConfig {
  /** Displacement that pays a landed render in (64): a third of it at most per sample, so a flick never pops. */
  readonly admitPx: Units.ScreenPx
  /** How much nearer another state must be before the shown one gives way (8). */
  readonly stickinessPx: Units.ScreenPx
  /** How far from every state a generated drag's background takes over (48). */
  readonly farPx: Units.ScreenPx
  /** Under this, a move is hand tremor: admission goes by time instead (2). */
  readonly jitterPx: Units.ScreenPx
  /** The time admission takes while the pointer stays within `jitterPx` (120). */
  readonly admitMs: Units.Ms
}

declare const FeelKey: Context.Reference<FeelConfig>
/** The feel a drag reads: Dragology's defaults unless a layer says otherwise. */
export declare class Feel extends FeelKey {}
export declare const layerFeel: (override: Partial<FeelConfig>) => Layer.Layer<never>

/**
 * A pointer sample. `at` is in screen px, as the host reports it (the view's px); `StartOptions.camera` takes it into
 * the scene. Why: `t` and `seq` are required (B3), so a velocity never divides by a zero `dt` under the TestClock and a
 * preview names the sample it answers (`Preview.pointerSeq`).
 */
export interface PointerSample {
  readonly at: Scene.Point
  /** Monotonic ms. */
  readonly t: number
  /** Monotonic; echoed as `Preview.pointerSeq`. */
  readonly seq: number
  /**
   * The samples the host merged into this one (`getCoalescedEvents`): each is matched in turn, then `at`, as the
   * samples it merges would be (law 12), and they feed the velocity.
   */
  readonly coalesced?: ReadonlyArray<{ readonly at: Scene.Point; readonly t: number }> | undefined
}

/**
 * A `vary`'s solve: its numbers, `scale` screen px per unit each, the grabbed point's miss in px at some numbers, and
 * constraints, each met where it is at most `tolerance`. Why: `residual` and `solve` are plain, not Effects (the
 * sheet had both as Effects): the solve runs inside the actor's kernel step, which is plain mutable memory (spec 04
 * §3.1's table), many residuals a move; the solver is read once, when the session starts.
 */
export interface VaryProblem {
  readonly params: ReadonlyArray<number>
  readonly scale: ReadonlyArray<number>
  readonly residual: (params: ReadonlyArray<number>) => readonly [number, number]
  readonly constraints: ReadonlyArray<(params: ReadonlyArray<number>) => number>
}

declare const VarySolverKey: Context.ServiceClass<VarySolver, "~effect-diagram/drag/VarySolver", {
  readonly solve: (problem: VaryProblem) => ReadonlyArray<number>
}>
/**
 * How a `vary` is solved. A `Context.Service` (decided), so `Layers` names it in its output; read optionally
 * (`Effect.serviceOption`, PAT-03, as `draw` reads `Solver.Solver`), Levenberg-Marquardt when absent. Why: so `start`
 * never asks for it and a widget's `R` stays `Scope` (B4).
 */
export declare class VarySolver extends VarySolverKey {}
export declare const layerLevenbergMarquardt: Layer.Layer<VarySolver>
export declare const layerCobyla: Layer.Layer<VarySolver>

// ── Targets ───────────────────────────────────────────────────────────────────

/** Where a press fell on a part: `(u, v)` across and down its main mark's box, 0 to 1, or a line's end. */
export type Grab =
  | { readonly _tag: "Body"; readonly u: number; readonly v: number }
  | { readonly _tag: "End"; readonly end: "from" | "to" }

/** Where a part was pressed: the point, in the scene's space, and where that fell on its main mark. */
export interface Press {
  readonly at: Scene.Point
  readonly grab: Grab
}

/**
 * What a drag drags: how a state takes an action (`None` where it refuses it, so the drag never shows it), how a state
 * is drawn, and the spec a press on a part drags.
 *
 * Why these fields and no others (of `v2/p4-drag`'s extras, only those a law needs; drag's internals are closed to
 * other packages, so a field core must hand the engine is public or it does not exist):
 * - `chain`: a switch or `withChaining` goes on from a reached state, and the drop must commit both actions from the
 *   start; a diagram's actions are patches, which only the target can compose (`chainRoundTrip`).
 * - `hasEnds`, `heldAfter`: a line is grabbed by its nearer end, and a line keyed by its ends changes key when an end
 *   moves; without them an end drag's target can't be read off a render (`reach`, `follow`).
 * - `unchanged` is gone: an action whose state `Equal.equals` the start changes nothing (Effect 4's `Equal` is
 *   structural), which drag can see for itself.
 * - `blend` moved to `between`'s `join` option: only a between blends, and a spec can carry it.
 * - `move` (a character's own move) moved to core's `Diagram.DragTarget`: the board plays it, the drag never calls it.
 */
export interface Target<S, A = S, R = never, E = never> {
  readonly apply: (state: S, action: A) => Option.Option<S>
  /**
   * A state drawn from the scene the drag starts on. Why: it takes and gives a `Scene` (decided; the sheet had
   * `Scene | PreparedVisual`): a drag shows scenes, whatever D1 makes of Visual. A failure refuses that state.
   */
  readonly render: (state: S, from: Scene.Scene) => Effect.Effect<Scene.Scene, E, R>
  /** The spec a press at `at` (in the scene's space) on the part keyed `part` drags, from `state` drawn as `scene`. */
  readonly specAt: (state: S, scene: Scene.Scene, part: string, at: Scene.Point) => Spec<S, A>
  /** An action's key: one state per key. Absent, the key a spec gave it (`state`'s `key`), else its place. */
  readonly keyOf?: ((action: A) => string) | undefined
  /** An action in words, for screen readers, the keyboard and agents. */
  readonly labelOf?: ((action: A) => string) | undefined
  /** Two actions in turn as one, from the start. Absent, the later, which is right where an action is a state. */
  readonly chain?: ((before: A, after: A) => A) | undefined
  /**
   * Whether the part keyed `part` is grabbed by its ends (a line) in `state`, the state it is pressed in. Absent, no
   * part is. Why (M2): a key says nothing of ends where a collection holds lines and other parts with ids alike (in a
   * sequence's steps a message with an id is a line, an else or a note with one is not), so with no state the engine
   * grabbed an else with an id by an end the catalog never reads its press by. Additive: a target that ignores the
   * state still fits.
   */
  readonly hasEnds?: ((part: string, state: S) => boolean) | undefined
  /**
   * Whether the part keyed `part`, grabbed by its ends, has a body a press moves too, in `state`: pressed past both
   * ends' zones (12 CSS px of each, half the board's least target), it is grabbed by its body. Absent, none has, and a
   * line is grabbed by its nearer end wherever it is pressed. Why (M2, D7): a sequence's message is a line whose place
   * among the steps is an edit too; grabbed by its nearer end wherever it was pressed, it could be re-pointed but never
   * moved up or down, by pointer or by keys. The engine reads a press as the catalog does, so the target says which
   * lines have a body. Additive: a target without it grabs every line as before.
   */
  readonly hasBody?: ((part: string, state: S) => boolean) | undefined
  /**
   * The held part's key once `action` is drawn from `state`, the state it applies to. Absent, it keeps its key. Why
   * (M2): a line keyed by its ends that an end move makes a repeat is drawn `a->b#2`, its `#n` counted over the lines
   * that join those ends before it in `state`; with no state the key named the earlier line, or none. Additive: a
   * target that ignores the state still fits.
   */
  readonly heldAfter?: ((part: string, action: A, grab: Grab, state: S) => string) | undefined
}

/**
 * A target whose actions are its states (S4): `apply` takes the next state as it is unless given; `render` may answer
 * a scene or an Effect. Why the program infers `S` (G3 now writes `(state: KanbanState) =>`, not `target<KanbanState>`):
 * an explicit `S` would fix `R` and `E` to their defaults, and a render that needs `TextMetrics` would not compile.
 */
export declare const target: <S, R = never, E = never>(options: {
  readonly render: (state: S, from: Scene.Scene) => Scene.Scene | Effect.Effect<Scene.Scene, E, R>
  readonly specAt: (state: S, scene: Scene.Scene, part: string, at: Scene.Point) => Spec<S, S>
  readonly apply?: ((state: S, action: S) => Option.Option<S>) | undefined
  readonly keyOf?: ((action: S) => string) | undefined
  readonly labelOf?: ((action: S) => string) | undefined
}) => Target<S, S, R, E>

// ── Constructors ──────────────────────────────────────────────────────────────

/** The words a state goes by: a key where the target gives none (`keyOf`), and a label said before its `labelOf`. */
export interface Words {
  readonly key?: string | undefined
  readonly label?: string | undefined
}

/** One next state, the action being the state itself. */
export declare const state: <S>(next: S, options?: Words & { readonly guess?: Scene.Point | undefined }) => Spec<S, S>
/** One action; `guess` is where its target is expected until its render lands. */
export declare const fixed: <S, A>(
  action: A,
  options?: Words & { readonly guess?: Scene.Point | undefined }
) => Spec<S, A>

export interface VaryOptions<A> {
  readonly params: ReadonlyArray<number>
  readonly action: (params: ReadonlyArray<number>) => A
  /** Screen px per unit per number; absent, read off the first renders. */
  readonly scale?: ReadonlyArray<number> | undefined
  readonly constraints?: ReadonlyArray<(params: ReadonlyArray<number>) => number> | undefined
  /** The grabbed point for some numbers, when it is known without drawing. */
  readonly guess?: ((params: ReadonlyArray<number>) => Scene.Point) | undefined
  /** The keyboard's nudge per number (8; 40 with Shift). Why kept: `keyboardDragLaw` nudges a vary by it. */
  readonly step?: ReadonlyArray<number> | undefined
}
/** A continuous family of actions; its match id is the vary's own, never its numbers (a float key breaks `order`). */
export declare const vary: <S, A = S>(options: VaryOptions<A>) => Spec<S, A>
/**
 * One action, over a part (`zone`): the box round every mark that draws or shows it, as the action's state draws it, or
 * as the scene on screen does (`start`). Its gap is 0 while the grabbed point, where the pointer holds it, is inside
 * the box, and past the box the distance to where the state draws the grabbed point, as a `fixed` action's there is.
 * Of two zones that both hold the pointer, the smaller takes it; and an action whose state draws the grabbed point
 * within the stickiness of where the pointer holds it takes it from a zone that holds it by its box.
 */
export declare const dropTarget: <S, A = S>(
  zone: string,
  action: A,
  options?: Words & { readonly in?: "state" | "start" | undefined }
) => Spec<S, A>
export declare const closest: <S, A>(
  specs: ReadonlyArray<Spec<S, A>>,
  options?: { readonly stickiness?: number | undefined; readonly lockPast?: number | undefined }
) => Spec<S, A>
export declare const between: <S, A>(
  specs: ReadonlyArray<Spec<S, A>>,
  options?: {
    readonly interpolation?: "delaunay" | "natural-neighbor" | undefined
    readonly sharpness?: number | undefined
    /**
     * The states blended by the target's own join (a character's, DESIGN-3 §10): that action is drawn and a drop lands
     * on it. Absent, the states' marks are mixed (`Morph.blend`) and a drop lands on the heaviest. Why here and not on
     * `Target`: see `Target`.
     */
    readonly join?: ((from: S, weighted: ReadonlyArray<readonly [S, number]>) => A) | undefined
  }
) => Spec<S, A>
export declare const switchToStateAndFollow: <S, A>(
  action: A,
  follow: (state: S) => Spec<S, A>,
  options?: Words
) => Spec<S, A>

/** What a custom operator sees on each move. */
export interface CustomView {
  /** The pointer, in the scene's space. */
  readonly pointer: Scene.Point
  /** Each child's distance from the pointer in screen px; `Infinity` for one with no target yet. */
  readonly distancesPx: ReadonlyArray<number>
  /** The child shown before this move. */
  readonly shown: Option.Option<number>
}
/**
 * An operator of one's own: it picks one of `specs` on each move, or none. Why not the sheet's free
 * `evaluate → Match`: a pick among children keeps every state a leaf the engine renders, keys and reaches, so the
 * same laws check it; a free `Match` could name an action no render was made for.
 */
export declare const custom: <S, A>(operator: {
  readonly name: string
  readonly specs: ReadonlyArray<Spec<S, A>>
  readonly choose: (view: CustomView) => Option.Option<number>
}) => Spec<S, A>

// ── Combinators and modifiers ─────────────────────────────────────────────────

/**
 * Hysteresis: the background comes on past `gapOut` screen px from the nearest state, and off again inside `gapIn`.
 * Why (M2, D6): a gap left out is the feel's in effect at the press, `gapOut` its `farPx` and `gapIn` that less its
 * `stickinessPx` (48 and 40 by default), so a host's `layerFeel` reaches a spec that names no gaps, as the catalog's
 * `all` names none. Additive: a spec that gives both still fits.
 */
export interface Gaps {
  readonly gapIn?: number | undefined
  readonly gapOut?: number | undefined
}
export declare const whenFar: {
  <S, A>(background: Spec<S, A>, options: Gaps): (self: Spec<S, A>) => Spec<S, A>
  <S, A>(self: Spec<S, A>, background: Spec<S, A>, options: Gaps): Spec<S, A>
}
/** Each fixed action reached becomes the start; switching back pops (a true stack). */
export declare const withChaining: <S, A>(self: Spec<S, A>) => Spec<S, A>
export declare const withFloating: <S, A>(self: Spec<S, A>) => Spec<S, A>
export declare const withSnapRadius: {
  (radiusPx: number): <S, A>(self: Spec<S, A>) => Spec<S, A>
  <S, A>(self: Spec<S, A>, radiusPx: number): Spec<S, A>
}
export declare const onDrop: {
  <S, A>(f: (action: A, state: S) => A): (self: Spec<S, A>) => Spec<S, A>
  <S, A>(self: Spec<S, A>, f: (action: A, state: S) => A): Spec<S, A>
}
/** Why only where actions are states (the sheet allowed any `A`): mapping states is meaningless when a drop commits A. */
export declare const onDropModel: {
  <S>(f: (next: S, prev: S) => S): (self: Spec<S, S>) => Spec<S, S>
  <S>(self: Spec<S, S>, f: (next: S, prev: S) => S): Spec<S, S>
}
export declare const during: {
  <S, A>(f: (scene: Scene.Scene, preview: Preview<A>) => Scene.Scene): (self: Spec<S, A>) => Spec<S, A>
  <S, A>(self: Spec<S, A>, f: (scene: Scene.Scene, preview: Preview<A>) => Scene.Scene): Spec<S, A>
}
export declare const withDropTransition: {
  (options: Transition.TransitionOptions): <S, A>(self: Spec<S, A>) => Spec<S, A>
  <S, A>(self: Spec<S, A>, options: Transition.TransitionOptions): Spec<S, A>
}
export declare const withBranchTransition: {
  (options: Transition.TransitionOptions): <S, A>(self: Spec<S, A>) => Spec<S, A>
  <S, A>(self: Spec<S, A>, options: Transition.TransitionOptions): Spec<S, A>
}

// ── Sessions ──────────────────────────────────────────────────────────────────

/**
 * What a drag shows on one frame. Replaces the board's `Drag.Frame` (decided): stamped with the sample it answers, the
 * spec's epoch (a switch or a rebase starts one) and the shown state's key; `choice` is an `Option` (B6).
 */
export interface Preview<A> {
  readonly pointerSeq: number
  readonly epoch: number
  /** The shown state's key, `""` at the start. A vary's is the vary's own, never its numbers. */
  readonly matchId: string
  /** What a drop now lands on; `None` at the start, where a drop puts the part back. */
  readonly choice: Option.Option<A>
  /** That in words: its place's own (`Words.label`), else the target's `labelOf`; `""` for none, and at the start. */
  readonly label: string
  /**
   * The state the scene stands for, before `onDrop`'s maps. Why kept (with `continuous`): a branch transition, or a
   * character's move, plays a change of the shown state, which `choice` is not under `onDrop` (`handoff`).
   */
  readonly shown: Option.Option<A>
  /** The shown state follows the pointer (a `vary`, a `between`'s blend): no branch transition plays for it. */
  readonly continuous: boolean
  readonly scene: Scene.Scene
  /** The pointer in the scene's space. */
  readonly pointer: Scene.Point
  /** Screen px per ms: a degree-2 least-squares fit over the last 20 samples or 100 ms, zero after a 40 ms rest. */
  readonly velocity: Scene.Point
  readonly drawn: number
  readonly states: number
  readonly settled: boolean
}

/**
 * A drag's press and how it runs. Why: the sheet's shape, `scene` a `Scene` (decided), and `camera` rather than
 * `v2/p4-drag`'s bare `zoom`: samples are in screen px, so the drag needs the camera's whole map into the scene, not
 * just its zoom. A host that zooms mid-drag cancels or rebases the drag; it keeps the camera of its press.
 */
export interface StartOptions<S, A = S> {
  readonly state: S
  readonly scene: Scene.Scene
  /** The part pressed, by its key. */
  readonly part: string
  readonly pointer: PointerSample
  /** The camera the samples are seen through; absent, `Camera.identity`. */
  readonly camera?: Camera.Camera | undefined
  /** The spec this press drags, when the caller built it already (`Target.specAt` on the same press). */
  readonly spec?: Spec<S, A> | undefined
  /** Scenes kept beside the targets, nearest the pointer first (8). */
  readonly keep?: number | undefined
}

/** What the drag held when an edit landed under it, in its own actions: what `Conflict.decide` reads. */
export interface Held<A> {
  /** What a drop would have landed on (the latest preview's `choice`). */
  readonly shown: Option.Option<A>
  /** Every action the spec listed, in its order: what a `Rebase` decision's `keep` indexes. */
  readonly choices: ReadonlyArray<A>
}

/**
 * What to do with a drag in hand when an edit lands (spec 04 §3.2): end it; list its choices again, the spec asked at
 * the drag's grab in the edit's scene, as a chained state's is, and matched at the pointer; or keep the choices `keep`
 * names, their renders marked stale and drawn again nearest first. The board's `Conflict.Decision` is one (its `Abort`
 * carries a reason too).
 */
export type RebaseDecision =
  | { readonly _tag: "Abort" }
  | { readonly _tag: "Regenerate" }
  | { readonly _tag: "Rebase"; readonly keep: ReadonlyArray<number> }

export interface RebaseOptions<A> {
  /** The decision, made from what the drag held. Absent, `Regenerate`. Pure: it runs inside the actor's turn. */
  readonly decide?: ((held: Held<A>) => RebaseDecision) | undefined
}

/** What a rebase did: what the drag held, the decision taken, and the epoch the drag goes on in. */
export interface Rebased<A> {
  readonly held: Held<A>
  /** `Abort` also where the new scene no longer draws the held part. */
  readonly decision: RebaseDecision
  readonly epoch: number
}

/** A drag in progress: a single-owner actor that lives as long as its scope; `drop` or `cancel` end it early. */
export interface Session<S, A = S> {
  /** Why an Effect (the sheet had a field): a switch or a regenerating rebase replaces the spec. */
  readonly spec: Effect.Effect<Spec<S, A>>
  /** Lossy, latest wins: a slow reader sees the newest preview, never a backlog. */
  readonly previews: Stream.Stream<Preview<A>>
  readonly latest: Effect.Effect<Preview<A>>
  /** Offered to the actor (latest wins); the preview it makes arrives on `previews`. */
  readonly move: (sample: PointerSample) => Effect.Effect<void>
  /**
   * An edit from elsewhere, mid-drag: the drag goes on from `nextState` drawn as `nextScene`, in a new epoch. Why it
   * returns `Rebased`, not a boolean, and takes `decide`: the board decides with `Conflict.decide` over what the drag
   * held, and that must be what the drag held at the instant it rebases. One actor turn reads the held state, decides
   * and acts, so no move lands between the decision and what it decided about.
   */
  readonly rebase: (
    nextState: S,
    nextScene: Scene.Scene,
    options?: RebaseOptions<A>
  ) => Effect.Effect<Rebased<A>>
  /** The keyboard, in screen px: the nearest target in `direction` (within 45°), or a `vary` nudged by its step. */
  readonly towards: (from: Scene.Point, direction: Scene.Point, big?: boolean) => Option.Option<Scene.Point>
  /** Waits (`TxRef` + `Effect.txRetry`) until no render runs and none waits: a test settles on it. */
  readonly awaitSettled: Effect.Effect<void>
  /** Ends the drag on the preview's choice, checked by `apply`; composed by `chain` after a switch. */
  readonly drop: Effect.Effect<Option.Option<A>>
  /** Ends the drag on the start state, exactly as it was. */
  readonly cancel: Effect.Effect<void>
}

/**
 * Starts a drag. Why its error is `never` (the sheet had `E`): a render that fails refuses the state it draws, which
 * the drag then never shows, so nothing at the start can fail. Its `R` is the target's and a scope, no more (B4).
 */
export declare const start: {
  <S, A>(
    options: StartOptions<S, A>
  ): <R, E>(target: Target<S, A, R, E>) => Effect.Effect<Session<S, A>, never, Scope.Scope | R>
  <S, A, R, E>(
    target: Target<S, A, R, E>,
    options: StartOptions<S, A>
  ): Effect.Effect<Session<S, A>, never, Scope.Scope | R>
}

// ── Inspection ────────────────────────────────────────────────────────────────

/** Every action a spec reaches, each key once (by `target.keyOf` where given), in the keyboard's order. Plain. */
export declare const reach: <S, A>(spec: Spec<S, A>, target?: Pick<Target<S, A>, "keyOf">) => ReadonlyArray<A>
/** Whether a spec holds a `vary`, which takes its part through numbers that no list of actions holds. Plain. */
export declare const varies: <S, A>(spec: Spec<S, A>) => boolean
export declare const transitions: <S, A>(spec: Spec<S, A>) => {
  readonly drop?: Transition.TransitionOptions | undefined
  readonly branch?: Transition.TransitionOptions | undefined
}
export declare const mainMarks: (scene: Scene.Scene) => ReadonlyMap<string, Scene.Mark>
