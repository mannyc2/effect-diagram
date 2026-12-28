# Module Curation Sheet 04: Phase 4 — `@effect-diagram/drag` (`Drag`, `DragTesting`), `@effect-diagram/board` (`Stage`, `Board`, `A11y`, `ui`) & `effect-diagram/Layers`

- **Governs:** Phase 4 ([specs/04-interaction-and-board.md](../04-interaction-and-board.md)) — Layer 3b & Layer 4/5
  interactive public API contracts
- **Audits:** [packages/drag/etc/drag.api.md](../../packages/drag/etc/drag.api.md) (38 v1 exports: 34 `Drag` + 4
  `DragTesting`) and [packages/board/etc/board.api.md](../../packages/board/etc/board.api.md) (24 v1 exports: 13
  `Board` + 9 `ui` + 2 `ui/testing`)
- **Conforms to:** [docs/api-design.md](../../docs/api-design.md) (`API-01`–`API-10`) &
  [docs/patterns.md](../../docs/patterns.md) (`PAT-01`–`PAT-20`)
- **Status:** §3.1–3.2 frozen as contracts C2 and C4 (M1, 2026-12-14): compiled declarations in
  `packages/effect-diagram/test/contracts/`, held by `packages/effect-diagram/test/types/drag-board.type.test.ts`

---

## 1. Mental Model & Non-Goals

Phase 4 delivers **provably-correct interactive feel** across two clean layers without a single sideways or upward
package cycle (`PAT-19`):

- **Layer 3b — `@effect-diagram/drag` (`Drag`, `DragTesting`):**
  - Polymorphic spatial state-space algebra `Drag.Spec<S, A = S>` over **any** application state `S`, importing
    strictly Layer 0 (`@effect-diagram/scene`) and Layer 2 (`@effect-diagram/morph`) — ZERO `Part`, `Patch`, `Layout`,
    `TextMetrics`, or `Motion` imports!
  - Driven by a dedicated **single-owner Drag actor** (one fiber takes asks first, then landings, then the newest move + static
    `Scene.index.kNearest` + `PubSub.sliding({ capacity: 1, replay: 1 })` previews + `TxRef<Status>` via `Effect.txRetry`),
    screen-px `Drag.Feel` (`Context.Reference`), swappable `Drag.VarySolver` (`Context.Service`: dual 2×2 LM + COBYLA),
    and **18 black-box `DragTesting.feel` laws** evaluated purely over the `Preview` stream (zero `Started.memory`
    white-box hooks!).
- **Layer 4 — `@effect-diagram/board` (`Stage`, `Board`, `A11y`, `ui`, `ui/testing`):**
  - **`Stage`** is the generic interactive runtime over any `Visual`/`Scene` + Layer 0 `Camera` + `Motion.Player` +
    `Drag.Target<S>` + hierarchical `ToolState` statechart (zero `Diagram` dependency!).
  - **`Board<M>`** specializes `Stage` for structured `Diagram<M, E>` editing: optimistic-CAS STM `TxRef<BoardDoc>` +
    bounded `TxPubSub` (with `accept` and Stage-1 `Visual.prepare` strictly outside transactions), `dual` `Board.batch`/
    history marks (`S5`), `Binding<M>`, formal non-conflict drag rebase, HLC `Board.Persistence`, `A11y.Announcer`, and
    public `board.viewAdapter` (deleting `board.ts:64-66,113` `WeakMap`s!).
  - **`ui`** binds `Board`/`Stage` to `effect/ui` + `effect/reactivity` (`UiAtom`, `MediaQueries.listen` →
    `Motion.Preferences`, `AnimationFrames.listen` → `FrameClock.layerUi`, open `BoardPlugin[]`).
- **Layer 5 — `effect-diagram/Layers`:**
  - Transparent one-line bundle presets (`Layers.headless`, `Layers.render`, `Layers.browser`, `Layers.test`) so Tier-1
    users wire explicit `Context.Service` capabilities in a single `.pipe(Effect.provide(...))` call.
- **Explicit Non-Goals:**
  - Zero `Catalog`/`Patch`/`Layout.Rule` drag generation inside `@effect-diagram/drag` (lives strictly in Layer 4
    `@effect-diagram/core`'s `DragTarget.make` — breaks `drag ↔ core` cycle).
  - Zero HLC `EventLog` network sync inside core `Board` (implemented as opt-in Layer 5 `@effect-diagram/board/EventLog`
    in Sheet 05).

---

## 2. Complete Diff Audits Against `drag.api.md` & `board.api.md`

### 2.1 `@effect-diagram/drag` (38 v1 exports: 34 `Drag` + 4 `DragTesting`)

| v1 Export                                                                                                                                                                                                                                         | Cross-Repo Usage                                     | Disposition                                                         | v2 Module & Contract                                                                                                                                                                                                                                                                                                       |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- | ------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Choice`, `Draggable`, `Generated`, `Gesture`, `Override`, `ValueAxis`, `generate`, `specAt`, `moves`, `valueSpec`                                                                                                                                | `agent`, `board`, `core`, `types`, `testing`, `docs` | **Move → `@effect-diagram/core`** (under `Diagram` / `DragCatalog`) | Eliminates `drag ↔ core` cycle and removes `Part`, `Patch`, `Layout`, and `TextMetrics` imports from `@effect-diagram/drag` (`PAT-19`, P0-06).                                                                                                                                                                             |
| `Frame`                                                                                                                                                                                                                                           | `board`                                              | **Rename & Upgrade → `Preview<A>`**                                 | Eliminates "frame" collision (`Spec 01`); adds `pointerSeq`, `epoch`, `matchId`, `velocity`, and upgrades `choice` to `Option.Option<A>`.                                                                                                                                                                                  |
| `Spec<M>`, `SpecTypeId`                                                                                                                                                                                                                           | `board`, `effect-diagram`                            | **Upgrade → `Spec<S, A = S>`**                                      | Polymorphic over any state `S` and action `A`; adds `Inspectable`; uses canonical `"~effect-diagram/drag/Spec"` `TypeId`.                                                                                                                                                                                                  |
| `Target<M>`                                                                                                                                                                                                                                       | `board`, `core`                                      | **Upgrade → `Target<S, A = S, R = never, E = never>`**              | Drops `Draggable<M>`, `Patch`, and hardcoded `TextMetrics`; adds Tier-1 **`Drag.target<S>`** helper (`S4`).                                                                                                                                                                                                                |
| `Session<M>`                                                                                                                                                                                                                                      | `board`                                              | **Upgrade → `Session<S, A = S>`**                                   | `move(PointerSample)` (required monotonic `t` + `seq`), `previews: Stream<Preview<A>>` (`PubSub.sliding(1, 1)`), `latest`, `rebase`, `awaitSettled` (`TxRef` + `Effect.txRetry`, replaces racy `idle()`), `drop: Effect<Option<A>>`, `towards: (...) => Option<Point>`.                                                    |
| `start`                                                                                                                                                                                                                                           | `board`, `core`, `bench`                             | **Upgrade → `dual` + Polymorphic `R`**                              | Replaces double-curried `start(t)(m, ...)` and drops hardcoded `TextMetrics` from `R`.                                                                                                                                                                                                                                     |
| `fixed`, `vary`, `dropTarget`, `closest`, `between`, `whenFar`, `switchToStateAndFollow`, `withFloating`, `withSnapRadius`, `onDrop`, `during`, `withChaining`, `withDropTransition`, `withBranchTransition`, `reach`, `transitions`, `mainMarks` | `board`, `types`, `testing`, `docs`                  | **Keep & Upgrade (Polymorphic `<S, A>`)**                           | `between`: convex hull + Delaunay/natural-neighbor evaluating `vary` children; `whenFar`: hysteresis `{ gapIn, gapOut }`; `closest`: `{ stickiness?, lockPast? }`; `withDropTransition`/`withBranchTransition`: Layer 2 `Transition.TransitionOptions`; `withChaining`: true frame stack; `during`: receives `Preview<A>`. |
| `DragTesting` (`Case`, `Law`, `Result`, `feel`)                                                                                                                                                                                                   | `testing`, `effect-diagram`                          | **Upgrade (Black-Box, 18 Laws)**                                    | Zero `Started.memory` white-box reads; `Case<S>` uses `{ state: S, scene }`; runs all 18 black-box laws over `Preview` stream across any swapped `VarySolver` / engine (`PAT-20`).                                                                                                                                         |
| _(new)_                                                                                                                                                                                                                                           | —                                                    | **Add**                                                             | `state`, `target` (`S4`), `custom` (open operator), `onDropModel`, `FeelConfig`, `Feel` (`Context.Reference`, screen px), `layerFeel`, `PointerSample`, `tolerance` (`1e-6`), `VaryProblem`, `VarySolver` (`Context.Service`), `layerLevenbergMarquardt`, `layerCobyla`, `isSpec`.                                         |

### 2.2 `@effect-diagram/board` (24 v1 exports: 13 `Board` + 9 `ui` + 2 `ui/testing`)

| v1 Export                                                                                                   | Cross-Repo Usage              | Disposition                                      | v2 Contract / Rationale                                                                                                                                                                                                                                                                                                                                    |
| ----------------------------------------------------------------------------------------------------------- | ----------------------------- | ------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Board.make`, `Board.makeRecorded`                                                                          | `testing`, `bench`, `docs`    | **Upgrade → Predicate `dual`**                   | Eliminates double-curried `Board.make(diagram)(model, opts)`; removes internal `WeakMap`s (`board.ts:64-66,113`).                                                                                                                                                                                                                                          |
| `Board.Board<M>`                                                                                            | `testing`, `docs`             | **Upgrade**                                      | Adds `TypeId`, `Pipeable`, `Inspectable`, `update(f)`, `modify(optic, f)`, `camera` (`SubscriptionRef<Camera.Camera>` + helpers), `viewAdapter: ViewAdapter<M>` (`PAT-19`), `atoms: BoardAtoms<M>`.                                                                                                                                                        |
| `Board.Event`                                                                                               | `testing`, `docs`             | **Upgrade (`Option`)**                           | `"Hovered"` carries `part: Option.Option<string>` (replaces `string \| undefined`, `API-06`).                                                                                                                                                                                                                                                              |
| `Board.Interaction`                                                                                         | `effect-diagram`              | **Upgrade**                                      | `Stage.Interaction<Diagram.Choice>`: `"Dragging"` carries `preview: Drag.Preview<Diagram.Choice>` (replaces `Drag.Frame`).                                                                                                                                                                                                                                 |
| `Board.Options`                                                                                             | `drag`, `testing`             | **Upgrade**                                      | Adds `target?` (a `Diagram.DragTarget<M>`, replacing `drag`), `bindings?`, `tools?`, `camera?`, `replica?`; generalizes `accept` to return `Effect<AcceptResult, never, R>` outside STM locks.                                                                                                                                                             |
| `Board.Author`, `Change`, `Input`, `Recorded`, `Size`, `Snapshot`, `State`                                  | `testing`, `docs`             | **Keep & Document**                              | `Input` pointer events carry monotonic `t` + `seq` + `coalesced?`; `State` includes `camera: Camera.Camera` and `hlc: Hlc`; zero `// (undocumented)` fields.                                                                                                                                                                                               |
| `ui` (`BoardView`, `DiagramView`, `Responsive`, `Figure`, `BoardFeature`, `zoom`, `build`, `cards`, `copy`) | `apps/docs`, `effect-diagram` | **Upgrade → Open `BoardPlugin[]` + `effect/ui`** | Keeps `DiagramView`, `Responsive`, `Figure`, `BoardView`; upgrades closed `BoardFeature` union to open tree-shakeable `BoardPlugin<M>[]` (`plugins.zoomHud()`, `plugins.minimap()`, `plugins.snapGuides()`, `plugins.build()`, `plugins.cards()`, `plugins.copy()`) wired via `UiAtom`, `Feature`, `MediaQueries.listen`, `AnimationFrames.listen`.        |
| `ui/testing` (`TestBoard`, `make`)                                                                          | `effect-diagram`              | **Keep & Upgrade**                               | Predicate `dual` `make(diagram, model, options?)` + `MessageLog` assertions.                                                                                                                                                                                                                                                                               |
| _(new)_                                                                                                     | —                             | **Add**                                          | **`Stage`** (generic non-diagram interactive runtime), **`ToolState<Ctx>`**, **`Binding<M>`**, `dual` **`batch`/`mark`/`squashToMark`/`bailToMark`** (`S5`), **`Persistence`** (HLC `Context.Service`), **`ViewAdapter<M>`**, **`A11y.Announcer`** (`Context.Service` + `layerUi` / `layerRecorder`), **`FrameClock.layerUi`**, **`Preferences.layerUi`**. |

---

## 3. Complete Public Surface (Zero `...` Ellipses, `API-01` Sections 1–6)

### 3.1 `@effect-diagram/drag/Drag` & `@effect-diagram/drag/DragTesting` (Layer 3b)

_Frozen 2026-12-14 as contract C2 (M1): the compiled declarations are
[`test/contracts/drag.ts`](../../packages/effect-diagram/test/contracts/drag.ts) and
[`dragTesting.ts`](../../packages/effect-diagram/test/contracts/dragTesting.ts), each changed decision with its why,
held by [`drag-board.type.test.ts`](../../packages/effect-diagram/test/types/drag-board.type.test.ts). This text was
edited to match; where they still differ, the contract wins. The decisions that changed this sheet: a drag renders a
`Scene`; `VaryProblem` and `VarySolver.solve` are plain; `Target` gains `chain`, `hasEnds` and `heldAfter` (and, in
M2 for D7, `hasBody`), while `v2/p4-drag`'s `blend` moves to `between`'s `join` and its `move` to core; `custom` picks
among child specs (no `Match`, no `OperatorContext`); `Preview` gains `shown` and `continuous`; `Session.spec` is an
Effect and `rebase` answers `Rebased<A>`; `start` and `feel` fail with `never`._

```ts
import type * as Transition from "@effect-diagram/morph/Transition"
import type * as Camera from "@effect-diagram/scene/Camera"
import type * as Scene from "@effect-diagram/scene/Scene"
import type * as Units from "@effect-diagram/scene/Units"
import type * as Context from "effect/Context"
import type * as Effect from "effect/Effect"
import type * as Inspectable from "effect/Inspectable"
import type * as Layer from "effect/Layer"
import type * as Option from "effect/Option"
import type * as Pipeable from "effect/Pipeable"
import type * as Scope from "effect/Scope"
import type * as Stream from "effect/Stream"
import type * as Types from "effect/Types"

// ── 1. Model, Identity, Screen-px Feel, PointerSample & VarySolver ───────────

export const SpecTypeId = "~effect-diagram/drag/Spec" as const
export type SpecTypeId = typeof SpecTypeId

/** Shared constraint & reach tolerance (`1e-6`, eliminates `nodes.ts:68` vs `:94` mismatch). */
export const tolerance: 1e-6

/** Polymorphic spatial drag specification (`Pipeable`, `Inspectable`; invariant in `S`, covariant in `A`). */
export interface Spec<S, A = S> extends Pipeable.Pipeable, Inspectable.Inspectable {
  readonly [SpecTypeId]: { readonly _S: Types.Invariant<S>; readonly _A: Types.Covariant<A> }
}

export const isSpec: (u: unknown) => u is Spec<unknown, unknown>

/**
 * Screen-pixel feel constants (zoom-invariant), branded (T2). M2: read once at the press, in screen px at the press's
 * `Camera.zoom`; a session's camera is fixed for the drag's life. M3's page tools (touch panning, a pinch) must end a
 * drag or carry the camera into it.
 */
export interface FeelConfig {
  /** Displacement admission threshold in screen px (default `64`, capped <= 1/3 fade per frame). */
  readonly admitPx: Units.ScreenPx
  /** Hysteresis stickiness around current choice in screen px (default `8`). */
  readonly stickinessPx: Units.ScreenPx
  /** Default outer exit distance for `whenFar` in screen px (default `48`). */
  readonly farPx: Units.ScreenPx
  /** Below this jitter radius in screen px, admission switches to time-based `admitMs` (default `2`). */
  readonly jitterPx: Units.ScreenPx
  /** Time-based admission duration when pointer stays within `jitterPx` (default `120` ms). */
  readonly admitMs: Units.Ms
}

/** Required monotonic pointer sample — eliminates `dt = 0` NaN under `TestClock` and captures 120 Hz coalesced points. */
export interface PointerSample {
  /** Pointer position in screen px. */
  readonly at: Scene.Point
  /** Monotonic timestamp in ms (required). */
  readonly t: number
  /** Monotonic sequence counter echoed verbatim in `Preview.pointerSeq`. */
  readonly seq: number
  /**
   * Optional browser coalesced high-frequency points: matched in turn before the sample's own `at`, as the samples
   * merged would be (M2), and feeding the degree-2 least-squares velocity ring.
   */
  readonly coalesced?: ReadonlyArray<{ readonly at: Scene.Point; readonly t: number }> | undefined
}

/** Where a press fell on a part: `(u, v)` across its main mark's box, or a line's end. */
export type Grab =
  | { readonly _tag: "Body"; readonly u: number; readonly v: number }
  | { readonly _tag: "End"; readonly end: "from" | "to" }

export interface Press {
  readonly at: Scene.Point
  readonly grab: Grab
}

/**
 * Polymorphic drag target over arbitrary state `S` and commit action `A` (zero Diagram/Patch/TextMetrics coupling!).
 * `render` takes and gives a `Scene` (a drag shows scenes, whatever D1 makes of `Visual`). `chain` composes two actions
 * from the start (`chainRoundTrip`); `hasEnds`/`heldAfter` let an end drag be read off a render (`reach`, `follow`),
 * `hasEnds` in the state pressed (a key says nothing of ends where a collection holds lines and other parts alike;
 * M2), `heldAfter` from the state its action applies to, its whole patch read (two actions chained too; a repeat line's
 * `#n` counts the lines before it there; M2); `hasBody` grabs a line by its body where pressed past both ends' zones,
 * where it has one (a sequence's message, its place among the steps; D7, M2).
 * No `unchanged` (structural `Equal`), no `blend` (`between`'s `join`), no `move` (core's `Diagram.DragTarget`).
 */
export interface Target<S, A = S, R = never, E = never> {
  readonly apply: (state: S, action: A) => Option.Option<S>
  readonly render: (state: S, from: Scene.Scene) => Effect.Effect<Scene.Scene, E, R>
  readonly specAt: (state: S, scene: Scene.Scene, part: string, at: Scene.Point) => Spec<S, A>
  readonly keyOf?: ((action: A) => string) | undefined
  readonly labelOf?: ((action: A) => string) | undefined
  readonly chain?: ((before: A, after: A) => A) | undefined
  readonly hasEnds?: ((part: string, state: S) => boolean) | undefined
  readonly hasBody?: ((part: string, state: S) => boolean) | undefined
  readonly heldAfter?: ((part: string, action: A, grab: Grab, state: S) => string) | undefined
}

/**
 * Continuous parameter optimization problem passed to swappable `VarySolver`. Plain, not Effects: the solve runs in
 * the actor's kernel step, many residuals a move.
 */
export interface VaryProblem {
  readonly params: ReadonlyArray<number>
  /** Screen pixels per unit per parameter (normalizes Jacobian conditioning). */
  readonly scale: ReadonlyArray<number>
  readonly residual: (params: ReadonlyArray<number>) => readonly [number, number]
  /** Inequality constraints feasible when `c(params) <= Drag.tolerance`. */
  readonly constraints: ReadonlyArray<(params: ReadonlyArray<number>) => number>
}

export interface VaryOptions<A> {
  readonly params: ReadonlyArray<number>
  readonly action: (params: ReadonlyArray<number>) => A
  readonly scale?: ReadonlyArray<number> | undefined
  readonly constraints?: ReadonlyArray<(params: ReadonlyArray<number>) => number> | undefined
  readonly guess?: ((params: ReadonlyArray<number>) => Scene.Point) | undefined
  /** The keyboard's nudge per number (`keyboardDragLaw`). */
  readonly step?: ReadonlyArray<number> | undefined
}

/** What a `custom` operator sees on each move. */
export interface CustomView {
  readonly pointer: Scene.Point
  /** Each child's distance from the pointer in screen px; `Infinity` for one with no target yet. */
  readonly distancesPx: ReadonlyArray<number>
  readonly shown: Option.Option<number>
}

/** Black-box observable preview stamped with `pointerSeq`, `epoch`, and `matchId` (zero white-box `memory`!). */
export interface Preview<A> {
  readonly pointerSeq: number
  readonly epoch: number
  readonly matchId: string
  readonly choice: Option.Option<A>
  /** What a drop lands on in words: its place's own (`Words.label`), else the target's `labelOf`; `""` for none. */
  readonly label: string
  /** The state the scene stands for, before `onDrop`'s maps (a branch transition plays its changes). */
  readonly shown: Option.Option<A>
  /** The shown state follows the pointer (a `vary`, a `between`'s blend): no branch transition. */
  readonly continuous: boolean
  readonly scene: Scene.Scene
  readonly pointer: Scene.Point
  /** Least-squares velocity over a 20-sample / 100 ms / degree-2 ring (zeroed after 40 ms gap). */
  readonly velocity: Scene.Point
  readonly drawn: number
  readonly states: number
  readonly settled: boolean
}

export interface StartOptions<S, A = S> {
  readonly state: S
  readonly scene: Scene.Scene
  readonly part: string
  readonly pointer: PointerSample
  /**
   * The camera the samples are seen through, its point at the screen's origin: a sample at `s` is the scene's
   * `(x, y) + s / zoom`, turned back by `rotate` (`Camera.unproject` over a 0 × 0 viewport). A host whose camera
   * centres a viewport passes it with `(x, y)` the scene point at the viewport's `(0, 0)` (what
   * `Camera.unproject(camera, viewport, { x: 0, y: 0 })` holds). Absent, `Camera.identity`.
   */
  readonly camera?: Camera.Camera | undefined
  readonly spec?: Spec<S, A> | undefined
  readonly keep?: number | undefined
}

/** What the drag held when an edit landed under it: what `Conflict.decide` reads. */
export interface Held<A> {
  readonly shown: Option.Option<A>
  /** Every action the spec listed, in its order: what `Rebase.keep` indexes. */
  readonly choices: ReadonlyArray<A>
}
/** The board's `Conflict.Decision` is one (its `Abort` carries a reason too). */
export type RebaseDecision =
  | { readonly _tag: "Abort" }
  | { readonly _tag: "Regenerate" }
  | { readonly _tag: "Rebase"; readonly keep: ReadonlyArray<number> }
export interface RebaseOptions<A> {
  /** Absent, `Regenerate`. Pure: it runs inside the actor's turn, so no move lands between decision and act. */
  readonly decide?: ((held: Held<A>) => RebaseDecision) | undefined
}
export interface Rebased<A> {
  readonly held: Held<A>
  readonly decision: RebaseDecision
  readonly epoch: number
}

/** Live single-owner Drag actor session (one fiber's turns + `PubSub.sliding` + `TxRef<Status>`). */
export interface Session<S, A = S> {
  /** An Effect: a switch or a regenerating rebase replaces the spec. */
  readonly spec: Effect.Effect<Spec<S, A>>
  readonly previews: Stream.Stream<Preview<A>>
  readonly latest: Effect.Effect<Preview<A>>
  readonly move: (sample: PointerSample) => Effect.Effect<void>
  readonly rebase: (nextState: S, nextScene: Scene.Scene, options?: RebaseOptions<A>) => Effect.Effect<Rebased<A>>
  readonly towards: (from: Scene.Point, direction: Scene.Point, big?: boolean) => Option.Option<Scene.Point>
  readonly awaitSettled: Effect.Effect<void>
  readonly drop: Effect.Effect<Option.Option<A>>
  readonly cancel: Effect.Effect<void>
}

// ── 2. Constructors (`API-03`: Primary Payload Positional, Trailing `options?`) ─

/** Tier-1 direct-state target constructor (`S4`): defaults `apply` to `(_, next) => Option.some(next)` for `A = S`. */
export const target: <S, R = never, E = never>(options: {
  readonly render: (state: S, from: Scene.Scene) => Scene.Scene | Effect.Effect<Scene.Scene, E, R>
  readonly specAt: (state: S, scene: Scene.Scene, part: string, at: Scene.Point) => Spec<S, S>
  readonly apply?: ((state: S, action: S) => Option.Option<S>) | undefined
  readonly keyOf?: ((action: S) => string) | undefined
  readonly labelOf?: ((action: S) => string) | undefined
}) => Target<S, S, R, E>

/** The words a state goes by: a key where the target gives none (`keyOf`), and a label said before its `labelOf`. */
export interface Words {
  readonly key?: string | undefined
  readonly label?: string | undefined
}
export const state: <S>(next: S, options?: Words & { readonly guess?: Scene.Point | undefined }) => Spec<S, S>
export const fixed: <S, A>(action: A, options?: Words & { readonly guess?: Scene.Point | undefined }) => Spec<S, A>
export const vary: <S, A = S>(options: VaryOptions<A>) => Spec<S, A>
export const dropTarget: <S, A = S>(
  zone: string,
  action: A,
  options?: Words & { readonly in?: "state" | "start" | undefined }
) => Spec<S, A>
export const closest: <S, A>(
  targets: ReadonlyArray<Spec<S, A>>,
  options?: { readonly stickiness?: number | undefined; readonly lockPast?: number | undefined }
) => Spec<S, A>
export const between: <S, A>(
  targets: ReadonlyArray<Spec<S, A>>,
  options?: {
    readonly interpolation?: "delaunay" | "natural-neighbor" | undefined
    readonly sharpness?: number | undefined
    readonly outside?: "project" | "nearest-edge" | undefined
    /** The states blended by the target's own join (a character's); absent, their marks are mixed. */
    readonly join?: ((from: S, weighted: ReadonlyArray<readonly [S, number]>) => A) | undefined
  }
) => Spec<S, A>
export const switchToStateAndFollow: <S, A>(
  action: A,
  follow: (state: S) => Spec<S, A>,
  options?: Words
) => Spec<S, A>
/** Picks one child on each move, or none: every state stays a leaf the engine renders, keys and reaches. */
export const custom: <S, A>(operator: {
  readonly name: string
  readonly specs: ReadonlyArray<Spec<S, A>>
  readonly choose: (view: CustomView) => Option.Option<number>
}) => Spec<S, A>

// ── 3. Combinators & Modifiers (All Predicate-Form `dual`) ───────────────────

export interface Gaps {
  readonly gapIn: number
  readonly gapOut: number
}
export const whenFar: {
  <S, A>(background: Spec<S, A>, options: Gaps): (self: Spec<S, A>) => Spec<S, A>
  <S, A>(self: Spec<S, A>, background: Spec<S, A>, options: Gaps): Spec<S, A>
}
export const withChaining: <S, A>(self: Spec<S, A>) => Spec<S, A>
export const withFloating: <S, A>(self: Spec<S, A>) => Spec<S, A>
export const withSnapRadius: {
  (radiusPx: number): <S, A>(self: Spec<S, A>) => Spec<S, A>
  <S, A>(self: Spec<S, A>, radiusPx: number): Spec<S, A>
}
export const onDrop: {
  <S, A>(f: (action: A, state: S) => A): (self: Spec<S, A>) => Spec<S, A>
  <S, A>(self: Spec<S, A>, f: (action: A, state: S) => A): Spec<S, A>
}
/** Only where actions are states: mapping states means nothing when a drop commits an `A`. */
export const onDropModel: {
  <S>(f: (next: S, prev: S) => S): (self: Spec<S, S>) => Spec<S, S>
  <S>(self: Spec<S, S>, f: (next: S, prev: S) => S): Spec<S, S>
}
export const during: {
  <S, A>(f: (scene: Scene.Scene, preview: Preview<A>) => Scene.Scene): (self: Spec<S, A>) => Spec<S, A>
  <S, A>(self: Spec<S, A>, f: (scene: Scene.Scene, preview: Preview<A>) => Scene.Scene): Spec<S, A>
}
export const withDropTransition: {
  (options: Transition.TransitionOptions): <S, A>(self: Spec<S, A>) => Spec<S, A>
  <S, A>(self: Spec<S, A>, options: Transition.TransitionOptions): Spec<S, A>
}
export const withBranchTransition: {
  (options: Transition.TransitionOptions): <S, A>(self: Spec<S, A>) => Spec<S, A>
  <S, A>(self: Spec<S, A>, options: Transition.TransitionOptions): Spec<S, A>
}

// ── 4. Execution & Inspection (`dual`) ───────────────────────────────────────

/** Fails with `never`: a render that fails refuses the state it draws, which the drag then never shows. */
export const start: {
  <S, A>(
    options: StartOptions<S, A>
  ): <R, E>(target: Target<S, A, R, E>) => Effect.Effect<Session<S, A>, never, Scope.Scope | R>
  <S, A, R, E>(
    target: Target<S, A, R, E>,
    options: StartOptions<S, A>
  ): Effect.Effect<Session<S, A>, never, Scope.Scope | R>
}
export const reach: <S, A>(spec: Spec<S, A>, target?: Pick<Target<S, A>, "keyOf">) => ReadonlyArray<A>
/** Whether a spec holds a `vary`: its numbers between the steps `reach` lists lead somewhere too. */
export const varies: <S, A>(spec: Spec<S, A>) => boolean
export const transitions: <S, A>(
  spec: Spec<S, A>
) => {
  readonly drop?: Transition.TransitionOptions | undefined
  readonly branch?: Transition.TransitionOptions | undefined
}
export const mainMarks: (scene: Scene.Scene) => ReadonlyMap<string, Scene.Mark>

// ── 6. References, Services & Swappable VarySolver Layers (`PAT-20`) ─────────

export class Feel extends /*#__PURE__*/ Context.Reference<FeelConfig>(
  "~effect-diagram/drag/Feel",
  {
    defaultValue: () => ({
      admitPx: Units.ScreenPx.set(64),
      stickinessPx: Units.ScreenPx.set(8),
      farPx: Units.ScreenPx.set(48),
      jitterPx: Units.ScreenPx.set(2),
      admitMs: Units.Ms.set(120)
    })
  }
) {}
export const layerFeel: (override: Partial<FeelConfig>) => Layer.Layer<never>

/** Read optionally (`Effect.serviceOption`, LM when absent): `start` never asks for it, and `R` stays `Scope` (B4). */
export class VarySolver extends /*#__PURE__*/ Context.Service<VarySolver, {
  readonly solve: (problem: VaryProblem) => ReadonlyArray<number>
}>()("~effect-diagram/drag/VarySolver") {}
export const layerLevenbergMarquardt: Layer.Layer<VarySolver>
export const layerCobyla: Layer.Layer<VarySolver>

// ── DragTesting (`@effect-diagram/drag/DragTesting` — Black-Box Only!) ───────

export declare namespace DragTesting {
  export type Law =
    | "reach"
    | "still"
    | "small"
    | "follow"
    | "blend"
    | "order"
    | "escape"
    | "fresh"
    | "flick"
    | "nestedReflow"
    | "jitter"
    | "zoomInvariance"
    | "rateInvariance"
    | "handoff"
    | "chainRoundTrip"
    | "rebase"
    | "betweenExactAtVertices"
    | "betweenFarField"
  export interface Case<S> {
    readonly state: S
    readonly scene: Scene.Scene
  }
  export interface Result {
    readonly law: Law
    readonly ok: boolean
    readonly checked: number
    readonly message?: string | undefined
    readonly counterexample?: unknown
  }
  export const feel: <S, A, R, E>(
    target: Target<S, A, R, E>,
    cases: ReadonlyArray<Case<S>>,
    options?: {
      readonly laws?: ReadonlyArray<Law> | undefined
      readonly zoomLevels?: ReadonlyArray<number> | undefined
    }
  ) => Effect.Effect<ReadonlyArray<Result>, never, R>
}
```

### 3.2 `@effect-diagram/board` (`Stage`, `Board`, `A11y`, `ui`) & `effect-diagram/Layers` (Layer 4–5)

_Frozen 2026-12-14 as contract C4 (M1), `Layers` (C3) and `A11y` excepted: the compiled declarations are
[`test/contracts/stage.ts`](../../packages/effect-diagram/test/contracts/stage.ts),
[`board.ts`](../../packages/effect-diagram/test/contracts/board.ts) and
[`boardView.ts`](../../packages/effect-diagram/test/contracts/boardView.ts), with the core bridge in
[`diagram.ts`](../../packages/effect-diagram/test/contracts/diagram.ts), held by
[`drag-board.type.test.ts`](../../packages/effect-diagram/test/types/drag-board.type.test.ts). This text was edited to
match; where they still differ, the contract wins. The decisions that changed this sheet: the board's drags are a
`Diagram.DragTarget<M>` over core's `Diagram.Choice` (replacing `Options.drag`); tools are erased `Tool`s; the board's
history members are on its handle, which the module's duals call; marks are keyed by entry id; `BoardView` is its own
module, generic in `M`, and answers a function of the parent's `h`; the `Board`-prefixed names lose the prefix._

```ts
import type * as Diagram from "@effect-diagram/core/Diagram"
import type * as Part from "@effect-diagram/doc/Part"
import type * as Patch from "@effect-diagram/doc/Patch"
import type * as Problem from "@effect-diagram/doc/Problem"
import type * as Drag from "@effect-diagram/drag/Drag"
import type * as Solver from "@effect-diagram/layout/Solver"
import type * as Motion from "@effect-diagram/motion/Motion"
import type * as Png from "@effect-diagram/render/Png"
import type * as Camera from "@effect-diagram/scene/Camera"
import type * as Look from "@effect-diagram/scene/Look"
import type * as Scene from "@effect-diagram/scene/Scene"
import type * as Visual from "@effect-diagram/scene/Visual"
import type * as Text from "@effect-diagram/text/Text"
import type * as Context from "effect/Context"
import type * as Effect from "effect/Effect"
import type * as Inspectable from "effect/Inspectable"
import type * as Layer from "effect/Layer"
import type * as Optic from "effect/Optic"
import type * as Option from "effect/Option"
import type * as Pipeable from "effect/Pipeable"
import type * as Scope from "effect/Scope"
import type * as Stream from "effect/Stream"
import type * as SubscriptionRef from "effect/SubscriptionRef"
import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"

// ── Hierarchical ToolState, Bindings, HLC Persistence & A11y ─────────────────

export interface Hlc {
  readonly wallMs: number
  readonly logical: number
  readonly replicaId: string
}

/** `Stage.Input`, re-exported as `Board.Input`: pointer events carry a `Drag.PointerSample` (B3). */
export type Input =
  | { readonly _tag: "Down" | "Move" | "Up" | "Cancel"; readonly sample: Drag.PointerSample; readonly pointer: number }
  | {
    readonly _tag: "Wheel"
    readonly at: Scene.Point
    readonly deltaX: number
    readonly deltaY: number
    readonly ctrl?: boolean | undefined
  }
  | { readonly _tag: "Pinch"; readonly at: Scene.Point; readonly scale: number }
  | {
    readonly _tag: "Key"
    readonly key:
      | "Space"
      | "Enter"
      | "Escape"
      | "ArrowUp"
      | "ArrowDown"
      | "ArrowLeft"
      | "ArrowRight"
      | "Tab"
      | "Home"
      | "End"
      | "+"
      | "="
      | "-"
      | "0"
    readonly shift?: boolean | undefined
  }

export type ToolTransition<Ctx> =
  | { readonly _tag: "Stay"; readonly context?: Ctx | undefined }
  | { readonly _tag: "Enter"; readonly stateId: string; readonly context?: Ctx | undefined }
  | { readonly _tag: "Exit" }

/** Hierarchical statechart node (tldraw StateNode / Zag) supporting `Idle -> Pointing -> Dragging / Pinching`. */
export interface ToolState<Ctx> {
  readonly id: string
  readonly initial?: string | undefined
  readonly children?: ReadonlyArray<ToolState<Ctx>> | undefined
  readonly on: (input: Input, context: Ctx) => ToolTransition<Ctx>
}

/** A tool running, its context hidden: the active path, and the tool after one more input. */
export interface Running {
  readonly id: string
  readonly path: ReadonlyArray<string>
  readonly step: (input: Input) => Running
}
/** What `Stage.make` and `Board.make` take: a `ToolState<Ctx>` is no `ToolState<unknown>`, so tools are erased. */
export interface Tool {
  readonly id: string
  readonly start: () => Running
}
export const tool: <Ctx>(root: ToolState<Ctx>, context: Ctx) => Tool

/** A rule the document keeps, verified by `bindingHoldsLaw`: what else must change so that it holds, or none. */
export interface Binding<M> {
  (model: M): Option.Option<Patch.Patch>
}

export interface CameraOptions {
  readonly zoomSteps?: ReadonlyArray<number> | undefined
  readonly minZoom?: number | undefined
  readonly maxZoom?: number | undefined
  /**
   * What a wheel does, the same on every host: "zoom" (a stage's default) zooms about the pointer, "pan" pans by its
   * deltas (Control or Command with the wheel, a trackpad's pinch, still zooms), "none" does nothing. Each host
   * chooses which wheels to forward, and `BoardView` follows the option as given (`ViewAdapter.wheelBehavior`, M2):
   * under "zoom" or "pan" a plain wheel over the board is the board's, its default prevented and dispatched with
   * `ctrl: false`; under "none" no wheel is, every wheel the page's; absent, only Control or Command with the wheel,
   * which zooms, so an embedded board never takes the page's scroll.
   */
  readonly wheelBehavior?: "zoom" | "pan" | "none" | undefined
}

export type AcceptResult = { readonly _tag: "Accept" } | { readonly _tag: "Reject"; readonly reason: string }

/**
 * What a board and a stage say aloud (M2, spec 04 §3.3): each reads the page's optionally as it is made, under the
 * keys `"selection"`, `"drag"` and `"zoom"`. Given none, each speaks through its own (`layerRef`), which its view's
 * live region shows (`ViewAdapter.changes`).
 */
export class Announcer extends /*#__PURE__*/ Context.Service<Announcer, {
  readonly announce: (
    message: string,
    options?: { readonly level?: "polite" | "assertive" | undefined; readonly key?: string | undefined }
  ) => Effect.Effect<void>
}>()("~effect-diagram/board/A11y/Announcer") {}

export interface Entry {
  readonly hlc: Hlc
  readonly patch: Patch.Patch
  readonly target: "model" | "look"
  /** Who made the edit (`Change.by`); absent, the user. A replay asks `accept` as this author. */
  readonly by?: Author | undefined
}
/** Read optionally (PAT-03). `entries`: every kept entry in clock order, then each one appended later, none lost. */
export class Persistence extends /*#__PURE__*/ Context.Service<Persistence, {
  readonly append: (entry: Entry) => Effect.Effect<void>
  readonly entries: Stream.Stream<Entry>
}>()("~effect-diagram/board/Persistence") {}

// ── Generic Interactive Stage (`@effect-diagram/board/Stage` — No Diagram!) ──
// Built in M2 (lane m2-stage): one actor reads the stage's mailbox, so inputs are handled in order and `input`
// completes once its input is handled; a drag runs in a scope of its own. Pinned by packages/effect-diagram/test/stage/
// (stage, camera, toolstate, browser) and stage-contract.type.test.ts, and run by G3 (test/golden/g3.stage.test.ts).

export declare namespace Stage {
  export const TypeId: "~effect-diagram/board/Stage"
  export type Interaction<A> =
    | { readonly _tag: "Idle" }
    | { readonly _tag: "Hover"; readonly part: string }
    | { readonly _tag: "Dragging"; readonly part: string; readonly preview: Drag.Preview<A> }
  export interface Stage<S, A = S> extends Pipeable.Pipeable, Inspectable.Inspectable {
    readonly [TypeId]: typeof TypeId
    readonly state: SubscriptionRef.SubscriptionRef<S>
    readonly scene: SubscriptionRef.SubscriptionRef<Scene.Scene>
    /**
     * `(x, y)` is the scene point at the view's `(0, 0)` and `zoom` view px per scene px, so a view point `p` shows
     * `(x, y) + p / zoom` (`Camera.unproject` over a 0 × 0 viewport); a press hands it to `Drag.start` as it is.
     */
    readonly camera: SubscriptionRef.SubscriptionRef<Camera.Camera>
    /** Where `A` is used: a view draws a drag's preview from it. */
    readonly interaction: SubscriptionRef.SubscriptionRef<Interaction<A>>
    readonly frames: Stream.Stream<Scene.Scene>
    /** What `BoardView.make(stage)` reads (4.0): a stage goes on a page as a board does. */
    readonly viewAdapter: ViewAdapter<S>
    readonly input: (event: Input) => Effect.Effect<void>
    /** A drag in hand is rebased onto the new state (`Session.rebase`, regenerating). */
    readonly setState: (next: S) => Effect.Effect<void>
    readonly play: (clip: Motion.Clip | Motion.Timeline) => Effect.Effect<void>
  }
  export interface Options<S, A, R, E> {
    readonly state: S
    readonly target: Drag.Target<S, A, R, E>
    /** The scene the first state is drawn from; absent, `Scene.empty(0, 0)`. */
    readonly scene?: Scene.Scene | undefined
    readonly camera?: CameraOptions | undefined
    /**
     * Each started once by `make` and stepped with every input, in order, before the stage's own handling and beside
     * it: spec 04 §3.3 gives no rule by which a tool's active path changes what the stage does, so none does.
     */
    readonly tools?: ReadonlyArray<Tool> | undefined
  }
  /** A part's size as the page measured it, in CSS px. */
  export type Size = Partial<Scene.Size>
  /** A live drawing as its view draws it at a moment: a `Board.State` is one. */
  export interface Viewed<out M = unknown> {
    /** A board's model, or a stage's state: one drawn as the last can still move other parts. */
    readonly model: M
    readonly scene: Scene.Scene
    readonly camera: Camera.Camera
    /** What the camera centres: the scene's box unless given. A stage's is of no size (its camera's own reading). */
    readonly viewport?: Scene.Size | undefined
    readonly interaction: Interaction<unknown>
    /** The parts ringed: a board's selection, the part a stage's keys are on. */
    readonly selection: ReadonlyArray<string>
    readonly width: number | undefined
    readonly look?: Look.Look | undefined
  }
  /**
   * The view's contract, a board's and a stage's alike (`PAT-19`: no `WeakMap`s; passes the Wrapping Law): all that
   * `BoardView` and its plugins read, and what is drawn (`M`), for a plugin that reads it. `Board.ViewAdapter<M>` adds
   * what only a board has (4.0; before, it was the board's alone, with a `pin` no view read, and a page wrote its
   * stage's pointer, touch, wheel, keys, focus and live region itself).
   */
  export interface ViewAdapter<out M = unknown> {
    readonly state: { readonly value: Viewed<M> }
    readonly onScreen: () => Scene.Scene
    readonly dispatch: (input: Input) => Effect.Effect<void>
    readonly resize: (width: number, sizes?: Readonly<Record<string, Size>>) => Effect.Effect<void>
    readonly moves: (part: string) => boolean
    /**
     * What stays lit while a part is picked, by key, the rest drawn faint: what a board's model ties to it
     * (`GraphView.tied`). Absent, a pick dims nothing, as on a stage.
     */
    readonly tied?: ((part: string) => ReadonlyArray<string>) | undefined
    readonly shown: () => Option.Option<Scene.Scene>
    /**
     * Every change of the state, every frame and every picture a film shows, from when it is read: a view redraws.
     * Where the page gives no `A11y.Announcer`, the words too: `BoardView` hears them through `Heard` (M2).
     */
    readonly changes: Stream.Stream<unknown>
    /** Every form it stands at, each from its width: what a view given no width draws. */
    readonly forms: () => ReadonlyArray<{ readonly from: number; readonly scene: Scene.Scene }>
    /** The camera, which a view's plugin reads and sets, as a minimap's press does. */
    readonly camera: SubscriptionRef.SubscriptionRef<Camera.Camera>
    /** `CameraOptions.wheelBehavior` as given, `undefined` where none was: which wheels a view forwards. */
    readonly wheelBehavior: "zoom" | "pan" | "none" | undefined
  }
  export const isStage: (u: unknown) => u is Stage<unknown, unknown>
  /**
   * `R` the target's and a scope, tracked exactly (T6); the solver, preferences and the page's `A11y.Announcer` (M2)
   * are read optionally.
   */
  export const make: <S, A = S, R = never, E = never>(
    options: Options<S, A, R, E>
  ) => Effect.Effect<Stage<S, A>, E, Scope.Scope | R>
}

// ── Diagram-Specialized STM Board (`@effect-diagram/board/Board`) ────────────

export const TypeId = "~effect-diagram/board/Board" as const
export type TypeId = typeof TypeId

export type Author = "user" | `agent:${string}` | "fix" | "undo"
export type Change<M> =
  | { readonly target: "model"; readonly patch: Patch.Patch; readonly by: Author; readonly next: M }
  | { readonly target: "look"; readonly patch: Patch.Patch; readonly by: Author; readonly next: Look.Look }

export type Interaction = Stage.Interaction<Diagram.Choice>

export type Event =
  | {
    readonly _tag: "Edited"
    readonly version: number
    readonly hlc: Hlc
    readonly patch: Patch.Patch
    readonly by: Author
  }
  | {
    readonly _tag: "Restyled"
    readonly version: number
    readonly hlc: Hlc
    readonly patch: Patch.Patch
    readonly by: Author
  }
  | {
    readonly _tag: "Refused"
    readonly patch: Patch.Patch
    readonly problems: ReadonlyArray<Problem.Problem>
    readonly by: Author
  }
  | { readonly _tag: "Drawn"; readonly version: number; readonly provisional: boolean }
  | { readonly _tag: "Hovered"; readonly part: Option.Option<string> }

export interface State<M> {
  readonly model: M
  readonly look: Look.Look
  readonly scene: Scene.Scene
  readonly camera: Camera.Camera
  readonly interaction: Interaction
  readonly selection: ReadonlyArray<string>
  readonly problems: ReadonlyArray<Problem.Problem>
  readonly version: number
  readonly hlc: Hlc
  readonly canUndo: boolean
  readonly canRedo: boolean
  readonly width: number | undefined
}

export interface Snapshot<M> {
  readonly version: number
  readonly svg: string
  readonly model: M
  readonly description: string
  readonly problems: ReadonlyArray<Problem.Problem>
}

/** The view's contract of a board: what every live drawing's view reads (`Stage.ViewAdapter`), and what only a board has. */
export interface ViewAdapter<M> extends Stage.ViewAdapter<M> {
  readonly state: SubscriptionRef.SubscriptionRef<State<M>>
  readonly frames: Stream.Stream<Scene.Scene>
  readonly snapshot: Effect.Effect<Snapshot<M>>
}

export interface Options<M, R = never> {
  /**
   * The board reads each drop's `patch` (accept, history, `Conflict.decide`), so a `Diagram.DragTarget` over core's
   * `Choice`. Replaces `Options.drag`: a page's own drags are `DragTarget.make(type, { drag })`. Absent,
   * `DragTarget.make(diagram)`.
   */
  readonly target?: Diagram.DragTarget<M> | undefined
  readonly bindings?: ReadonlyArray<Binding<M>> | undefined
  readonly tools?: ReadonlyArray<Tool> | undefined
  readonly camera?: CameraOptions | undefined
  readonly accept?: ((change: Change<M>) => Effect.Effect<AcceptResult, never, R>) | undefined
  readonly look?: Look.Look | undefined
  readonly width?: number | undefined
  readonly history?: number | undefined
  readonly animate?: boolean | undefined
  readonly pin?: boolean | undefined
  readonly replica?: string | undefined
}

export interface BatchOptions {
  readonly history: "record" | "ignore" | "squash"
  readonly mark?: string | undefined
}

export interface Board<M> extends Pipeable.Pipeable, Inspectable.Inspectable {
  readonly [TypeId]: TypeId
  readonly state: SubscriptionRef.SubscriptionRef<State<M>>
  readonly camera: SubscriptionRef.SubscriptionRef<Camera.Camera>
  readonly events: Stream.Stream<Event>
  readonly frames: Stream.Stream<Scene.Scene>
  readonly viewAdapter: ViewAdapter<M>
  readonly edit: (
    patch: Patch.Patch,
    options?: { readonly base?: number | undefined; readonly by?: Author | undefined }
  ) => Effect.Effect<number, Problem.DiagramError>
  readonly update: (
    f: (model: M) => M,
    options?: { readonly by?: Author | undefined }
  ) => Effect.Effect<number, Problem.DiagramError>
  readonly modify: <A>(
    optic: Optic.Optional<M, A>,
    f: (value: A) => A,
    options?: { readonly by?: Author | undefined }
  ) => Effect.Effect<number, Problem.DiagramError>
  readonly restyle: (
    patch: Patch.Patch,
    options?: { readonly base?: number | undefined; readonly by?: Author | undefined }
  ) => Effect.Effect<number, Problem.DiagramError>
  readonly input: (event: Input) => Effect.Effect<void>
  readonly select: (ids: ReadonlyArray<string>) => Effect.Effect<void>
  readonly resize: (width: number, sizes?: Readonly<Record<string, Partial<Scene.Size>>>) => Effect.Effect<void>
  readonly undo: Effect.Effect<void>
  readonly redo: Effect.Effect<void>
  readonly snapshot: Effect.Effect<Snapshot<M>>
  /** What the module's duals call, so a wrapper that forwards its fields is a board too. A batch is its fiber's. */
  readonly batch: <A, E, R>(effect: Effect.Effect<A, E, R>, options: BatchOptions) => Effect.Effect<A, E, R>
  readonly mark: (name: string) => Effect.Effect<void>
  readonly squashToMark: (name: string) => Effect.Effect<void>
  readonly bailToMark: (name: string) => Effect.Effect<void>
}

export const isBoard: (u: unknown) => u is Board<unknown>
/** Persistence, the solvers, the motion preferences and the page's `A11y.Announcer` (M2) are read optionally. */
export const make: {
  <M, R = never>(
    model: M,
    options?: Options<M, R>
  ): <E>(diagram: Diagram.Diagram<M, E>) => Effect.Effect<Board<M>, never, Scope.Scope | Text.TextMetrics | R>
  <M, E, R = never>(
    diagram: Diagram.Diagram<M, E>,
    model: M,
    options?: Options<M, R>
  ): Effect.Effect<Board<M>, never, Scope.Scope | Text.TextMetrics | R>
}

/** History grouping & marks (`S5` — `dual` on `board` instance, zero `provideService` boilerplate). */
export const batch: {
  <A, E, R>(effect: Effect.Effect<A, E, R>, options: BatchOptions): <M>(self: Board<M>) => Effect.Effect<A, E, R>
  <M, A, E, R>(self: Board<M>, effect: Effect.Effect<A, E, R>, options: BatchOptions): Effect.Effect<A, E, R>
}
export const mark: {
  (name: string): <M>(self: Board<M>) => Effect.Effect<void>
  <M>(self: Board<M>, name: string): Effect.Effect<void>
}
export const squashToMark: {
  (name: string): <M>(self: Board<M>) => Effect.Effect<void>
  <M>(self: Board<M>, name: string): Effect.Effect<void>
}
export const bailToMark: {
  (name: string): <M>(self: Board<M>) => Effect.Effect<void>
  <M>(self: Board<M>, name: string): Effect.Effect<void>
}

// Internal to the board (not exported): the one `TxRef<BoardDoc<M>>` a commit replaces. `accept` and the draw run
// outside the transaction; the commit compares and sets `version`. Marks hold the id the next entry would take, so
// trimming or squashing older entries never moves them.
interface HistoryEntry {
  readonly id: number
  readonly target: "model" | "look"
  readonly patch: Patch.Patch
  readonly inverse: Patch.Patch
  readonly by: Author
}
interface History {
  readonly done: ReadonlyArray<HistoryEntry>
  readonly undone: ReadonlyArray<HistoryEntry>
  readonly marks: ReadonlyMap<string, number>
  readonly next: number
}
interface BoardDoc<M> {
  readonly model: M
  readonly look: Look.Look
  readonly version: number
  readonly hlc: Hlc
  readonly history: History
}

// ── Open Tree-Shakeable `effect/ui` Plugins (`@effect-diagram/board/BoardView`, experimental) ──

/**
 * Generic in the adapter it reads (4.0; before, in the board's model, with generic makers): one that reads no model is
 * a plain `BoardPlugin`, which fits a board of any model and a stage; a page's own that reads what is drawn is a
 * `BoardPlugin<Stage.ViewAdapter<M>>`, over a board of that model or a stage of that state. `chord` (M2, for `copy`): what Control or Command with a key does on the board,
 * the words the live region says once it is done, or none where the plugin leaves that key; the first plugin that takes
 * a key runs it.
 */
export interface BoardPlugin<A extends Stage.ViewAdapter = Stage.ViewAdapter> {
  readonly id: string
  readonly overlay?: (<Msg>(h: Html.H<Msg>, adapter: A) => View.Content<Msg>) | undefined
  readonly toolbar?: (<Msg>(h: Html.H<Msg>, adapter: A) => View.Content<Msg>) | undefined
  readonly chord?:
    | ((key: string, adapter: A, scheme: Look.Scheme | undefined) => Effect.Effect<string> | undefined)
    | undefined
}
export declare namespace BoardView {
  /**
   * A function of the parent's `h`: an Effect UI component is declared from it (`Component.Call`). A board or a stage
   * is read as its `viewAdapter`.
   */
  export const make: <A extends Stage.ViewAdapter>(
    board: { readonly viewAdapter: A } | A,
    options?: {
      readonly scheme?: Look.Scheme | undefined
      readonly label?: string | undefined
      readonly plugins?: ReadonlyArray<BoardPlugin<A>> | undefined
      readonly key?: string | undefined
    }
  ) => <Msg>(h: Html.H<Msg>) => View.Content<Msg>
  /**
   * Each its own module (`packages/board/src/ui/board/plugins/`), so a page loads only those it uses; built in M2,
   * tested in `packages/effect-diagram/test/ui/plugins.test.ts` (each drawing against a planted mutant).
   */
  export const plugins: {
    /**
     * The board's zoom in its toolbar, in percent (`150%` at 1.5), between buttons that send the keys `-`, `+` and
     * `0` to the board: its own camera steps through `Options.camera`'s `zoomSteps` within its bounds, about the
     * view's middle, or goes back to 1, and the board says each zoom (`A11y`: the page's announcer, else the view's
     * live region).
     */
    readonly zoomHud: () => BoardPlugin
    /**
     * The whole scene on screen small in the board's corner, each part that is a box drawn as one (no line and none of
     * the scene's furniture), with the rectangle of the scene the board's camera shows: the view's corners read back
     * through the camera, which centres the view. A press on it, and the pointer carried from there, centre the camera
     * on that point, its zoom and turn kept (`ViewAdapter.camera`, M2's member); it takes its own pointer, so the
     * board takes none of it, and leaves the camera still while a part is held, as the board's own camera input does.
     */
    readonly minimap: () => BoardPlugin
    /**
     * While a drag's preview lines the held part up with another part, a guide line over the board where they line
     * up, read from the preview's scene alone: the held part's box against each other part's that is a box and not
     * inside it. An alignment is an edge or a centre of each, across or down, equal within 0.5 screen px (0.5 / zoom
     * in the scene's units). Each line once, at the other part's line, running over every box that lines up on it.
     */
    readonly snapGuides: () => BoardPlugin
    /**
     * `Motion.build` played from mount, `hold` ms (M2) between parts; a reader's press, or a change of what the board
     * selects or holds, ends it.
     */
    readonly build: (options?: Motion.BuildOptions & { readonly hold?: number | undefined }) => BoardPlugin
    readonly cards: (
      render: <Msg>(part: string, h: Html.H<Msg>) => Option.Option<View.Content<Msg>>
    ) => BoardPlugin
    readonly copy: (
      png: (scene: Scene.Scene, options: Png.WriteOptions) => Effect.Effect<Uint8Array, Png.PngError | Text.FontError>
    ) => BoardPlugin
  }
}

// ── One-Line Layer Presets (`effect-diagram/Layers` = `@effect-diagram/board/Layers` — Layer 5) ─────────────
// Built 2026-12-14 (FINISH.md M1, contract C3), the drag's solver and the page's own services added in M2; pinned by
// packages/effect-diagram/test/types/layers.type.test.ts, the page's services built in happy-dom by
// packages/effect-diagram/test/stage/browser.test.ts.

export declare namespace Layers {
  /**
   * `Text.layerBuiltin` + `Text.layerFontsBuiltin` + `Layout.layerBuiltins` + `Drag.layerLevenbergMarquardt` +
   * `Preferences.layerStatic(false)`. `Text.Fonts` is here (spec 01 §149), so `Png.write` with a rasterizer of the
   * program's own needs only `headless` (G5).
   */
  export const headless: Layer.Layer<
    Text.TextMetrics | Text.Fonts | Solver.Solver | Drag.VarySolver | Preferences.Preferences
  >
  /**
   * `headless` + `Png.layerAuto`. The rasterizer reads its WASM and faces through `FileSystem` and `Path`; the library
   * reads no platform, so the type requires them and the host provides them (`BunServices.layer`).
   */
  export const render: Layer.Layer<
    Text.TextMetrics | Text.Fonts | Solver.Solver | Drag.VarySolver | Preferences.Preferences | Png.Rasterizer,
    Png.PngError,
    FileSystem.FileSystem | Path.Path
  >
  /**
   * `headless`'s measure, fonts and solvers (the measure server and browser share, so their first scenes agree;
   * `Text.layerCanvas` stays a page's own choice) with the page's own services, platform code kept with the views
   * (`packages/board/src/ui/`): the frame clock (`ui/browser.ts`: the window's animation frames, each tick
   * stamped with the `Clock`'s time), the motion preferences in place of the static ones (`ui/browser.ts`:
   * `prefers-reduced-motion`, followed as it changes) and `A11y.layerUi` with its `Announcer` (`ui/announcer.ts`: live
   * regions, throttled per key; public as `effect-diagram/A11y`'s `layerUi`). The window is read as it is built; a build
   * with none dies saying so.
   */
  export const browser: Layer.Layer<
    Text.TextMetrics | Text.Fonts | Solver.Solver | Drag.VarySolver | Preferences.Preferences | A11y.Announcer
  >
  /**
   * `headless`: `Text.layerBuiltin` measures alike on every machine, and `FrameClock`'s default is paced on Effect's
   * `Clock`, so `TestClock` drives it.
   */
  export const test: Layer.Layer<
    Text.TextMetrics | Text.Fonts | Solver.Solver | Drag.VarySolver | Preferences.Preferences
  >
}
```

---

## 4. Compile-Time Bad-Usage Matrix (`packages/effect-diagram/test/types/drag-board.type.test.ts`)

_Written in M1 against the contracts, each `@ts-expect-error` pinned with its codes, with T2 (`Drag.Feel`,
`PointerSample`), T5 and T6 beside these rows. M2 is done when it passes with its imports switched to the real modules._

| #      | Assertion (`@ts-expect-error` / `expectTypeOf`)                    | Proves                                                                                   |
| ------ | ------------------------------------------------------------------ | ---------------------------------------------------------------------------------------- |
| **B1** | `Drag.closest([Drag.state(stateA), Drag.state(stateB)])`           | Invariant `S` rejects mixing specs of unrelated state types (`T5`).                      |
| **B2** | `Drag.whenFar(baseSpec, fallback, { gap: 48 })`                    | Single-threshold `gap` rejected in favor of hysteresis `{ gapIn, gapOut }`.              |
| **B3** | `session.move({ x: 10, y: 20 })` (missing monotonic `t` and `seq`) | Required `PointerSample` eliminates `dt = 0` NaN under `TestClock`.                      |
| **B4** | `Drag.start(pureTarget, opts)` inferred `R`                        | `expectTypeOf` confirms `R = Scope.Scope` (ZERO `TextMetrics` for non-diagram targets!). |
| **B5** | `Board.batch(board, eff, { history: "record" })` inferred `R`      | `expectTypeOf` confirms ZERO `Board` requirement in `R` (`S5`).                          |
| **B6** | `preview.choice.key` / `session.towards(a, b).x`                   | `Option` return contract enforced on `Preview.choice` & `Session.towards` (`API-06`).    |
| **B7** | `Drag.generate(...)` / `Drag.moves(...)` / `Drag.valueSpec(...)`   | Catalog-bound exports moved cleanly to `@effect-diagram/core` (`PAT-19`).                |

---

## 5. Four-Lens Adversarial Review Checklist

- [x] **Effect Maintainer:** `@effect-diagram/drag` drops all 5 upper-layer couplings (`Layout`, `Motion`, `Part`,
      `Patch`, `Text`); single-owner actor uses one fiber's turns over plain lists, `PubSub.sliding`, `TxRef` +
      `Effect.txRetry` (zero misused STM on 120 Hz memory); `Board` keeps STM strictly for optimistic-CAS document commits;
      `Board.batch` is `dual` on `board` (`S5`); `ViewAdapter` deletes `board.ts` `WeakMap`s (`PAT-19`).
- [x] **First-Time Author:** `Drag.target<S>({ render, specAt })` builds a non-diagram widget in 12 lines (`S4`);
      `Layers.browser` / `Layers.headless` / `Layers.test` wire all explicit services in one line.
- [x] **Extender / Provider Author:** Swapping `Drag.VarySolver` (`layerLevenbergMarquardt` ↔ `layerCobyla`), custom
      `Drag.custom` operators, custom `BoardPlugin`s, custom `ToolState`s, and custom `Board.Persistence` all take ~10 LOC
      and pass the exact same 18 black-box `DragTesting.feel` & Wrapping laws.
- [x] **AI Agent / LLM Author:** `Board.Event` & `Board.snapshot` expose structured `Problem`s and HLC versions;
      `DragTesting.feel` reports machine-readable `counterexample`s per law without visual QA.

## 6. Recorded export differences (M6)

Names the packages export that §3's blocks do not list, found by `bench/audit/curation-diff.ts` (FINISH.md goal 1) and
recorded here as built, so that the script fails only on a difference nobody has written down. A row "named in the
sheets" holds names a sheet already names outside the blocks (as `Module.name`, or in §2's audit of v1's exports); a
row "in no sheet" holds names built in M0–M5 that no sheet mentions: each is documented in its module's source, and
none has been reviewed against this sheet's design. A name a block lists and nothing exports is not recorded here: it
stays a failure until it is built or the user strikes it.

| Module             | Names                                                                                                                                                | Why                                                                                             |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `board/A11y`       | `layerRecorder`, `layerUi`, `make`                                                                                                                   | Named in the sheets outside the blocks                                                          |
| `board/A11y`       | `AnnounceOptions`, `Announcement`, `AnnouncementLog`, `Level`, `WINDOW_MS`, `announce`, `layerRef`                                                   | In no sheet: as built (M0–M5), not reviewed                                                     |
| `board/Board`      | `Recorded`, `Size`, `makeRecorded`                                                                                                                   | Named in the sheets outside the blocks                                                          |
| `board/Board`      | `CastOptions`, `Landed`, `PageOptions`, `acceptWhen`, `accepted`, `cast`, `host`, `landed`, `layerPersistenceMemory`, `page`, `rejected`, `toScreen` | In no sheet: as built (M0–M5), not reviewed                                                     |
| `board/BoardView`  | `Options`                                                                                                                                            | Named in the sheets outside the blocks                                                          |
| `board/ToolState`  | `start`                                                                                                                                              | Named in the sheets outside the blocks                                                          |
| `board/ToolState`  | `Active`, `BoardInput`, `PointerContext`, `enter`, `exit`, `isIn`, `pointer`, `pointerIdle`, `run`, `stay`, `step`                                   | In no sheet: as built (M0–M5), not reviewed                                                     |
| `board/ui`         | `DiagramView`, `Figure`, `Responsive`                                                                                                                | Named in the sheets outside the blocks                                                          |
| `board/ui`         | `Parts`, `PartsOptions`, `PartsView`, `PartsViewOptions`, `Piece`, `Pressed`, `Shape`, `partsOf`                                                     | 4.0: a drawing whose parts a reader presses, from JSON, with none of the library on the page    |
| `board/ui/testing` | `TestBoard`, `make`                                                                                                                                  | Named in the sheets outside the blocks                                                          |
| `board/ui/testing` | `mount`                                                                                                                                              | In no sheet: as built (M0–M5), not reviewed                                                     |
| `drag/Drag`        | `actionsOf`, `grabOf`, `grabPoint`, `play`, `sample`, `solve`, `targetOf`                                                                            | In no sheet: as built (M0–M5), not reviewed                                                     |
| `drag/Drag`        | `Unreachable`                                                                                                                                        | M6: drag's own error, in place of motion's `Script.Unreachable` (drag no longer imports motion) |
