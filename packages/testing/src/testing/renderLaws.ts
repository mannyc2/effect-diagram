/**
 * `RenderLaws`: what PNG and video output promise, each checked under the program's rasterizer, so a suite of them
 * runs under every provider (`LayerTransparencyLaws.providerSubstitutionLaw`):
 *
 * - `pngLiteralParity`: `Png.write` hands the rasterizer the SVG it wrote and nothing else (its bytes are the
 *   rasterizer's for `Png.literalSvg`), that SVG reads no custom property and lays one backing at most, and it draws
 *   as the scene's SVG with custom properties does (within 1 per channel).
 * - `pngStrokeScalingParity`: a line that keeps its width (`strokeScaling: "fixed"`) under a group that stretches it
 *   ten times down draws as the same line drawn unstretched, though resvg reads no `vector-effect`.
 * - `framesSinglePass`: `Frames.stream` asks a seekable for each frame's scene once at most, with a manifest and
 *   without.
 * - `framesSteadyStateAlloc`: frames released as they are written are drawn into the buffers they gave back: past the
 *   first frames, under 64 KB of new frame buffer a frame, under every session (in place, natively, on workers).
 *   resvg still hands each frame's pixels out as a copy of its own, dropped once copied in: that copy is resvg's, not
 *   a frame buffer, and is not counted.
 * - `framesEarlyInterruptCleanup`: a stream cut after three frames closes its session and leaves no fiber running.
 * - `framesReusePixelParity`: frames that paste their layers (`reuse: "exact"`) are the frames drawn whole, within 1
 *   per channel.
 * - `assetBatchDedup`: twenty lookups of one address at once, and more after, read it once.
 *
 * @stability experimental
 */
import * as Assets from "@effect-diagram/render/Assets"
import * as Frames from "@effect-diagram/render/Frames"
import * as Png from "@effect-diagram/render/Png"
import * as Svg from "@effect-diagram/render/Svg"
import * as Scene from "@effect-diagram/scene/Scene"
import type * as Text from "@effect-diagram/text/Text"
import * as Array from "effect/Array"
import * as Cause from "effect/Cause"
import * as Effect from "effect/Effect"
import * as FiberDiagnostics from "effect/FiberDiagnostics"
import * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import * as Metric from "effect/Metric"
import * as Number from "effect/Number"
import * as Path from "effect/Path"
import * as Stream from "effect/Stream"
import * as String from "effect/String"
import type { LawResult } from "./law.ts"

/** A law's verdict: holds, or the first thing that broke it. */
const verdict = (law: string, broke: string | undefined, counterexample?: unknown): LawResult =>
  broke === undefined
    ? { law, ok: true }
    : { law, ok: false, message: broke, ...(counterexample !== undefined && { counterexample }) }

/** A law that could not run: its failure is the law's. */
const guarded = <E, R>(law: string, run: Effect.Effect<LawResult, E, R>): Effect.Effect<LawResult, never, R> =>
  Effect.catchCause(run, (cause) => Effect.succeed(verdict(law, `it failed: ${Cause.pretty(cause)}`)))

/** An SVG's raw pixels through a session of the program's rasterizer. */
const pixelsOf = (svg: string, scale: number) =>
  Effect.scoped(Effect.gen(function*() {
    const r = yield* Png.Rasterizer
    if (r.session === undefined) return yield* new Png.PngError({ reason: "the rasterizer opens no sessions" })
    const session = yield* r.session({ scale, format: "rgba" })
    return yield* session.render(svg)
  }))

/** The most two pictures' channels differ: none apart is 0, pictures of different sizes are infinitely apart. */
const apart = (a: Png.Raster, b: Png.Raster): number => {
  if (a.width !== b.width || a.height !== b.height || a.data.length !== b.data.length) return Infinity
  let most = 0
  for (let i = 0; i < a.data.length; i++) most = Math.max(most, Math.abs((a.data[i] ?? 0) - (b.data[i] ?? 0)))
  return most
}

const sameBytes = (a: Uint8Array, b: Uint8Array): boolean => a.length === b.length && a.every((v, i) => v === b[i])

const STYLE = /(<style\b[^>]*>)([\s\S]*?)(<\/style>)/gi

/**
 * The oracle the law checks the literal SVG against: the SVG with custom properties, each `var(--ed-x)` inside its
 * `<style>` read as the value the style declares, as a renderer that reads custom properties sees it (resvg reads
 * none). The writers never do this: it is the law's own reading.
 */
const resolveVariables = (svg: string): string => {
  const values = new Map<string, string>()
  for (const [, , css = ""] of String.matchAll(svg, STYLE)) {
    for (const [, k = "", v = ""] of String.matchAll(css, /--(ed-[\w-]+):([^;}]+)/g)) {
      if (!values.has(k)) values.set(k, v)
    }
  }
  /* oxlint-disable effecttsgo/prefer-effect-string */
  return svg.replace(
    STYLE,
    (_, open: string, css: string, close: string) =>
      `${open}${css.replace(/var\(--(ed-[\w-]+)\)/g, (all, k: string) => values.get(k) ?? all)}${close}`
  )
  /* oxlint-enable effecttsgo/prefer-effect-string */
}

/** How many backings an SVG lays behind its marks. */
const backings = (svg: string): number => String.split(svg, `<rect width="100%" height="100%"`).length - 1

/**
 * `Png.write`'s bytes are the rasterizer's for `Png.literalSvg` with the scene's faces (`Png.faces`): nothing rewrites
 * the SVG it wrote. That SVG reads no custom property and lays one backing at most, and it draws as the scene's SVG
 * with custom properties does, within 1 per channel. For a scene with no pictures and no line that keeps its width.
 */
export const pngLiteralParity = (
  scene: Scene.Scene,
  options?: { readonly scale?: number | undefined; readonly scheme?: "light" | "dark" | undefined }
): Effect.Effect<LawResult, never, Png.Rasterizer | Text.Fonts> =>
  guarded(
    "pngLiteralParity",
    Effect.gen(function*() {
      const law = "pngLiteralParity"
      const scale = options?.scale ?? 1
      const scheme = options?.scheme ?? "light"
      const literal = Png.literalSvg(scene, { scheme }, () => undefined)
      if (String.includes(literal, "var(")) return verdict(law, "the literal SVG reads a custom property", literal)
      if (backings(literal) > 1) return verdict(law, `the literal SVG lays ${backings(literal)} backings`, literal)
      const r = yield* Png.Rasterizer
      const written = yield* Png.write(scene, { scale, scheme })
      const direct = yield* r.rasterize(literal, { scale, fonts: yield* Png.faces(scene) })
      if (!sameBytes(written, direct)) return verdict(law, "Png.write's bytes are not the literal SVG's")
      const variables = Svg.write(scene, { scheme, font: "none", background: "canvas" })
      const diff = apart(yield* pixelsOf(literal, scale), yield* pixelsOf(resolveVariables(variables), scale))
      return verdict(law, diff <= 1 ? undefined : `literal and custom-property colours differ by ${diff}`)
    })
  )

/** A 200 by 200 scene of one black line across, 2 px wide, maybe in a group that stretches it ten times down. */
const lineScene = (stretched: boolean, scaling: "scale" | "fixed"): Scene.Scene => {
  const y = stretched ? 10 : 100
  const line: Scene.Mark = {
    _tag: "Path",
    id: "line",
    role: "edge",
    outline: Scene.polyline([{ x: 20, y }, { x: 180, y }]),
    paint: { stroke: "#000", strokeWidth: 2, strokeScaling: scaling },
    ...(stretched && { group: "g" })
  }
  return {
    ...Scene.empty(200, 200),
    marks: [line],
    ...(stretched && { groups: [{ id: "g", transform: [1, 0, 0, 10, 0, 0] as const }] })
  }
}

/** The rows of a picture with any dark pixel in its middle column. */
const inkedRows = (r: Png.Raster): number => {
  let rows = 0
  const x = Math.floor(r.width / 2)
  for (let y = 0; y < r.height; y++) if ((r.data[(y * r.width + x) * 4] ?? 255) < 128) rows++
  return rows
}

/**
 * A line that keeps its width (`strokeScaling: "fixed"`) under a group that stretches it ten times down draws as the
 * same line drawn unstretched, within 1 per channel, in the SVG `Png.write` hands the rasterizer; and the same line
 * that scales with its group is ten times thicker, so the law can tell.
 */
export const pngStrokeScalingParity = (
  scale = 1
): Effect.Effect<LawResult, never, Png.Rasterizer> =>
  guarded(
    "pngStrokeScalingParity",
    Effect.gen(function*() {
      const law = "pngStrokeScalingParity"
      const draw = (scene: Scene.Scene) => pixelsOf(Png.literalSvg(scene, undefined, () => undefined), scale)
      const fixed = yield* draw(lineScene(true, "fixed"))
      const plain = yield* draw(lineScene(false, "scale"))
      const scaled = yield* draw(lineScene(true, "scale"))
      const diff = apart(fixed, plain)
      if (diff > 1) return verdict(law, `the fixed line differs from the plain one by ${diff}`, inkedRows(fixed))
      return verdict(
        law,
        inkedRows(scaled) >= 8 * inkedRows(plain) ? undefined : "a scaling line is not thicker: the law cannot tell"
      )
    })
  )

/** A seekable over `scenes`, one a frame at 30 fps, counting each time a scene is asked for. */
const counting = (scenes: ReadonlyArray<Scene.Scene>, manifest: boolean) => {
  const asked = { count: 0 }
  const at = (i: number): Scene.Scene => {
    asked.count++
    return scenes[Number.clamp(i, { minimum: 0, maximum: scenes.length - 1 })] ?? Scene.empty(1, 1)
  }
  const seekable: Frames.Seekable = {
    durationMs: ((scenes.length - 1) * 1000) / 30,
    sample: (time) => at(Math.round((time * 30) / 1000)),
    atFrame: (frame) => at(frame),
    ...(manifest && { manifest: () => Scene.manifestOf(scenes) })
  }
  return { asked, seekable }
}

/**
 * `Frames.stream` asks a seekable for each frame's scene once at most: never more often than it has frames, with a
 * manifest (read before the first frame, never a scene) and without one (read through once, its scenes kept).
 */
export const framesSinglePass = (
  scenes: ReadonlyArray<Scene.Scene>
): Effect.Effect<LawResult, never, Png.Rasterizer | Text.Fonts> =>
  guarded(
    "framesSinglePass",
    Effect.gen(function*() {
      for (const manifest of [true, false]) {
        const { asked, seekable } = counting(scenes, manifest)
        const n = Frames.times(seekable, 30).length
        yield* Stream.runDrain(Frames.stream(seekable, { fps: 30, reuse: "none" }))
        if (asked.count > n) {
          return verdict(
            "framesSinglePass",
            `${asked.count} scenes asked for ${n} frames ${manifest ? "with" : "without"} a manifest`
          )
        }
      }
      return verdict("framesSinglePass", undefined)
    })
  )

/** The largest new frame buffer a frame may take in steady state: 64 KB. */
const STEADY = 64 * 1024

/**
 * Frames released as they are written are drawn into the buffers they gave back: past the first `warm` frames (10),
 * each frame of `scenes` (each unlike the one before, so none repeats) takes under 64 KB of new frame buffer, as
 * `Frames.metrics.allocatedBytes` counts it.
 */
export const framesSteadyStateAlloc = (
  scenes: ReadonlyArray<Scene.Scene>,
  warm = 10
): Effect.Effect<LawResult, never, Png.Rasterizer | Text.Fonts> =>
  guarded(
    "framesSteadyStateAlloc",
    Effect.gen(function*() {
      const { seekable } = counting(scenes, true)
      const read = Effect.map(Metric.value(Frames.metrics.allocatedBytes), (s) => s.count)
      let atWarm = 0
      let frames = 0
      const start = yield* read
      yield* Frames.stream(seekable, { fps: 30, format: "rgba", reuse: "none" }).pipe(
        Stream.runForEach((f) =>
          Effect.gen(function*() {
            frames++
            if (f.index === warm) atWarm = yield* read
            yield* f.release
          })
        )
      )
      const steady = ((yield* read) - (atWarm || start)) / Math.max(1, frames - warm)
      return verdict(
        "framesSteadyStateAlloc",
        steady < STEADY ? undefined : `${Math.round(steady / 1024)} KB of new frame buffer a frame past frame ${warm}`,
        steady
      )
    })
  )

/**
 * A stream cut after three frames (`Stream.take(3)`) closes its session (the rasterizer's sessions are counted as they
 * open and close) and leaves no fiber of its own running (`FiberDiagnostics`).
 */
export const framesEarlyInterruptCleanup = (
  scenes: ReadonlyArray<Scene.Scene>
): Effect.Effect<LawResult, never, Png.Rasterizer | Text.Fonts> =>
  guarded(
    "framesEarlyInterruptCleanup",
    Effect.gen(function*() {
      const r = yield* Png.Rasterizer
      const open = { now: 0, ever: 0 }
      const session = r.session
      const counted = Png.Rasterizer.of({
        rasterize: r.rasterize,
        session: session === undefined ? undefined : (options) =>
          Effect.acquireRelease(
            Effect.sync(() => {
              open.now++
              open.ever++
            }),
            () =>
              Effect.sync(() => {
                open.now--
              })
          ).pipe(Effect.andThen(session(options)))
      })
      const { seekable } = counting(scenes, true)
      // @effect-diagnostics-next-line experimentalApiUsage:off -- the one way to see fibers a cut stream left running
      const diagnostics = yield* FiberDiagnostics.make()
      const taken = yield* Frames.stream(seekable, { fps: 30 }).pipe(
        Stream.take(3),
        Stream.runCollect,
        Effect.provideService(Png.Rasterizer, counted),
        // @effect-diagnostics-next-line experimentalApiUsage:off -- FiberDiagnostics is installed as a supervisor
        Effect.withSupervisor(diagnostics)
      )
      // @effect-diagnostics-next-line experimentalApiUsage:off -- finishing fibers get their turns before the count
      yield* FiberDiagnostics.settle(diagnostics)
      // @effect-diagnostics-next-line experimentalApiUsage:off -- the fibers the region left running
      const live = yield* FiberDiagnostics.snapshot(diagnostics)
      const broke = taken.length !== 3
        ? `${taken.length} frames taken, not 3`
        : open.now !== 0
        ? `${open.now} sessions left open`
        : live.length > 0
        ? `${live.length} fibers left running`
        : session !== undefined && open.ever === 0
        ? "no session opened: the law did not see one close"
        : undefined
      return verdict("framesEarlyInterruptCleanup", broke)
    })
  )

/**
 * Frames that paste their layers where they move by whole pixels (`reuse: "exact"`) are the frames drawn whole
 * (`reuse: "none"`), within 1 per channel, frame by frame.
 */
export const framesReusePixelParity = (
  timeline: Frames.Seekable,
  options?: Omit<Frames.Options, "reuse" | "format">
): Effect.Effect<LawResult, never, Png.Rasterizer | Text.Fonts> =>
  guarded(
    "framesReusePixelParity",
    Effect.gen(function*() {
      const collect = (reuse: "exact" | "none") =>
        Effect.map(
          Stream.runCollect(Frames.stream(timeline, { ...options, format: "rgba", reuse })),
          // Each frame's bytes copied, so no buffer is shared between the two runs.
          Array.map((f) => ({ width: f.width, height: f.height, data: Uint8Array.from(f.data) }))
        )
      const exact = yield* collect("exact")
      const whole = yield* collect("none")
      if (exact.length !== whole.length) {
        return verdict("framesReusePixelParity", `${exact.length} frames pasted, ${whole.length} drawn whole`)
      }
      for (const [i, frame] of exact.entries()) {
        const other = whole[i]
        const diff = other === undefined ? Infinity : apart(frame, other)
        if (diff > 1) return verdict("framesReusePixelParity", `frame ${i} differs by ${diff}`, i)
      }
      return verdict("framesReusePixelParity", undefined)
    })
  )

/** A picture's first bytes: enough to read as a PNG by its signature. */
const PICTURE = /*#__PURE__*/ Uint8Array.from(
  { length: 32 },
  (_, i) => [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a][i] ?? 0
)

/**
 * Twenty lookups of one address at once, and five more after (a later frame's), read the file behind it once:
 * `Assets.layerFiles` over a file system that counts its reads.
 */
export const assetBatchDedup: Effect.Effect<LawResult> = /*#__PURE__*/ guarded(
  "assetBatchDedup",
  /*#__PURE__*/ Effect.gen(function*() {
    const reads = { count: 0 }
    const files = FileSystem.layerNoop({
      readFile: () => Effect.sync(() => (reads.count++, PICTURE)),
      realPath: (path) => Effect.succeed(path)
    })
    const lookups = Effect.gen(function*() {
      const assets = yield* Assets.Assets
      yield* Effect.forEach(Array.range(1, 20), () => assets.resolve("photo.png"), { concurrency: 20 })
      for (let i = 0; i < 5; i++) yield* assets.resolve("photo.png")
    })
    yield* lookups.pipe(
      // @effect-diagnostics-next-line strictEffectProvide:off -- the counting file system is the law's own
      Effect.provide(Assets.layerFiles("/pictures").pipe(Layer.provide(Layer.merge(files, Path.layer))))
    )
    return verdict(
      "assetBatchDedup",
      reads.count === 1 ? undefined : `the file was read ${reads.count} times`,
      reads.count
    )
  })
)
