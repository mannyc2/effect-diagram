# Spec 08: Golden Programs, Inter-API Seam Audit & Compile-Time Ergonomics Gate

- **Governs:** End-to-end developer ergonomics across all 5 flagship primitives (`Visual`, `Morph`, `Motion`, `Drag`,
  `Diagram`/`Board`) and companion modules, enforcing [docs/api-design.md](../docs/api-design.md) (`API-01`–`API-10`)
- **Status:** Ready (`S1`–`S7` folded into `specs/02`–`06`)

## 1. Purpose

Specs `00`–`07` prove the **architecture** bottom-up (Layer 0 → Layer 5). This spec tests the **API** top-down
(call-site → Layer 0). Every program below MUST:

1. Compile with **zero manual type arguments** on happy-path pipelines (`API-08`),
2. Respect strict transparent layering (`PAT-19`) and swappable services (`PAT-20`),
3. Use deep-path Effect namespace imports (`PAT-07`), predicate-safe `dual` calls (`API-05`), and consistent argument
   shapes (`API-03`/`API-04`),
4. Become an executable integration & type-level test (`packages/effect-diagram/test/golden/*.test.ts` +
   `*.type.test.ts`) as its governing phase lands.

---

## 2. The Six Golden Programs

_Text corrected 2026-12-14, against the code. The first text didn't compile even where the API existed:_

- _`Flowchart.diagram` is `Flowchart.Flowchart`, and the model type is `Flowchart.Flowchart` too (4.0)._
- _A flowchart's direction is `layout.direction`._
- _A look override changes `light` colours, not `palette`, and density under `metrics`. In 2.0 a density is kept and
  merged but nothing reads it, so G4's `compact` draws as `regular` does (M7)._
- _G6 repairs through `Problem.fixes` and `Patch.applyUnknown`._

_Built 2026-12-14 as golden tests (`packages/effect-diagram/test/golden/`: G1, G5, G6), and corrected again:_

- _G1 draws its gRPC connector in the accent (`stroke: "accent"`): nothing in the first text was drawn in it, and a
  scene's palette and its SVG hold only the tokens its marks use, so the override could not show. The override
  reaching the scene waits on `Visual.prepare` reading `Look.Current` (M4)._
- _G5 imports ELK from `effect-diagram/Elk`, types its model `Flowchart.Flowchart`, drops the unused `Solver` import, and
  gives its two layers in one `Effect.provide([...])` (Effect's language service fails a chain of provides).
  `PngError` gained its `cause`. Its spy solver sees nothing until `Diagram.draw` reads the `Solver` (M4)._
- _`effect-diagram/Layers` is built (curation/04); `Layers.headless` provides `Text.Fonts` too, so G5's PNG needs no
  more than it and the program's own rasterizer._

_Built 2026-12-15 as a golden test (`g4.test.ts`, M3), over the real `Board/EventLog`:_

- _G4: `BoardView` is its own module, `effect-diagram/BoardView`; the model type is `Flowchart.Flowchart` here too;
  `react`'s unused `changed` is `_changed`, and it maps and filters with `effect/Array` (the lint's
  `prefer-effect-array`). The delete it leaves to its reader may be a plain remove: `Patch.apply` alone refuses a
  model whose edge names a node that is gone (`dangling-ref`), and the board mends such a refusal with its bindings
  (M5): `keepEdgesAttached` reacts to the model the remove leaves, and the two land as one commit and one undo step.
  `Patch.remove`, which takes the node's edges in the same patch, needs no binding._

_Still open, each settled when its program is built ([FINISH.md](FINISH.md)):_

- _G2: `Story.drawAll`'s array may be shorter than two (M4). `Motion.gen` takes `yield*` as written since M6: a Clip
  is iterable._
- _G3 (M1, against contract C2): `Drag.target` infers `S` from the callbacks' annotations, since an explicit
  `<KanbanState>` fixes `R` and `E` to `never` and a render needing `TextMetrics` would not compile; the render
  returns a `Scene` (`Visual.compile`), not a `PreparedVisual`; the unused `Option` import is gone. It compiles
  against the contract modules and the real `Layers`._

### Golden Program 1: Standalone Static Graphic (Layer 0–1 + `Svg`, Zero `Diagram` Imports)

_Proves Layer 1 (`Visual`) stands completely on its own for custom infographics, posters, and architecture cards with
per-dimension Bluefish relations, Fletcher anchors, live connectors, scoped `Look.withOverride`, and explicit
`Text.TextMetrics` wired in one line._

```ts
import * as Layers from "effect-diagram/Layers"
import * as Look from "effect-diagram/Look"
import * as Svg from "effect-diagram/Svg"
import * as Visual from "effect-diagram/Visual"
import * as Effect from "effect/Effect"

const serviceCard = (title: string, subtitle: string) => {
  const label = Visual.column([
    Visual.text(title, { size: 15, weight: 600 }),
    Visual.text(subtitle, { size: 12, fill: "muted" })
  ], { gap: 4 })

  return label.pipe(
    Visual.pad({ x: 18, y: 12 }),
    Visual.withBackdrop(Visual.rect({ radius: 10, fill: "surface", stroke: "border" }))
  )
}

const gateway = Visual.ref("gateway")
const worker = Visual.ref("worker")
const db = Visual.ref("db")

const graphic = Visual.row([
  serviceCard("API Gateway", "Edge · TLS").pipe(Visual.bind(gateway)),
  serviceCard("Job Worker", "4× Concurrency").pipe(Visual.bind(worker)),
  serviceCard("Postgres", "Primary").pipe(Visual.bind(db))
], { gap: 56, align: "center" }).pipe(
  Visual.withOverlay([
    Visual.connect(gateway.right, worker.left, { label: "gRPC", arrow: "end", labelSide: "auto", stroke: "accent" }),
    Visual.connect(worker.right, db.left, { label: "SQL", arrow: "end" }),
    Visual.callout(db.top, Visual.text("Read-replica ready", { size: 11 }), {
      anchor: Visual.Anchor.offset(db.top, 0, -28)
    })
  ]),
  Visual.withRelations([
    Visual.surround([worker, db], { padding: 16, radius: 14, label: "Private VPC" })
  ]),
  Visual.pad(24)
)

const program = Visual.compile(graphic).pipe(
  Look.withOverride({ light: { accent: "#2563eb" } }),
  Effect.map((scene) => Svg.write(scene, { colorMode: "variables" }))
)

// R = Text.TextMetrics | E = LayoutError -> satisfied in 1 line by Layers.headless
export const renderArchitectureCard = program.pipe(Effect.provide(Layers.headless))
```

**Seam check:**

- **Zero `Diagram` imports**; `Visual.row(children, options?)` drops empty `{}` boilerplate (`API-03`).
- `Visual.connect` and `Visual.callout` are pure constructors attached via `Visual.withOverlay([...])`, avoiding any
  constructor vs. pipe-modifier return-type collision (`API-04`).
- `Visual.rect({ radius: 10, ... })` omits `width`/`height` inside `Visual.withBackdrop`, inheriting its host's
  measured box cleanly!
- `Look.withOverride` composes lexically around `Visual.compile` without Layer-sibling drop bugs (`Spec 01 §2.5`).

---

### Golden Program 2: Scripted Animated Diagram → MP4 Reel (`Diagram` + `Motion.gen` + `Camera` + `Frames` + `Video`)

_Proves the full temporal pipeline: `Diagram.draw` produces a live `PreparedVisual`, `Motion.gen` sequences camera
flights, Manim emphasis, and cross-scene morphs with GSAP positions, and `Frames.stream` streams single-pass
zero-allocation RGBA frames directly into a swappable `Video.Encoder`._

```ts
import * as Diagram from "effect-diagram/Diagram"
import * as Frames from "effect-diagram/Frames"
import * as Layers from "effect-diagram/Layers"
import * as Motion from "effect-diagram/Motion"
import * as Story from "effect-diagram/Story"
import * as Flowchart from "effect-diagram/types/flowchart"
import * as Video from "effect-diagram/Video"
import * as Viewport from "effect-diagram/Viewport"
import * as Effect from "effect/Effect"

const baseModel: Flowchart.Flowchart = {
  layout: { direction: "LR" },
  nodes: [
    { id: "client", label: "Client" },
    { id: "api", label: "API" },
    { id: "db", label: "Postgres" }
  ],
  edges: [
    { id: "e1", from: "client", to: "api", label: "HTTPS" },
    { id: "e2", from: "api", to: "db", label: "Query" }
  ]
}

// D2-style Story: `step` inherits the previous step cleanly
const scalingStory = Story.make(Flowchart.Flowchart, baseModel).pipe(
  Story.step("add-cache", (m) => ({
    ...m,
    nodes: [...m.nodes, { id: "cache", label: "Redis" }],
    edges: [...m.edges, { id: "e3", from: "api", to: "cache", label: "Hit" }]
  }))
)

const renderReel = Effect.gen(function*() {
  const [before, after] = yield* Story.drawAll(scalingStory)
  const apiRef = Flowchart.Flowchart.part("nodes", "api")
  const hotEdge = Flowchart.Flowchart.part("edges", "e2")

  const timeline = Motion.gen(function*(m) {
    yield* Motion.show(before.prepared, { duration: "700 millis" })
    yield* m.label("bottleneck")
    yield* Motion.camera({ focus: apiRef, zoom: 1.65, mode: "van-wijk-nuij", duration: "600 millis" })
    yield* m.withPrev(Motion.passingFlash(hotEdge, { duration: "600 millis" }))
    yield* m.at("bottleneck", "300 millis", Motion.circumscribe(apiRef, { duration: "500 millis" }))
    yield* Motion.morph(before.prepared, after.prepared, {
      duration: "900 millis",
      space: "oklab",
      contrast: { min: 4.5, policy: "hold" }
    })
    yield* Motion.camera("reset", { duration: "500 millis" })
    yield* Motion.hold("600 millis")
  }).pipe(
    Motion.inViewport(Viewport.vertical({ width: 1080, height: 1920 }))
  )

  const findings = Motion.audit(timeline, { fps: 30, minText: 14 })
  if (findings.length > 0) return yield* Effect.fail(findings)

  // Single-pass stream + ping-pong Transferable pool -> swappable Video.Encoder service
  return yield* Frames.stream(timeline, { fps: 30, reuse: "exact" }).pipe(
    Video.encode({ format: "mp4", fps: 30, width: 1080, height: 1920, out: "scaling.mp4" })
  )
})

// Swap Video.layerFfmpeg (@effect-diagram/render/Video) or Video.layerWebCodecs (browser) cleanly via PAT-20
export const runReel = (videoLayer: Video.EncoderLayer) =>
  renderReel.pipe(Effect.provide(Layers.render), Effect.provide(videoLayer))
```

**Seam check:**

- `Motion.show` and `Motion.morph` accept `Visual.PreparedVisual` directly (not just flattened `Scene.Scene`), keeping
  Stage-2 `Visual.connect` rubber-banding live during transitions.
- `Flowchart.Flowchart.part("nodes", "api")` feeds straight into `Motion.camera`, `Motion.passingFlash`, and
  `Motion.circumscribe` (`Target` accepts `Visual.Ref | Part.Ref | Part.Select | string`).
- `Video.encode` as a `dual` module-level service accessor keeps `Frames.stream(...).pipe(Video.encode(...))` in one
  continuous pipeline (`API-06`).
- `Story.step` builds on `Diagram<M, E>` with zero mutation of `Flowchart.Flowchart.schema`.

---

### Golden Program 3: Non-Diagram Interactive Widget (`Drag.Spec<S>` + `Stage` + Black-Box Feel Check)

_Proves Layer 3b (`Drag`) and Layer 4 (`Stage`) work on arbitrary application state `S` with zero `Diagram`, `Catalog`,
`Patch`, `Layout.Rule`, or `TextMetrics` ceremony — AND pass every black-box `DragTesting.feel` law its drags reach:
14 of the 18. A kanban drag is discrete, so `follow`, `blend` and the two `between` laws have nothing to check, and the
golden test asserts that they say so._

```ts
import * as Drag from "effect-diagram/Drag"
import * as DragTesting from "effect-diagram/DragTesting"
import * as Layers from "effect-diagram/Layers"
import * as Stage from "effect-diagram/Stage"
import * as Visual from "effect-diagram/Visual"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"

interface KanbanState {
  readonly columns: ReadonlyArray<{ readonly id: string; readonly cards: ReadonlyArray<string> }>
}

const moveCard = (state: KanbanState, card: string, toCol: string, index: number): KanbanState => ({
  columns: state.columns.map((col) => {
    const stripped = Array.filter(col.cards, (c) => c !== card)
    if (col.id !== toCol) return { ...col, cards: stripped }
    return { ...col, cards: [...stripped.slice(0, index), card, ...stripped.slice(index)] }
  })
})

const renderKanban = (state: KanbanState) =>
  Visual.row(
    state.columns.map((col) =>
      Visual.column(
        col.cards.map((card) =>
          Visual.text(card, { size: 14 }).pipe(
            Visual.pad({ x: 14, y: 10 }),
            Visual.withBackdrop(Visual.rect({ width: 160, radius: 8, fill: "surface", stroke: "border" })),
            Visual.withId(`card:${card}`)
          )
        ),
        { gap: 10 }
      ).pipe(
        Visual.pad(12),
        Visual.withBackdrop(Visual.rect({ width: 184, minHeight: 240, radius: 12, fill: "muted" })),
        Visual.withId(`col:${col.id}`)
      )
    ),
    { gap: 20 }
  )

// Tier-1 Drag.target: defaults `apply: (_, next) => Option.some(next)` for direct-state apps; `S` is inferred
export const kanbanTarget = Drag.target({
  render: (state: KanbanState) => Visual.compile(renderKanban(state)),
  specAt: (state: KanbanState, _scene, part) => {
    if (!part.startsWith("card:")) return Drag.state(state)
    const card = part.slice("card:".length)
    const destinations = state.columns.flatMap((col) =>
      Array.makeBy(col.cards.length + 1, (i) => Drag.state(moveCard(state, card, col.id, i), { key: `${col.id}:${i}` }))
    )
    return Drag.closest(destinations, { stickiness: 8 }).pipe(
      Drag.whenFar(Drag.state(state), { gapIn: 36, gapOut: 56 }),
      Drag.withFloating,
      Drag.withBranchTransition({ spring: { frequency: 5, damping: 0.9 } }),
      Drag.withDropTransition({ spring: { frequency: 6, damping: 0.85 } })
    )
  }
})

// Mount in Stage (generic interactive runtime) OR verify the black-box feel laws headlessly:
export const verifyKanbanFeel = (initial: KanbanState) =>
  Effect.gen(function*() {
    const prepared = yield* Visual.prepare(renderKanban(initial))
    return yield* DragTesting.feel(kanbanTarget, [{ state: initial, scene: prepared.scene }])
  }).pipe(Effect.provide(Layers.test))

export const startKanbanStage = (initial: KanbanState) =>
  Stage.make({ state: initial, target: kanbanTarget }).pipe(Effect.provide(Layers.browser))
```

**Seam check:**

- **Zero `Patch`, `Catalog`, or `Diagram` imports** — `Drag.Spec<KanbanState>` infers `A = KanbanState` automatically!
- Introducing **`Drag.target({ render, specAt })`** (`S` inferred, `API-08`) eliminates `apply: (_, next) => Option.some(next)` boilerplate
  for every direct-state widget while compiling cleanly to the general `Drag.Target<S, A, R, E>`.
- `Visual.withId(...)` cleanly tags marks for hit-testing & `Drag` part identity without reaching into `Part.Ref`.
- Notice `DragTesting.feel` accepts `{ state, scene }` (generalized from `{ model, scene }`) and runs identically
  against any swapped `Drag.VarySolver` (`layerLevenbergMarquardt` vs `layerCobyla`).

---

### Golden Program 4: Live Interactive Diagram Board in `effect/ui` (`Diagram` + `Board` + `Binding` + `ToolState` + `EventLog`)

_Proves Layer 4–5 interactive editing: `DragTarget.make` bridges `Diagram` to `Drag` cleanly from `@effect-diagram/core`,
STM `Board` commits with optimistic CAS + `batch`/history marks (`oneDragOneUndo`), reactive `Binding`s hold invariants,
and `BoardView` reads the board's public `viewAdapter` + `BoardPlugin[]` with zero `WeakMap` backdoors._

```ts
import * as Board from "effect-diagram/Board"
import * as BoardEventLog from "effect-diagram/Board/EventLog"
import * as BoardView from "effect-diagram/BoardView"
import * as DragTarget from "effect-diagram/DragTarget"
import * as Layers from "effect-diagram/Layers"
import * as Look from "effect-diagram/Look"
import * as Flowchart from "effect-diagram/types/flowchart"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"

const keepEdgesAttached: Board.Binding<Flowchart.Flowchart> = {
  type: "edge-follows-node-delete",
  from: Flowchart.Flowchart.part("edges", "*"),
  to: Flowchart.Flowchart.part("nodes", "*"),
  react: (model, _changed) => {
    const validIds = new Set(Array.map(model.nodes, (n) => n.id))
    const dangling = Array.filter(model.edges, (e) => !validIds.has(e.from) || !validIds.has(e.to))
    if (dangling.length === 0) return Option.none()
    const next = { ...model, edges: Array.filter(model.edges, (e) => validIds.has(e.from) && validIds.has(e.to)) }
    return Option.some(Flowchart.Flowchart.differ.diff(model, next))
  }
}

export const makeInteractiveBoard = (initial: Flowchart.Flowchart) =>
  Effect.gen(function*() {
    const board = yield* Board.make(Flowchart.Flowchart, initial, {
      target: DragTarget.make(Flowchart.Flowchart),
      bindings: [keepEdgesAttached],
      camera: { zoomSteps: [0.25, 0.5, 1, 1.5, 2, 4], wheelBehavior: "zoom" }
    })

    // Typed update inside a squashed history transaction (`oneDragOneUndo` / batching, `S5`)
    yield* board.pipe(
      Board.batch(
        board.modify(Flowchart.Flowchart.at("nodes", "api"), (node) => ({ ...node, label: "Gateway v2" })),
        { history: "record" }
      )
    )

    // Tree-shakeable effect/ui view strictly over the public `board.viewAdapter`
    const view = BoardView.make(board, {
      plugins: [BoardView.plugins.minimap(), BoardView.plugins.snapGuides(), BoardView.plugins.zoomHud()]
    })

    return { board, view }
  }).pipe(
    Look.withOverride({ metrics: { density: "compact" } }),
    Effect.provide(Layer.mergeAll(Layers.browser, BoardEventLog.layer))
  )
```

**Seam check (CATCH #1!):**
Look closely at lines 36–41 above:

```ts
yield* Board.batch(Effect.gen(...), { history: "record" }).pipe(Effect.provideService(Board.Board, board))
```

Having `Board.batch` require `Board` in `R` while `board.modify(...)` is a method on the `board` instance creates an
awkward **dual-personality seam** (method on instance vs. service in `R`!).

- **Fix to curate:** Either expose `board.batch(effect, options)` directly on the `Board<M>` handle AND keep
  `Board.batch(board, effect, options)` as a `dual` function taking `board` explicitly (just like `board.modify` /
  `board.update`), OR make all board operations contextual. Making **`Board.batch` `dual` on `board`**
  (`board.pipe(Board.batch(effect, { history: "squash" }))` or `Board.batch(board, effect, ...)`) eliminates
  `Effect.provideService(Board.Board, board)` noise completely and works cleanly when an app mounts **two** boards
  side-by-side!

---

### Golden Program 5: ~10-LOC Provider Swap & Input-Driven Routing (`PAT-20` Proof)

_Proves Declaration-vs-Implementation separation across every swappable seam: custom `Scene.Solver`, input-driven
`Layout.route`, acquisition-time `Layer.catchCause`, call-time `ExecutionPlan`, and custom `Png.Rasterizer`._

```ts
import * as Diagram from "effect-diagram/Diagram"
import * as Elk from "effect-diagram/Elk"
import * as Layers from "effect-diagram/Layers"
import * as Layout from "effect-diagram/Layout"
import * as Png from "effect-diagram/Png"
import * as Flowchart from "effect-diagram/types/flowchart"
import * as Effect from "effect/Effect"
import * as ExecutionPlan from "effect/ExecutionPlan"
import * as Layer from "effect/Layer"

// 1. Swapping a provider in ~10 LOC (e.g., custom Sharp or remote rasterizer)
const layerCustomPng: Layer.Layer<Png.Rasterizer> = Layer.succeed(
  Png.Rasterizer,
  Png.Rasterizer.of({
    rasterize: (svg, { scale }) =>
      Effect.tryPromise({
        try: () => renderViaExternalEngine(svg, scale),
        catch: (cause) => new Png.PngError({ reason: "ExternalFailed", cause })
      })
  })
)

// 2. Input-driven routing (`Layout.route`, NOT ExecutionPlan! `S6`: accepts Layers directly)
const smartSolverLayer = Layout.route(
  [{ when: (req) => req.nodes.length > 40, layer: Elk.layerElkWorker }],
  Layout.layerBuiltins
)

// 3. Call-time retry/fallback on transient solver failure (honest ExecutionPlan)
const resilientPlan = ExecutionPlan.make(
  { provide: Elk.layerElkWorker, attempts: 2 },
  { provide: Layout.layerBuiltins }
)

export const drawAndExport = (model: Flowchart.Flowchart) =>
  Diagram.draw(Flowchart.Flowchart, model).pipe(
    Effect.withExecutionPlan(resilientPlan),
    Effect.flatMap((drawn) => Png.write(drawn.scene, { scale: 2 })),
    Effect.provide([Layers.headless, layerCustomPng])
  )

declare function renderViaExternalEngine(svg: string, scale: number): Promise<Uint8Array>
export { smartSolverLayer }
```

**Seam check (CATCH #2!):**
Look at `smartSolverLayer` lines 25–35 above! Writing `Layout.route` with raw `Context.Service.Shape<typeof Solver.Solver>`
forced the caller to manually `Layer.unwrap` + `Effect.provide` two layers just to compose `Elk.layerElkWorker` and
`Layout.layerBuiltins`!

- **Fix to curate:** Let **`Layout.route` accept `Layer.Layer<Solver.Solver, E, R>` directly** (building each target
  layer once in the router's own `Scope`!):
  ```ts
  const smartSolverLayer = Layout.route(
    [{ when: (req) => req.nodes.length > 40, layer: Elk.layerElkWorker }],
    Layout.layerBuiltins
  )
  ```
  Look at that drop: **11 awkward lines → 4 crystal-clear lines**, with automatic `Scope` lifetime management and
  proper error/requirement propagation (`Layer<Solver.Solver, E1 | E2, R1 | R2>`)!

---

### Golden Program 6: Agentic Self-Healing Draw, Patch & Audit Loop (`Diagram` + `Problem` + `Patch` + `Agent`)

_Proves the core thesis for AI agents: typed `Schema` validation, structured `Problem` diagnostics with suggestions,
type-safe `Diagram.select`, and resilient `Diagram.drawUnknown` without swallowing internal defects._

```ts
import * as Diagram from "effect-diagram/Diagram"
import * as Layers from "effect-diagram/Layers"
import * as Patch from "effect-diagram/Patch"
import * as Problem from "effect-diagram/Problem"
import * as Flowchart from "effect-diagram/types/flowchart"
import * as Effect from "effect/Effect"
import * as Result from "effect/Result"

export const agentDrawAndRepair = (untrustedInput: unknown, width: number) =>
  Effect.gen(function*() {
    // Untrusted LLM JSON uses explicit `drawUnknown` (never blanket catchDefect in `Diagram.draw`!)
    const first = yield* Diagram.drawUnknown(Flowchart.Flowchart, untrustedInput, { width })
    if (first.problems.length === 0) return first

    // Every problem's deterministic fix, as one RFC 6902 patch, applied to the input as it was given: the salvaged
    // `first.model` has already dropped what the fixes repair (a shape that is none, an edge to a missing node)
    const repaired = Patch.applyUnknown(Flowchart.Flowchart)(untrustedInput, Problem.fixes(first.problems))
    if (Result.isFailure(repaired)) return first

    // Re-draw and verify using type-safe `Diagram.select`
    const next = yield* Diagram.draw(Flowchart.Flowchart, repaired.success, { width })
    const overloadedNodes = Flowchart.Flowchart.select("nodes", { where: { shape: "diamond" } })

    return { ...next, decisionSelector: overloadedNodes }
  }).pipe(Effect.provide(Layers.headless))
```

**Seam check (CATCH #3!):**
`Problem.fixes(problems)` → `Patch.applyUnknown(diagram)(input, patch)`.

- `Problem.fixes` is the one patch every problem's fix adds up to, consumable by `Patch.apply` and
  `Patch.applyUnknown` without an adapter. It applies to the input as given, not to `first.model`: the salvaged model
  has already dropped what the fixes repair, so applying them there fails. (Corrected 2026-12-14: the first text used a
  `Problem.suggest` that returns a patch and a `Patch.applyAll`, neither of which exists; `Problem.suggest` matches
  a misspelt name.)
- `Diagram.drawUnknown` returns `{ model, prepared, scene, problems }` consistently with `Diagram.draw`.

---

## 3. Seam Refinements Surfaced by Writing the Golden Programs

Writing these six programs before coding immediately exposed **7 concrete API ergonomics fixes** to fold back into
`specs/02`–`06` once approved:

| #      | Spec       | Current Draft                                                                    | Curated Refinement (from Golden Programs)                                                                                                                                                                                        |
| ------ | ---------- | -------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **S1** | `specs/02` | `Visual.row(options, children)` / `column` / `grid` / `zStack`                   | Flip to **`Visual.row(children, options?)`** (and `column`, `grid`, `zStack`) per `API-03` so `Visual.row([a, b])` never needs `{}`.                                                                                             |
| **S2** | `specs/02` | `Visual.connect` / `callout` / `align` composition ambiguous                     | Keep `connect`, `callout`, `align`, `distribute`, `surround` as pure constructors; attach via `dual` **`Visual.withOverlay`** and **`Visual.withRelations`** (`API-04`), plus **`Visual.withBackdrop`** and **`Visual.withId`**. |
| **S3** | `specs/03` | `Motion.Position` is a raw tagged union `{ _tag: "AfterPrevious", ... }`         | Add ergonomic constructors: **`Position.after`**, **`Position.withPrev`**, **`Position.atEnd`**, **`Position.atLabel`**, **`Position.at`**, **`Position.percent`** (accepting `Duration.Input`).                                 |
| **S4** | `specs/04` | Only low-level `Drag.Target<S, A, R, E>` interface                               | Add Tier-1 **`Drag.target<S>({ render, specAt, apply? })`** helper defaulting `apply` to `(_, next) => Option.some(next)` for direct-state non-diagram widgets; generalize `DragTesting.Case<S>` (`{ state, scene }`).           |
| **S5** | `specs/04` | `Board.batch` requires `Board` in `R` while `board.modify` is an instance method | Make **`Board.batch` `dual` on the `board` instance** (`Board.batch(board, eff, opts)` / `board.pipe(Board.batch(eff, opts))`) so multi-board apps never need `Effect.provideService(Board.Board, board)`.                       |
| **S6** | `specs/05` | `Layout.route` takes raw `Context.Service.Shape<typeof Solver>`                  | Accept **`Layer.Layer<Solver.Solver, E, R>`** directly in `Layout.route([{ when, layer }], fallbackLayer)`, shrinking multi-solver wiring from 11 lines to 4 lines.                                                              |
| **S7** | `specs/06` | Only `Video.Encoder` `Context.Service` specified                                 | Export `dual` **`Video.encode(frames, options)`** module-level service accessor (`API-06`) so `Frames.stream(...).pipe(Video.encode(...))` stays in one pipeline.                                                                |

---

## 4. Compile-Time Bad-Usage Matrix (`*.type.test.ts` Targets)

Every invariant below MUST have an explicit `@ts-expect-error` or `expectTypeOf` test in
`packages/effect-diagram/test/types/` before its phase's runtime code is marked Green (`API-08`):

| #          | Bad Usage (MUST Fail Type-Checking)                                                                                   | Enforcing Mechanism                                                              |
| ---------- | --------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| ~~**T1**~~ | Retired in 3.0: a `Visual` has no mode and there is no `compileSync` to misuse (`Visual.prepare` waits for any solve) | —                                                                                |
| **T2**     | Passing a `WorldPx` number into a `ScreenPx` parameter (e.g., `Drag.Feel` or `PointerSample.at`)                      | `effect/Newtype` nominal unit brands (`ScreenPx` vs `WorldPx`)                   |
| **T3**     | Running `Visual.compile(v)` or `Diagram.draw(Flowchart.Flowchart, m)` without providing `Text.TextMetrics`            | Explicit `R = Text.TextMetrics` `Context.Service`                                |
| **T4**     | Passing an invalid field name or wrong value type to `Flowchart.Flowchart.select("nodes", { where: { nope: 1 } })`    | Key-typed `Part.ElementOf<M, K>` projection                                      |
| **T5**     | Mixing `Drag.Spec<StateA>` and `Drag.Spec<StateB>` inside `Drag.closest([a, b])`                                      | Invariant `S` parameter on `Drag.Spec<S, A>`                                     |
| **T6**     | Passing an `Effect<..., ..., Scope.Scope>` where `Board.batch` or `Stage` expects a non-leaking effect                | Exact `R` tracking without `any` erasure                                         |
| **T7**     | Mutating or passing `Diagram<M>` directly as a `Schema.Codec` instead of `diagram.schema`                             | Immutable `Pipeable` struct with `.schema` property                              |
| **T8**     | Calling `dual` combinators data-first vs. data-last and getting divergent inferred types                              | `expectTypeOf(dataFirst).toEqualTypeOf(dataLast)` assertions across every module |
