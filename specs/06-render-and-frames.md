# Spec 06: Provider-Agnostic Render Services (`Rasterizer`, `Video.Encoder`, `Assets`), Single-Pass `Frames.stream`, Ping-Pong Buffer Pool & Literal `Png.write`

- **Phase:** 3
- **Governs:** `@effect-diagram/render` (`Svg`, `Png`, `Frames`, `Video`, `Assets`), `apps/cli` (`Video.layerFfmpeg`), `bench/reel.ts`, `@effect-diagram/testing` (`RenderLaws`)
- **Module Curation Sheet:** [curation/03-diagram-layout-and-render.md](curation/03-diagram-layout-and-render.md) (51-export `render` audit & zero-ellipsis signatures)
- **Status:** Ready (updated with all audit findings + verified Appendix A #1 + Golden Program seam refinement `S7`)

## 1. Motivation & Baseline Defects

The current `@effect-diagram/render` package already transfers pixel buffers across worker threads (`packages/render/src/internal/render/worker.ts:63`), but leaves six real defects:

1. **3.73 GB per-reel allocation churn (not copies!):** `worker.ts:63` already calls `reply({ _tag: "Done", ...frame }, [frame.data.buffer])`, so buffers are transferred zero-copy — **the real cost is allocating a fresh 8,294,400-byte (`1080 × 1920 × 4`) `Uint8Array` on every frame** (3.73 GB per 450-frame reel!).
2. **Regex post-processing leftovers in `Png.write` (`packages/render/src/Png.ts:140-170`) & `let wasmInit` (`Png.ts:199`):** Injects a duplicate `<rect>` via `String.replace` and runs a `<style>`-only `literal(text)` regex instead of `Svg.write`'s built-in `colorMode: "literal"`, `background`, and direct font buffers; module-level `let wasmInit` breaks scoped isolation.
3. **`resvg` ignores `vector-effect="non-scaling-stroke"` (empirically verified):** Testing `@resvg/resvg-wasm` under `scale(1, 10)` on a horizontal `stroke-width="2"` line produces `diff: 0` across 40,000 RGBA bytes. Non-scaling strokes (`stroke.scaling: "fixed"`) MUST be baked into transformed geometry before rasterization so SVG and PNG stroke widths match.
4. **Double full-timeline evaluation & SVG string scans (`Frames.ts:156, 349, 374`):** `needsOf` calls `timeline.at(t)` upfront and discards every `Scene`, then `readAt` calls `timeline.at(t)` again and scans full SVG strings per image per frame. Also manifest decode sizes ignore maximum camera zoom (causing blurry zoom-ins), and per-frame grain seeds break `reuse`.
5. **No swappable `Video.Encoder` service contract (`PAT-20`):** FFmpeg spawning is coupled into CLI helpers instead of a platform-neutral `Video.Encoder` `Context.Service` (`Video.layerFfmpeg` in `apps/cli`).
6. **Cross-frame asset lookup & stream fallback hazards:** `RequestResolver` alone only batches within one window (needs `RequestResolver.withCache`/`asCache` across frames + manifest prefetch); `Stream.withExecutionPlan` re-emits duplicate frames after partial output unless `preventFallbackOnPartialStream: true` is set.

## 2. Normative Requirements

### 2.1 Provider-Agnostic Render Service Contracts (`PAT-20`, P0-04)

1. **`Png.Rasterizer` (`@effect-diagram/render/Png`):**
   - Swappable layers: `Png.layerNative`, `Png.layerWasmPool`, `Png.layerWasm`, or custom ~10 LOC Sharp / Canvas2D / Playwright layers.
   - **Acquisition-time fallback (`Layer.catchCause`, chosen once when the layer builds!):**
     ```ts
     export const layerAuto = /*#__PURE__*/ layerNative.pipe(
       Layer.catchCause(() => layerWasmPool()),
       Layer.catchCause(() => layerWasm)
     )
     ```
   - Call-time retry/fallback (when explicitly requested by callers) uses `ExecutionPlan` with layers memoised outside the plan and `{ preventFallbackOnPartialStream: true }` on `Stream.withExecutionPlan`.
2. **`Video.Encoder` (`@effect-diagram/render/Video`):**
   ```ts
   export class VideoError extends /*#__PURE__*/ Schema.TaggedError<VideoError>()("VideoError", {
     reason: Schema.String,
     cause: Schema.optionalKey(Schema.Defect)
   }) {}

   export interface EncodeOptions {
     readonly format: "mp4" | "webm" | "mov" | "gif"
     readonly fps: Signal.Fps // integer or rational e.g. [30000, 1001]
     readonly width: number
     readonly height: number
     readonly out: string
     readonly quality?: "draft" | "standard" | "high" | undefined
   }

   /** Platform-neutral video encoding contract (`PAT-20`). Zero platform imports in `@effect-diagram/render`. */
   export class Encoder extends /*#__PURE__*/ Context.Service<Encoder, {
     readonly encode: (
       frames: Stream.Stream<Frames.Frame, Png.PngError | Text.FontError>,
       options: EncodeOptions
     ) => Effect.Effect<EncodeReport, VideoError | Png.PngError | Text.FontError>
   }>()("~effect-diagram/render/Video/Encoder") {}

   export type EncoderLayer<E = never, R = never> = Layer.Layer<Encoder, E, R>

   /** `dual` module-level service accessor (`API-06`, `S7`) wrapped in `Effect.fn("effect-diagram/Video/encode")`. */
   export const encode: {
     (options: EncodeOptions): (
       frames: Stream.Stream<Frames.Frame, Png.PngError | Text.FontError>
     ) => Effect.Effect<EncodeReport, VideoError | Png.PngError | Text.FontError, Encoder>
     (
       frames: Stream.Stream<Frames.Frame, Png.PngError | Text.FontError>,
       options: EncodeOptions
     ): Effect.Effect<EncodeReport, VideoError | Png.PngError | Text.FontError, Encoder>
   }
   ```
   - `apps/cli` provides `Video.layerFfmpeg` (`effect/process/ChildProcess`); browser hosts can swap `Video.layerWebCodecs` or cloud transcoders in ~10 LOC.
3. **`Assets.Assets` + `RequestResolver.withCache` (P1-12):**
   - Exposes `ResolveImage` and `ProbeImage` `effect/Request`s wrapped with `RequestResolver.withCache` / `asCache` (deduplicating BOTH within a batch window AND across frames!) plus manifest upfront prefetch so frame 0 never stalls.

### 2.2 Zero-Hack Literal `Png.write` & Geometry-Baked Non-Scaling Strokes

1. `Png.write` generates SVG directly via `Svg.writeWithFonts` with `colorMode: "literal"`, `background`, and `font: "none"` (passing font buffers from `Text.Fonts` directly to `Png.Rasterizer`). Delete `String.replace(svg, /^<svg[^>]*>/, ...)` `<rect>` injection.
2. **Non-scaling stroke baking (closing Appendix A #1):** Before serializing a `Scene` for `Png.Rasterizer`, resolve marks with `strokeScaling: "fixed"` under transformed ancestors by baking ancestor transforms into world-space path/rect/line coordinates so `resvg` renders exact `strokeWidth` pixels matching browser SVG `vector-effect="non-scaling-stroke"`.
3. Replace module-level `let wasmInit` (`Png.ts:199`) with `effect/RcRef` (scoped lazy WASM module init) and manage native-resvg temp font directories / reusable sessions via `effect/ScopedCache`.
4. `Png.write` MUST be `dual` and wrapped in `Effect.fn("effect-diagram/Png/write")`.

### 2.3 Single-Pass `Frames.stream`, Ping-Pong Buffer Pool & Integer Time Base (P1-04 & P1-12)

1. **`Frames.Seekable`:** Uses integer `Tick` + rational `Fps = number | readonly [num, den]` (zero float drift at 29.97 fps), `Viewport.Viewport`, and static `manifest()`.
2. **Single-pass fast path (`manifest()` present and `!manifest.dynamic`):**
   - Reads fonts, images, and grain tiles directly from `timeline.manifest()` without calling `timeline.at` upfront; every frame index `0..N` evaluates `timeline.atFrame(i, fps)` **at most once**. (Fallback path caches evaluated `Scene`s in a bounded LRU keyed by tick so scenes are never thrown away and recomputed.)
   - **Max-zoom image decode size:** Manifest computes each image's decode size as `max` over its visible ticks of `displaySize × cameraZoom × dpr` (preventing blurry camera zoom-ins!).
   - **Static world-space grain seed:** Noise/grain seeds statically in world space (deterministic via `Random` seed) so consecutive identical frames remain eligible for `reuse` and still shots never flicker.
   - Tracks referenced image `href`s directly while walking `scene.marks` (eliminating `Frames.ts:349` SVG substring scanning).
3. **Ping-Pong Zero-Allocation Worker Buffer Pool (`Transferable.Uint8Array`):**
   - Maintain a pool of `K = 2 × workers` preallocated RGBA `Uint8Array` buffers declared with `effect/workers/Transferable` (`Transferable.Uint8Array` + `makeCollector`).
   - Worker transfers a filled buffer to main thread; once the consumer/encoder finishes writing the frame, the release protocol transfers the buffer back to the worker pool!
   - **Target (restated at M4, D3):** `< 64 KB` of new _frame buffer_ a frame in steady state, as
     `Frames.metrics.allocatedBytes` counts it (`framesSteadyStateAllocLaw`). That is a count of frame buffers only, not
     of all allocation: resvg 2.6 hands each frame's pixels out as a copy of its own, and no zero-copy route is planned
     (D3). The whole allocation, measured (§2.5): about **8.5 MB a drawn 1080×1920 frame** in place under WASM (resvg's
     copy, 1.02 × the frame's 8,294,400 bytes), and about **0.15 MB a frame on the main thread** with the pool or the
     native module, whose copy is made in the worker's heap or the native module's memory instead. Those are the
     figures to hold: a change that raises either is a regression.
4. **Scoped resource hygiene & explicit `R`-channel policy:**
   - `Frames.stream` wraps setup in `Stream.unwrapScoped` / `Effect.fn("effect-diagram/Frames/stream")`; `Stream.take(k)` closes pools cleanly with zero leaked fibers (`FiberDiagnostics`).
   - `Frames.stream` requires `Png.Rasterizer | Text.Fonts` in `R`; `Assets` stays optional via `Effect.serviceOption` (`PAT-03`).
   - Emits `effect/Metric` histograms/counters (`frames.render.duration`, `frames.repeat.count`).

### 2.4 Benchmark Dogfooding (`bench/reel.ts`)

Rewrite `bench/reel.ts` strictly on public Layer 1–4 APIs (`Visual`, `Motion`, `Frames`, `Video.Encoder`, `Layers.video()`): `< 10 s` wall-clock for 450 frames @ 1080×1920 RGBA (≤ 22 ms/frame), 50% fewer `timeline.at` evaluations, and `< 64 KB/frame` steady-state new frame buffer (§2.3's counter; the whole allocation is §2.5's).

### 2.5 Measured on v2 (M4, 2026-12-15)

**`bench/reel.ts`, recorded run.** `bun --conditions=@effect-diagram/source bench/reel.ts` (all three rasterizers, the
counting encoder, `--reuse moving`), on `v2/m4-g2` over `d9b23a8a`, Bun 1.4.2, Linux, 32 cores. The box was shared:
three other agent lanes ran their tests on it at the same time (load average 11.1 at the start, 8.9 at the end), so
the wall-clock times are upper bounds, not a quiet machine's. The 15 s reel is 451 frames at 30 fps (the end frame
included), 109 of them repeats; the six photographs took 26.2 s to make, untimed.

| Rasterizer                   | Wall-clock | ms/frame | Scene reads | New frame buffer a frame past frame 16 |
| ---------------------------- | ---------- | -------- | ----------- | -------------------------------------- |
| `layerWasmPool` (31 workers) | 7.53 s     | 16.7     | 451 (1.00)  | 297.9 KB                               |
| `layerNative`                | 13.71 s    | 30.4     | 451 (1.00)  | 0.0 KB                                 |
| `layerWasm` (in place)       | 45.42 s    | 100.7    | 451 (1.00)  | 0.0 KB                                 |

The pool meets `< 10 s` and `≤ 22 ms/frame` even on the shared box; scene reads are one a frame (half of drawing it
twice). The pool's 297.9 KB a frame is about 130 MB of buffers first taken after frame 16, some 16 frames' worth. With
31 workers the pool keeps `2 × workers` = 62 buffers, so that is consistent with its warm-up running past the reel's
16 warm frames on this machine, rather than churn; the reel does not show which.

**Whole allocation a frame.** Measured on Node 24 (where V8 reports it; Bun's `process.memoryUsage` reports no
`arrayBuffers`): golden program 2's reel (91 frames, 1080×1920 RGBA, `reuse` `"none"` and `"exact"` alike) filmed
through `Frames.stream`, each frame released, then `gc()` (`--expose-gc`) after each frame. A frame's allocation is
`heapUsed + arrayBuffers` read before that collection less the same read after the one before; frames 17 to 90 are
counted, drawn frames and repeats alike (a repeat draws nothing).

| Rasterizer                       | Median a frame | Mean a frame (repeats count 0) | `Frames.metrics` a frame |
| -------------------------------- | -------------- | ------------------------------ | ------------------------ |
| `layerWasm` (in place)           | 8.46 MB        | 6.49 MB                        | 0.0 KB                   |
| `layerNative`                    | 0.14 MB        | 0.19 MB                        | 0.0 KB                   |
| `layerWasmPool` (2 Node threads) | 0.14 MB        | 0.18 MB                        | 0.0 KB                   |

The in-place figure is resvg's copy of the pixels out of WASM memory (8,294,400 bytes) plus about 0.15 MB of SVG text
and scene work. The native module's copy is a Rust buffer outside V8's counts, and the pool's is made in a worker's
heap: neither shows here, and each is the same 8.3 MB a frame where it is made. The frame buffers themselves are
reused: `Frames.metrics` counts none. The measure was a one-off script under vitest; it is not yet a bench row.

## 3. Executable Laws (`RenderLaws`)

1. **`framesSinglePassLaw`:** Running `Frames.stream` over a call-counting `Seekable` with `manifest()` invokes evaluation **at most `frameCount` times** (`<= N`, never `2 * N`).
2. **`framesSteadyStateAllocLaw` (P1-12):** Rendering a 100-frame RGBA stream with the ping-pong `Transferable` pool keeps steady-state per-frame allocation `< 64 KB`.
3. **`pngLiteralMatchesSvgVariablesLaw` & `pngNoRegexRectInjectionLaw`:** `colorMode: "literal"` matches `"variables"`, and `Png.write` produces byte-identical output to rasterizing literal SVG with zero duplicate `<rect>` elements.
4. **`pngStrokeScalingParityLaw` (Appendix A #1):** A mark with `strokeScaling: "fixed"` under anisotropic `scale(1, 10)` renders identical stroke thickness in PNG (`resvg` with baked geometry) and browser SVG (`vector-effect="non-scaling-stroke"`).
5. **`rasterizerAndEncoderSwapLaw` (`PAT-20`):** Swapping ~10 LOC custom `Png.Rasterizer` and `Video.Encoder` Layers redirects cleanly; `Png.layerAuto` falls back via `Layer.catchCause`; `Stream.withExecutionPlan` never duplicates already-emitted frames.
6. **`assetBatchAndCrossFrameCacheLaw`:** 20 concurrent lookups + repeated frame lookups for one image `href` invoke the underlying `Assets` backend **exactly once**.
7. **`framesEarlyInterruptCleanupLaw` & `framesReusePixelParityLaw`:** `Stream.take(3)` leaves zero leaked fibers/workers (`FiberDiagnostics`); `reuse: "exact"` (including with static grain enabled!) matches `reuse: "none"` within max channel diff `<= 1`.

## 4. Acceptance Criteria

- [ ] `Video.Encoder` contract + `apps/cli` `Video.layerFfmpeg`, `Png.layerAuto` (`Layer.catchCause`), and `Assets` `RequestResolver.withCache` implemented.
- [ ] Literal `Png.write` + geometry-baked non-scaling strokes + `RcRef` WASM init + `ScopedCache` implemented.
- [ ] Single-pass `Frames.stream` + K=2×workers ping-pong `Transferable.Uint8Array` buffer pool + max-zoom manifest sizing + static grain seed + integer ticks/rational fps implemented.
- [ ] `bench/reel.ts` rewritten and meets `< 10 s` & `< 64 KB/frame` (new frame buffer, §2.3) targets; all 7 `RenderLaws` pass; `bun run ready` passes green. Recorded at M4 (§2.5): 7.53 s with the pool on a shared 32-core box; the counter at 297.9 KB/frame past frame 16 there, from the pool's warm-up.
