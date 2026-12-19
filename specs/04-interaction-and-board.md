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
  └─ BoardView                      `effect/ui` + `effect/reactivity` (`UiAtom`, `MediaQueries.listen`, `AnimationFrames.listen`, `BoardPlugin[]`)
```

## 3. Normative Public API

### 3.1 Polymorphic Dragology (`@effect-diagram/drag/Drag`, P0-06 & P1-07–08)

Generalizes Dragology to **any typed state `S`** (and commit action `A = S`), with zero hardcoded `Part.Catalog`, `Patch`, `Layout.Rule`, or `Text.TextMetrics`. All feel constants live in **screen px** converted via active `Camera.zoom`:

_Frozen 2026-12-14 as contract C2 (M1): [`test/contracts/drag.ts`](../packages/effect-diagram/test/contracts/drag.ts) is the signature, each changed decision with its why; [curation/04 §3.1](curation/04-drag-stage-and-board.md) has the whole surface. Below, only what changed was edited; where this and the contract differ, the contract wins._

```ts
export const SpecTypeId = "~effect-diagram/drag/Spec" as const
export type SpecTypeId = typeof SpecTypeId

export interface Spec<S, A = S> extends Pipeable.Pipeable, Inspectable.Inspectable {
  readonly [SpecTypeId]: { readonly _S: Types.Invariant<S>; readonly _A: Types.Covariant<A> }
}

/**
 * Screen-px feel constants (`Context.Reference`), branded (T2). M2: read once at the press, in screen px at the press's
 * `Camera.zoom`; a session's camera is fixed for the drag's life. M3's page tools (touch panning, a pinch) must end a
 * drag or carry the camera into it.
 */
export interface FeelConfig {
  readonly admitPx: Units.ScreenPx      // 64 screen px (displacement-based, capped <= 1/3 fade per frame)
  readonly stickinessPx: Units.ScreenPx // 8 screen px
  readonly farPx: Units.ScreenPx        // 48 screen px
  readonly jitterPx: Units.ScreenPx     // 2 screen px (below jitter radius, admit by time with admitMs)
  readonly admitMs: Units.Ms            // 120 ms
}
export class Feel extends /*#__PURE__*/ Context.Reference<FeelConfig>(
  "~effect-diagram/drag/Feel",
  { defaultValue: () => ({ admitPx: ScreenPx(64), stickinessPx: ScreenPx(8), farPx: ScreenPx(48), jitterPx: ScreenPx(2), admitMs: Ms(120) }) }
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

/** A drag shows scenes, whatever D1 makes of `Visual`. `chain`: two actions as one (`chainRoundTrip`); `hasEnds`/`heldAfter`: end drags (`reach`, `follow`), `hasEnds` in the state pressed (a key says nothing of ends where a collection holds lines and other parts alike; M2), `heldAfter` from the state its action applies to, its whole patch read (two actions chained too; a repeat's `#n` counts the lines before it there; M2); `hasBody`: a line that has a body a press moves too (a sequence's message: its place among the steps), grabbed by it where pressed past both ends' zones (12 CSS px of each, half the board's least target), else by its nearer end. Why (M2, D7): grabbed by its nearer end wherever it was pressed, a message could be re-pointed but never moved up or down, by pointer or by keys; the engine reads a press as the catalog does, so the target says which lines have a body. */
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

/** Tier-1 direct-state target constructor (`S4`): defaults `apply` to `(_, next) => Option.some(next)` for `A = S` widgets. */
export const target: <S, R = never, E = never>(options: {
  readonly render: (state: S, from: Scene.Scene) => Scene.Scene | Effect.Effect<Scene.Scene, E, R>
  readonly specAt: (state: S, scene: Scene.Scene, part: string, at: Scene.Point) => Spec<S, S>
  readonly apply?: ((state: S, action: S) => Option.Option<S>) | undefined
  readonly keyOf?: ((action: S) => string) | undefined
  readonly labelOf?: ((action: S) => string) | undefined
}) => Target<S, S, R, E>

// Combinators & Modifiers (all dual + Pipeable; TransitionOptions from Layer 2 @effect-diagram/morph!)
export const state: <S>(next: S, options?: Words & { readonly guess?: Scene.Point | undefined }) => Spec<S, S>
export const fixed: <S, A>(action: A, options?: Words & { readonly guess?: Scene.Point | undefined }) => Spec<S, A>
export const vary: <S, A = S>(options: VaryOptions<A>) => Spec<S, A>
/** One action over a part: 0 over the box round every mark that draws or shows it (`in`: as the action's state draws it, or as the scene at the press does), past it the distance to where the state draws the grabbed point, as `fixed`'s; of two zones holding the pointer the smaller takes it, and a state drawn within the stickiness of the pointer takes it from a zone holding it by its box. */
export const dropTarget: <S, A = S>(zone: string, target: A, options?: Words & { readonly in?: "state" | "start" | undefined }) => Spec<S, A>
export const closest: <S, A>(targets: ReadonlyArray<Spec<S, A>>, options?: { readonly stickiness?: number | undefined; readonly lockPast?: number | undefined }) => Spec<S, A>
/** Convex-hull projection + Delaunay (default) or natural-neighbour weights; evaluates `vary` children before weighting! */
export const between: <S, A>(
  targets: ReadonlyArray<Spec<S, A>>,
  options?: {
    readonly interpolation?: "delaunay" | "natural-neighbor" | undefined
    readonly sharpness?: number | undefined
    readonly outside?: "project" | "nearest-edge" | undefined
    readonly join?: ((from: S, weighted: ReadonlyArray<readonly [S, number]>) => A) | undefined // a character's own join
  }
) => Spec<S, A>
/**
 * Hysteresis thresholds (`gapOut > gapIn`) eliminating boundary chatter (Dragology). A gap left out is the feel's in
 * effect at the press: `gapOut` = `farPx`, `gapIn` = `farPx - stickinessPx` (M2, D6: the catalog's `all` names none).
 */
export const whenFar: {
  <S, A>(background: Spec<S, A>, options: { readonly gapIn?: number; readonly gapOut?: number }): (self: Spec<S, A>) => Spec<S, A>
  <S, A>(self: Spec<S, A>, background: Spec<S, A>, options: { readonly gapIn?: number; readonly gapOut?: number }): Spec<S, A>
}
export const switchToStateAndFollow: <S, A>(action: A, follow: (state: S) => Spec<S, A>, options?: Words) => Spec<S, A>
export const withChaining: <S, A>(self: Spec<S, A>) => Spec<S, A> // maintains frame stack: switching back POPS!
export const withFloating: <S, A>(self: Spec<S, A>) => Spec<S, A>
export const withSnapRadius: ...
export const onDropModel: { <S>(f: (next: S, prev: S) => S): (self: Spec<S, S>) => Spec<S, S>; <S>(self: Spec<S, S>, f: (next: S, prev: S) => S): Spec<S, S> } // only where actions are states
export const onDrop: ...
export const during: ...
export const withDropTransition: { (options: Morph.TransitionOptions): <S, A>(self: Spec<S, A>) => Spec<S, A>; <S, A>(self: Spec<S, A>, options: Morph.TransitionOptions): Spec<S, A> }
export const withBranchTransition: { (options: Morph.TransitionOptions): <S, A>(self: Spec<S, A>) => Spec<S, A>; <S, A>(self: Spec<S, A>, options: Morph.TransitionOptions): Spec<S, A> }

/** Swappable continuous parameter solver (`PAT-20`): dual 2×2 LM with trust region & px scaling by default; COBYLA as provider! */
export interface VaryProblem {
  readonly params: ReadonlyArray<number>
  readonly scale: ReadonlyArray<number> // px per unit per parameter
  readonly residual: (params: ReadonlyArray<number>) => readonly [number, number] // plain: the kernel step is plain
  readonly constraints: ReadonlyArray<(params: ReadonlyArray<number>) => number> // feasible when <= tolerance
}
/** Read optionally (`Effect.serviceOption`, LM when absent), so a widget's `start` needs only `Scope` (B4). */
export class VarySolver extends /*#__PURE__*/ Context.Service<VarySolver, {
  readonly solve: (problem: VaryProblem) => ReadonlyArray<number>
}>()("~effect-diagram/drag/VarySolver") {}
export const layerLevenbergMarquardt: Layer.Layer<VarySolver> // dq = J^T(JJ^T + μI)^-1 r + active-set projection + order-free LS Jacobian
export const layerCobyla: Layer.Layer<VarySolver>

/** Open user-defined operators checked under the exact same black-box feel laws: each picks among its children, so every state stays a leaf. */
export const custom: <S, A>(operator: {
  readonly name: string
  readonly specs: ReadonlyArray<Spec<S, A>>
  readonly choose: (view: CustomView) => Option.Option<number> // CustomView: pointer, distancesPx, shown
}) => Spec<S, A>

/** Black-box observable preview stamped with `pointerSeq`, `epoch`, and `matchId`. */
export interface Preview<A> {
  readonly pointerSeq: number
  readonly epoch: number
  readonly matchId: string
  readonly choice: Option.Option<A> // None at the start, and where a vary or a blend is drawn back where nothing seen differs from the start's scene (law 2)
  readonly shown: Option.Option<A>  // the state the scene stands for, before `onDrop`'s maps
  readonly continuous: boolean      // a vary or a blend: no branch transition
  readonly scene: Scene.Scene
  readonly pointer: Scene.Point
  /** Least-squares velocity over a 20-sample / 100 ms / degree-2 ring (stopped after 40 ms gap). */
  readonly velocity: Scene.Point
  readonly drawn: number
  readonly states: number
  readonly settled: boolean
}

export interface Session<S, A = S> {
  readonly spec: Effect.Effect<Spec<S, A>> // a switch or a regenerating rebase replaces it
  /** Lossy latest-wins stream (`PubSub.sliding({ capacity: 1, replay: 1 })`) — zero unbounded growth under slow views! */
  readonly previews: Stream.Stream<Preview<A>>
  readonly latest: Effect.Effect<Preview<A>>
  readonly move: (sample: PointerSample) => Effect.Effect<void>
  /** One actor turn reads what the drag held, decides (`decide`, absent `Regenerate`) and acts (§3.2). */
  readonly rebase: (nextState: S, nextScene: Scene.Scene, options?: RebaseOptions<A>) => Effect.Effect<Rebased<A>>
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
| Pointer move (120 Hz)                                     | `Queue.sliding(1)` carrying `PointerSample`                                                          | Latest move wins; its `coalesced` points are matched in turn, then its own `at`, as the samples it merges would be (M2), and feed the least-squares velocity tracker                        |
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
    2. **Regenerate** iff $\varphi(E) \bowtie \sigma(\text{spec})$ (re-run spec at the drag's grab in $E$'s scene, as a chained state's spec is asked (M2), keep session alive).
    3. **Otherwise Rebase:** keep candidates $c$ whose $\varphi(\Pi_c) \cup \rho(\Pi_c)$ does not overlap $\varphi(E)$, mark kept renders `Stale`, re-render nearest-first, keep shown preview on screen until fresh render lands, animate reflow of unrelated marks over $\ge 150\text{ ms}$!
- **The board's predicate as built (M2, `board/src/internal/board/conflict.ts`, tests in `effect-diagram/test/board/conflict.test.ts` and `rebase.test.ts`):** $\varphi(E)$ is read from the board's landed operations (positions, each as its operation found the document), walked from the model the drag's actions apply to, each collection member named by its key (`/nodes/1/label` while b stood second is `/nodes/@b/label`); a change of members, or a member known by another key since (a line whose ends moved), also writes `/coll/#` and the keys that came or went; a collection whose members are known only by their place (`#0`, `#1`) is written whole once its membership changes. A choice's patch is resolved against the same model. "Deleted" is the held part's key present in the drag's model and absent from the one the edit left (a collection replaced whole that keeps it is no delete). $\rho(\Pi)$ is the held part's subtree, plus its collection's membership for an `order` choice; `Patch` has no `test` operations, so there are none to read. $\sigma$ is every collection's membership plus the held part's subtree. The engine also ends a drag whose part's main mark has left the new scene, whatever `decide` answers.
- **`Session.rebase` carries the decision (C2):** `rebase(nextState, nextScene, { decide })` answers `Rebased<A>` (`held`, `decision`, `epoch`). `decide` reads `Held<A>` (the shown action and every listed choice) and answers `Abort`, `Regenerate` or `Rebase { keep }` (indices into `choices`); the board's is `Conflict.decide`. One actor turn reads, decides and acts, so no move lands between them.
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
  readonly on: (input: Input, context: Ctx) => ToolTransition<Ctx>
}
// What a stage or a board takes: `ToolState.tool(root, context)`, the context erased (a `ToolState<Ctx>` is no `ToolState<unknown>`)
export interface Tool {
  readonly id: string
  readonly start: () => Running // Running: { id, path, step(input) }
}

// Reactive bindings (tldraw BindingUtil as data + pure reaction): arrow bound to node, label bound to edge
export interface Binding<M> {
  readonly type: string
  readonly from: Part.Ref // diagram.part(collection, id); "*" as the id is every part of it
  readonly to: Part.Ref
  readonly gap?: number | undefined
  readonly react: (model: M, changed: Part.Ref) => Option.Option<Patch.Patch>
}

// History grouping & marks (tldraw, `S5` — `dual` on `board` instance so multi-board apps need zero `provideService` boilerplate).
// The duals call the board's own `batch`/`mark`/`squashToMark`/`bailToMark` members; a batch is its fiber's.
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

- **Board Document Commit (Legitimate STM):** `accept` (supporting services `R` and `{ _tag: "Reject", reason }`) and Stage-1 `Visual.prepare` run **outside** any transaction; the commit runs `Effect.tx` checking `doc.version === base` (optimistic CAS), atomically updating immutable `TxRef<BoardDoc>` (model, look, HLC/version, undo/redo stack) and publishing to a bounded `TxPubSub` (zero lock held across async `accept` I/O!). A contended edit with a stale `base` is refused; one with no `base` is tried again on the new document. History marks hold the id of the next entry, not an index, so trimming or squashing never moves them (C4). The state (`SubscriptionRef<State>`) is published from the committed document whatever the commit's exit, so a change interrupted in `accept`, in the draw, at the commit or after it leaves the two agreeing (`packages/effect-diagram/test/board/interrupt.test.ts`); a binding's reaction lands in its edit's commit, event and undo step (`packages/effect-diagram/test/board/bindings.test.ts`); a batch never groups another fiber's edits (`packages/effect-diagram/test/board/batch.test.ts`).
- **The board's drags (C4):** `Board.Options.target` is a `Diagram.DragTarget<M>` over core's `Diagram.Choice` (the board reads each drop's `patch`); it replaces `Options.drag`, a page's own drags being `Diagram.dragTarget(type, { drag })`.
  - Where a line is pressed says what the press takes (D7, M2). Within an end's zone, that end: 12 CSS px of it, half the board's 24 px least target, read in the scene's px at its fit as the board reads a press beside a line (the camera's zoom aside, so the engine and the catalog, which knows no camera, read a press alike). Elsewhere on the line, its body, where its type moves it by its body (`Target.hasBody`: a sequence's message, its place among the steps, which are ordered and held by their blocks). Otherwise its nearer end, so a flowchart's lines behave as before. The keys take the same grabs: Space or Enter picks a part up at its middle (a message by its body), Shift with either picks a line up at its end `from`, and Shift with either again, that end in hand, lets it go (landing nothing, saying nothing) and takes the end `to` in its place, and back again, on a board and on a stage, going straight from holding the one end to holding the other, never idle between. A line is taken by an end wherever the line moves, that end's own moves or none, so the keys reach the other end from it. Held by an end, the region says which and how to take the other: "Holding one by its start. Arrow keys choose where it starts, Shift+Space takes its end, Space drops, Escape cancels.", and by its end, "Holding one by its end. Arrow keys choose where it ends, Shift+Space takes its start, Space drops, Escape cancels." `Diagram.moves` offers a message its body's places beside its ends' moves, and a line's place is guessed across from the line itself, its ends keeping it there, so the keys reach each place in turn. Why (M2): grabbed by its nearer end wherever it was pressed, a message could be re-pointed but never moved among the steps, by pointer or by keys; and the keys took a line by its end `from` alone, so its end `to`, which a pointer re-points, they never reached. _M2: `packages/effect-diagram/test/catalog/grabs.test.ts`, `packages/effect-diagram/test/board/keyGrabs.test.ts`, `packages/effect-diagram/test/stage/keyGrabs.test.ts`, `packages/effect-diagram/test/board/voice.test.ts`, `packages/effect-diagram/test/stage/voice.test.ts`, `keyboardDragLaw`; never idle between, `packages/effect-diagram/test/ui/switchEnds.test.ts` and `packages/effect-diagram/test/stage/switchEnds.test.ts`._
  - A part let go anywhere over a container lands in it, and so does one let go where the move into it draws the part (M2). The catalog's move into a container is a drop zone over the container as the press found it (`Drag.dropTarget(container, move, { in: "start" })`): the box round every mark that draws the container or shows it, its body as well as its main mark (a Kanban column's lane with its heading; a Cynefin domain, which has no main mark, its region with its words). A zone's gap is 0 over its box and, past it, the distance to where its move draws the grabbed point, as a state's there is, so a pointer carried where `Drag.targetOf` puts a move lands it, as the keys do. Of two zones that hold the pointer, the smaller takes it, from the one shown too; the zone shown holds the pointer over its box and the stickiness round it, but not within the stickiness of where another move draws the part, unless the move into it draws the part there too. A container round the part's own, whose zone holds the press, keeps a state guessed at its middle: as a zone it would take the pointer the moment it left the press. Outside every container and past `whenFar`'s reach of every state, a drag goes far as it did: a Kanban card let go there is put back. The keys reach the moves in the same order, each where `Drag.targetOf` puts it. Why (M2): as a state at the place the container would hold the part, the move was past `whenFar`'s reach of a pointer well inside the container, so a drop there put the part back; read off its main mark alone, a Kanban column's zone was its heading and a Cynefin domain had none; and the zone shown kept the pointer from a smaller one inside it. _M2: `packages/effect-diagram/test/catalog/zones.test.ts`; the engine's, `packages/effect-diagram/test/drag/zones.test.ts` and LANE_ZONE, NESTED_HOLDS in `packages/effect-diagram/test/drag/diagnosed.test.ts`._
  - A drag let go shows in hand till its end is settled, landed or not (M2): its drop's own commit shows it ended, landed; a drop refused or on nothing, or a cancel, shows it ended as it ends. A change that lands meanwhile (another's, while the drop waits in `accept`) settles nothing, and the board says the end from what it landed: dropped, else put back. Why (M2): the end was read from the version, so a change that landed while the drop waited showed the drag ended, and a drop the page then refused was said dropped. _M2: `packages/effect-diagram/test/board/dropEnd.test.ts`, `acceptEffectServicesLaw`._
  - A press cancelled before its drag begins leaves the selection as it was (M2, PINCH_SELECTS). A press shows the selection it makes at once, and says it once the press lands, at its release; a drag the press begins says its own words, not the selection's. Its pointer's cancel, or Escape, before it moves past the slop puts the selection back as it was before the press, unsaid, unless something else (the keys, the page's `select`) has set the selection since. So a pinch's first finger, whose press the second finger's cancels where the board has it (`gestures.ts`'s `pinchOf`), and a touch the page takes for a scroll neither select nor clear, nor say so. The rule is the board's (`internal/board/input.ts`), whatever sends the cancel. Why (M2): the board took a press's selection and said it at once, and kept it through the cancel, so in Chrome a pinch whose first finger landed on In progress's lane said "In progress selected. Space picks it up." and kept it selected, every part it does not tie faded, and one whose first finger landed on the ground cleared the selection. _M2: `packages/effect-diagram/test/board/pressCancel.test.ts`, `packages/effect-diagram/test/ui/browserEvents.test.ts`, `escapeNoHistoryLaw`._
  - A touch's press waits in the view until it is known (M2, decided). `BoardView`'s gesture mount sends it at the touch's release, a tap, or at a move the page can't take, the touch having landed under `touch-action: none`, as the view draws a part that moves; each sample keeps its own point and time. Where the page takes the touch for its scroll (its `pointercancel`), or a second finger lands first, the mount sends nothing of it, and of a pinch's fingers nothing but the pinch. A mouse's or a pen's press goes through at once. Once the board has a press, it still shows the selection the press makes at once. Why (M2): the board had a touch's press as the touch landed, so in Chrome a touch the page took for its scroll cleared the selection for 64 ms, four frames, till its cancel put it back, and a pinch's first finger showed In progress selected till the second landed. _M2: `packages/effect-diagram/test/ui/touch.test.ts`, `packages/effect-diagram/test/ui/hands.test.ts`._
  - A pinch is two fingers (M2, decided). A mouse or a pen is never a pinch's: its press goes through at once, a finger already down or not. A finger that lands while a mouse or a pen holds a press is ignored, the mount sending nothing of it, so the press or its drag carries on; once the mouse lets go, a finger is the board's again. Why (M2): the gesture mount took any second pointer for a pinch's, so a finger landing on a mouse's drag cancelled the drag, and the mouse's moves then zoomed the board. _M2: `packages/effect-diagram/test/ui/fingerJoins.test.ts`._
- **Typed Updates & Unified Camera:** `board.update(f)`, `board.modify(optic, f)`, `board.edit(patch)`, `board.camera` (`CameraOptions`: `zoomSteps`, `minZoom`, `maxZoom`, `wheelBehavior`, anchored zoom), `Stage` (generic Visual/Timeline runtime without `Diagram`), `ScopedRef` for active `Drag.Session`, `FiberMap`/`FiberSet` for keyed interactions, public `board.viewAdapter` (zero `WeakMap<object, Viewed>`!).
  - `wheelBehavior` means the same on every host, and each host chooses which wheels to forward. `BoardView` follows the option as given (`ViewAdapter.wheelBehavior`, M2): given `"zoom"` or `"pan"`, a plain wheel over the board is the board's, its default prevented and dispatched with `ctrl: false`, so it zooms about the pointer or pans by its deltas as `camera.ts` does on a stage, and Control or Command with the wheel zooms; given `"none"`, no wheel is the board's, and every wheel, with Control or not, is the page's; absent, a plain wheel is the page's, so an embedded board never takes the page's scroll, and Control or Command with the wheel zooms the board. A stage keeps `"zoom"` as its default for whatever its host forwards. A plain wheel zooms by `2 ^ (-deltaY / 500)`, 500 px per doubling. Control with the wheel zooms by `exp(-deltaY / 100)`, the rate Chrome encodes a trackpad's pinch in (a pinch of `s` comes as Control wheels of a few px each, summing to `-100 ln s`), so the camera follows the fingers. Each such wheel's zoom is capped at `2 ^ (max(|deltaY|, 100) / 500)`, a plain wheel's for 100 px or for its own delta, so a mouse's notch with Control zooms as much as without it (`2 ^ 0.2` for 100 px, not e). Command with the wheel is dispatched apart from Control, with `meta` and not `ctrl`, and zooms at the plain wheel's rate, under `"pan"` too: a Mac's two-finger scroll with Command held comes as wheels of a few px, and at the pinch's rate its momentum would zoom to the most. A stage zooms the same: it is the same camera. _M2: `packages/effect-diagram/test/ui/wheel.test.ts`; that the page's scroll goes past the board's box, `packages/effect-diagram/test/ui/pageScroll.test.ts`; the pinch's rate and its cap, `packages/effect-diagram/test/ui/trackpad.test.ts` and `packages/effect-diagram/test/stage/camera.test.ts`; Command's rate, the same two, and `meta` given and read under `"pan"`, `packages/effect-diagram/test/ui/wheel.test.ts` and `packages/effect-diagram/test/stage/camera.test.ts`._
  - The hover follows the mouse (M2, decided). The board remembers the last point of a mouse or a pen: of a pointer that moves with no press of its own (a touch moves only pressed), and of its press, moves and release after, and a wheel's point, which is the mouse's; the mouse's cancel, as it leaves the box, forgets it. Only the mouse's moves hover, and every camera change re-hovers at its last point: a wheel, a pinch, a zoom key, the page moving the camera (`board.camera`, a minimap). The part now under that point is shown in the state that shows the camera, and told (`Hovered`) where it changed; with no mouse, or a part in hand, the hover stays as it is. The camera following the drawing it frames re-hovers nothing, as a change of the drawing does not. A touch never hovers: a touchscreen's pinch leaves no hover, and a finger's tap leaves the mouse's alone. A stage's hover goes the same way, but for a part its keys walk to, which keeps the hover till the mouse moves. The page's scroll under a still mouse re-hovers too (M2, decided): Chrome fires `scroll` and no move, so the view gives the board the mouse's last point on the screen again, read against where the board's box is now. Before the `scroll`, Chrome fires the box's `pointerleave` where the box has left the mouse, which forgets it, and a `pointerover` where the box has come under it, which the gesture mount hears for the mouse's point alone; a drag the page scrolls under goes on with the mouse, off the box and back. Why (M2): in Chrome, under `"pan"`, a plain wheel brought another card under a still mouse, and the board's hover stayed on the first; round 6 then had a pinch hover the part under the fingers, so a touchscreen's pinch hovered with no mouse; and a page scrolled under a still mouse left the hover on the part the mouse was over before. _M2: `packages/effect-diagram/test/ui/hoverFollows.test.ts`, `packages/effect-diagram/test/ui/wheelHover.test.ts`, `packages/effect-diagram/test/ui/pageScrollHover.test.ts`, `packages/effect-diagram/test/stage/hoverFollows.test.ts`, `packages/effect-diagram/test/stage/wheelHover.test.ts`._
- **First-Class `effect/ui` & `effect/reactivity` (`@effect-diagram/board/BoardView`, P1-10):** `BoardView.make(board, { plugins })` answers a function of the parent's `h`; plugins are generic in `M` (`plugins.minimap<M>()`).
  - The board reaches its view through one `effect/ui/UiAtom` family over its public `ViewAdapter`, read again at each of the adapter's `changes` (in place of v1's `seen: number` counter). There are no `Board.atoms`, `Stage.atoms` or `Player.atoms`: contract C4 has none, and a page reads the board's `SubscriptionRef`s. _M2: `packages/board/src/ui/board/seen.ts`._
  - `HtmlSubscription.MediaQueries.listen` feeds `Motion.Preferences.reducedMotion` (`SubscriptionRef<boolean>`) — never mutating a `Context.Reference` (`onMediaQuery` used strictly inside `effect/ui` programs). _Met in M2 by `Preferences.layerUi` (`packages/board/src/ui/preferences.ts`) over a source of `MediaQueries`' shape: the window's `matchMedia` in `Layers.browser` (`ui/browser.ts`), `TestMediaQueries` in a test; effect/ui itself is not loaded there._
  - `HtmlSubscription.AnimationFrames.listen` feeds `FrameClock.layerUi`; `Query.Visibility` auto-pauses hidden tabs. _Met in M2 by `FrameClock.layerUi` (`packages/board/src/ui/frameClock.ts`) over a source of `AnimationFrames`' shape: the window's `requestAnimationFrame` in `Layers.browser`, `TestAnimationFrames` in a test. The view's own frames (the `build` plugin's) stop while `HtmlSubscription.onVisibility`, over `Query.Visibility`, says the tab is hidden (`packages/effect-diagram/test/ui/BoardView.test.ts`)._
  - Hot-reloadable settings (live theme / preferences) are read from `SubscriptionRef` services, NEVER pinned via `Context.pick`.
  - Open tree-shakeable `BoardPlugin[]`, swapped as values rather than as `effect/ui/Feature`s, + `effect/ui/MessageLog` UI tests. Why not `Feature` (M2): C4's `make` needs no services, while a `Feature`'s `render` puts its service in the view's requirements; and a `Feature` has one implementation per `Context`, where a plugin is a value per board.
- **One voice (`A11y.Announcer`, M2):** A board says what it does through the page's `A11y.Announcer`, read optionally as it is made, and a stage through the same service: the part selected or pinned (key `"selection"`; a stage's keys' walk too), a part picked up by its body or a line by an end, the place its drag shows (the move's label) and its drop, landed or put back (`"drag"`), and each zoom (`"zoom"`); each key says at most one thing every 250 ms, the latest of a burst as its window ends (`announceRateLaw`). Where the page gives none, the board speaks through its own (`A11y.layerRef` over a ref of the board's), each announcement coming on its `ViewAdapter.changes`, and `BoardView`'s live region shows those words; a stage given none says nothing. So a page with no view hears the board, and a page that gives an announcer and shows a view hears each step once: the region then says only the view's own words (focus from the keyboard, a plugin's chord). Why (M2): the view's region said what its update made of the state, so a board with no view, and a stage, said nothing. _M2: `packages/effect-diagram/test/board/voice.test.ts`, `packages/effect-diagram/test/ui/voice.test.ts`, `packages/effect-diagram/test/stage/voice.test.ts`._

## 4. Executable Laws (`DragFeelLaws` & `InteractionLaws`)

### 4.1 Black-Box `DragFeelLaws` over `Preview` Stream (`DragTesting.feel`, P0-03)

Zero white-box reads of `Started.memory` — every law runs over the `Preview` stream (`pointerSeq`, `epoch`, `matchId`, `scene`) and runs once per `VarySolver` (`layerLevenbergMarquardt`, `layerCobyla`) and per drag engine (`PAT-20` substitution!). The 18 laws are contract C2's `Law` ([`test/contracts/dragTesting.ts`](../packages/effect-diagram/test/contracts/dragTesting.ts)), in 14 items:

_M2 (2026-12-14): where an item says how a law reads the previews, that is what `DragTesting.feel` checks (`packages/drag/src/internal/drag/feel/laws/`). Every distance is screen px; `admitPx`, `admitMs` and `farPx` are §3.1's `FeelConfig`. A listed state's anchor is where the pointer finds it: where the grab sits on the held part in its render, and the press's offset from the grab (a line grabbed by an end, pressed along it, holds that end that far off, as `Drag.targetOf` answers); a preview's grabbed point is read where the pointer holds it, that offset added too (M2, 2026-12-15)._

1. **`reach`:** A drop lands on a state the spec reaches (using shared `Drag.tolerance`) and the target accepts it. Read from the previews: a drop takes the move it races first and lands on the choice of the preview that answers it, None where the target refuses it; the spec lists what it lands on, at the press or once it has landed, unless that preview is continuous, whose numbers no list holds (M2, 2026-12-14).
2. **`still` (amended):** Over any interval with `|Δpointer| < 0.5 screen px` and no command: `matchId` is constant and every mark moves at most `v_max · Δt` (bounded-speed settling, no jumps). `v_max` is the diagonal on the screen of the scene the drag started on, per `admitMs`, and the bound adds the pointer's own travel over `Δt` and 0.5 px. A mark's move is its box's move on the screen, its opacity's change with a whole fade counted as that diagonal, or its fill's or stroke's change with a whole change (black to white, opaque to clear) counted as that diagonal too. A paint that a drawing does not name reads as clear, and so does a paint of `none`, as `between` mixes them. A text's or an icon's fill that is not named is the exception: it reads as the ink the mark is drawn in, the palette's `text` for a text and its `text2` for an icon, or black where the palette lacks that token. A text's or an icon's fill of `none` still reads as clear (M2, 2026-12-15). A colour is read as `between` mixes it, in OKLab, premultiplied by its alpha, that alpha counted too, and as one sees it, its lightness through okhsl's toe (M2, 2026-12-15); the more of the light and the dark palette's change, by the more of the mark's two opacities, whose own change is counted apart, as `between` mixes it apart. A colour is written to whole bytes of sRGB, each channel up to half a byte off the colour mixed, so a change between two written frames may be off by a whole byte, half a byte for each frame: for a fill's or a stroke's change the bound's 0.5 px is, where it is more, the most that half a byte in each channel of each of the two frames moves that colour as this law reads it (M2, 2026-12-15, BYTE_ROUNDS: near white a byte of grey is 1.10 px of a 316 px diagonal). A render that lands at rest fades in over `admitMs` at least, its colours with its boxes, never shown whole at once, and for longer where a mark would otherwise outrun `v_max` (a landing whose scene grows past the start's, or whose colour fades near white, where one sees its lightness move up to 1.165 times as fast as the fade mixes it, M2). A landing that changes nothing one sees is shown at once, unfaded, there being nothing to see fade (M2, 2026-12-14): no mark's box, corner or path point (through every map) moves 0.5 screen px, none says other words or draws another icon or picture, and none's opacity, fill or stroke moves 0.5 px as this law counts it, so that what is shown at once is what `still` allows in any frame (M2, 2026-12-15).
3. **`small`:** State changes occur only across a spec boundary by screen-px stickiness; blended targets glide within bounds.
4. **`follow`:** A free `vary` keeps the grabbed point under the pointer. Read from the previews: in every settled continuous preview the grabbed point is no farther from the pointer than the pointer is from the nearest listed state's anchor, plus 0.5 px. It is under the pointer wherever a listed state could put it; a preview does not say how far a `vary` reaches. Where two listed states' anchors lie under a px apart, both within a px of the pointer, the pointer cannot tell them apart and the engine may show either: the grabbed point may lie as far from the pointer as the farther of the two, plus 0.5 px, as `blend` reads two such (item 5; M2, 2026-12-15). At rest past the anchors a continuous preview is the state it shows: resting `2 · admitMs` of samples at each end of the walk, 40 screen px past the outermost anchors, every mark, the held part included, lies within 0.5 px of where the shown state's render, drawn from its epoch's start, draws it, so a `vary` past its reach holds its part at the nearest point its constraints allow, not under the pointer. The reading waits at rest because a settled preview may still be fading a landing in (law 2). A part under `withFloating` is drawn at the pointer instead: there the held part's grabbed point lies within 0.5 px of the pointer, and every other mark within 0.5 px of the render. The previews do not say which parts float; the engine under test does, reading its spec as it reads what a spec reaches (M2, 2026-12-15).
5. **`blend`, `betweenExactAtVertices` & `betweenFarField`:** `between` moves geometry + OKLab paint + union-mark opacity continuously; equals each target exactly at its anchor; has at most 2 non-zero weights outside the convex hull. `blend` reads "continuously" off a walk in 1.5 px steps through the anchors and `2 · farPx` past them, each settled continuous preview against the one before it in its epoch, for a vary as for a blend: no mark moves more than twice what the listed renders move per px of the pointer's move, nor fades more than twice what they move or fade, and 0.5 px (the listed renders read two at a time, a px or more apart; two whose anchors lie closer the pointer cannot tell apart, so a step that passes within a px of both may change each mark by as much more as those two change it, M2, 2026-12-15), the listed renders read at the press and, where a frame outruns those, where either preview's state is, the larger holding (the held part pressed again where the pointer finds it in the state's render, and the states its spec reaches from there drawn from that render; where fewer than two of those lie a px apart, as past where the part goes edge-on, the state itself with them, M2, 2026-12-15) (a mark moves by its box's move, and fades with a whole fade counted as `still` counts it, so a fade explains no move; the listed renders move, too, by the move of any point of a mark's outline two of them draw of the same contours and points, since its box's edge moves no faster than its fastest point, though a join moving each point straight may move the edge unevenly while two renders keep the box; and a text two listed renders draw in other words or another face is crossfaded between them, a whole fade of it, which a text's fade alone may use, M2, 2026-12-15); every continuous frame, settled or not, against the last settled one before it in its epoch, changes no mark more than those bounds allow over the pointer's move (what the pointer explains, which a continuous match may show at once, unfaded, as it tracks the pointer) and the share of a whole fade the pointer pays for over that move and its time: its travel over `admitPx` (a third a frame at most) or, within `jitterPx`, its time over `admitMs`, whichever is more, a whole fade counted as `still` counts it (a landing at rest shown whole is `still`'s to find); and the state each shows that its epoch's spec does not list, drawn by the target from that epoch's own start (the press's; after a switch or a chain step, the state its `matchId` names after the starts passed through, drawn from the start before it, as the engine draws it), changes no more than the first bounds allow, however its picture fades, and a state shown that cannot be drawn so is counted and fails the law, never skipped (M2, 2026-12-14). `betweenExactAtVertices` reads "exactly" at rest at each listed state's anchor: a settled continuous preview draws every mark within 0.05 screen px of that state's render. At the anchor of a state with twins, listed states whose anchors lie under a px from its, which the pointer cannot tell apart, the preview may show either twin's render or any split between them: each mark lies off the state's render, and off one twin's, no further than those two draw it apart, plus 0.05 px (M2, 2026-12-15; the twin's render read too, M5). The weights are not in a preview, so `betweenFarField` reads them off the scene: `farPx` or more outside the anchors' hull (tried at 1.5, 3 and 6 `farPx` past each anchor), a settled continuous preview whose marks all lie within the listed renders' span is a mix of at most two of them (or of the start's scene), to 0.5 screen px.
6. **`order` (amended):** Over every permutation of speculative render arrival order, the settled **`matchId`** is identical and continuous parameter values agree within `0.5 px` on screen. Read from the previews: the pointer goes to an anchor, tours `1.2 · admitPx` away and back, and rests `2 · admitMs`, its renders landing each as soon as it is asked, or held from the press till the pointer is at the anchor, let through there first-asked first, last-asked first, or in three seeded orders, and held again through the tour till the drag settles; every two arrivals' settled previews have the same `matchId`, and where both are continuous, every mark within 0.5 screen px. An engine that renders one at a time lands its renders in the order it asks them, whatever order they are let through in, so its arrivals differ in when each lands: as asked, under the pointer where it was asked, or held till the anchor. Where no render waited with another at the anchor, every order lets them through alike, and one held arrival stands for all (M2, 2026-12-14). With the pointer resting at the anchor a sample asks for no render, so a drag that asks for another each time one lands there, `2 · admitMs` of samples in a row, never runs them out: the law fails there rather than wait on it (M2, 2026-12-15).
7. **`escape`:** Cancel restores exact start state and leaves zero leaked fibers (`FiberDiagnostics`).
8. **`fresh` (NEW):** `Preview.pointerSeq` never decreases, and after input stops the final preview reflects the final `PointerSample` within 2 frames.
9. **`flick` (NEW — flick & $\ge 120^\circ$ reversal path generator, 20–120 px/frame):** Zero period-2 oscillation of `matchId` across nested zones and zero stale `pointerSeq` regression. A frame pays at most a third of `admitPx`: with a render landing just before one frame to a point, from `1.5 · admitPx` away or from `admitPx / 3 + 1` px away, the drag settles there the same (its `matchId`, and every mark within 0.5 screen px). This is judged on a blend's fade alone, where the drag showed one blend (continuous, with the same `matchId`, `epoch` and `drawn`) before either frame. A landed leaf's target is taken at once where that changes nothing shown, so what a frame still owes for it hangs on where the pointer was when it landed, which no preview says.
10. **`nestedReflow` (NEW):** Entering/exiting nested reflowing zones produces zero period-2 `matchId` oscillation while the pointer is still.
11. **`jitter` (NEW — jitter path generator):** $\pm 2\text{ screen px}$ uniform noise around a still point for 1 s never changes `matchId`; total mark displacement $\le 4\text{ px}$. The 4 px is twice the tremor's reach (`jitterPx`) for a mark that moves with the pointer: a mark the listed renders move faster may move that much more, 4 px times the larger of 1 and what they move it per px of the pointer, read as `blend` reads them at the still point (two at a time, a px or more apart; at the press and where the still point's state is, the larger), a mark at a time and with no half px; a fade, a whole fade counted as `still` counts it, likewise against what they move or fade it, and a text's against what its words show too. A join that moves a face's mouth 2.26 px a px of the pointer lets tremor move it 9.05 px, while a mark at 1 px a px or less is held to 4 px as before (M2, 2026-12-15).
12. **`zoomInvariance` & `rateInvariance` (NEW):** Scaling camera & pointer path by $s$ (zoom 0.5 and 2 against 1) leaves every hysteresis band between an anchor and its nearest neighbour, where the `matchId`s show their states hand over to each other directly, as wide on the screen, to 0.75 px. A `matchId` that stands for several listed states shows no handover direct, since the way may pass through another of them unseen: the start's `""` does so where two or more listed states equal the start (its own place and a `whenFar` home, as a kanban card has). One scene path's `matchId` sequence is not held equal across zooms: a screen-px gap (`whenFar`'s `gapIn`/`gapOut`) is crossed by a scene path at one zoom and rightly not at another, and with another state between two anchors the match changes at that state's edge, drawn in scene px, not where a hold lets go. Sampling the same path at 60 Hz vs 120 Hz (every other point coalesced into the next sample) yields, at the points both sample (where a 60 Hz frame ends), identical deduplicated `matchId` sequence, and release velocity within 5%, however far a 60 Hz frame travels: each point a frame coalesces is matched in turn and pays its own admission, as the 120 Hz sample it was would (M2, 2026-12-15). A frame shows one preview, its end's, so a state entered at the point a frame coalesces and left by that frame's end is matched and never shown at 60 Hz: the 120 Hz run's matches at coalesced points are not asked of the 60 Hz run, which no engine could show where states lie nearer on the screen than a frame travels (M7, 2026-12-16: a slider's stops 15 px apart; [`drag-feel-real.test.ts`](../packages/effect-diagram/test/laws/drag-feel-real.test.ts) "rateInvariance on stops nearer each other than a 60 Hz frame travels"). Where the 120 Hz samples first change the match at a step under the stickiness, the path is sent again up to the point before, then the point it changed at, and back at the point before: at 60 Hz the point it changed at is coalesced into a frame that ends back a step, inside the band the stickiness holds, so that frame shows the state only its coalesced point crossed into, as the 120 Hz sample at its end shows it, and the two deduplicated sequences agree there too. A move matched at its own point alone never shows that state (M2, 2026-12-15).
13. **`handoff` & `chainRoundTrip` (NEW):** Drag ↔ Motion branch/drop transitions preserve held-part tracking, live Stage-2 `Visual.connect` attachment, and C¹ velocity; chaining A → B → A along reversed path restores `Equal` state A and original grab offset. No Motion runs in a feel law, and a preview does not show a `Visual.connect` attachment, so `handoff` checks the drag's half. Walking straight through each anchor at a steady 3 screen px a frame, renders landing: every preview draws the held part (under the key the shown state gives it, `Target.heldAfter`, or under the press's key while an unsettled preview still shows the start's scene); a grab that was following the pointer stays within 0.5 px of it through every switch; and every preview's velocity, a switch's too, is the pointer's within 10%. `chainRoundTrip` goes out through one or two anchors and back along the same points to the press. Settled there, the scene is the start's within 0.5 screen px, and a drop lands on the start (nothing, or a state `Equal` to it). Where the drag ends continuous, the drop lands nothing at all: a solver comes back only as near as it converges, so a continuous drag whose state is drawn back where nothing one sees differs from the current start's scene (law 2's measure of a landing; the press's scene, or after a switch or a rebase that one's) lands nothing of its own, and its preview's `choice` is `None` there too (a drag out and back is no edit: no patch, no undo step).
14. **`rebase` (amended):** Under external edit $E$ satisfying non-conflict predicate: (a) held part grab point stays within `0.5 screen px` of pointer; (b) unrelated reflowing marks move $C^0$ in time over $\ge 150\text{ ms}$, never jumping in 1 frame; (c) no frame of the reflow draws a part oftener than the scenes either side of it do, so a mark pairs with one of its own part's and never with another part's, however a scene numbers its marks (M2, 2026-12-14). An edit after which the scene no longer draws the held part is not rebased: the drag aborts there (`Rebased.decision`). On a board the drag in hand owns the screen: an edit that lands under it shows through its rebase, never as a change the board plays from the screen over it, and a change of the drag's own then playing (a switch's) eases to the drawing the edit gives it (M2); a look that only paints lands under it with nothing played, showing as the drag ends, and a change still playing as a drag begins ends there, the drag's own playing on from the scene on screen to its first preview, so its previews show from the move that starts it (M2, 2026-12-15).

### 4.2 `InteractionLaws`

1. **`dragPolymorphicLaw`:** Custom non-diagram `Target<AppState, AppState>` passes all 18 black-box feel laws with zero `TextMetrics`, `Patch`, or `Layout.Rule` dependencies.
2. **`oneDragOneUndoLaw` & `escapeNoHistoryLaw`:** Completed drag adds exactly 1 undo entry; escaped drag adds 0, and a pointer's press escaped or cancelled before its drag begins leaves the selection as it was (M2, PINCH_SELECTS: a pinch's first finger selected; `packages/effect-diagram/test/board/pressCancel.test.ts`), the law drawing such a press, kept within the slop, on every model it checks, as its random drags reach one rarely; `board.update`/`modify` undo/redo are exact inverses.
3. **`bindingHoldsLaw` & `keyBetweenOrderedLaw`:** After any edit, every `Binding.react` returns `Option.none()`; `before < Order.keyBetween(before, after) < after`.
4. **`acceptEffectServicesLaw` & `unifiedCameraLaw`:** Async/service `accept` refuses cleanly without holding STM locks, and a hand's drop it holds shows in hand till it answers, whatever lands meanwhile (M2: the drag showed ended at the first change that landed after the release, and a drop refused there was said dropped; `packages/effect-diagram/test/board/dropEnd.test.ts`); anchored zoom & `space: "viewport"` pins hold across zoom steps, and a wheel with Control zooms at a pinch's rate, one with Command at a plain wheel's, each under `"pan"` too (M2: the law draws Command's wheels beside Control's; `packages/effect-diagram/test/interaction/acceptCamera.test.ts`).
5. **`announceRateLaw`, `keyboardDragLaw` & `offeredMovesApplyLaw`:** At most 1 announcement per 250 ms per key; keyboard arrows/Enter/Escape traverse and commit candidates identically to pointer drops, a line taken by its body (Space), its end `from` (Shift+Space) or its end `to` (Shift+Space twice), a pointer pressed where the keys took it (M2, D7); every move `Diagram.moves` offers (the keyboard's and an agent's) is one the model takes, and a part that is no line, whose drags pressed at its middle reach a move the model takes, is offered one (no part is dropped silently).
6. **`viewAdapterProxyLaw` (`PAT-19`), `stagePlayToInteractHandoffLaw`, & `boardScopeZeroLeakLaw` (`FiberDiagnostics`):** A board's view over a proxy that forwards its adapter's members, or over a spread copy, shows and sends what it does over the adapter; a press during a stage's film starts its drag from the scene on screen (no mark of the first preview `> 0.5 px` from where the film showed it) and ends the film, whose `play` completes, and the drag then owns the screen: a film played while it is in hand shows no frame, its `play` completing at once; a board's scope closed mid-drag and mid-commit (`accept` waiting), with `Persistence` running and an announcement pending, leaves no fiber started in it running.

## 5. Acceptance Criteria

- [x] Polymorphic `Drag` with screen-px `Drag.Feel`, required `PointerSample` + least-squares velocity, hull+Delaunay `between`, `whenFar({ gapIn, gapOut })`, `closest({ lockPast })`, swappable `VarySolver` (LM dual + COBYLA), `Drag.custom`, chain stack, and single-owner actor (`Queue.sliding(1)`, `Scene.index`, `PubSub.sliding`, `TxRef<Status>` + `Effect.txRetry`).
  - **Proved (M6, from M2's evidence).** Each piece is built and a runtime test holds it, its answer worked by hand.
    Tests are under `packages/effect-diagram/test/`.
    - Polymorphic `Drag`: [`interaction/polymorphic.test.ts`](../packages/effect-diagram/test/interaction/polymorphic.test.ts) (an app's own knob, no diagram, holds every feel
      law) and [`types/drag-contract.type.test.ts`](../packages/effect-diagram/test/types/drag-contract.type.test.ts).
    - Screen-px `Drag.Feel`: [`drag/acceptance.test.ts`](../packages/effect-diagram/test/drag/acceptance.test.ts) (a layer's 20 px stickiness, at zoom 1 and at 2) and
      [`drag/space.test.ts`](../packages/effect-diagram/test/drag/space.test.ts). The feel is read once, at the press's zoom (§3.1's M2 note).
    - Required `PointerSample`, least-squares velocity: [`drag/session.test.ts`](../packages/effect-diagram/test/drag/session.test.ts) (each preview stamped with the
      sample it answers) and `drag/acceptance.test.ts` (a fit over the last 100 ms, nothing after a 40 ms rest).
    - Hull + Delaunay `between`: `drag/acceptance.test.ts` (0.25, 0.45 and 0.3 inside a triangle, 0.75 and 0.25 on
      the hull's nearest edge) and [`drag/between.test.ts`](../packages/effect-diagram/test/drag/between.test.ts).
    - `whenFar({ gapIn, gapOut })`, `closest({ lockPast })`, `Drag.custom`: `drag/acceptance.test.ts`.
    - Swappable `VarySolver`: `drag/acceptance.test.ts` (each layer's answer, and a solver of one's own, is the
      drag's) and [`drag/pinned.test.ts`](../packages/effect-diagram/test/drag/pinned.test.ts) (both layers on two-number varies against a constraint).
    - Chain stack: `drag/session.test.ts`, and `chainRoundTrip` in [`laws/drag-feel-real.test.ts`](../packages/effect-diagram/test/laws/drag-feel-real.test.ts).
    - Single-owner actor: [`drag/bugs.test.ts`](../packages/effect-diagram/test/drag/bugs.test.ts) (no memory shared across fibers), `drag/session.test.ts`
      (`Queue.sliding(1)`: moves not yet taken are replaced; `PubSub.sliding`: a slow reader gets the newest
      preview; no fiber left running), [`drag/settled.test.ts`](../packages/effect-diagram/test/drag/settled.test.ts) (`TxRef<Status>` and `awaitSettled`),
      [`Drag.test.ts`](../packages/effect-diagram/test/Drag.test.ts) (renders start nearest first, by `Scene.index`).
  - **Built since (deferred to v2.1 in v2.0).** Each is proved under `packages/effect-diagram/test/`.
    - `layerCobyla` is Powell's COBYLA: linear models of the pull and of each constraint over a simplex, stepped within
      a trust region ([`drag/cobyla.test.ts`](../packages/effect-diagram/test/drag/cobyla.test.ts): his test problems reach their
      published optima, and a vary's constraints hold). It then closes the last of the distance on the grabbed point's
      own two axes, which values of the distance alone cannot resolve.
    - A drop zone is the convex hull of what its part draws, through its maps and clips, not the box round it
      ([`drag/hull-zones.test.ts`](../packages/effect-diagram/test/drag/hull-zones.test.ts)). Past it, the distance is still
      to where its state draws the grabbed point ([`drag/zones.test.ts`](../packages/effect-diagram/test/drag/zones.test.ts)). A
      concave part's zone covers its hull's hollows.
    - `between`'s `interpolation: "natural-neighbor"` weighs by Sibson's natural neighbours
      ([`drag/natural-neighbor.test.ts`](../packages/effect-diagram/test/drag/natural-neighbor.test.ts): exact at each target,
      never negative, summing to 1, and smooth where Delaunay triangles meet). `"delaunay"` stays the default.
    - The twins rule's first gap closes inside the targets' hull, for either interpolation: states under a screen px
      apart share what they weigh smoothly, so the thin triangles they make farther off no longer hand it from one to
      the other within a px. Two cases stay open, since the projection outside the hull is exact: a pointer outside it
      nearest two twins on its rim, and a state under a px inside one of its edges (a nearly flat triangle), each
      still turn the blend over within about a px.
- [x] All 18 black-box `DragFeelLaws` pass against both `layerLevenbergMarquardt` and `layerCobyla` with zero reads of internal `memory`.
  - **Proved (M6, from M2's evidence).** [`laws/drag-feel-real.test.ts`](../packages/effect-diagram/test/laws/drag-feel-real.test.ts) runs each of the 18 on the real engine
    once per solver, with no known failure: on a slider between stops, continuous, blended and unguessed, and on a
    two-link arm, a vary of two numbers not linear in them, so the two solvers take different paths.
    [`architecture/feel-blind.test.ts`](../packages/effect-diagram/test/architecture/feel-blind.test.ts) holds "zero reads": every module of the feel imports Effect, the scene, its
    own modules and `Drag`'s types alone, and a session is its nine members.
  - **Known on the drags the repo ships.** The built-in types, the docs and Parcel run the laws under the default
    solver alone. A law that finds a bug there is an `it.fails` naming it (`laws/drag-feel.ts`,
    `laws/drag-feel-diagram.test.ts`, `examples/parcel/test/feel-laws.ts`).
  - **Deferred to v2.1:**
    - `BOX_BLEND`, on Parcel's box alone: a render landing on a steady walk in steps under the jitter now fades by
      the walk's travel ([`drag/fade.test.ts`](../packages/effect-diagram/test/drag/fade.test.ts)), but `blend` on
      the box still fails (`examples/parcel/test/feel-laws.ts`).
    - `TWIN_TREMOR`: under tremor the engine swings between two listed states under a px apart
      ([`laws/drag-feel-twins.test.ts`](../packages/effect-diagram/test/laws/drag-feel-twins.test.ts) pins it). Holding one twin conflicts with M2's twin-anchor tests.
- [x] `@effect-diagram/drag/Catalog` deleted (`Diagram.dragTarget` in core only). M2: the catalog is core's (`packages/core/src/internal/catalog/`); drag's v1 copy of it went with the v1 drag (e00f0d58), and `Diagram.dragTargetV1` with core's v1 bridge (cee98227). [`layers.test.ts`](../packages/effect-diagram/test/architecture/layers.test.ts) holds drag to `Drag`, `DragTesting` and `internal/drag/**`, importing only scene and morph (M6: no motion, spec 03 §1.6).
- [x] `Stage`, hierarchical `ToolState`, STM `Board` (optimistic CAS + bounded `TxPubSub`, `batch`/marks, `Binding<M>`, formal rebase, HLC `Persistence`, `A11y.Announcer`, public `ViewAdapter`), and `effect/ui` (`UiAtom`, `MediaQueries.listen`/`AnimationFrames.listen`, `BoardPlugin[]`) implemented.
  - **Proved (M6, from M2's evidence).**
    - `Stage`, `ToolState`: [`stage/stage.test.ts`](../packages/effect-diagram/test/stage/stage.test.ts), [`stage/camera.test.ts`](../packages/effect-diagram/test/stage/camera.test.ts),
      [`stage/toolstate.test.ts`](../packages/effect-diagram/test/stage/toolstate.test.ts), [`board/tools.test.ts`](../packages/effect-diagram/test/board/tools.test.ts), and G3 ([`golden/g3.stage.test.ts`](../packages/effect-diagram/test/golden/g3.stage.test.ts)).
    - `Board`: [`board/contention.test.ts`](../packages/effect-diagram/test/board/contention.test.ts) and [`board/interrupt.test.ts`](../packages/effect-diagram/test/board/interrupt.test.ts) (optimistic CAS; a reader one
      event deep holds the commit, the bounded `TxPubSub`), [`board/batch.test.ts`](../packages/effect-diagram/test/board/batch.test.ts), [`board/marks.test.ts`](../packages/effect-diagram/test/board/marks.test.ts)
      and [`board/history.test.ts`](../packages/effect-diagram/test/board/history.test.ts) (`batch`, marks), [`board/bindings.test.ts`](../packages/effect-diagram/test/board/bindings.test.ts) (`Binding<M>`),
      [`board/conflict.test.ts`](../packages/effect-diagram/test/board/conflict.test.ts) and [`board/rebase.test.ts`](../packages/effect-diagram/test/board/rebase.test.ts) (the rebase predicate),
      [`board/persistence.test.ts`](../packages/effect-diagram/test/board/persistence.test.ts) (HLC `Persistence`).
    - `A11y.Announcer`: [`board/a11y.test.ts`](../packages/effect-diagram/test/board/a11y.test.ts), and [`board/voice.test.ts`](../packages/effect-diagram/test/board/voice.test.ts), [`stage/voice.test.ts`](../packages/effect-diagram/test/stage/voice.test.ts)
      and [`ui/voice.test.ts`](../packages/effect-diagram/test/ui/voice.test.ts) (the board and the stage say what they do through the page's announcer, and the
      view shows its words).
    - Public `ViewAdapter`: `viewAdapterProxyLaw` and [`types/board-contract.type.test.ts`](../packages/effect-diagram/test/types/board-contract.type.test.ts).
    - `effect/ui`: [`ui/BoardView.test.ts`](../packages/effect-diagram/test/ui/BoardView.test.ts) (`UiAtom`, driven with no browser), [`stage/browser.test.ts`](../packages/effect-diagram/test/stage/browser.test.ts)
      (a media query, animation frames) and [`ui/plugins.test.ts`](../packages/effect-diagram/test/ui/plugins.test.ts) (`BoardPlugin[]`).
  - **As M2 decided (§3.3's notes):** `Preferences` and the frame clock listen over sources of `MediaQueries`' and
    `AnimationFrames`' shape, so effect/ui is not loaded there, and a plugin is a value, not an effect/ui `Feature`.
    Replicas converging is spec 07's (`eventLogHlcConvergenceLaw`, [`laws/ecosystem.test.ts`](../packages/effect-diagram/test/laws/ecosystem.test.ts)).
- [x] All 6 `InteractionLaws` suites pass under `@effect/vitest` + `TestClock` + `FiberDiagnostics`.
  - **Proved (M6, from M2's evidence).** The laws are `packages/testing/src/testing/interaction/`. Every test is an
    `it.effect`, none is a known failure or skipped, each law also fails on a fault planted for it, and
    `boardScopeZeroLeakLaw` counts the fibers left by `FiberDiagnostics`. By §4.2's items:
    1. [`interaction/polymorphic.test.ts`](../packages/effect-diagram/test/interaction/polymorphic.test.ts) (`dragPolymorphicLaw`).
    2. [`interaction/history.test.ts`](../packages/effect-diagram/test/interaction/history.test.ts) (`oneDragOneUndoLaw`, `escapeNoHistoryLaw`).
    3. [`interaction/bindings.test.ts`](../packages/effect-diagram/test/interaction/bindings.test.ts) (`bindingHoldsLaw`, `keyBetweenOrderedLaw`).
    4. [`interaction/acceptCamera.test.ts`](../packages/effect-diagram/test/interaction/acceptCamera.test.ts) (`acceptEffectServicesLaw`, `unifiedCameraLaw`).
    5. [`interaction/keyboard.test.ts`](../packages/effect-diagram/test/interaction/keyboard.test.ts) and [`interaction/offers.test.ts`](../packages/effect-diagram/test/interaction/offers.test.ts) (`announceRateLaw`,
       `keyboardDragLaw`, `offeredMovesApplyLaw`).
    6. [`interaction/viewAdapterProxy.test.ts`](../packages/effect-diagram/test/interaction/viewAdapterProxy.test.ts) and [`interaction/lifecycle.test.ts`](../packages/effect-diagram/test/interaction/lifecycle.test.ts)
       (`viewAdapterProxyLaw`, `stagePlayToInteractHandoffLaw`, `boardScopeZeroLeakLaw`).
