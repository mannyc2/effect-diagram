/**
 * The frames of a video: a seekable timeline (a `Motion` timeline or a `Transition` as it is, or anything with a
 * `durationMs` and a `sample`) drawn
 * at a fixed rate through a `Png.Rasterizer` session, each frame raw RGBA (for `ffmpeg -f rawvideo -pix_fmt rgba`)
 * or PNG, in order. Frame `i` is tick `i` at the rate (`Units.Fps`: a whole number, or a ratio such as `[30000, 1001]`),
 * at `i × 1000 × den / num` ms, worked out from the tick each time, so no error builds up; the last is the end
 * itself, as `Motion.frames` plays them. A seekable that counts frames itself (`atFrame`) is asked by tick.
 *
 * Before the first frame, what every frame needs is known once (`Scene.Manifest`), for what the session takes once:
 * - Pictures: each address read once through `Assets`, and scaled down once to the most pixels any frame draws it at,
 *   its camera's zoom included (with a quarter to spare), in halves so that a photograph keeps its detail; the session
 *   holds their bytes, and no frame carries a picture as text.
 * - Faces: each face the text names, inlined once through `Text.Fonts`; those resvg reads (TrueType, OpenType) are
 *   given to the session, and the default face is always there.
 * - Grain: the noise of each grain drawn once, as a seamless tile that the frames repeat. A grain's seed is its
 *   effect's own (`Scene.Defs`), fixed in the drawing's space, never drawn afresh per frame, so a still shot does not
 *   flicker and a frame like the one before stays one to reuse.
 *
 * A seekable that gives its `manifest` is read once per frame, as each frame is drawn, and never before: each tick is
 * asked for at most once. One without is read once through before the first frame, its scenes kept for the drawing
 * (up to 1,024 of them; a longer video reads the rest again).
 *
 * Then each frame's scene is written with literal colours (as `Svg.write` does with `colorMode: "literal"` and no
 * faces), on its `background` (the timeline's viewport's backdrop, else the canvas; `"transparent"` gives an alpha
 * channel), and drawn. Its lines that keep their width (`strokeScaling: "fixed"`), and what is faded, clipped, filtered
 * or blended far past the canvas's end, are written so that resvg keeps them. A frame whose scene, or whose SVG, is the
 * one before's is not drawn again: it carries that frame's bytes, marked `repeat`. A drawing is handed the pictures its
 * SVG names, noted as it is written. With no session, frames are drawn one by one as PNG.
 *
 * Each frame's `release` gives its buffer back once its bytes are written out (an encoder's pipe, a file): raw frames
 * are then drawn into the buffers released frames gave back, up to two per frame the session draws at once, which a
 * session on workers hands over and back without a copy (`Png.layerWasmPool`). A frame not released keeps its
 * buffer, and the next is drawn into a new one. Nothing may read a frame's `data` after its `release`.
 *
 * Layers are drawn once (`reuse`): a top-level group that holds effects or pictures, whose blends fall inside its own
 * effects, is drawn into a picture at the map one frame draws it at, and pasted by each frame that draws it again: in
 * place where it has only moved by whole pixels (the camera moves by whole pixels, so a pan keeps it exact), scaled
 * and turned while it moves, and drawn exactly wherever it rests. A layer off the canvas is not drawn at all.
 *
 * The stream records `frames.render.duration` (ms a drawn frame took), `frames.repeat.count` (frames that repeat the
 * one before) and `frames.buffer.allocated.bytes` (bytes of frames drawn into a new buffer, not one given back) as
 * `effect/Metric`s (`metrics`). The stream is one span, `effect-diagram/Frames/stream`, over its setup and its frames:
 * what it was asked, what drew it, and the frames, layers and bytes it drew.
 *
 * @stability unstable
 * @since 1.0.0
 */
import * as Scene from "@effect-diagram/scene/Scene"
import * as Units from "@effect-diagram/scene/Units"
import type * as Viewport from "@effect-diagram/scene/Viewport"
import type * as Text from "@effect-diagram/text/Text"
import * as Array from "effect/Array"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import { dual } from "effect/Function"
import * as Metric from "effect/Metric"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as Stream from "effect/Stream"
import * as Tracer from "effect/Tracer"
import { facesOf, fontKey } from "./internal/render/faces.ts"
import { forResvg } from "./internal/render/forResvg.ts"
import { drawIn, oneByOne, picturesFor, tilesFor } from "./internal/render/frameSetup.ts"
import * as Layers from "./internal/render/layers.ts"
import { leases } from "./internal/render/lease.ts"
import type { Lease } from "./internal/render/lease.ts"
import { badScale } from "./internal/render/rasterizer.ts"
import { writeNear } from "./internal/svg/writer.ts"
import * as Png from "./Png.ts"
import * as Svg from "./Svg.ts"

/**
 * What can be filmed: a length in ms (`durationMs`), perhaps a fixed viewport, and the scene at any ms in it
 * (`sample`); perhaps the scene at a tick of a rate (`atFrame`, asked instead of `sample`), and what every frame needs
 * (`manifest`, so no frame is read before it is drawn). A `Motion` timeline and a `Transition` are seekables as they
 * are.
 */
export interface Seekable {
  readonly durationMs: number
  readonly viewport?: Viewport.Viewport | undefined
  readonly sample: (ms: number) => Scene.Scene
  /** The scene at a frame of a rate: `frame` is a whole tick, 0 the first. */
  readonly atFrame?: ((frame: number, fps: Units.Fps) => Scene.Scene) | undefined
  readonly manifest?: (() => Scene.Manifest) | undefined
}

/**
 * Whether a value is something to film: a length in ms (`durationMs`) and the scene at an ms (`sample`). Total: any
 * value may be asked; options never hold a seek.
 */
export const isSeekable = (u: unknown): u is Seekable =>
  Predicate.hasProperty(u, "sample") && Predicate.isFunction(u.sample) && Predicate.hasProperty(u, "durationMs") &&
  Predicate.isNumber(u.durationMs)

export interface Options {
  /** Frames a second (30): a whole number, or a ratio (`[30000, 1001]`). */
  readonly fps?: Units.Fps | undefined
  /** Device pixels per CSS pixel (1): a 1080 by 1920 frame at 1 is 1080 by 1920 pixels. */
  readonly scale?: number | undefined
  /** Raw pixels (`"rgba"`, the default: 4 bytes a pixel, row by row, straight alpha) or PNG. */
  readonly format?: Png.Format | undefined
  /** Whose colours the frames take: the light scheme's unless `"dark"`. */
  readonly scheme?: "light" | "dark" | undefined
  /** What shows behind the marks: the timeline's viewport's backdrop unless given, else the canvas. */
  readonly background?: "canvas" | "transparent" | (string & {}) | undefined
  /**
   * How frames reuse what they drew. A layer is a top-level group that holds effects or pictures (a polaroid and its
   * shadow): drawn once into a picture, which the frames that draw it again paste instead.
   * - `"moving"` (the default): pasted as it moves, scaled and turned; drawn exactly in each frame where it rests.
   * - `"exact"`: pasted only where it draws the same pixels, moved by whole pixels; drawn afresh otherwise.
   * - `"none"`: every frame drawn whole, the camera where the timeline puts it.
   *
   * Unless `"none"`, the camera is moved by whole device pixels, so a layer it pans over stays exact.
   */
  readonly reuse?: "moving" | "exact" | "none" | undefined
}

/**
 * One frame: its place and time, its size in device pixels, and its bytes; `repeat` when the frame before drew it.
 * `release` gives its buffer back for a later frame once its bytes are written out; nothing may read `data` after.
 */
export interface Frame {
  readonly index: number
  readonly timeMs: number
  readonly width: number
  readonly height: number
  readonly data: Uint8Array
  readonly repeat: boolean
  readonly release: Effect.Effect<void>
}

/** What the stream records as it draws. */
export const metrics = {
  /** How long each drawn frame took, in ms. */
  renderDuration: /*#__PURE__*/ Metric.histogram("frames.render.duration", {
    description: "ms each drawn frame took, from its SVG to its bytes",
    boundaries: /*#__PURE__*/ Metric.exponentialBoundaries({ start: 1, factor: 2, count: 12 })
  }),
  /** Frames that repeat the one before, drawn not again. */
  repeats: /*#__PURE__*/ Metric.counter("frames.repeat.count", {
    description: "frames that carry the frame before's bytes",
    incremental: true
  }),
  /** Bytes of frames drawn into a new buffer rather than one a released frame gave back. */
  allocatedBytes: /*#__PURE__*/ Metric.counter("frames.buffer.allocated.bytes", {
    description: "bytes of frames drawn into a buffer of their own, not one given back",
    incremental: true
  })
} as const

const DEFAULT_FPS = 30

/** A rate as given when it is one, else the default (30). */
const rateOf = (fps: Units.Fps | undefined): Units.Fps =>
  fps === undefined ? DEFAULT_FPS : Option.getOrElse(Units.fpsRatio(fps), () => [DEFAULT_FPS, 1] as const)

/**
 * The time of every frame: tick `i` (at `Units.frameTime`, worked out from the tick so no error builds up) up to the
 * end, and the end itself last, as `Motion.frames` plays them: `Units.frameCount` frames.
 */
export const times: {
  (fps?: Units.Fps): (timeline: Seekable) => ReadonlyArray<number>
  (timeline: Seekable, fps?: Units.Fps): ReadonlyArray<number>
} = /*#__PURE__*/ dual(
  (args) => isSeekable(args[0]),
  (timeline: Seekable, fps?: Units.Fps): ReadonlyArray<number> => {
    const rate = rateOf(fps)
    const duration = Number.isFinite(timeline.durationMs) && timeline.durationMs > 0 ? timeline.durationMs : 0
    return Array.makeBy(Units.frameCount(duration, rate), (i) => Math.min(Units.frameTime(i, rate), duration))
  }
)

/** A picture's bytes: those of one read, or of a sprite, drawn by the first that needs it. */
type Picture = Effect.Effect<Uint8Array, Png.PngError>

/** A scene as written: its SVG, and the pictures it names, by address. */
interface Written {
  readonly svg: string
  readonly pictures: ReadonlyMap<string, Picture>
}

/** A frame to draw, or one that repeats the frame before (nothing written). */
interface Due {
  readonly index: number
  readonly time: number
  readonly written: Written | undefined
}

/** A frame as drawn, or as due again (a repeat). */
interface Rendered {
  readonly due: Due
  readonly raster: Png.Raster | undefined
}

/** How each drawing is written: literal colours, no faces (the session holds them), grain by address. */
const svgOptionsFor = (
  timeline: Seekable,
  options: Options | undefined,
  tiles: ReadonlyMap<string, string>
): Svg.Options => ({
  colorMode: "literal",
  font: "none",
  scheme: options?.scheme ?? "light",
  background: options?.background ?? timeline.viewport?.backdrop ?? "canvas",
  noise: (size, seed) => tiles.get(`${size} ${seed}`),
  idPrefix: "f-"
})

/**
 * A scene as resvg is handed it at `scale` (or, for `whole`, all of it, whatever its canvas shows), its pictures by
 * address, and those of `pictures` it names noted as it is written.
 */
const writer =
  (pictures: ReadonlyMap<string, readonly [address: string, picture: Picture]>, options: Svg.Options, scale: number) =>
  (scene: Scene.Scene, background = options.background, whole = false): Written => {
    const named = new Map<string, Picture>()
    const images = (href: string): string | undefined => {
      const [address, picture] = pictures.get(href) ?? []
      if (address !== undefined && picture !== undefined) named.set(address, picture)
      return address
    }
    const given = { ...options, background, images }
    return { svg: whole ? Svg.write(scene, given) : writeNear(scene, given, scale), pictures: named }
  }

/** A frame's scene as the timeline gives it, as it is drawn (its camera on whole pixels), and its layers. */
interface Read {
  readonly given: Scene.Scene
  readonly scene: Scene.Scene
  readonly layers: ReadonlyArray<Layers.Layer>
}

/** How many scenes a seekable with no manifest keeps from its read-through for the drawing. */
const KEPT_SCENES = 1024

/** A rate in frames a second. */
const perSecond = (rate: Units.Fps): number => (typeof rate === "number" ? rate : rate[0] / rate[1])

/**
 * The frames of `timeline`, in order, each drawn by the program's rasterizer through one session (several at once
 * when the session draws several), its pictures, faces and grain set up once before the first, and its layers drawn
 * once and pasted (`reuse`). The stream's span says what it was asked, what it was drawn with and what it drew.
 */
const open = /*#__PURE__*/ Effect.fnUntraced(function*(timeline: Seekable, options?: Options) {
  const r = yield* Png.Rasterizer
  const scale = options?.scale ?? 1
  const format = options?.format ?? "rgba"
  const reuse = options?.reuse ?? "moving"
  const rate = rateOf(options?.fps)
  const at = times(timeline, options?.fps)
  yield* Effect.annotateCurrentSpan({ frames: at.length, fps: perSecond(rate), scale, format, reuse })
  const invalid = badScale(scale)
  if (invalid !== undefined) return yield* invalid
  if (r.session === undefined && format === "rgba") {
    return yield* new Png.PngError({ reason: "this rasterizer opens no sessions, so it draws PNG frames only" })
  }
  // The last frame's tick can fall past the end: it shows the end itself (its overlays still on), as `times` says.
  const evaluate = (i: number): Scene.Scene =>
    timeline.atFrame === undefined || (at[i] ?? 0) < Units.frameTime(i, rate)
      ? timeline.sample(at[i] ?? 0)
      : timeline.atFrame(i, rate)
  // The scenes a seekable with no manifest was read through for, kept for the drawing (up to KEPT_SCENES of them).
  const kept = new Map<number, Scene.Scene>()
  const given = timeline.manifest?.()
  const manifest = given !== undefined && !given.dynamic ? given : Scene.manifestOf(
    (function*() {
      for (let i = 0; i < at.length; i++) {
        const scene = evaluate(i)
        if (kept.size < KEPT_SCENES) kept.set(i, scene)
        yield scene
      }
    })()
  )
  const needed = new Map<string, Text.Font>()
  for (const f of manifest.fonts) needed.set(fontKey(f), f)
  const fonts = yield* facesOf(needed.values())
  const tiles = yield* tilesFor(r, manifest.grains, scale)
  const session = r.session === undefined ? oneByOne(r, scale) : yield* r.session({ scale, format, fonts })
  const picture = drawIn(session, format)
  // The pictures are scaled down through the session, several at once; each sprite joins them as a frame plans it.
  const pictures = yield* picturesFor(picture, scale, manifest.images, session.concurrency)
  const picturesRead = pictures.size
  const written = writer(pictures, svgOptionsFor(timeline, options, tiles), scale)
  /** The bytes of the pictures a drawing names, those still to draw drawn as many at once as the session draws. */
  const picturesOf = (w: Written): Effect.Effect<ReadonlyMap<string, Uint8Array>, Png.PngError> =>
    Effect.map(
      Effect.forEach(w.pictures, ([at, picture]) => Effect.map(picture, (bytes) => [at, bytes] as const), {
        concurrency: session.concurrency
      }),
      (pairs) => new Map(pairs)
    )
  const drawn = { drawn: 0, repeated: 0, layers: 0, width: 0, height: 0, allocatedBytes: 0, refilledBytes: 0 }
  const planner = reuse === "none" ? undefined : Layers.planner({
    scale,
    reuse,
    key: (scene) => written(scene, "transparent", true).svg
  })
  // A layer drawn once, to paste: by the first frame that needs it.
  const sprite = (content: Scene.Scene): Picture =>
    Effect.suspend(() => {
      drawn.layers++
      const w = written(content, "transparent")
      return Effect.flatMap(picturesOf(w), (images) => picture(w.svg, images))
    })
  // Each frame read once, in order and one ahead: a layer rests where the frame beside draws it the same.
  const reads = new Map<number, Read>()
  const readAt = (i: number): Read | undefined => {
    if (i < 0 || i >= at.length) return undefined
    const known = reads.get(i)
    if (known !== undefined) return known
    const given = kept.get(i) ?? evaluate(i)
    kept.delete(i)
    const baked = forResvg(given)
    const scene = planner === undefined ? baked : Layers.snapped(baked, scale)
    const out = { given, scene, layers: planner?.read(scene) ?? [] }
    reads.set(i, out)
    reads.delete(i - 3)
    return out
  }
  let shown: Scene.Scene | undefined = undefined
  let svg: string | undefined = undefined
  const due = (index: number): Effect.Effect<Due> =>
    Effect.gen(function*() {
      const time = at[index] ?? 0
      const now = readAt(index)
      const repeat: Due = { index, time, written: undefined }
      if (now === undefined || now.given === shown) return repeat
      shown = now.given
      const plan = planner?.plan(now.scene, now.layers, readAt(index - 1)?.layers, readAt(index + 1)?.layers)
      for (const f of plan?.fresh ?? []) {
        pictures.set(f.address, [f.address, yield* Effect.cached(sprite(f.content))])
      }
      for (const a of plan?.dropped ?? []) pictures.delete(a)
      const w = written(plan?.scene ?? now.scene)
      if (w.svg === svg) return repeat
      svg = w.svg
      return { index, time, written: w }
    })
  // Raw frames are drawn into buffers released frames gave back: two for each frame the session draws at once.
  const buffers = leases(format === "rgba" ? 2 * Math.max(1, session.concurrency) : 0)
  const draw = (due: Due): Effect.Effect<Rendered, Png.PngError> =>
    Effect.gen(function*() {
      if (due.written === undefined) return { due, raster: undefined }
      const images = yield* picturesOf(due.written)
      const target = buffers.take()
      const drawing = session.render(due.written.svg, images.size === 0 ? undefined : images, target)
      const [took, raster] = yield* Effect.timed(drawing)
      yield* Metric.update(metrics.renderDuration, Duration.toMillis(took))
      drawn.drawn++
      drawn.width = raster.width
      drawn.height = raster.height
      drawn[raster.filled === true ? "refilledBytes" : "allocatedBytes"] += raster.data.byteLength
      // A buffer the session did not take over stays this side, for the next frame.
      if (target !== undefined && raster.filled !== true) buffers.give(target)
      if (raster.filled !== true) yield* Metric.update(metrics.allocatedBytes, raster.data.byteLength)
      return { due, raster }
    })
  // A repeat carries the bytes of the frame before it, which the ordered stream has just passed.
  const still = (before: Lease, { due: d, raster }: Rendered): readonly [Lease, ReadonlyArray<Frame>] => {
    const [lease, shown] = buffers.show(before, raster)
    return [lease, [{ index: d.index, timeMs: d.time, ...shown, repeat: raster === undefined }]]
  }
  const frames = Stream.range(0, at.length - 1).pipe(
    Stream.mapEffect(due),
    Stream.mapEffect(draw, { concurrency: session.concurrency }),
    Stream.tap((d) => {
      if (d.raster !== undefined) return Effect.void
      drawn.repeated++
      return Metric.update(metrics.repeats, 1)
    }),
    Stream.mapAccum(() => buffers.none, still)
  )
  yield* Effect.annotateCurrentSpan({
    engine: r.engine ?? "custom",
    sessions: r.session !== undefined,
    concurrency: session.concurrency,
    pictures: picturesRead,
    fonts: fonts.length,
    grains: tiles.size
  })
  // A stream stopped early closes in its reader's fiber, which is not in this span.
  const span = yield* Tracer.ParentSpan
  return Stream.ensuring(frames, Effect.provideService(Effect.annotateCurrentSpan(drawn), Tracer.ParentSpan, span))
})

/**
 * The frames of `timeline`, in order, each drawn by the program's rasterizer through one session (several at once
 * when the session draws several), its pictures, faces and grain set up once before the first, and its layers drawn
 * once and pasted (`reuse`). The session closes, and its workers end, when the stream does, however early.
 */
export const stream: {
  (
    options?: Options
  ): (timeline: Seekable) => Stream.Stream<Frame, Png.PngError | Text.FontError, Png.Rasterizer | Text.Fonts>
  (
    timeline: Seekable,
    options?: Options
  ): Stream.Stream<Frame, Png.PngError | Text.FontError, Png.Rasterizer | Text.Fonts>
} = /*#__PURE__*/ dual(
  (args) => isSeekable(args[0]),
  (
    timeline: Seekable,
    options?: Options
  ): Stream.Stream<Frame, Png.PngError | Text.FontError, Png.Rasterizer | Text.Fonts> =>
    Stream.withSpan(Stream.unwrap(open(timeline, options)), "effect-diagram/Frames/stream")
)
