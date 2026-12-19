# API Design Grammar (API-01 to API-10)

How every public module in `effect-diagram` is shaped, named, typed, documented, and curated from the caller's point of
view. This completes the engineering triad alongside [patterns.md](patterns.md) (how code _inside_ a module is written:
`PAT-01`–`PAT-20`) and [layout.md](layout.md) (where modules live and what they may import: `LAY-01`–`LAY-08`).

MUST, MUST NOT, SHOULD, and MAY follow RFC 2119. Every rule pairs with its enforcement gate (`api.ts`, `oxlint`,
`*.type.test.ts`, or pre-phase review). Companion end-to-end call-site tests live in
[specs/08-golden-programs.md](../specs/08-golden-programs.md).

| Rule   | In short                                                                                                                | Held by                                                                 |
| ------ | ----------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| API-01 | Six-section module anatomy, strict export budget, zero undocumented public exports                                      | Module Curation Sheet, review (`bun run api` marks `// (undocumented)`) |
| API-02 | Three progressive-disclosure tiers; Tier-3 internals never leak into Tier-1 hovers                                      | Golden Programs (`specs/08`), `effect-diagram/Layers` presets           |
| API-03 | Primary payload positional, styling/config trailing `options?`, named geometric dims                                    | Module Curation Sheet, review                                           |
| API-04 | One canonical verb vocabulary (`with*`, `on*`, `layer*`, `plan*`, `to*`/`from*`); no dual/constructor return collisions | `specs/01` naming table, `Dual.test.ts`, review                         |
| API-05 | Predicate-based `dual(isSubject, ...)` on every subject-first function; own-field `TypeId`                              | `Dual.test.ts`, `EffectLaws`, `*.type.test.ts`                          |
| API-06 | Uniform `Effect<A, E, R>`, `Option`, `Duration.Input`, `Newtype` units, service accessors                               | `EffectLaws`, `ContextLaws`, `*.type.test.ts`                           |
| API-07 | Ergonomic boundary API paired with predictable `PAT-04` kernel twins                                                    | `bench/measure.ts`, `MotionLaws`, `MorphLaws`                           |
| API-08 | Zero manual type parameters on happy paths; `*.type.test.ts` + Bad-Usage Matrix before code                             | Vitest `expectTypeOf` / `@ts-expect-error` suites under `test/types/`   |
| API-09 | Curated 3-tier umbrella export map (Core Barrel vs. Deep Subpaths vs. blocked internals)                                | `layers.test.ts`, `bench/gates/packed.ts`, review (`bun run api`)       |
| API-10 | Pre-phase Module Curation Sheet (`bun run api` report Keep/Cut/Move diff) + 4-lens review                               | SDD Specify stage gate before any Red/Green phase code lands            |

---

## API-01: Six-Section Module Anatomy & Export Budget

Every public module (`packages/<group>/src/<PascalCase>.ts`) MUST organize its exports into the same six logical
sections (omitting sections that do not apply), so learning one module teaches a user how to read every other module:

1. **Model & Identity:** `TypeId`, primary interface(s), `is<Name>` type guard, `Schema` (if serializable), `Equal`/`Hash`
   helpers, error class(es).
2. **Constructors:** `empty`, `make`, `from*`, domain literals (`Visual.rect`, `Drag.state`, `Motion.clip`, ...).
3. **Combinators (`dual` + `Pipeable`):** `map`, `flatMap`, `zip`, `andThen`, pure modifiers (`with*`), hooks (`on*`),
   spatial/temporal combinators (`beside`, `stagger`, `closest`, `between`, `whenFar`).
4. **Eliminators & Execution:** `prepare`, `evaluate`, `compile`, `at`, `start`, `write`, `stream`,
   `encode`, `audit`.
5. **Kernel Twins (`PAT-04`):** Explicit, zero-parse / zero-alloc hot-path counterparts (`sample`, `atFrame`,
   `blendInto`).
6. **Services, References & Layers:** `Context.Service` / `Context.Reference` classes, module-level `/*#__PURE__*/`
   `layer*` constants, `plan*` (`ExecutionPlan`), `withOverride`, and module-level service accessors.

**Export Budget Rules:**

- Every public export MUST justify its presence by at least one of:
  1. Appearing in a Golden Program ([specs/08-golden-programs.md](../specs/08-golden-programs.md)),
  2. Serving as a documented Tier-3 provider/extender seam (`PAT-19`/`PAT-20`) or `PAT-04` kernel twin, or
  3. Being a standard Effect companion (`TypeId`, `is*`, `Schema`, `Error`, `layer*`).
- Every public export and interface property MUST carry a concise TSDoc comment. No gate holds this (the API report
  gate never did, and it is gone): `bun run api` marks each undocumented export `// (undocumented)` for review.
- Convenience aliases that provide "two ways to do the same thing" (e.g., `lerp` beside `Signal.number` / `Morph.between`,
  or `Scene.frame` beside `Scene.boundsOf`) MUST be deleted rather than kept as legacy shims.

---

## API-02: Progressive Disclosure Tiers (Tier 1 → Tier 2 → Tier 3)

Every flagship primitive (`Visual`, `Morph`, `Motion`, `Drag`, `Diagram`, `Board`/`Stage`, `Render`) MUST support three
clean capability tiers without forcing lower-tier users to see higher-tier machinery:

| Tier                                            | Audience & Goal                                                           | Ergonomic Standard                                                                                                                                         | Examples                                                                                                                                     |
| ----------------------------------------------- | ------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| **Tier 1 (80% / 5-line happy path)**            | First-time user, quick script, AI agent                                   | Minimal imports, `Layers.headless` / `Layers.render` / `Layers.browser` 1-line wiring, zero manual generic parameters, sensible defaults                   | `Diagram.draw(Flowchart, model)`, `Visual.row([a, b])`, `Motion.gen(...)`, `Drag.target({ render, specAt })`, `Svg.write(scene)`             |
| **Tier 2 (Composition)**                        | Production interactive apps, custom animations, multi-step stories        | Pipeable `dual` combinators, Bluefish relations, GSAP `Position` helpers, `Drag.closest`/`between`/`whenFar`, `Look.withOverride`, `Story.scenario`/`step` | `Visual.withRelations([...])`, `Timeline.add(clip, Position.withPrev())`, `Board.batch({ history: "squash" })`                               |
| **Tier 3 (Providers, Escape Hatches & Kernel)** | Library extenders, custom solvers/renderers, 120 Hz / 450-frame hot loops | Dedicated `Context.Service` contracts (~10 LOC custom `Layer`), isolated subpath imports (`@effect-diagram/layout/Elk`, `Render/Assets`), zero-alloc twins | `Visual.customLayout`, `Visual.marks`, `Drag.custom`, `Scene.Solver`, `Drag.VarySolver`, `Video.Encoder`, `Signal.sample`, `Morph.blendInto` |

**Non-Leakage Rule:** Tier-3 types (`BoxConstraints`, `VaryProblem`, `OperatorContext`, `Transferable`, `Hlc`) MUST NOT
appear in Tier-1 function signatures or default autocomplete noise. Put heavy optional providers on dedicated subpaths
(`effect-diagram/Layout/Elk`, `effect-diagram/Board/EventLog`, `effect-diagram/Agent/AgUi`).

---

## API-03: Argument Shapes (Positional Payload vs. Options Bag vs. Named Dimensions)

Mixing parameter styles across sibling functions is the #1 source of "I have to check the docs on every call." Follow
these three deterministic rules across every package:

### 1. Single Unambiguous Primary Payload → Positional Arg 1, Trailing `options?`

When a constructor has one obvious primary input (content, children, points, target state, clip list), it MUST be
argument 1, with an optional `options` object last. Never force callers to pass `{}` as argument 1.

```ts
// GOOD: 80% case needs zero options bag; options trail cleanly
Visual.text("API Gateway", { size: 15, weight: 600 })
Visual.row([gateway, worker, database])
Visual.row([gateway, worker, database], { gap: 48, align: "center" })
Visual.column([title, subtitle], { gap: 8 })
Visual.grid(cards, { columns: 3, gap: 16 })
Visual.zStack([bg, fg], { anchor: "center" })
Visual.polygon(points, { fill: "accent" })
Visual.image(href, { width: 120, height: 80 })
Drag.state(nextModel, { label: "Move to Done" })
Drag.closest([left, right], { stickiness: 10 })
Drag.between([a, b, c], { interpolation: "delaunay" })

// BAD: options-first forces empty `{}` on every simple call
Visual.row({}, [gateway, worker])
```

### 2. Two Symmetric Endpoints or Ordered Pair → `(from, to, options?)`

When an operation relates two symmetric endpoints, both endpoints are positional followed by `options?`:

```ts
Visual.line(a, b, { stroke: "muted" })
Visual.connect(api.right, db.left, { label: "SQL", arrow: "end" })
Visual.beside(left, right, { direction: { x: 1, y: 0 }, gap: 24 })
Morph.between(fromScene, toScene, 0.5, { space: "oklab" })
Order.keyBetween(before, after)
```

### 3. Named Geometric, Physical, or Multi-Numeric Parameters → Single Options Object

Whenever positional numbers could be transposed (`width` vs `height`, `radius` vs `diameter`, `rx` vs `ry`, `frequency`
vs `damping`, `stiffness` vs `mass`, `gapIn` vs `gapOut`), they MUST be named fields in an options object:

```ts
// GOOD: impossible to swap radius/diameter or stiffness/damping
Visual.rect({ width: 160, height: 72, radius: 10, fill: "surface" })
Visual.circle({ radius: 24, fill: "accent" })
Visual.ellipse({ rx: 40, ry: 20 })
Spring.make({ frequency: 4, damping: 0.85 })
Drag.whenFar(fallback, { gapIn: 36, gapOut: 56 })
Viewport.vertical({ width: 1080, height: 1920 })

// BAD: positional numbers whose order/units must be memorized
Visual.rect(160, 72, 10)
Spring.make(4, 0.85, 1)
Drag.whenFar(fallback, 36, 56)
```

_Exception:_ `Scene.point(x, y)` / `Anchor.offset(anchor, dx, dy)` / `Anchor.lerp(a, b, t)` keep Cartesian `(x, y)` and
scalar `t` positional because mathematical convention is universal.

---

## API-04: Canonical Vocabulary, Verb Semantics & Zero Return-Type Collisions

### Verb Table (Consistent Across Every Package)

| Prefix / Name              | Exact Meaning                                                            | Purity & `dual`                                | Examples                                                                                                                                                 |
| -------------------------- | ------------------------------------------------------------------------ | ---------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `is<Name>`                 | Total `TypeId` type guard (`u is T`), never `instanceof`                 | Pure, unary                                    | `Visual.isVisual`, `Scene.isScene`, `Camera.isCamera`                                                                                                    |
| `make` / `empty` / `from*` | Primary constructors and conversions from another type                   | Pure                                           | `Visual.empty`, `Visual.fromScene`, `Part.fromKey`, `Drag.target`                                                                                        |
| `to*`                      | Lossless or explicit projection to another domain type                   | `dual`; pure, or an `Effect` where it lays out | `Diagram.toVisual`, `Color.toGamut`                                                                                                                      |
| `with*`                    | Pure modifier returning a new value of the **same** type (never mutates) | Pure, `dual`                                   | `Visual.withOpacity`, `Visual.withOverlay`, `Visual.withRelations`, `Drag.withChaining`, `Drag.withSnapRadius`, `Viewport.withSafe`, `Look.withOverride` |
| `on*`                      | Lifecycle or interaction hook attached to a builder/spec                 | Pure builder, `dual`                           | `Drag.onDrop`, `Drag.onDropModel`, `Motion.onCue`                                                                                                        |
| `layer*`                   | Module-level `/*#__PURE__*/` `Layer` constant or factory (`PAT-01`)      | Pure value/fn                                  | `Text.layerBuiltin`, `Layout.layerBuiltins`, `Png.layerAuto`, `Video.layerFfmpeg`, `Drag.layerCobyla`                                                    |
| `plan*`                    | Module-level `/*#__PURE__*/` `ExecutionPlan` (`PAT-20`)                  | Pure value/fn                                  | `Layout.planElkThenBuiltin`                                                                                                                              |
| `route`                    | Input-driven router `Layer` (`PAT-20`, distinct from `ExecutionPlan`)    | Pure factory                                   | `Layout.route(routes, otherwise)`                                                                                                                        |
| `prepare` / `evaluate`     | Two-stage incremental compilation (Stage 1 Effect → Stage 2 pure)        | `dual`                                         | `Visual.prepare`, `Visual.evaluate`                                                                                                                      |
| `compile`                  | One-shot Stage 1 + Stage 2 convenience, an `Effect`                      | `dual`                                         | `Visual.compile`                                                                                                                                         |

### No Constructor / Data-Last Combinator Collisions

A function MUST NEVER be simultaneously a standalone constructor `(a, b) => T` AND a data-last pipe modifier
`(a, b) => (self: T) => T`, because TypeScript cannot disambiguate the two-argument call!

```ts
// GOOD: constructors construct; `with*` combinators attach cleanly onto a parent Visual
const edge = Visual.connect(api.right, db.left, { label: "SQL", arrow: "end" })
const diagram = Visual.row([apiCard, dbCard], { gap: 64 }).pipe(
  Visual.withOverlay([edge]),
  Visual.withRelations([Visual.align("centerY", [api, db])])
)

// BAD: overloading Visual.connect(from, to) to return BOTH `Visual` and `(self: Visual) => Visual`
```

### Readable Builders for Tagged Unions (Zero Raw `{ _tag: ... }` at Tier 1–2 Call Sites)

Whenever a public API accepts a discriminated union (such as `Motion.Position` or `Curve.CurveSpec`), the module MUST
export lightweight constructor helpers so callers never hand-write `{ _tag: "AfterPrevious", offsetMs: -150 }`:

```ts
// GOOD: reads like prose, compiles to the exact Schema-backed ADT
Timeline.add(clip, Position.withPrev("100 millis"))
Timeline.add(clip, Position.atLabel("focus", "-150 millis"))
Curve.spring({ frequency: 4, damping: 0.85 })
```

### Global Naming Disambiguation (Normative from `specs/01`)

The five canonical primitive names (`Visual`, `Morph`, `Motion`, `Drag`, `Diagram`/`Board`) and their disambiguated
companions (`Signal`, `Viewport`, `Camera`, `Solver`, `Drag.Preview`, `Scene.boundsOf`, `DrawAttempt`) MUST NOT be shadowed
by legacy synonyms (`Frame`, `Track` for motion, `Diagram.Context`).

---

## API-05: Uniform `dual`, `TypeId`, `Pipeable`, and `Equal`

1. **Predicate-form `dual` whenever options are optional:**
   Never use numeric arity `dual(2, ...)` on a function with an optional `options?` argument (calling `fn(subject)` with
   1 argument gets misrouted as data-last!). Always use the `TypeId` predicate:

   ```ts
   export const pad: {
     (padding: Padding): <M extends Mode>(self: Visual<M>) => Visual<M>
     <M extends Mode>(self: Visual<M>, padding: Padding): Visual<M>
   } = Function.dual(
     (args) => isVisual(args[0]),
     <M extends Mode>(self: Visual<M>, padding: Padding): Visual<M> => ...
   )
   ```

2. **Exact `TypeId` branding:**
   - Plain serializable IR values (`Scene`, `Look`, `Viewport`, `Camera`) carry an **own** string-keyed `[TypeId]` field
     (survives object spreads; stripped on `Schema.encode` via `SchemaTransformation`; external spreads forbidden by lint
     in favor of `Scene.modify`).
   - Builders, specs, and runtime handles (`Visual`, `Curve`, `Signal`, `Clip`, `Timeline`, `Drag.Spec`, `Diagram`,
     `Story`, `Stage`, `Board`) implement `Pipeable.Pipeable` and `Inspectable.Inspectable`.
3. **Structural value equality:** Value types (`Point`, `Box`, `Pose`, `Viewport`, `Camera`, `CurveSpec`, `OrderKey`)
   MUST implement `Equal.symbol` and `Hash.symbol` so `Equal.equals`, Stage-1 cache verification, and `HashMap`/`HashSet`
   work out of the box.

---

## API-06: Effect Channel Hygiene (`A`, `E`, `R`), `Option`, `Duration.Input` & Service Accessors

1. **Service vs. Reference vs. Reactive State (`PAT-20`):**
   - `Context.Service` for any capability whose omission would silently compromise correctness (`Text.TextMetrics`), or
     that touches IO / optional peers / stateful runtimes (`Text.Fonts`, `Scene.Solver`, `Drag.VarySolver`, `Assets`,
     `Png.Rasterizer`, `Video.Encoder`, `Board.Persistence`, `A11y.Announcer`).
   - `Context.Reference` strictly for pure, lightweight, process-safe defaults and additive `PAT-14` registries
     (`Look.Current`, `Drag.Feel`, `Motion.FrameClock`, `Layout.Engines`, `Diagram.Types`, `Motion.Presets`,
     `Kernel.Budget`).
   - Live hot-reloadable values (`Motion.Preferences.reducedMotion`, reactive themes) MUST be `SubscriptionRef` fields on
     a `Context.Service`, never mutated on a `Context.Reference` and never pinned via `Context.pick`.
2. **Module-level Service Accessors (Zero `yield* Service` Boilerplate at Tier 1):**
   Every service with a primary action SHOULD export a `dual`, `Effect.fn`-wrapped module function that reads the service
   from Context so users stay in pipelines:

   ```ts
   // GOOD: stays in a single pipeline; R = Video.Encoder | Png.Rasterizer | Text.Fonts
   yield * Frames.stream(timeline, { fps: 30 }).pipe(
     Video.encode({ format: "mp4", fps: 30, width: 1080, height: 1920, out: "reel.mp4" })
   )
   ```

3. **Coherent `Option` & Typed Errors:**
   - Every fallible lookup/search/parse-or-absent API returns `Option.Option<A>` (never `A | undefined`).
   - Recoverable failures are `Schema.TaggedError` classes in `E` with structured `reason` literals so callers can match
     via `Effect.catchTag`. Diagram quality warnings remain `Problem` values in the result (not thrown errors).
   - Untrusted-input helpers (`Diagram.drawTotal`, `Diagram.drawUnknown`) explicitly convert boundary failures into
     structured results instead of using blanket `Effect.catchDefect` inside core `Diagram.draw`.
4. **Validated `Duration.Input` & Compile-Time `Newtype` Units:**
   - All public time inputs accept standard `Duration.Input` (validated once at the boundary: clip duration finite `>= 0`,
     timeline offset finite, `Infinity` only on `Motion.loop`).
   - Internal/public coordinate and time boundaries use zero-cost `effect/Newtype` brands (`ScreenPx`, `WorldPx`, `Ms`,
     `Tick`) so zoom or time-unit mix-ups fail at compile time.

---

## API-07: Boundary Ergonomics & `PAT-04` Kernel Twins

Never sacrifice Tier-1 readability for micro-optimizations, and never punish 120 Hz / 450-frame hot loops with boundary
parsing or allocation churn. Pair them using one predictable twin convention:

| Ergonomic Boundary API (Tier 1–2)           | `PAT-04` Kernel Twin (Tier 3 / Internal Hot Loop)                         | Naming Pattern                            |
| ------------------------------------------- | ------------------------------------------------------------------------- | ----------------------------------------- |
| `Signal.at(signal, time: Duration.Input)`   | `Signal.sample(signal, ms: number)` / `Signal.atFrame(signal, tick, fps)` | `at` ↔ `sample` / `atFrame`               |
| `Morph.blend(states, weights, options?)`    | `Morph.blendInto(out, states, weights, options?)`                         | `op` ↔ `opInto` (preallocated out buffer) |
| `Visual.compile(visual, options?)`          | `Visual.prepare` (Stage 1) + `Visual.evaluate` (Stage 2, `< 0.05 ms`)     | `compile` ↔ `prepare` + `evaluate`        |
| `Spring.transition(...)` (`Duration.Input`) | `Spring.step(channel, dtMs: number)` + `Spring.isSettled(channel)`        | high-level ↔ `step` (pure `number` ms)    |

---

## API-08: Strict Type Inference, Variance & Type-First Prototyping

Before implementing any module's runtime code, stub its public `.ts` declarations and land a **`*.type.test.ts`** suite
(using Vitest `expectTypeOf` + `@ts-expect-error`) asserting:

1. **Zero manual type parameters** across all Golden Programs (`pipe(...)` infers `S`, `A`, `M`, `E`, `R` automatically).
2. **Data-first / data-last parity:** `Fn.op(x, arg)` and `x.pipe(Fn.op(arg))` produce strictly equal inferred types.
3. **Clean IDE hovers:** Named interfaces over giant inline structural expansions; explicit `out`/`in` variance markers
   (`Signal<out A>`, `Spec<S, A>`); `NoInfer` where needed so callback arguments never widen the state type `S`.
4. **Mode & unit safety (Bad-Usage Matrix):** Compile-time `@ts-expect-error` assertions proving:
   - `ScreenPx` and `WorldPx` cannot be passed interchangeably,
   - `Diagram.draw` rejects execution when `Text.TextMetrics` is missing from `R`,
   - Mutating `Diagram.schema` or passing an unknown model property to `Diagram.select` fails type-checking,
   - `Drag.Spec<StateA>` cannot be mixed into `Drag.closest` with `Drag.Spec<StateB>`.

---

## API-09: Curated 3-Tier Umbrella Export Map (`effect-diagram`)

Today's [packages/effect-diagram/src/index.ts](../packages/effect-diagram/src/index.ts) exposes 23 undifferentiated
namespaces (including internal-facing helpers like `Digest`, `Fit`, `Kernel`, `Track`) while missing v2's flagship
primitives (`Visual`, `Morph`, `Camera`, `Viewport`, `Story`, `Stage`, `Video`, `Layers`).

In v2, `effect-diagram` MUST enforce a curated 3-tier export structure (keeping `sideEffects: false` and `"./internal/*": null`):

### Tier A: Root Barrel (`import { Visual, Motion, Drag, ... } from "effect-diagram"`) AND Deep Subpaths (`effect-diagram/<Name>`)

Reserved strictly for the **5 flagship primitives** and their primary day-to-day companions (target: ~18 focused
namespaces, zero internal plumbing):

| Group                      | Modules in Root Barrel                                                              | Owned Package                                                          |
| -------------------------- | ----------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| **Core Graphics & Layout** | `Visual`, `Scene`, `Look`, `Color`, `Camera`, `Viewport`, `Solver`, `Layout`        | `@effect-diagram/scene`, `@effect-diagram/layout`                      |
| **Morph & Motion**         | `Morph`, `Curve`, `Spring`, `Motion`, `Signal`                                      | `@effect-diagram/morph`, `@effect-diagram/motion`                      |
| **Interactive & Board**    | `Drag`, `Stage`, `Board`                                                            | `@effect-diagram/drag`, `@effect-diagram/board`                        |
| **Diagrams & Data**        | `Diagram`, `Story`, `Part`, `Patch`, `Order`, `Problem`, `Data`, `Scale`, `Mermaid` | `@effect-diagram/core`, `@effect-diagram/doc`, `@effect-diagram/scale` |
| **Text, Render & Presets** | `Text`, `Svg`, `Png`, `Frames`, `Video`, `Layers`                                   | `@effect-diagram/text`, `@effect-diagram/render`, `effect-diagram`     |

_(Library code and production apps continue importing by deep subpath, e.g. `import * as Visual from "effect-diagram/Visual"`, per `PAT-07` and `LAY-03`.)_

**As built in 2.0.** The table above is the target. The root barrel today re-exports 31 namespaces: `Board`, `Camera`,
`Color`, `Curve`, `Data`, `Diagram`, `Digest`, `Drag`, `Fit`, `Grammar`, `Kernel`, `Layout`, `Look`, `Mermaid`, `Morph`,
`Motion`, `Part`, `Patch`, `Problem`, `Scale`, `Scene`, `Solver`, `Spring`, `Story`, `Svg`, `Text`, `Time`, `Track`,
`Transition`, `Viewport` and `Visual`. `Signal`, `Stage`, `Png`, `Frames`, `Video` and `Layers` are not in it, and there
is no `Order` module (a type's ordering kit is `effect-diagram/kit/Order`): import each by its path
(`effect-diagram/Stage`), as the guides and the README's table of entries do for every module.

### Tier B: Deep-Subpath-Only Modules (NOT Re-Exported from Root `index.ts`)

Power tools, heavy optional peers, domain kits, host adapters, and testing utilities live strictly at explicit subpaths
so they never clutter root autocomplete or casual docs:

- **Optional Providers & Integrations:** `effect-diagram/Elk`, `effect-diagram/Assets`, `effect-diagram/Board/EventLog`,
  `effect-diagram/Agent`, `effect-diagram/AgUi`, `effect-diagram/FontFiles`, `effect-diagram/fonts/geist`, `effect-diagram/Cli`
- **Built-in Types & Authoring Kits:** `effect-diagram/Types`, `effect-diagram/types/*`, `effect-diagram/kit/*`
- **UI & Testing:** `effect-diagram/ui`, `effect-diagram/ui/testing`, `effect-diagram/testing`, `effect-diagram/testing/agent`,
  `effect-diagram/testing/Ecosystem` (`EcosystemLaws`: kept off `effect-diagram/testing`, as its laws expose `effect/eventlog`
  and `effect/ai`), `effect-diagram/DragTesting`
- **Low-Level Plumbing (migrated out of root barrel):** `effect-diagram/Kernel`, `effect-diagram/Digest`, `effect-diagram/Fit`,
  `effect-diagram/Grammar`, `effect-diagram/Track`, `effect-diagram/Time`, `effect-diagram/GraphView`

### Tier C: Blocked (`null` in `package.json#exports`)

- `./internal/*` in every package — strictly unreachable across package boundaries (`LAY-05`, `PAT-19`).

---

## API-10: Pre-Phase Module Curation Sheet & 4-Lens Review

Before writing Red tests or Green code for a phase, author a tight **1–2 page Module Curation Sheet** for each primary
module in that phase (appended to or linked from the phase spec). A sheet is complete only when all five sections below
are filled in with zero `...` ellipses:

```markdown
# Module Curation Sheet: <ModuleName> (`@effect-diagram/<pkg>/<ModuleName>`)

## 1. Mental Model & Non-Goals (3 sentences)

- What is the ONE abstraction and its algebra?
- What does it deliberately leave to lower/higher layers?

## 2. Diff Audit Against the Current Report (`bun run api`: `bench/runs/api/<pkg>.api.md`)

| Current Export | Disposition (`Keep` / `Rename` / `Move` / `Internalize` / `Delete`) | Replacement / Rationale |
| -------------- | ------------------------------------------------------------------- | ----------------------- |

## 3. Complete Public Surface (Organized by API-01 Sections 1–6)

- Zero `...` ellipses; every options field, default, `TypeId`, `dual` overload, `E`, `R`, and TSDoc line spelled out.

## 4. Progressive Disclosure & Bad-Usage Matrix

- Tier 1 snippet (<= 8 lines), Tier 2 snippet, Tier 3 swap snippet.
- 5–8 `@ts-expect-error` / `Problem` cases that MUST be rejected.

## 5. 4-Lens Adversarial Checklist

- [ ] **Effect Maintainer:** Matches `effect/*` conventions (`TypeId`, `Pipeable`, `dual`, `Schema`, `Layer`, `/*#__PURE__*/`, clean hovers).
- [ ] **First-Time Author:** 5-line happy path discoverable via autocomplete alone; one obvious way per task.
- [ ] **Extender / Provider:** Swappable/wrappable in ~10 LOC with zero `WeakMap`/symbol backdoors (`PAT-19`/`PAT-20`).
- [ ] **AI Agent / LLM:** Compact orthogonal vocabulary, self-describing `Schema`, actionable `Problem` suggestions.
```

### Phase-to-Curation Schedule

| Before Phase | Module Curation Sheets Required                                                                                       | Existing `.api.md` Audited                                                                                |
| ------------ | --------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| **Phase 1**  | `Visual`, `Scene` (`trace`/`index`/`Outline`), `Camera`, `Viewport`, `Color`, `Look`, `Solver`                        | `packages/scene/etc/scene.api.md`                                                                         |
| **Phase 2**  | `Morph`, `Curve`, `Spring`, `Signal`, `Motion` (`Clip`/`Position`/`Timeline`/`Player`/`Preferences`)                  | `packages/motion/etc/motion.api.md`                                                                       |
| **Phase 3**  | `Diagram`, `Story`, `Layout` (`route`/solvers), `Svg`, `Png`, `Frames`, `Video`, `Assets`                             | `packages/core/etc/core.api.md`, `packages/layout/etc/layout.api.md`, `packages/render/etc/render.api.md` |
| **Phase 4**  | `Drag` (`Spec`/`Target`/`Feel`/`VarySolver`), `Stage`, `Board` (`ToolState`/`Binding`/`batch`), `BoardView`, `Layers` | `packages/drag/etc/drag.api.md`, `packages/board/etc/board.api.md`                                        |
| **Phase 5**  | `Agent/AgUi`, `Assets.layerHttp`, `Board/EventLog`                                                                    | `packages/agent/etc/agent.api.md`                                                                         |
