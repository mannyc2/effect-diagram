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
import { facesOf } from "./internal/render/faces.ts"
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

/** How many scenes a seekable with no manifest keeps from its read-through for the drawing. */
const KEPT_SCENES = 1024

/** A rate in frames a second. */
const perSecond = (rate: Units.Fps): number => (typeof rate === "number" ? rate : rate[0] / rate[1])

/**
 * The scenes of a film as they are drawn, each with its look's finish laid on (under it no sheet where the picture's
 * ground is clear): the time of each frame (`at`), what they all need, and each frame's own.
 */
const scenesOf = (timeline: Seekable, fps: Units.Fps | undefined, sheet: boolean) => {
  const rate = rateOf(fps)
  const at = times(timeline, fps)
  // The last frame's tick can fall past the end: it shows the end itself (its overlays still on), as `times` says.
  const evaluate = (i: number): Scene.Scene =>
    Scene.finished(
      timeline.atFrame === undefined || (at[i] ?? 0) < Units.frameTime(i, rate)
        ? timeline.sample(at[i] ?? 0)
        : timeline.atFrame(i, rate),
      { sheet }
    )
  // The scenes a seekable with no manifest was read through for, kept for the drawing (up to KEPT_SCENES of them).
  const kept = new Map<number, Scene.Scene>()
  const readThrough = function*() {
    for (let i = 0; i < at.length; i++) {
      const scene = evaluate(i)
      if (kept.size < KEPT_SCENES) kept.set(i, scene)
      yield scene
    }
  }
  return {
    at,
    rate,
    manifest: (): Scene.Manifest => {
      const given = timeline.manifest?.()
      return given !== undefined && !given.dynamic ? given : Scene.manifestOf(readThrough())
    },
    take: (i: number): Scene.Scene => {
      const scene = kept.get(i) ?? evaluate(i)
      kept.delete(i)
      return scene
    }
  }
}

/** A film ready to draw: what its frames share, set up once before the first, and the count of what they drew. */
type Film = Effect.Success<ReturnType<typeof setUp>>
const setUp = /*#__PURE__*/ Effect.fnUntraced(function*(timeline: Seekable, options: Options | undefined) {
  const r = yield* Png.Rasterizer
  const { background, format = "rgba", fps, reuse = "moving", scale = 1 } = options ?? {}
  const scenes = scenesOf(timeline, fps, (background ?? "canvas") === "canvas")
  yield* Effect.annotateCurrentSpan({ frames: scenes.at.length, fps: perSecond(scenes.rate), scale, format, reuse })
  const invalid = badScale(scale)
  if (invalid !== undefined) return yield* invalid
  if (r.session === undefined && format === "rgba") {
    return yield* new Png.PngError({ reason: "this rasterizer opens no sessions, so it draws PNG frames only" })
  }
  const manifest = scenes.manifest()
  const fonts = yield* facesOf(manifest.fonts)
  const tiles = yield* tilesFor(r, manifest.grains, scale)
  const session = r.session === undefined ? oneByOne(r, scale, fonts) : yield* r.session({ scale, format, fonts })
  const picture = drawIn(session, format)
  // The pictures are scaled down through the session, several at once; each sprite joins them as a frame plans it.
  const pictures = yield* picturesFor(picture, scale, manifest.images, session.concurrency)
  yield* Effect.annotateCurrentSpan({
    engine: r.engine ?? "custom",
    sessions: r.session !== undefined,
    concurrency: session.concurrency,
    pictures: pictures.size,
    fonts: fonts.length,
    grains: tiles.size
  })
  const written = writer(pictures, svgOptionsFor(timeline, options, tiles), scale)
  const planner = reuse === "none"
    ? undefined
    : Layers.planner({ scale, reuse, key: (scene) => written(scene, "transparent", true).svg })
  const drawn = { drawn: 0, repeated: 0, layers: 0, width: 0, height: 0, allocatedBytes: 0, refilledBytes: 0 }
  return { scenes, scale, format, session, picture, pictures, written, planner, drawn }
})

/** The bytes of the pictures a drawing names, those still to draw drawn as many at once as the session draws. */
const bytesOf = ({ session }: Film, w: Written): Effect.Effect<ReadonlyMap<string, Uint8Array>, Png.PngError> =>
  Effect.map(
    Effect.forEach(w.pictures, ([at, picture]) => Effect.map(picture, (bytes) => [at, bytes] as const), {
      concurrency: session.concurrency
    }),
    (pairs) => new Map(pairs)
  )

/** A layer drawn once, to paste: by the first frame that needs it. */
const spriteOf = (film: Film, content: Scene.Scene): Picture =>
  Effect.suspend(() => {
    film.drawn.layers++
    const w = film.written(content, "transparent")
    return Effect.flatMap(bytesOf(film, w), (images) => film.picture(w.svg, images))
  })

/** A frame's scene as the timeline gives it, as it is drawn (its camera on whole pixels), and its layers. */
interface Read {
  readonly given: Scene.Scene
  readonly scene: Scene.Scene
  readonly layers: ReadonlyArray<Layers.Layer>
}

/** Reads each frame once, in order and one ahead: a layer rests where the frame beside draws it the same. */
const readerOf = ({ planner, scale, scenes }: Film) => {
  const reads = new Map<number, Read>()
  return (i: number): Read | undefined => {
    if (i < 0 || i >= scenes.at.length) return undefined
    const known = reads.get(i)
    if (known !== undefined) return known
    const given = scenes.take(i)
    const baked = forResvg(given)
    const scene = planner === undefined ? baked : Layers.snapped(baked, scale)
    const out = { given, scene, layers: planner?.read(scene) ?? [] }
    reads.set(i, out)
    reads.delete(i - 3)
    return out
  }
}

/** The last scene and SVG a film showed: none before its first frame. */
interface Shown {
  readonly given?: Scene.Scene
  readonly svg?: string
}
/** What is due at each frame: its drawing, its new sprites among the film's pictures, or a repeat of what was shown. */
const dueFrom = (film: Film) => {
  const read = readerOf(film)
  return (shown: Shown, index: number): Effect.Effect<readonly [Shown, ReadonlyArray<Due>]> =>
    Effect.gen(function*() {
      const repeat: Due = { index, time: film.scenes.at[index] ?? 0, written: undefined }
      const now = read(index)
      if (now === undefined || now.given === shown.given) return [shown, [repeat]]
      const plan = film.planner?.plan(now.scene, now.layers, read(index - 1)?.layers, read(index + 1)?.layers)
      for (const { address, content } of plan?.fresh ?? []) {
        film.pictures.set(address, [address, yield* Effect.cached(spriteOf(film, content))])
      }
      for (const a of plan?.dropped ?? []) film.pictures.delete(a)
      const written = film.written(plan?.scene ?? now.scene)
      return [{ given: now.given, svg: written.svg }, [written.svg === shown.svg ? repeat : { ...repeat, written }]]
    })
}

/** Draws what is due, into a buffer a released frame gave back where there is one, and counts it. */
const drawFrom = (film: Film, buffers: ReturnType<typeof leases>) => {
  const { drawn, session } = film
  return (due: Due): Effect.Effect<Rendered, Png.PngError> =>
    Effect.gen(function*() {
      if (due.written === undefined) return { due, raster: undefined }
      const images = yield* bytesOf(film, due.written)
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
}

/**
 * The frames of `timeline`, in order, each drawn by the program's rasterizer through one session (several at once
 * when the session draws several), its pictures, faces and grain set up once before the first, and its layers drawn
 * once and pasted (`reuse`). The stream's span says what it was asked, what it was drawn with and what it drew.
 */
const open = /*#__PURE__*/ Effect.fnUntraced(function*(timeline: Seekable, options?: Options) {
  const film = yield* setUp(timeline, options)
  const { concurrency } = film.session
  // Raw frames are drawn into buffers released frames gave back: two for each frame the session draws at once.
  const buffers = leases(film.format === "rgba" ? 2 * Math.max(1, concurrency) : 0)
  const frames = Stream.range(0, film.scenes.at.length - 1).pipe(
    Stream.mapAccumEffect((): Shown => ({}), dueFrom(film)),
    Stream.mapEffect(drawFrom(film, buffers), { concurrency }),
    // Counted as it goes by in order, not as a draw beside it ends.
    Stream.tap(({ raster }) => {
      if (raster !== undefined) return Effect.void
      film.drawn.repeated++
      return Metric.update(metrics.repeats, 1)
    }),
    // A repeat carries the bytes of the frame before it, which the ordered stream has just passed.
    Stream.mapAccum(() => buffers.none, (before, { due, raster }): readonly [Lease, ReadonlyArray<Frame>] => {
      const [lease, shown] = buffers.show(before, raster)
      return [lease, [{ index: due.index, timeMs: due.time, ...shown, repeat: raster === undefined }]]
    })
  )
  // A stream stopped early closes in its reader's fiber, which is not in this span.
  const span = yield* Tracer.ParentSpan
  return Stream.ensuring(
    frames,
    Effect.provideService(Effect.annotateCurrentSpan(film.drawn), Tracer.ParentSpan, span)
  )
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
