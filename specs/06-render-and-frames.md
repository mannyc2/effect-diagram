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
   - **Target:** Steady-state heap allocation `< 64 KB/frame` (down from 8.3 MB/frame / 3.73 GB per 450-frame reel).
4. **Scoped resource hygiene & explicit `R`-channel policy:**
   - `Frames.stream` wraps setup in `Stream.unwrapScoped` / `Effect.fn("effect-diagram/Frames/stream")`; `Stream.take(k)` closes pools cleanly with zero leaked fibers (`FiberDiagnostics`).
   - `Frames.stream` requires `Png.Rasterizer | Text.Fonts` in `R`; `Assets` stays optional via `Effect.serviceOption` (`PAT-03`).
   - Emits `effect/Metric` histograms/counters (`frames.render.duration`, `frames.repeat.count`).

### 2.4 Benchmark Dogfooding (`bench/reel.ts`)

Rewrite `bench/reel.ts` strictly on public Layer 1–4 APIs (`Visual`, `Motion`, `Frames`, `Video.Encoder`, `Layers.video()`): `< 10 s` wall-clock for 450 frames @ 1080×1920 RGBA (≤ 22 ms/frame), 50% fewer `timeline.at` evaluations, and `< 64 KB/frame` steady-state buffer allocation.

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
- [ ] `bench/reel.ts` rewritten and meets `< 10 s` & `< 64 KB/frame` targets; all 7 `RenderLaws` pass; `bun run ready` passes green.
