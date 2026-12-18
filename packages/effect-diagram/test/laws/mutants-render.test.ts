/**
 * Each of `RenderLaws` fails on a bug planted in what it checks, and holds once it is taken out: the module the law
 * reads (`Png`, `Frames`, `Assets`) is the real one but for the one export the mutant names, which the test switches
 * on for the law's run alone. So a render law that passes everything cannot hide here; each logs its counterexample.
 */
import * as BunFileSystem from "@effect/platform-bun/BunFileSystem"
import { expect, layer } from "@effect/vitest"
import type * as Frames from "effect-diagram/Frames"
import * as Look from "effect-diagram/Look"
import * as Png from "effect-diagram/Png"
import * as Scene from "effect-diagram/Scene"
import * as Testing from "effect-diagram/testing"
import * as Text from "effect-diagram/Text"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import type * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import * as Path from "effect/Path"
import { vi } from "vitest"

const { RenderLaws } = Testing

/** The mutant planted: none when empty. */
const mutant = vi.hoisted(() => ({ on: "" }))

/**
 * `Png`'s mutants: `literalSvg` that forgets the literal colours (its SVG reads `var(--ed-*)`, which resvg cannot),
 * `literalSvg` that skips the rewrite of lines that keep their width (left to `vector-effect`, which resvg ignores),
 * and `write` that draws every scene in the light scheme, whatever scheme it is asked for.
 */
vi.mock(import("@effect-diagram/render/Png"), async (importOriginal) => {
  const real = await importOriginal()
  const Svg = await import("@effect-diagram/render/Svg")
  const Scene = await import("@effect-diagram/scene/Scene")
  const { dual } = await import("effect/Function")
  const literalSvg: typeof real.literalSvg = (scene, options, named) =>
    mutant.on === "variables"
      ? Svg.write(scene, { scheme: options?.scheme ?? "light", font: "none", background: "canvas", images: named })
      : mutant.on === "vector-effect"
      ? Svg.write(scene, { scheme: "light", colorMode: "literal", font: "none", background: "#fff", images: named })
      : real.literalSvg(scene, options, named)
  const write: typeof real.write = dual(
    (args) => Scene.isScene(args[0]),
    (scene: Scene.Scene, options?: Png.WriteOptions) =>
      real.write(scene, mutant.on === "light-only" ? { ...options, scheme: "light" } : options)
  )
  return { ...real, literalSvg, write }
})

/**
 * `Frames`' mutants, each on `stream`: it reads each frame's scene twice (once to diff, once to draw); it hands out
 * frames whose `release` gives nothing back; it opens its session in a scope of its own that it never closes; and,
 * pasting layers exactly, it takes a frame whose layers rest for a repeat though the camera panned, carrying the first
 * frame's bytes.
 */
vi.mock(import("@effect-diagram/render/Frames"), async (importOriginal) => {
  const real = await importOriginal()
  const Png = await import("@effect-diagram/render/Png")
  const { dual } = await import("effect/Function")
  const Effect = await import("effect/Effect")
  const Scope = await import("effect/Scope")
  const Stream = await import("effect/Stream")
  const twice = (t: Frames.Seekable): Frames.Seekable => {
    const atFrame = t.atFrame
    return {
      ...t,
      sample: (ms) => (t.sample(ms), t.sample(ms)),
      ...(atFrame !== undefined && { atFrame: (frame, fps) => (atFrame(frame, fps), atFrame(frame, fps)) })
    }
  }
  const leaked = (t: Frames.Seekable, options: Frames.Options | undefined) =>
    Stream.unwrap(Effect.gen(function*() {
      const r = yield* Png.Rasterizer
      const scope = yield* Scope.make()
      const open = r.session
      const kept = Png.Rasterizer.of({
        rasterize: r.rasterize,
        session: open === undefined ? undefined : (o) => open(o).pipe(Scope.provide(scope))
      })
      return real.stream(t, options).pipe(Stream.provideService(Png.Rasterizer, kept))
    }))
  const stale = (t: Frames.Seekable, options: Frames.Options | undefined) =>
    real.stream(t, options).pipe(
      Stream.mapAccum((): Uint8Array | undefined => undefined, (first, f) => {
        const kept = first ?? Uint8Array.from(f.data)
        return [kept, [first === undefined ? f : { ...f, data: Uint8Array.from(kept), repeat: true }]] as const
      })
    )
  const stream: typeof real.stream = dual(
    (args) => real.isSeekable(args[0]),
    (t: Frames.Seekable, options?: Frames.Options) => {
      switch (mutant.on) {
        case "twice":
          return real.stream(twice(t), options)
        case "unreleased":
          return real.stream(t, options).pipe(Stream.map((f) => ({ ...f, release: Effect.void })))
        case "leaked-session":
          return leaked(t, options)
        case "stale-layer":
          return options?.reuse === "exact" ? stale(t, options) : real.stream(t, options)
        default:
          return real.stream(t, options)
      }
    }
  )
  return { ...real, stream }
})

/** `Assets`' mutant: `layerFiles` that builds its cache afresh for each lookup, so no two lookups share a read. */
vi.mock(import("@effect-diagram/render/Assets"), async (importOriginal) => {
  const real = await importOriginal()
  const Context = await import("effect/Context")
  const Effect = await import("effect/Effect")
  const Layer = await import("effect/Layer")
  const layerFiles: typeof real.layerFiles = (root) =>
    mutant.on !== "uncached" ? real.layerFiles(root) : Layer.effect(
      real.Assets,
      Effect.map(Effect.context<FileSystem.FileSystem | Path.Path>(), (around) => {
        const fresh = Effect.map(Layer.build(real.layerFiles(root)), (built) => Context.get(built, real.Assets))
        return real.Assets.of({
          resolve: (href) =>
            Effect.scoped(Effect.flatMap(fresh, (a) => a.resolve(href))).pipe(Effect.provideContext(around)),
          probe: (href) =>
            Effect.scoped(Effect.flatMap(fresh, (a) => a.probe(href))).pipe(Effect.provideContext(around))
        })
      })
    )
  return { ...real, layerFiles }
})

const platform = Layer.merge(BunFileSystem.layer, Path.layer)

/** A card in the standard look, moved `x` px right: a filled box with a line round it, and a dot. */
const card = (x = 0): Scene.Scene =>
  Scene.repaint({
    ...Scene.empty(160, 120),
    type: "test",
    title: "card",
    description: "a card",
    marks: [
      {
        _tag: "Rect",
        id: "box",
        role: "node",
        x: 20 + x,
        y: 20,
        width: 90,
        height: 60,
        radius: 8,
        paint: { fill: "accent", stroke: "text", strokeWidth: 2 }
      },
      { _tag: "Ellipse", id: "dot", role: "node", cx: 130, cy: 90, rx: 12, ry: 12, paint: { fill: "muted" } }
    ]
  }, Look.standard)

/** Frames that each move the card a pixel: none repeats the one before. */
const moving = (n: number): ReadonlyArray<Scene.Scene> => Array.map(Array.range(0, n - 1), (i) => card(i))

/** A card in a layer with a shadow, the camera panning over it two whole pixels a frame, for four frames. */
const reel = {
  durationMs: (3 * 1000) / 30,
  sample: (time: number): Scene.Scene => ({
    ...Scene.empty(120, 90),
    defs: { effects: { lift: { _tag: "Shadow", dx: 0, dy: 3, blur: 4, color: "#000" } } },
    groups: [{ id: "card", effect: ["lift"] }],
    camera: [1, 0, 0, 1, -2 * Math.round((time * 30) / 1000), 0],
    marks: [
      {
        _tag: "Rect",
        id: "paper",
        role: "node",
        group: "card",
        x: 20,
        y: 15,
        width: 70,
        height: 60,
        paint: { fill: "#4a7" }
      }
    ]
  }),
  viewport: undefined
}

/** Runs `law` with `name` planted, taking it out after however the law ends. */
const planted = <A, E, R>(name: string, law: Effect.Effect<A, E, R>) =>
  Effect.suspend(() => {
    mutant.on = name
    return law
  }).pipe(Effect.ensuring(Effect.sync(() => {
    mutant.on = ""
  })))

/** The law holds as it is, and fails with `why` in its message once `name` is planted. */
const rejects = <R>(name: string, law: Effect.Effect<Testing.LawResult, never, R>, why: string) =>
  Effect.gen(function*() {
    const clean = yield* law
    expect(clean, clean.message).toEqual({ law: clean.law, ok: true })
    const result = yield* planted(name, law)
    // it.effect silences Effect's logger; whoever reruns `bun run laws` reads the counterexample here.
    // @effect-diagnostics-next-line globalConsoleInEffect:off
    console.log(`${result.law} fails on ${name}: ${result.message}`)
    expect(result.ok).toBe(false)
    expect(result.message).toContain(why)
  })

layer(Layer.merge(Png.layerNative.pipe(Layer.provide(platform)), Text.layerFontsBuiltin))(
  "each render law fails on a planted mutation",
  (it) => {
    it.effect("pngLiteralParity: a literal SVG that keeps its custom properties", () =>
      rejects("variables", RenderLaws.pngLiteralParity(card()), "the literal SVG reads a custom property"))

    it.effect("pngLiteralParity: a Png.write that draws the light scheme when asked for the dark", () =>
      rejects(
        "light-only",
        RenderLaws.pngLiteralParity(card(), { scheme: "dark" }),
        "Png.write's bytes are not the literal SVG's"
      ))

    it.effect("pngStrokeScalingParity: a literal SVG that leaves a fixed line to vector-effect", () =>
      rejects("vector-effect", RenderLaws.pngStrokeScalingParity(), "the fixed line differs from the plain one by"))

    it.effect("framesSinglePass: a stream that reads each frame's scene twice", () =>
      rejects("twice", RenderLaws.framesSinglePass(moving(4)), "scenes asked for 4 frames with a manifest"))

    it.effect("framesSteadyStateAlloc: frames whose release gives no buffer back", () =>
      rejects("unreleased", RenderLaws.framesSteadyStateAlloc(moving(16), 4), "KB of new frame buffer a frame"))

    it.effect("framesEarlyInterruptCleanup: a stream whose session outlives it", () =>
      rejects("leaked-session", RenderLaws.framesEarlyInterruptCleanup(moving(5)), "1 sessions left open"))

    it.effect("framesReusePixelParity: exact reuse that takes a camera pan for a repeat", () =>
      rejects("stale-layer", RenderLaws.framesReusePixelParity(reel), "frame 1 differs by"))

    it.effect("assetBatchDedup: a file layer whose cache is made afresh for each lookup", () =>
      rejects("uncached", RenderLaws.assetBatchDedup, "the file was read 25 times"))
  }
)
