/**
 * The drag vocabulary (contract C2: `packages/effect-diagram/test/contracts/drag.ts`), shared by `Drag` and its engine:
 * specs over any state `S` and the action `A` a drop commits, the target that checks and draws a state, the previews a
 * drag shows, and a session. `Drag` re-exports every public name here; `Choice` and `Written` are the engine's own.
 * Drag knows nothing of a diagram: a diagram's catalog, patches and layout are core's (`DragTarget.make`).
 */
import type * as Camera from "@effect-diagram/scene/Camera"
import type * as Scene from "@effect-diagram/scene/Scene"
import type * as Units from "@effect-diagram/scene/Units"
import type * as Effect from "effect/Effect"
import type * as Inspectable from "effect/Inspectable"
import type * as Option from "effect/Option"
import type * as Pipeable from "effect/Pipeable"
import type * as Stream from "effect/Stream"
import type * as Types from "effect/Types"

// ── Specs ─────────────────────────────────────────────────────────────────────

/** The brand a drag spec carries. */
export const SpecTypeId = "~effect-diagram/drag/Spec" as const
/** The brand a drag spec carries. */
export type SpecTypeId = typeof SpecTypeId

/**
 * A drag's states over a state `S`, the action `A` a drop commits, and how the pointer is matched to them. Plain data;
 * pipe it through the modifiers. Invariant in `S`, so specs over unrelated states never mix (T5, B1); covariant in `A`.
 */
export interface Spec<S, A = S> extends Pipeable.Pipeable, Inspectable.Inspectable {
  readonly [SpecTypeId]: { readonly _S: Types.Invariant<S>; readonly _A: Types.Covariant<A> }
}

/** The tolerance a constraint is held to, by a `vary`'s solve and by what a spec reaches alike. */
export const tolerance = 1e-6 as const

// ── Feel, pointer samples and the solver ──────────────────────────────────────

/**
 * The feel's distances in screen px, read once at the press, at the press's `Camera.zoom`, so a drag feels the same at
 * any zoom; a session's camera is fixed for the drag's life (M2).
 * Each is a `Units.ScreenPx` (and `admitMs` a `Units.Ms`), so a world length or a frame count does not compile (T2);
 * unstable as `Units` is.
 *
 * @stability unstable
 */
export interface FeelConfig {
  /** Displacement that pays a landed render in (64): a third of it at most per sample, so a flick never pops. */
  readonly admitPx: Units.ScreenPx
  /**
   * How much nearer another state must be before the shown one gives way, and how far past where the match last
   * changed it does not change back, whatever changed it (8).
   */
  readonly stickinessPx: Units.ScreenPx
  /** How far from every state a generated drag's background takes over (48). */
  readonly farPx: Units.ScreenPx
  /** Under this, a move is hand tremor: admission goes by time instead (2). */
  readonly jitterPx: Units.ScreenPx
  /** The time admission takes while the pointer stays within `jitterPx` (120). */
  readonly admitMs: Units.Ms
}

/**
 * A pointer sample, `at` in screen px as the host reports it; `StartOptions.camera` takes it into the scene. `t` and
 * `seq` are required (B3), so a velocity never divides by a zero `dt` under the TestClock and a preview names the
 * sample it answers (`Preview.pointerSeq`).
 */
export interface PointerSample {
  readonly at: Scene.Point
  /** Monotonic ms. */
  readonly t: number
  /** Monotonic; echoed as `Preview.pointerSeq`. */
  readonly seq: number
  /**
   * The samples the host merged into this one (`getCoalescedEvents`): each is matched in turn, then `at`, as the
   * samples it merges would be (spec 04's law 12), and they feed the velocity.
   */
  readonly coalesced?: ReadonlyArray<{ readonly at: Scene.Point; readonly t: number }> | undefined
}

/**
 * A `vary`'s solve: its numbers, `scale` screen px per unit each, the grabbed point's miss in px at some numbers, and
 * constraints, each met where it is at most `tolerance`. Plain, not Effects: the solve runs inside a drag's turn, many
 * residuals a move.
 */
export interface VaryProblem {
  readonly params: ReadonlyArray<number>
  readonly scale: ReadonlyArray<number>
  readonly residual: (params: ReadonlyArray<number>) => readonly [number, number]
  readonly constraints: ReadonlyArray<(params: ReadonlyArray<number>) => number>
}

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
 * is drawn (a `Scene`, from the scene the drag starts on; a failure refuses that state), and the spec a press on a part
 * drags. `chain` composes two actions from the start; `hasEnds` and `heldAfter` let an end drag be read off a render.
 */
export interface Target<S, A = S, R = never, E = never> {
  readonly apply: (state: S, action: A) => Option.Option<S>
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
   * Whether the part keyed `part` is grabbed by its ends (a line) in `state`, the state it is pressed in (a key says
   * nothing of ends where a collection holds lines and other parts alike). Absent, no part is.
   */
  readonly hasEnds?: ((part: string, state: S) => boolean) | undefined
  /**
   * Whether the part keyed `part`, grabbed by its ends (`hasEnds`), has a body a press moves too, in `state` (a
   * sequence's message: its place among the steps): pressed past both ends' zones, it is grabbed by its body (D7).
   * Absent, none has: a line is grabbed by its nearer end wherever it is pressed.
   */
  readonly hasBody?: ((part: string, state: S) => boolean) | undefined
  /**
   * The held part's key once `action` is drawn from `state`, the state it applies to (a repeat's `#n` counts the lines
   * before it there). Absent, it keeps its key.
   */
  readonly heldAfter?: ((part: string, action: A, grab: Grab, state: S) => string) | undefined
}

// ── Constructors' options ─────────────────────────────────────────────────────

/** The words a state goes by: a key where the target gives none (`keyOf`), and a label said before its `labelOf`. */
export interface Words {
  readonly key?: string | undefined
  readonly label?: string | undefined
}

/** A `vary`'s numbers, the action they make, and how they are solved and nudged. */
export interface VaryOptions<A> {
  readonly params: ReadonlyArray<number>
  readonly action: (params: ReadonlyArray<number>) => A
  /** Screen px per unit per number; absent, read off the first renders. */
  readonly scale?: ReadonlyArray<number> | undefined
  readonly constraints?: ReadonlyArray<(params: ReadonlyArray<number>) => number> | undefined
  /** The grabbed point for some numbers, when it is known without drawing. */
  readonly guess?: ((params: ReadonlyArray<number>) => Scene.Point) | undefined
  /**
   * The keyboard's nudge per number (8; 40 with Shift). Give one where 8 is past the constraints, as for a share from 0
   * to 1: the keys pass a part by that they cannot move.
   */
  readonly step?: ReadonlyArray<number> | undefined
}

/** What a custom operator sees on each move. */
export interface CustomView {
  /** The pointer, in the scene's space. */
  readonly pointer: Scene.Point
  /**
   * Each child's distance from the pointer in screen px: from where the pointer lands it (its target plus the press's
   * offset from the grabbed point, as `targetOf` answers); `Infinity` for one with no target yet.
   */
  readonly distancesPx: ReadonlyArray<number>
  /** The child shown before this move. */
  readonly shown: Option.Option<number>
}

/**
 * Hysteresis: the background comes on past `gapOut` screen px from the nearest state, and off again inside `gapIn`. A
 * gap left out is the feel's in effect at the press (`Feel`): `gapOut` its `farPx`, `gapIn` that less its
 * `stickinessPx`, 48 and 40 by default. Given the other way round, the larger is `gapOut`.
 */
export interface Gaps {
  readonly gapIn?: number | undefined
  readonly gapOut?: number | undefined
}

// ── Sessions ──────────────────────────────────────────────────────────────────

/**
 * What a drag shows on one frame, stamped with the sample it answers, the spec's epoch (a switch or a rebase starts
 * one) and the shown state's key; `choice` is an `Option` (B6).
 */
export interface Preview<A> {
  readonly pointerSeq: number
  readonly epoch: number
  /** The shown state's key, `""` at the start. A vary's is the vary's own, never its numbers. */
  readonly matchId: string
  /**
   * What a drop now lands on; `None` at the start, where a drop puts the part back, and where a continuous state is
   * drawn back where nothing one sees differs from the start's scene: no box, corner or path point half a screen px
   * off, no other words, no opacity or colour moved half a px as spec 04's `still` counts it (a drag out and back is
   * no edit).
   */
  readonly choice: Option.Option<A>
  /**
   * What a drop now lands on, in words: its place's own (`Words.label`), else the target's for its action (`labelOf`).
   * A drag that went on from a state keeps that state's words till it shows the next. `""` where neither gives any, and
   * where a drop puts the part back.
   */
  readonly label: string
  /** The state the scene stands for, before `onDrop`'s maps (a branch transition plays its changes). */
  readonly shown: Option.Option<A>
  /** The shown state follows the pointer (a `vary`, a `between`'s blend): no branch transition plays for it. */
  readonly continuous: boolean
  readonly scene: Scene.Scene
  /** The pointer in the scene's space. */
  readonly pointer: Scene.Point
  /**
   * Screen px per ms, where a spring's is per second: 1,000 times as much for a `Spring.channel` in px, and that over the
   * way's length for a `Curve.spring`, which counts in shares of its way. A degree-2 least-squares fit over the last 20
   * samples or 100 ms, zero after a 40 ms rest.
   */
  readonly velocity: Scene.Point
  readonly drawn: number
  readonly states: number
  /** No render runs or waits. A rebase's reflow may still be easing marks on the drag's time. */
  readonly settled: boolean
}

/**
 * A drag's press and how it runs. Samples are in screen px, so the drag takes the camera's whole map into the scene;
 * a host that zooms mid-drag cancels or rebases the drag, which keeps the camera of its press.
 */
export interface StartOptions<S, A = S> {
  readonly state: S
  readonly scene: Scene.Scene
  /** The part pressed, by its key. */
  readonly part: string
  readonly pointer: PointerSample
  /**
   * The camera the samples are seen through, its point at the screen's origin: a sample at `s` is the scene's
   * `(x, y) + s / zoom`, turned back by `rotate` (`Camera.unproject` over a 0 × 0 viewport). A host whose camera
   * centres a viewport passes it with `(x, y)` the scene point at the viewport's `(0, 0)` (what
   * `Camera.unproject(camera, viewport, { x: 0, y: 0 })` holds). Absent, `Camera.identity`.
   */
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
 * names, their renders marked stale and drawn again nearest first.
 */
export type RebaseDecision =
  | { readonly _tag: "Abort" }
  | { readonly _tag: "Regenerate" }
  | { readonly _tag: "Rebase"; readonly keep: ReadonlyArray<number> }

/** How a rebase decides. */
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
  /** A switch or a regenerating rebase replaces the spec. */
  readonly spec: Effect.Effect<Spec<S, A>>
  /** Lossy, latest wins: a slow reader sees the newest preview, never a backlog. */
  readonly previews: Stream.Stream<Preview<A>>
  readonly latest: Effect.Effect<Preview<A>>
  /** Offered to the actor (latest wins); the preview it makes arrives on `previews`. */
  readonly move: (sample: PointerSample) => Effect.Effect<void>
  /**
   * An edit from elsewhere, mid-drag: the drag goes on from `nextState` drawn as `nextScene`, in a new epoch. One actor
   * turn reads the held state, decides and acts, so no move lands between the decision and what it decided about.
   * Unless it aborts, the scene on screen stays till the new epoch's render of what is shown lands; then the marks the
   * edit moved (all but the held part's) ease there over 150 ms of the drag's time: the samples' `t`, run on by the
   * `Clock` from the newest sample on (a preview a 16 ms tick of it), so under a `TestClock` that stands still the
   * samples' time alone.
   */
  readonly rebase: (
    nextState: S,
    nextScene: Scene.Scene,
    options?: RebaseOptions<A>
  ) => Effect.Effect<Rebased<A>>
  /**
   * The keyboard, in screen px: from `from`, the nearest place the pointer lands a target (as `targetOf` answers) in
   * `direction` (within 45°), or a `vary` nudged by its step.
   */
  readonly towards: (from: Scene.Point, direction: Scene.Point, big?: boolean) => Option.Option<Scene.Point>
  /**
   * Waits (`TxRef` + `Effect.txRetry`) until no render runs and none waits: a test settles on it. A reflow under way
   * goes on after, as time passes.
   */
  readonly awaitSettled: Effect.Effect<void>
  /** Ends the drag on the preview's choice, checked by `apply`; composed by `chain` after a switch. */
  readonly drop: Effect.Effect<Option.Option<A>>
  /** Ends the drag on the start state, exactly as it was. */
  readonly cancel: Effect.Effect<void>
}

// ── The engine's own ──────────────────────────────────────────────────────────

/** A state as a spec is written: its action, and its key and words where the author gave them. */
export interface Written<A> {
  readonly action: A
  readonly key?: string | undefined
  readonly label?: string | undefined
}

/**
 * One reachable state as the engine holds it: its key (one state per key), its words (`""` for none), and the action a
 * drop there commits. Internal: a preview hands out the action and the words.
 */
export interface Choice<A> {
  readonly key: string
  readonly label: string
  readonly action: A
}
