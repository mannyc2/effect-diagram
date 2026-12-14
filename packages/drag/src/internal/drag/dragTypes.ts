/**
 * The drag vocabulary `Drag` shares with its engine (`./engine.ts`, `./nodes.ts`): specs over any state `S` and the
 * action `A` a drop commits, the target that checks and draws a state, the previews a drag shows, and a session. Drag
 * knows nothing of a diagram: a diagram's catalog, patches and layout are core's (`Diagram.dragTarget`). `Drag`
 * re-exports them.
 */
import type * as Scene from "@effect-diagram/scene/Scene"
import type * as Duration from "effect/Duration"
import type * as Effect from "effect/Effect"
import type * as Inspectable from "effect/Inspectable"
import type * as Option from "effect/Option"
import type * as Pipeable from "effect/Pipeable"
import type * as Stream from "effect/Stream"

/** The brand every `Spec` carries; the engine's specs (`./nodes.ts`) implement it. */
export const SpecTypeId = "~effect-diagram/drag/Spec" as const
export type SpecTypeId = typeof SpecTypeId

/**
 * A drag's states over a state `S`, the action `A` a drop there commits, and how the pointer is matched to them. Plain
 * data; pipe it through the modifiers.
 */
export interface Spec<S, A = S> extends Pipeable.Pipeable, Inspectable.Inspectable {
  /** The state it reads, invariant, and the action it commits, covariant: a brand with no runtime use. */
  readonly [SpecTypeId]: { readonly _S: (_: S) => S; readonly _A: (_: never) => A }
}

/** Where a press fell on a part: `(u, v)` across and down its main mark's box, 0 to 1, or a line's end. */
export type Grab =
  | { readonly _tag: "Body"; readonly u: number; readonly v: number }
  | { readonly _tag: "End"; readonly end: "from" | "to" }

/** Where a part was pressed: the point, in the scene's space, and where that fell on the part's main mark. */
export interface Press {
  /** The point pressed, in the scene's space. */
  readonly at: Scene.Point
  /** Where that fell on the part's main mark. */
  readonly grab: Grab
}

/**
 * A pointer sample: where the pointer is, in the scene's space, when (`t`, ms, monotonic) and its place in the input
 * (`seq`, monotonic, echoed as `Preview.pointerSeq`). `coalesced` are the samples the host merged into this one (a
 * browser's `getCoalescedEvents`): they feed the velocity, not the match.
 */
export interface PointerSample {
  readonly at: Scene.Point
  readonly t: number
  readonly seq: number
  readonly coalesced?: ReadonlyArray<{ readonly at: Scene.Point; readonly t: number }> | undefined
}

/**
 * A change of state as a target moves through it (`Target.move`): how long it takes, and its state at each time, as a
 * script's line has them (`Script.Line`).
 */
export interface Played<S, R = never> {
  /** How long the move takes. */
  readonly duration: Duration.Duration
  /** The state `time` into the move: the state it leaves at zero, the state it goes to from `duration` on. */
  readonly at: (time: Duration.Input) => Effect.Effect<S, never, R>
}

/**
 * What a drag session is handed: how a state `S` takes an action `A` (`apply`, `None` where the state refuses it, so
 * the drag never shows it), how a state is drawn from the scene the drag starts from (`render`), and the spec a press
 * on a part drags (`specAt`). `Drag.target` makes one for a state that is its own action; `Diagram.dragTarget` makes
 * one of a diagram, its actions a catalog's edits. The rest is optional, for targets whose actions are edits.
 */
export interface Target<S, A = S, R = never, E = never> {
  readonly apply: (state: S, action: A) => Option.Option<S>
  /** A state drawn as the scene the drag starts from was: at its width, from it. A failure refuses the state. */
  readonly render: (state: S, from: Scene.Scene) => Effect.Effect<Scene.Scene, E, R>
  /** The spec a press at `at` on the part keyed `part` drags, from `state` drawn as `scene`. */
  readonly specAt: (state: S, scene: Scene.Scene, part: string, at: Scene.Point) => Spec<S, A>
  /** An action's key: one state per key. Absent, a state's own key (`Drag.state`'s), else its place in the spec. */
  readonly keyOf?: ((action: A) => string) | undefined
  /** An action in words, for screen readers, the keyboard and agents: "Move Review into Approvals". */
  readonly labelOf?: ((action: A) => string) | undefined
  /** An action that changes nothing: a drop there puts the part back where it was. Absent, none does. */
  readonly unchanged?: ((action: A) => boolean) | undefined
  /**
   * Two actions in turn as one: the action a drop commits after a switch moved the start (`switchToStateAndFollow`,
   * `withChaining`). Absent, the later one, which is right where an action is the next state.
   */
  readonly chain?: ((before: A, after: A) => A) | undefined
  /** The held part's key once an action is drawn: a line keyed by its ends changes key when an end moves. */
  readonly heldAfter?: ((part: string, action: A, grab: Grab) => string) | undefined
  /** Whether the part keyed `part` is grabbed by its ends (a line), not at a point in its box. */
  readonly hasEnds?: ((part: string) => boolean) | undefined
  /**
   * A blend of states by the target's own join, where it has one (a character, DESIGN-3 §10): the action from `from`
   * to the weighted states mixed. A `between` then draws that action and a drop on it lands there. Absent, a `between`
   * mixes the states' marks (`Morph.blend`) and a drop lands on the heaviest.
   */
  readonly blend?: ((from: S, weighted: ReadonlyArray<readonly [S, number]>) => A) | undefined
  /**
   * A change of state as the target's own move, where it has one (a character, DESIGN-3 §17): from one state to
   * another by its manner, its states on a clock. A board plays it where it would cross-fade two drawings.
   */
  readonly move?: ((from: S, to: S) => Effect.Effect<Played<S, R>, never, R>) | undefined
}

/**
 * One reachable state, as the engine holds it: its key, its words, the action a drop there commits, and whether that
 * action changes nothing. Internal: a preview hands out the action.
 */
export interface Choice<A> {
  readonly key: string
  readonly label: string
  readonly action: A
  readonly same: boolean
}

/** A state as a spec is written: its action, and its key and words where the author gave them. */
export interface Written<A> {
  readonly action: A
  readonly key?: string | undefined
  readonly label?: string | undefined
}

/** What a drag shows on one frame, as the engine composes it (`Preview` is what a session hands out). */
export interface Frame<A> {
  /** What a drop now lands on; undefined is the start, where a drop puts the part back. */
  readonly choice: Choice<A> | undefined
  /** The state the scene stands for, before a drop's maps (`onDrop`); undefined is the start. */
  readonly shown: Choice<A> | undefined
  /** The shown state moves with the pointer: a `vary` solved for it, or a `between`'s blend. */
  readonly continuous: boolean
  readonly scene: Scene.Scene
  readonly pointer: Scene.Point
  readonly drawn: number
  readonly states: number
  readonly settled: boolean
}

/**
 * What a drag shows on one frame, stamped with the pointer sample it answers (`pointerSeq`), the spec's epoch (a
 * switch or a rebase starts a new one) and the match's id (the shown state's key, `""` at the start).
 */
export interface Preview<A> {
  readonly pointerSeq: number
  readonly epoch: number
  readonly matchId: string
  /** What a drop now lands on; `None` is the start, where a drop puts the part back. */
  readonly choice: Option.Option<A>
  /** The state the scene stands for, before a drop's maps (`onDrop`); `None` is the start. */
  readonly shown: Option.Option<A>
  /** The shown state's key and words, for a board's announcements; `""` at the start. */
  readonly label: string
  /** The shown state moves with the pointer: a `vary` solved for it, or a `between`'s blend. */
  readonly continuous: boolean
  /** The choice's render, or a blend; the scene on screen until that render lands. A floating part is at the pointer. */
  readonly scene: Scene.Scene
  readonly pointer: Scene.Point
  /** The pointer's velocity in px per ms: a least-squares fit over its last 100 ms, zero after a 40 ms rest. */
  readonly velocity: Scene.Point
  /** States drawn so far, of all those the spec reaches (a `vary` counts as one). */
  readonly drawn: number
  readonly states: number
  /** Every render has landed and every target glided in: the drag is the settled spec. */
  readonly settled: boolean
}

/**
 * A drag's press: the state and the scene it is drawn as, the part pressed and the sample it was pressed at; and how
 * it runs: how many scenes it keeps, its spec if built already, and the camera's zoom.
 */
export interface StartOptions<S, A = S> {
  readonly state: S
  readonly scene: Scene.Scene
  /** The part pressed, by its key. */
  readonly part: string
  /** The press, in the scene's space. */
  readonly pointer: PointerSample
  /** Scenes kept beside the targets, the nearest the pointer; default 8. Targets are kept for every state. */
  readonly keep?: number | undefined
  /**
   * The spec this press drags, when the caller built it already (`Target.specAt`, on the same scene, part and point):
   * a board builds it on the press to learn whether the part moves, and starts the drag on it past the slop.
   */
  readonly spec?: Spec<S, A> | undefined
  /**
   * Screen px per scene unit (the camera's zoom, default 1): the feel's distances (`Drag.Feel`) are screen px, so a
   * drag feels the same at every zoom.
   */
  readonly zoom?: number | undefined
}

/** A drag in progress; it lives as long as its scope, and `drop` or `cancel` end it early. */
export interface Session<S, A = S> {
  readonly spec: Spec<S, A>
  /** The latest preview at any time, lossy: a slow reader sees the newest, never a backlog. */
  readonly previews: Stream.Stream<Preview<A>>
  /** The preview now. */
  readonly latest: Effect.Effect<Preview<A>>
  /** A pointer sample, matched at once; it never waits for a render. Answers with the preview it makes. */
  readonly move: (sample: PointerSample) => Effect.Effect<Preview<A>>
  /**
   * The keyboard: from `from`, the nearest target in `direction` (within 45° of it), or `None` where none lies that
   * way; a `vary` is nudged instead, by its step per axis (five steps when `big`). `move` there to take it. Plain.
   */
  readonly towards: (from: Scene.Point, direction: Scene.Point, big?: boolean) => Option.Option<Scene.Point>
  /** Waits until no render runs and none waits within the prefetch budget: a test settles on it. */
  readonly awaitSettled: Effect.Effect<void>
  /** Ends the drag on the preview's state, checked, and interrupts the renders; `None` is the start. */
  readonly drop: Effect.Effect<Option.Option<A>>
  /** Ends the drag on the start state, exactly as it was. */
  readonly cancel: Effect.Effect<void>
  /**
   * An edit from elsewhere, mid-drag: the drag goes on from `state` drawn as `scene`, the part held where the pointer
   * is (a new epoch). `false`, changing nothing, where the scene draws the held part no more.
   */
  readonly rebase: (state: S, scene: Scene.Scene) => Effect.Effect<boolean>
}
