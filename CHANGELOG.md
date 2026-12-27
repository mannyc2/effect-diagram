# Changelog

Every package under `packages/` and the command under `apps/cli` is released together, at one version
([RELEASING.md](RELEASING.md)). This file is each release in short. The whole of it, with the code before and after,
is in [docs/MIGRATING.md](docs/MIGRATING.md).

## 3.0.1 — 2026-12-26

### Fixed

- **A camera that zooms in no longer crashes `Png` and `Frames`, nor cuts off what is faded, clipped, filtered or
  blended.** resvg draws each such mark or group in a layer, and keeps of it only what falls within two canvases of the
  corner of the layer around it. One past that was cut short, or crashed resvg (its WASM threw `unreachable`, its native
  module aborted the process). Layers are now written near the canvas, without what draws nothing on it. Turned near
  45°, a canvas more than twice as wide as high may still lose their edges.
- **Grain on a turned card** is as thick in a PNG or a video as on an upright one, where a card at a right angle had
  almost none; and it no longer repeats early, with a seam, on a card partly off the canvas.
- **An effect on a picture shown whole in its frame (`fit: "contain"`)** is no longer cut off, in an SVG or on a board
  either: its filter's region was worked out from the frame, where a browser takes it from the picture.
- **Every error says what went wrong in its `message`.** 19 of them had an empty one (`PngError`, `LayoutError`,
  `DiagramError`, ...), so an uncaught one printed its name and nothing else. When resvg crashes, `PngError` says so,
  and no longer `recursive use of an object detected`, which was only its clean-up failing after it.

## 3.0.0 — 2026-12-19

Full migration table: [docs/MIGRATING.md, "3.0: one Effect pipeline"](docs/MIGRATING.md#30-one-effect-pipeline).

### Breaking

- **One Effect pipeline for Stage 1:** `Drawing<M, R>` takes `(model, attempt: DrawAttempt)` and returns `Effect<Picture, LayoutError | BudgetExceeded, R>`. `Kernel.Run`, 32-round `blank()`, and double `prepareSync` passes are gone; `Kernel.cooperative`, `Kernel.BudgetExceeded`, and `Kernel.Provisional` replace resumable run handles.
- **One `Visual` and one `Layout.Engine`:** `Visual<"sync" | "async">`, `Visual.compileSync`, `Visual.prepareSync`, `Layout.EffectEngine`, and `Layout.isEffectEngine` are gone. Every layout engine's `run` returns an `Effect`, and `Visual.prepare` / `Visual.compile` wait for async solves directly (while still completing synchronously via `Effect.runSync` when nothing suspends).
- **`Observe.Current` replaces explicit `sink` options** on `CompileOptions`, `Fit.Options`, and `RunOptions`.
- **`Diagram.toVisual`, `Fit.run`, `Fit.boundaries`, and `Motion.visualSignal`** now return `Effect`.
- **`Data.csv` returns `Effect<M, DiagramError>`** directly (no sync twin), bringing `Effect.runSync` / `Effect.runSyncExit` inside `packages/*/src` to zero (enforced by `architecture/runs.test.ts`).
- **`Agent.Refs` `put` and `get` return `Effect`** backed by `effect/Cache` using the calling fiber's `Clock` (with `>=` TTL expiry).
- **`Png.layerWasmPool` runs on `effect/workers` and `effect/rpc`:** its `spawn` option and `Png.Thread` are gone. The pool needs the standard `Worker.WorkerPlatform` and `Worker.Spawner`: `Png.layerWebWorkers` gives Web Workers (Bun, Deno, browsers), and a host's own worker entry (Node's `worker_threads`) launches `Png.layerWorker`. A frame interrupted on a worker leaves the worker to finish it rather than ending it.

### Added & Changed (since 2.0.0)

- **Observability:** `@effect-diagram/doc/Observe` (`FlightRecorder`, `Trace`, `Stats`, `Current`, JSONL/OTLP/DevTools wiring) with direct `drag -> @effect-diagram/doc/Observe` capture while preserving `drag` model isolation.
- **CLI:** opt-in cross-run artifact cache (`--cache-dir`, `ED_CACHE_DIR`, `--no-cache`) over `KeyValueStore.layerFileSystem` and `PartitionedSemaphore`-bounded multi-file `draw`.
- **Performance, concurrency, and stability:** single-flight `Text.layerTables` cache, scoped `Elk` cleanup, `Layout.solveAll` structural dedupe, O(1) `PreparedScene.boxOf`, empty-patch `Patch.apply` memo, Stage-1 hoisting in `Morph`/`Motion`/`Transition` with analytical Bézier evaluation, cached Delaunay mesh and `FiberHandle`-managed render/timer with bounded mailbox in `Drag`, transactional `TxRef` reads and bounded mailbox/outbox in `Board`, stateless regex parsing in `Mermaid` and diagram types, worker-pool lifecycle fixes / cached `Assets.probe` / batched `ResolveImage` / linear `dropUnseen` in `Render`, and bounded MCP `LayerMap` sessions with run-scoped preview refs in `Agent`.
- **Tagged unions told apart through Effect (PAT-04):** the libraries, the CLI, the docs and the examples tell a tagged union's members apart through `Option`/`Result`/`Exit`, `Data.taggedEnum`'s `$is`/`$match`, a hoisted `Match.typeTags` or `Effect.catchTag`, and the `no-raw-tag-check` lint rule holds them to it. Three benchmarked hot loops keep their plain `_tag` checks, each named with its numbers in `.oxlintrc.json`. No public API changes.

## 2.0.0 — 2026-12-17

The rewrite's first release. Full notes:
[docs/MIGRATING.md, "2.0 release notes"](docs/MIGRATING.md#20-release-notes). Moving
from 0.1.0-beta.0, the release before the rewrite, is the rest of that file.

### Breaking, since 0.1.0-beta.2

Each with its replacement in [the first table of "Breaking changes"](docs/MIGRATING.md#since-010-beta2).

- `Board.make(type)(model, options)` is `Board.make(type, model, options)`, and a board's `drag` option is `target`
  (`Diagram.dragTarget(type, { drag })`).
- `Drag.generate` is `Diagram.generate`, and `Drag.Spec<M>` is `Drag.Spec<S, A>`, over any state.
- `BoardView(h, board, features)` from `effect-diagram/ui` is `BoardView.make(board, { plugins })(h)` from
  `effect-diagram/BoardView`, and the features are plugin values (`BoardView.plugins.zoomHud()`, ...).
- `effect-diagram/Stage` (what an actor reads of a page) is `effect-diagram/Page`; `effect-diagram/Stage` is now the
  drag runtime. `effect-diagram/Frame` is `effect-diagram/Viewport`.
- `Motion.between`, `Motion.curve`, `Motion.spring`, `Motion.lerp` and `Motion.mixMarks` moved to
  `effect-diagram/Transition`, `/Curve`, `/Spring` and `/Morph`, with no aliases left.
- `Figure(h, diagram, model, options)` is gone: `Figure(h, forms, options?)` takes the forms the host drew
  (`Diagram.responsive`), and runs no Effect.
- A negative or `NaN` duration given as a number throws `InvalidDuration`, where morph and motion clamped it.
- `Drag.solve` and `Drag.targetOf` fail with `Drag.Unreachable`, not motion's `Script.Unreachable`;
  `@effect-diagram/drag` no longer depends on `@effect-diagram/motion`.
- `BoardView.plugins.copy` needs ES2024's `Promise.withResolvers` (Chrome 119, Firefox 121, Safari 17.4).

### Breaking, since earlier builds of 2.0

Never in a beta, but changed after the first copies of the 2.0 docs
([the second table](docs/MIGRATING.md#since-earlier-builds-of-20)).

- `EcosystemLaws` is on `effect-diagram/testing/Ecosystem`, and `effect-diagram/testing` no longer exports it.
- The command's environment variables are `ED_OTLP_URL`, `ED_DEVTOOLS_URL`, `ED_WORKERS`, `ED_FFMPEG` and
  `ED_LOG_LEVEL` (they were `EFFECT_DIAGRAM_*`).
- `Units.millisUnsafe` checks a number as it checks a string, and throws `InvalidDuration` on a bad one.
- `PreparedVisual.boxOf` answers none for a connector, a callout and what is inside one (it gave an empty box at the
  wrong place); `Scene.boundsOf` gives what they draw.
- A one-letter name has no near name: an edge to a missing `c` beside `a` and `b` is removed by its fix, not
  retargeted to `a`. Among longer names a tie still goes to the first, so read a retarget before applying it.
- A generated value drag (a pie's slice, a sankey's link) refuses a value over 100 times what its collection came
  to at the press.
- `effect-diagram render story.json` films every entry in one frame, the widest entry's width by the tallest's
  height, each centred; its `png` and `rgba` frames are that size too.
- `DragTesting.feel`'s `rateInvariance` compares 60 Hz with 120 Hz where a 60 Hz frame ends.
- All 33 diagram types share one `describe()` builder (`kit/Draw`), normalizing diagram alt-text wording (drawn scenes
  are unchanged).

### Fixed, late in 2.0

- A board's edits made just before its scope closed never reached `Board/EventLog`. Closing the sync's scope now
  writes what is left first; it waits as long as the log's write does.
- `effect-diagram render story.json --to mp4` failed when the story's entries differed in size.
- A look's `metrics.density` was kept and never read. `compact` now draws the look's space (grid, paddings, margins)
  and a graph's default spacing at 0.75×, `airy` at 1.3×; `regular` draws as before, and a layout's own spacing as set.
- `Look.OverrideSchema` dropped an override's `types` on decode, and `--look` refused them: it keeps them now, one
  level deep, as a look's own are.
- An `Align` rule along a layered layout's flow (`x` in a left-to-right drawing) lined up its parts' middles whatever
  its `at` said, and reported nothing. `start` and `end` line up those sides now, and a rule that cannot be met is
  reported as `unmet`.
- `Scene.lint` threw on a colour named as a plain object's method (`toString`, `constructor`): a palette is read by
  its own swatches only.
- `Testing.arbitrary(Packet)` drew fields of up to 1,000,000 bits and rows of up to 4096, so most generated packets
  ran to thousands of rows and one seed of the laws took about 20 s. It now draws a field's `bits` from 1 to 512 and
  `bitsPerRow` from 1 to 128, each range's ends often (so a packet of a few thousand rows still comes up), and most
  packets are a few dozen rows. What `Packet.Model` decodes is unchanged: up to 1,000,000 bits a field, 4096 a row
  and `MAX_ROWS` (10,000) rows, with the same JSON Schema.
- A text fading in or out of a morph (`Morph.blend`, `Transition`) had its contrast guarded at its ramped opacity, so
  below about 0.3 even black missed 4.5:1 and the guard drew it black. It is guarded at the colour it will be seen at
  (its opacity over its presence), and the ramp is left as it is.
- `Motion.audit` flagged a neighbour's text that a camera zoomed onto a subject (a frame of names, zoom over 1) crops
  past the safe area. While so zoomed, and while it eases home, only the subject's text is held to the safe area;
  every text the frame shows is still checked for its size.
- Drawn from a last scene, a layered layout put a node new to it, with no line and no pin, wherever its rank's order
  fell, so a requirement added to a diagram could shift the ones before it. It goes last in its rank now.
- A `Size` rule near float64's top (`7.8e185`, `Number.MAX_VALUE`) hung a graph type's detours. A graph type sizes its
  nodes as every layout does (`Layout.sizes`): each `Size` applies in turn, any target, and a size is kept within
  0..65,536 px; the detour loops are bounded at any size besides.
- In an architecture diagram, an `Align` rule on `start` or `end` mixing a service (48 px icon) and a junction (10 px
  dot centred in a 48 px room) now reports `unmet` instead of missing by 19 px silently.
- `Scene.outline(mark, segments)` caps `segments` at `4096` so huge finite counts cannot hang subdivision.
- Line-end drag start (`Diagram.dragTarget` `heldAfter`) caches a per-list key index weakly and resolves single-op
  field edits without rescanning every edge, cutting 500-node line drag start from ~49 ms to ~2.5 ms.

### Changed, late in 2.0

- Faster, same drawings: `Scene.lint`, `Scene.Index` and overlaps on one packed index and a 1D sweep; a detour's clear
  place found by intervals, not a 4 px scan; Schemas compiled once; a visual drawn once a draw where it was drawn
  twice; graph walks on `effect/Graph`. The docs' 596 example snapshots are unchanged.
- A gantt's days off are counted by a calendar (`Time.calendar`, `Time.dayIndex`), not a day at a time, so a chart
  that ran past the work limit (`gantt/too-much-work`) before is scheduled whole; which days are off is unchanged
  (includes first, then excludes).
- `PreparedVisual.boxOf` answers for an id that a mark lists among its `parts`, as `Scene.ofPart` reads them.
- `Testing.arbitrary` connects a generated document's parts in batches, so a seed may draw other models than it did.
- `Scene.LintOptions` takes `checks` (the checks to run, every one when absent) and `inFrame` (pass over text wholly
  outside the frame); `Motion.audit` runs `small-text` and `outside-safe-area` alone, as it says it does.
- A type's documented defaults are constants beside their fields (`BITS_PER_ROW` from `effect-diagram/types/packet`,
  and nine other types' likewise), and its Mermaid front matter reads each number's range off the field's Schema
  (`kit/Model.bounds`): one range, written once. A look's types are its Schemas' own; `Look.Motion`'s `reveal` is
  `reveal?: Preset`, with no `undefined`.
- A draw's span (`effect-diagram/draw`) says the width it was asked for and the marks it drew, and each model a law
  checks is a span (`effect-diagram/law/model`). `ED_OTLP_URL` and `ED_DEVTOOLS_URL` are read in one place for the
  command, the bench and the tests; the repo's own `effect-diagram dev` (span logs, profiles, `ED_SPAN_LOG`,
  `ED_METRICS`) is not published ([docs/profiling.md](docs/profiling.md)).

### Known in 2.0

- A drop is announced with the label the part had at the press, so a pie slice's new value is not in it.
- A board that had a write refused by the log does not pull other boards' edits under a later sync.

### Added

In full under ["New in 2.0"](docs/MIGRATING.md#new-in-20).

- `effect-diagram/Layers`: the usual services in one `Effect.provide` (`headless`, `render`, `browser`, `test`).
- `effect-diagram/Visual`: graphics that are no diagram, from rows, columns, text and boxes, with refs, connectors,
  frames, and paint-only repaints (`Visual.sameLayout`, `Visual.repaint`).
- `effect-diagram/Story`, `Motion.gen` (each clip yielded with `yield*`, as in `Effect.gen`), `Motion.audit`,
  `Frames.stream` and `effect-diagram/Video`: a diagram at several moments, scripted, audited and filmed through a
  swappable `Video.Encoder` service (with optional `Video.layerFfmpeg`, `Video.layerFfmpegAt`, and
  `Video.layerFfmpegFirst` spawning `ffmpeg` via Effect's `ChildProcessSpawner`, no platform code in the library). A
  story's JSON films through `effect-diagram render story.json`, and through the agent's `animate` verb.
- `effect-diagram/Geometry` (plain 2D geometry primitives: vectors, affine maps, cubic Béziers, paths, boxes, rays, and
  markers), `effect-diagram/Order` (base-62 fractional order keys), and `Diagram.define` / `Diagram.byName`.
- `Drag.target`, `effect-diagram/Stage` and `DragTesting.feel`: a drag over any state, its runtime on a page, and 18
  laws of feel with no browser.
- Boards: `Board.batch`, `bindings`, a camera, `BoardView.make` with plugins, and `effect-diagram/Board/EventLog`.
- `effect-diagram/Solver` (with `Layout.layerBuiltins`, `Layout.route` and `effect-diagram/Elk`) and
  `Png.layerAuto`: the layout solver and the rasterizer as services a program swaps.
- `effect-diagram/AgUi`: the agent's verbs as an AG-UI handler.
- `effect-diagram/Units`, `Scene.unproject`, `Scene.CombinerDefs`, and a `Curve` itself wherever a clip or a signal
  takes a curve.
- The command line: `--watch`, `--otlp[=url]`, and pictures by address through a config's `assets` slot.
