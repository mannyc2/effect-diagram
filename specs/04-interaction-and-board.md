# Spec 04: Polymorphic Dragology (`Drag`), Single-Owner Feel Actor, Black-Box Feel Laws, `Stage`, STM `Board` & `effect/ui`

- **Phase:** 4
- **Governs:** `@effect-diagram/drag` (`Drag`, `Feel`, `VarySolver`, `DragTesting`), `@effect-diagram/board` (`Interaction`, `ToolState`, `Stage`, `Board`, `Binding`, `Persistence`, `A11y`, `ui/BoardView`, `ui/Plugins`), `effect-diagram/Layers`, `@effect-diagram/testing` (`DragFeelLaws`, `InteractionLaws`)
- **Module Curation Sheet:** [curation/04-drag-stage-and-board.md](curation/04-drag-stage-and-board.md) (62-export audit & zero-ellipsis signatures)
- **Status:** Ready (updated with all audit findings + Golden Program seam refinements `S4`–`S5`)

## 1. Motivation & Baseline Defects

The existing Dragology kernel in `packages/drag` already solves Dragology's $O(n^2)$ startup freeze via $O(n+k)$ initial guesses, background nearest-first rendering, and pointer-paid admission, but our audit surfaced concrete mathematical, concurrency, and architecture defects that MUST be fixed:

1. **White-box feel laws & unsatisfiable invariants:** `DragTesting.feel` peeks into `Started.memory` (`engine.ts:80-83`), making swapped engines untestable (`PAT-20` violation), and `feel.ts:63` walks `<= 2 px` steps only (never testing flicks, reversals, jitter, or zoom).
2. **Feel & geometry bugs in `packages/drag/src/internal/drag/*`:**
   - World-px feel constants (`ADMIT = 64`, `stickiness = 8`, `gap = 48`) change feel at every zoom level (`memory.ts:18`).
   - Path-length admission causes single-frame pops on flicks ($d \ge 64\text{ px/frame}$) and snaps in under $\pm 2\text{ px}$ hand jitter at 120 Hz (`match.ts:372-388`).
   - `between` uses IDW (`match.ts:297`), drifting to an average of every state far away, skips `Vary` children, and draws only `heaviest[0].marks` (`view.ts:22-34`).
   - AABB `inBox` fails on concave zones and triggers 2-cycle oscillation on nested reflows; single-threshold `whenFar` chatters; `stale()` livelocks steady sweeps (`engine.ts:197-203`); `solve.ts` normal equations $J^TJ$ freeze on rank-deficient/diagonal constraints; `landVary` Broyden order-dependence breaks `order`; `nodes.ts:68` vs `:94` have mismatched constraint tolerances.
3. **Author-side raw RFC 6902 Patch coupling & `drag ↔ core` cycle:** Hardcoding `Choice` to `{ patch, layout }` + `Text.TextMetrics` forces fragile JSON Pointer scraping (`drag-xychart-draw-guess.ts:38-58`), and putting a `Catalog` bridge inside `@effect-diagram/drag` creates a `drag ↔ core` package cycle.
4. **Effect 4.2.1 STM misuse:** `Effect.retryTransaction` does not exist (real API: `Effect.txRetry`); `Effect.tx` uses `Object.is` version checks and wakes every waiter on write (unsound for mutable memory or 120 Hz moves); `TxPriorityQueue` fixes its `Order` at creation with $O(n)$ `offer`; `TxSubscriptionRef` buffers unboundedly.
5. **Board & `effect/ui` defects:** 23-field mutable `Live` god-object, `abortDrag` on every edit, `Effect.sleep(16)` loop, `100_000`-yield `settle`, raw `Effect.context()` replay, secret `WeakMap<object, Viewed>` (`board.ts:64-66`), flat `Tool`, no history marks (`oneDragOneUndo`), integer versions instead of HLC, and attempting to auto-sync a `Context.Reference` from `HtmlSubscription.onMediaQuery` instead of `MediaQueries.listen` → `SubscriptionRef`.

## 2. Layered Interactive Architecture (`PAT-19` & `PAT-20`, Strictly Acyclic)

```text
Layer 0: @effect-diagram/scene      (Camera, Scene.trace, Scene.index STR R-tree, Solver interface)
Layer 2: @effect-diagram/morph      (Morph.blend union/polar/OKLab, Spring per-channel, Curve, TransitionOptions)
              │
              ▼
Layer 3b: @effect-diagram/drag      Polymorphic Spatial State-Space Algebra `Drag.Spec<S, A>` (NO core/Catalog import!)
                                    + `Drag.Feel` Reference (screen px) + `Drag.VarySolver` Service (LM dual + COBYLA)
                                    + Single-Owner Drag Actor (`Queue.sliding(1)` + `Scene.index` + `PubSub.sliding` + `TxRef<Status>`/`Effect.txRetry`)
                                    + Black-Box `DragTesting.feel` Laws over `Preview` stream
              │
              ▼
Layer 4: @effect-diagram/core       `Diagram.dragTarget(diagram)` (the ONE Catalog bridge — zero drag↔core cycle!)
Layer 4: @effect-diagram/board
  ├─ Interaction & ToolState        Declarative interactions + hierarchical `ToolState` statecharts (tldraw/Zag)
  ├─ Stage                          Generic interactive runtime (Visual/Scene + Scene.Camera + Motion.Player + Drag + ToolState)
  ├─ Board<M>                       Diagram-specialized Stage: STM document commit (TxRef CAS + bounded TxPubSub), `update`/`modify`, `batch`/history marks, `Binding<M>`, formal rebase, HLC `Persistence`, `A11y.Announcer`, public `ViewAdapter`
  └─ ui/BoardView                   `effect/ui` + `effect/reactivity` (`UiAtom`, `Feature`, `MediaQueries.listen`, `AnimationFrames.listen`, `BoardPlugin[]`)
```

## 3. Normative Public API

### 3.1 Polymorphic Dragology (`@effect-diagram/drag/Drag`, P0-06 & P1-07–08)

Generalizes Dragology to **any typed state `S`** (and commit action `A = S`), with zero hardcoded `Part.Catalog`, `Patch`, `Layout.Rule`, or `Text.TextMetrics`. All feel constants live in **screen px** converted via active `Camera.zoom`:

```ts
export const SpecTypeId = "~effect-diagram/drag/Spec" as const
export type SpecTypeId = typeof SpecTypeId

export interface Spec<S, A = S> extends Pipeable.Pipeable, Inspectable.Inspectable {
  readonly [SpecTypeId]: { readonly state: (s: S) => S; readonly action: () => A }
}

/** Screen-px feel constants (`Context.Reference`, converted with active `Camera.zoom` every frame). */
export interface FeelConfig {
  readonly admitPx: number      // 64 screen px (displacement-based, capped <= 1/3 fade per frame)
  readonly stickinessPx: number // 8 screen px
  readonly farPx: number        // 48 screen px
  readonly jitterPx: number     // 2 screen px (below jitter radius, admit by time with admitMs)
  readonly admitMs: number      // 120 ms
}
export class Feel extends /*#__PURE__*/ Context.Reference<FeelConfig>(
  "~effect-diagram/drag/Feel",
  { defaultValue: () => ({ admitPx: 64, stickinessPx: 8, farPx: 48, jitterPx: 2, admitMs: 120 }) }
) {}

/** Required monotonic timestamp & sequence number — eliminates dt = 0 NaN under TestClock! */
export interface PointerSample {
  readonly at: Scene.Point // screen px (Newtype ScreenPx internally)
  readonly t: number       // ms, monotonic, required
  readonly seq: number     // monotonic sequence id echoed in `Preview.pointerSeq`
  readonly coalesced?: ReadonlyArray<{ readonly at: Scene.Point; readonly t: number }> | undefined
}

/** Shared numeric tolerance used by BOTH constraint solver and `reach` (eliminates nodes.ts:68 vs :94 mismatch). */
export const tolerance = 1e-6

export interface Target<S, A = S, R = never, E = never> {
  readonly apply: (state: S, action: A) => Option.Option<S>
  readonly render: (state: S, from: Scene.Scene | Visual.PreparedVisual) => Effect.Effect<Scene.Scene | Visual.PreparedVisual, E, R>
  readonly specAt: (state: S, scene: Scene.Scene, part: string, at: Scene.Point) => Spec<S, A>
  readonly keyOf?: ((action: A) => string) | undefined
  readonly labelOf?: ((action: A) => string) | undefined
}

/** Tier-1 direct-state target constructor (`S4`): defaults `apply` to `(_, next) => Option.some(next)` for `A = S` widgets. */
export const target: <S, R = never, E = never>(options: {
  readonly render: (
    state: S,
    from: Scene.Scene | Visual.PreparedVisual
  ) => Scene.Scene | Visual.PreparedVisual | Effect.Effect<Scene.Scene | Visual.PreparedVisual, E, R>
  readonly specAt: (state: S, scene: Scene.Scene, part: string, at: Scene.Point) => Spec<S, S>
  readonly apply?: ((state: S, action: S) => Option.Option<S>) | undefined
  readonly keyOf?: ((action: S) => string) | undefined
  readonly labelOf?: ((action: S) => string) | undefined
}) => Target<S, S, R, E>

// Combinators & Modifiers (all dual + Pipeable; TransitionOptions from Layer 2 @effect-diagram/morph!)
export const state: <S>(next: S, options?: { readonly key?: string | undefined; readonly label?: string | undefined; readonly guess?: Scene.Point | undefined }) => Spec<S, S>
export const fixed: <S, A>(action: A, options?: { readonly guess?: Scene.Point | undefined }) => Spec<S, A>
export const vary: <S, A = S>(options: VaryOptions<S, A>) => Spec<S, A>
export const dropTarget: <S, A = S>(zone: string, target: A, options?: { readonly in?: "state" | "start" | undefined }) => Spec<S, A>
export const closest: <S, A>(targets: ReadonlyArray<Spec<S, A>>, options?: { readonly stickiness?: number | undefined; readonly lockPast?: number | undefined }) => Spec<S, A>
/** Convex-hull projection + Delaunay (default) or natural-neighbour weights; evaluates `vary` children before weighting! */
export const between: <S, A>(
  targets: ReadonlyArray<Spec<S, A>>,
  options?: {
    readonly interpolation?: "delaunay" | "natural-neighbor" | undefined
    readonly sharpness?: number | undefined
    readonly outside?: "project" | "nearest-edge" | undefined
  }
) => Spec<S, A>
/** Hysteresis thresholds (`gapOut > gapIn`) eliminating boundary chatter (Dragology). */
export const whenFar: {
  <S, A>(background: Spec<S, A>, options: { readonly gapIn: number; readonly gapOut: number }): (self: Spec<S, A>) => Spec<S, A>
  <S, A>(self: Spec<S, A>, background: Spec<S, A>, options: { readonly gapIn: number; readonly gapOut: number }): Spec<S, A>
}
export const switchToStateAndFollow: <S, A>(action: A, follow: (state: S) => Spec<S, A>) => Spec<S, A>
export const withChaining: <S, A>(self: Spec<S, A>) => Spec<S, A> // maintains frame stack: switching back POPS!
export const withFloating: <S, A>(self: Spec<S, A>) => Spec<S, A>
export const withSnapRadius: ...
export const onDropModel: { <S, A>(f: (next: S, prev: S) => S): (self: Spec<S, A>) => Spec<S, A>; <S, A>(self: Spec<S, A>, f: (next: S, prev: S) => S): Spec<S, A> }
export const onDrop: ...
export const during: ...
export const withDropTransition: { (options: Morph.TransitionOptions): <S, A>(self: Spec<S, A>) => Spec<S, A>; <S, A>(self: Spec<S, A>, options: Morph.TransitionOptions): Spec<S, A> }
export const withBranchTransition: { (options: Morph.TransitionOptions): <S, A>(self: Spec<S, A>) => Spec<S, A>; <S, A>(self: Spec<S, A>, options: Morph.TransitionOptions): Spec<S, A> }

/** Swappable continuous parameter solver (`PAT-20`): dual 2×2 LM with trust region & px scaling by default; COBYLA as provider! */
export interface VaryProblem {
  readonly params: ReadonlyArray<number>
  readonly scale: ReadonlyArray<number> // px per unit per parameter
  readonly residual: (params: ReadonlyArray<number>) => Effect.Effect<readonly [number, number]>
  readonly constraints: ReadonlyArray<(params: ReadonlyArray<number>) => number> // feasible when <= tolerance
}
export class VarySolver extends /*#__PURE__*/ Context.Service<VarySolver, {
  readonly solve: (problem: VaryProblem) => Effect.Effect<ReadonlyArray<number>>
}>()("~effect-diagram/drag/VarySolver") {}
export const layerLevenbergMarquardt: Layer.Layer<VarySolver> // dq = J^T(JJ^T + μI)^-1 r + active-set projection + order-free LS Jacobian
export const layerCobyla: Layer.Layer<VarySolver>

/** Open user-defined operators checked under the exact same black-box feel laws. */
export const custom: <S, A>(operator: {
  readonly name: string
  readonly evaluate: (pointer: PointerSample, context: OperatorContext<S, A>) => Match<A>
}) => Spec<S, A>

/** Black-box observable preview stamped with `pointerSeq`, `epoch`, and `matchId`. */
export interface Preview<A = Choice> {
  readonly pointerSeq: number
  readonly epoch: number
  readonly matchId: string
  readonly choice: Option.Option<A>
  readonly scene: Scene.Scene
  readonly pointer: Scene.Point
  /** Least-squares velocity over a 20-sample / 100 ms / degree-2 ring (stopped after 40 ms gap). */
  readonly velocity: Scene.Point
  readonly drawn: number
  readonly states: number
  readonly settled: boolean
}

export interface Session<S, A = S> {
  readonly spec: Spec<S, A>
  /** Lossy latest-wins stream (`PubSub.sliding({ capacity: 1, replay: 1 })`) — zero unbounded growth under slow views! */
  readonly previews: Stream.Stream<Preview<A>>
  readonly latest: Effect.Effect<Preview<A>>
  readonly move: (sample: PointerSample) => Effect.Effect<void>
  readonly rebase: (nextState: S, nextScene: Scene.Scene | Visual.PreparedVisual) => Effect.Effect<boolean>
  readonly towards: (from: Scene.Point, direction: Scene.Point, big?: boolean) => Option.Option<Scene.Point> // screen space!
  readonly awaitSettled: Effect.Effect<void>
  readonly drop: Effect.Effect<Option.Option<A>>
  readonly cancel: Effect.Effect<void>
}
```

#### Single-Owner Drag Actor Architecture (Exact Effect 4.2.1 Boundaries, P0-01 & P0-02)

Do NOT put the 120 Hz drag kernel into `Effect.tx` or `TxPriorityQueue`. Use ONE dedicated owner fiber with exact concurrency boundaries:

| Event                                                     | Primitive (Effect 4.2.1)                                                                             | Invariant                                                                                                                                                                                   |
| --------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Pointer move (120 Hz)                                     | `Queue.sliding(1)` carrying `PointerSample`                                                          | Latest move wins; `coalesced` points feed the least-squares velocity tracker                                                                                                                |
| Commands (`drop`, `cancel`, `rebase`, `switch`)           | `Queue.bounded(64)` polled **before** moves each turn                                                | Never dropped; `drop` processes latest move first, then commits                                                                                                                             |
| Kernel step (`match`, `glide`, `adopt`, `chaining` stack) | Plain mutable `Memory` owned exclusively by actor fiber (`PAT-04`)                                   | Zero `mem !== memory` race guards, zero STM retries/allocs; outline hit-test + hysteresis region `(B_shown ∪ B_start) ⊕ stickiness` breaks nested-reflow 2-cycles; displacement admission ` |
| Render job selection                                      | Static `Scene.index(candidates).kNearest(pointer, k)`                                                | Replaces `TxPriorityQueue`; candidates stay fixed per spec `epoch`                                                                                                                          |
| Speculative renders                                       | `FiberHandle`/`FiberSet` posting `(epoch, result)` to mailbox                                        | EWMA cost model: never interrupts a job with remaining time `< 1 frame` or progress `> 50%` (guarantees $\ge 1$ completion per 100 ms); stale epochs discarded                              |
| Preview publish                                           | `PubSub.sliding({ capacity: 1, replay: 1 })`                                                         | Lossy latest-wins, bounded memory, stamped with `pointerSeq`, `epoch`, `matchId`                                                                                                            |
| `awaitSettled`                                            | `Effect.tx(TxRef.get(status).pipe(Effect.flatMap((s) => s.settled ? Effect.void : Effect.txRetry)))` | `TxRef<Status>` written **only when status transitions** (zero 120 Hz waiter storms, zero 100k-yield spin!)                                                                                 |

### 3.2 Formal Rebase Conflict Predicate, Fractional `OrderKey` & HLC Persistence (P0-10 & P2-08)

- **Formal Rebase Predicate** for an external edit $E$ arriving mid-drag:
  - Write set $\varphi(\Pi)$: written JSON pointers normalized by element id (`/nodes/@n17`) plus collection membership pointer (`/nodes/#`) for `add`/`remove`/`move`.
  - Read set $\rho(\Pi)$: pointers `Π` depends on (`test` ops, dragged part subtree, parent membership when order-dependent).
  - Spec support $\sigma(\text{spec})$: structural pointers read to build candidate set (e.g., list of Kanban columns).
  - Overlap $p \bowtie q$: token-wise prefix overlap.
  - **Rule:**
    1. **Abort** iff dragged part's id is deleted in $E(\text{model})$ OR $\varphi(E) \bowtie (\varphi(\Pi_{\text{shown}}) \cup \rho(\Pi_{\text{shown}}))$.
    2. **Regenerate** iff $\varphi(E) \bowtie \sigma(\text{spec})$ (re-run spec at current pointer, keep session alive).
    3. **Otherwise Rebase:** keep candidates $c$ whose $\varphi(\Pi_c) \cup \rho(\Pi_c)$ does not overlap $\varphi(E)$, mark kept renders `Stale`, re-render nearest-first, keep shown preview on screen until fresh render lands, animate reflow of unrelated marks over $\ge 150\text{ ms}$!
- **Fractional Ordering (`@effect-diagram/doc/Order`):** `OrderKey` + `keyBetween(before, after)` so Kanban/list reorders write one field (`/cards/@id/order`) and commute cleanly with concurrent inserts.
- **`Patch.rebase(self, over): Option.Option<Patch.Patch>`** implementing the predicate above (separate from `Differ<M, Patch>`).
- **HLC Persistence (`Board.Persistence`, P0-10):** Order persisted/replicated patches by Hybrid Logical Clock `(hlc, replicaId)` rather than integer versions so concurrent replicas converge deterministically after replaying pure `accept` validation.

### 3.3 Hierarchical `ToolState`, `Stage`, STM `Board`, `Binding`, `batch`/History Marks & `A11y` (P1-09, P1-10, P2-04)

```ts
// Hierarchical Tool statechart (tldraw StateNode / Zag): supports Idle -> Pointing -> Dragging / Pinching cleanly
export interface ToolState<Ctx> {
  readonly id: string
  readonly initial?: string | undefined
  readonly children?: ReadonlyArray<ToolState<Ctx>> | undefined
  readonly on: (input: BoardInput, context: Ctx) => ToolTransition<Ctx>
}

// Reactive bindings (tldraw BindingUtil as data + pure reaction): arrow bound to node, label bound to edge
export interface Binding<M> {
  readonly type: string
  readonly from: Part.PartRef
  readonly to: Part.PartRef
  readonly gap?: number | undefined
  readonly react: (model: M, changed: Part.PartRef) => Option.Option<Patch.Patch>
}

// History grouping & marks (tldraw, `S5` — `dual` on `board` instance so multi-board apps need zero `provideService` boilerplate)
export const batch: {
  <A, E, R>(
    effect: Effect.Effect<A, E, R>,
    options: { readonly history: "record" | "ignore" | "squash"; readonly mark?: string | undefined }
  ): <M>(self: Board<M>) => Effect.Effect<A, E, R>
  <M, A, E, R>(
    self: Board<M>,
    effect: Effect.Effect<A, E, R>,
    options: { readonly history: "record" | "ignore" | "squash"; readonly mark?: string | undefined }
  ): Effect.Effect<A, E, R>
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

// Debounced accessible live announcements (Zag createLiveRegion)
export class Announcer extends /*#__PURE__*/ Context.Service<Announcer, {
  readonly announce: (
    message: string,
    options?: { readonly level?: "polite" | "assertive"; readonly key?: string }
  ) => Effect.Effect<void>
}>()("~effect-diagram/board/A11y/Announcer") {}
```

- **Board Document Commit (Legitimate STM):** `accept` (supporting services `R` and `{ _tag: "Reject", reason }`) and Stage-1 `Visual.prepare` run **outside** any transaction; the commit runs `Effect.tx` checking `doc.version === base` (optimistic CAS), atomically updating immutable `TxRef<BoardDoc>` (model, look, HLC/version, undo/redo stack) and publishing to a bounded `TxPubSub` (zero lock held across async `accept` I/O!).
- **Typed Updates & Unified Camera:** `board.update(f)`, `board.modify(optic, f)`, `board.edit(patch)`, `board.camera` (`CameraOptions`: `zoomSteps`, `constraints`, `wheelBehavior`, anchored zoom), `Stage` (generic Visual/Timeline runtime without `Diagram`), `ScopedRef` for active `Drag.Session`, `FiberMap`/`FiberSet` for keyed interactions, public `board.viewAdapter` (zero `WeakMap<object, Viewed>`!).
- **First-Class `effect/ui` & `effect/reactivity` (`@effect-diagram/board/ui`, P1-10):**
  - `Board.atoms` / `Stage.atoms` / `Player.atoms` via `AtomRef` + `effect/ui/UiAtom` (kills `seen: number` counter hack).
  - `HtmlSubscription.MediaQueries.listen` feeds `Motion.Preferences.reducedMotion` (`SubscriptionRef<boolean>`) — never mutating a `Context.Reference` (`onMediaQuery` used strictly inside `effect/ui` programs).
  - `HtmlSubscription.AnimationFrames.listen` feeds `FrameClock.layerUi`; `Query.Visibility` auto-pauses hidden tabs.
  - Hot-reloadable settings (live theme / preferences) are read from `SubscriptionRef` services, NEVER pinned via `Context.pick`.
  - Layer-swappable UI features (`effect/ui/Feature`) + open tree-shakeable `BoardPlugin[]` + `effect/ui/MessageLog` UI tests.

## 4. Executable Laws (`DragFeelLaws` & `InteractionLaws`)

### 4.1 Black-Box `DragFeelLaws` over `Preview` Stream (`DragTesting.feel`, P0-03)

Zero white-box reads of `Started.memory` — every law runs over the `Preview` stream (`pointerSeq`, `epoch`, `matchId`, `scene`) and runs once per `VarySolver` (`layerLevenbergMarquardt`, `layerCobyla`) and per drag engine (`PAT-20` substitution!):

1. **`reach`:** A drop lands on a state the spec reaches (using shared `Drag.tolerance`) and the target accepts it.
2. **`still` (amended):** Over any interval with `|Δpointer| < 0.5 screen px` and no command: `matchId` is constant and every mark moves at most `v_max · Δt` (bounded-speed settling, no jumps).
3. **`small`:** State changes occur only across a spec boundary by screen-px stickiness; blended targets glide within bounds.
4. **`follow`:** A free `vary` keeps the grabbed point under the pointer.
5. **`blend`, `betweenExactAtVertices` & `betweenFarField`:** `between` moves geometry + OKLab paint + union-mark opacity continuously; equals each target exactly at its anchor; has at most 2 non-zero weights outside the convex hull.
6. **`order` (amended):** Over every permutation of speculative render arrival order, the settled **`matchId`** is identical and continuous parameter values agree within `0.5 px` on screen.
7. **`escape`:** Cancel restores exact start state and leaves zero leaked fibers (`FiberDiagnostics`).
8. **`fresh` (NEW):** `Preview.pointerSeq` never decreases, and after input stops the final preview reflects the final `PointerSample` within 2 frames.
9. **`flick` (NEW — flick & $\ge 120^\circ$ reversal path generator, 20–120 px/frame):** Zero period-2 oscillation of `matchId` across nested zones and zero stale `pointerSeq` regression.
10. **`nestedReflow` (NEW):** Entering/exiting nested reflowing zones produces zero period-2 `matchId` oscillation while the pointer is still.
11. **`jitter` (NEW — jitter path generator):** $\pm 2\text{ screen px}$ uniform noise around a still point for 1 s never changes `matchId`; total mark displacement $\le 4\text{ px}$.
12. **`zoomInvariance` & `rateInvariance` (NEW):** Scaling camera & pointer path by $s$ yields identical `matchId` sequence; sampling the same path at 60 Hz vs 120 Hz (including coalesced events) yields identical deduplicated `matchId` sequence and release velocity within 5%.
13. **`handoff` & `chainRoundTrip` (NEW):** Drag ↔ Motion branch/drop transitions preserve held-part tracking, live Stage-2 `Visual.connect` attachment, and C¹ velocity; chaining A → B → A along reversed path restores `Equal` state A and original grab offset.
14. **`rebase` (amended):** Under external edit $E$ satisfying non-conflict predicate: (a) held part grab point stays within `0.5 screen px` of pointer; (b) unrelated reflowing marks move $C^0$ in time over $\ge 150\text{ ms}$, never jumping in 1 frame.

### 4.2 `InteractionLaws`

1. **`dragPolymorphicLaw`:** Custom non-diagram `Target<AppState, AppState>` passes all 14 black-box feel laws with zero `TextMetrics`, `Patch`, or `Layout.Rule` dependencies.
2. **`oneDragOneUndoLaw` & `escapeNoHistoryLaw`:** Completed drag adds exactly 1 undo entry; escaped drag adds 0; `board.update`/`modify` undo/redo are exact inverses.
3. **`bindingHoldsLaw` & `keyBetweenOrderedLaw`:** After any edit, every `Binding.react` returns `Option.none()`; `before < Order.keyBetween(before, after) < after`.
4. **`acceptEffectServicesLaw` & `unifiedCameraLaw`:** Async/service `accept` refuses cleanly without holding STM locks; anchored zoom & `space: "viewport"` pins hold across zoom steps.
5. **`announceRateLaw` & `keyboardDragLaw`:** At most 1 announcement per 250 ms per key; keyboard arrows/Enter/Escape traverse and commit candidates identically to pointer drops.
6. **`viewAdapterProxyLaw` (`PAT-19`), `stagePlayToInteractHandoffLaw`, & `boardScopeZeroLeakLaw` (`FiberDiagnostics`).**

## 5. Acceptance Criteria

- [ ] Polymorphic `Drag` with screen-px `Drag.Feel`, required `PointerSample` + least-squares velocity, hull+Delaunay `between`, `whenFar({ gapIn, gapOut })`, `closest({ lockPast })`, swappable `VarySolver` (LM dual + COBYLA), `Drag.custom`, chain stack, and single-owner actor (`Queue.sliding(1)`, `Scene.index`, `PubSub.sliding`, `TxRef<Status>` + `Effect.txRetry`).
- [ ] All 14 black-box `DragFeelLaws` pass against both `layerLevenbergMarquardt` and `layerCobyla` with zero reads of internal `memory`.
- [ ] `@effect-diagram/drag/Catalog` deleted (`Diagram.dragTarget` in core only).
- [ ] `Stage`, hierarchical `ToolState`, STM `Board` (optimistic CAS + bounded `TxPubSub`, `batch`/marks, `Binding<M>`, formal rebase, HLC `Persistence`, `A11y.Announcer`, public `ViewAdapter`), and `effect/ui` (`UiAtom`, `Feature`, `MediaQueries.listen`/`AnimationFrames.listen`, `BoardPlugin[]`) implemented.
- [ ] All 6 `InteractionLaws` suites pass under `@effect/vitest` + `TestClock` + `FiberDiagnostics`.
