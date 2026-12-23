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
 * one before's is not drawn again: it carries that frame's bytes, marked `repeat`. The pictures a frame names are read
 * off its marks. With no session, frames are drawn one by one as PNG.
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
 * `effect/Metric`s (`metrics`). Under a sink that takes `WIDE` (`Observe.Current`, read once as the stream opens), the
 * stream is one wide event, `frames/batch`, told once it ends: its frames drawn and repeated, its layers, sizes, bytes
 * and what drew them; a stream whose setup fails is told too, as not ended well (`stage: "setup"`).
 *
 * @stability unstable
 * @since 1.0.0
 */
import * as Observe from "@effect-diagram/doc/Observe"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Units from "@effect-diagram/scene/Units"
import type * as Viewport from "@effect-diagram/scene/Viewport"
import type * as Text from "@effect-diagram/text/Text"
import * as Array from "effect/Array"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import { dual } from "effect/Function"
import * as Metric from "effect/Metric"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as Stream from "effect/Stream"
import { facesOf, fontKey } from "./internal/render/faces.ts"
import { forResvg } from "./internal/render/forResvg.ts"
import { drawIn, oneByOne, picturesFor, picturesNamed, tilesFor } from "./internal/render/frameSetup.ts"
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

/** How each frame is written: literal colours, no faces (the session holds them), pictures and grain by address. */
const svgOptionsFor = (
  timeline: Seekable,
  options: Options | undefined,
  images: (href: string) => string | undefined,
  tiles: ReadonlyMap<string, string>
): Svg.Options => ({
  colorMode: "literal",
  font: "none",
  scheme: options?.scheme ?? "light",
  background: options?.background ?? timeline.viewport?.backdrop ?? "canvas",
  images,
  noise: (size, seed) => tiles.get(`${size} ${seed}`),
  idPrefix: "f-"
})

/** A frame to draw (its SVG, the pictures it names and the sprites it pastes), or one that repeats the frame before. */
interface Due {
  readonly index: number
  readonly time: number
  readonly svg: string | undefined
  readonly pictures: ReadonlyArray<readonly [string, Uint8Array]>
  readonly sprites: ReadonlyArray<readonly [string, Effect.Effect<Uint8Array, Png.PngError>]>
}

/** A frame as drawn, or as due again (a repeat). */
interface Rendered {
  readonly due: Due
  readonly raster: Png.Raster | undefined
}

/** A frame's scene as the timeline gives it, as it is drawn (its camera on whole pixels), and its layers. */
interface Read {
  readonly given: Scene.Scene
  readonly scene: Scene.Scene
  readonly layers: ReadonlyArray<Layers.Layer>
}

/** How many scenes a seekable with no manifest keeps from its read-through for the drawing. */
const KEPT_SCENES = 1024

/**
 * What a stream of frames did, counted as it goes for the one wide event it tells a sink that takes `WIDE`
 * (`frames/batch`, once it ends): when it began by the fiber's clock, the frames drawn and repeated, the layers drawn
 * once to paste, the last drawn frame's size in device pixels, and the bytes drawn into a buffer of their own or into
 * one given back.
 */
interface Batch {
  readonly sink: Observe.Sink
  readonly start: number
  drawn: number
  repeated: number
  layers: number
  width: number
  height: number
  allocatedBytes: number
  refilledBytes: number
}

/** A drawn frame, counted. */
const counted = (batch: Batch, raster: Png.Raster): void => {
  batch.drawn++
  batch.width = raster.width
  batch.height = raster.height
  if (raster.filled === true) batch.refilledBytes += raster.data.byteLength
  else batch.allocatedBytes += raster.data.byteLength
}

/** A rate in frames a second. */
const perSecond = (rate: Units.Fps): number => (typeof rate === "number" ? rate : rate[0] / rate[1])

/** The fiber's monotonic time in ms, finer than a millisecond: a stopwatch, which no wall clock set back moves. */
const monotonicMs: Effect.Effect<number> = /*#__PURE__*/ Effect.map(
  Clock.monotonicTimeNanos,
  (ns) => Number(ns) / 1_000_000
)

/** A batch to count, begun now by the fiber's monotonic clock, under a sink that takes `WIDE`; none under none. */
const batchOf = (sink: Observe.Sink | undefined): Effect.Effect<Batch | undefined> =>
  sink === undefined ? Effect.undefined : Effect.map(monotonicMs, (start) => ({
    sink,
    start,
    drawn: 0,
    repeated: 0,
    layers: 0,
    width: 0,
    height: 0,
    allocatedBytes: 0,
    refilledBytes: 0
  }))

/** What a stream was drawn with, as its wide event tells it. */
interface Drawn {
  readonly frames: number
  readonly fps: number
  readonly scale: number
  readonly format: Png.Format
  readonly reuse: string
  readonly engine: Png.Rasterizer["Service"]
  readonly concurrency: number
  readonly pictures: number
  readonly fonts: number
  readonly grains: number
}

/**
 * `frames`, told to the batch's sink as one wide event (`frames/batch`) once the stream ends, however early: its ms by
 * the fiber's clock, whether it ended without a failure, what it was drawn with (the rasterizer's engine, `custom`
 * for one of a program's own, and whether it opened a session) and what it drew.
 */
const batchTold = <E, R>(
  frames: Stream.Stream<Frame, E, R>,
  batch: Batch,
  { engine: r, ...drawn }: Drawn
): Stream.Stream<Frame, E, R> =>
  Stream.onExit(frames, (exit) =>
    Effect.map(monotonicMs, (end) =>
      batch.sink.emit({
        _tag: "WideEvent",
        unit: "frames/batch",
        ms: end - batch.start,
        ok: Exit.isSuccess(exit),
        fields: {
          ...drawn,
          engine: r.engine ?? "custom",
          sessions: r.session !== undefined,
          drawn: batch.drawn,
          repeated: batch.repeated,
          layers: batch.layers,
          width: batch.width,
          height: batch.height,
          allocatedBytes: batch.allocatedBytes,
          refilledBytes: batch.refilledBytes
        }
      })))

/**
 * A stream whose setup failed (or was interrupted) before its first frame, told to the batch's sink as its one wide
 * event (`frames/batch`), not ended well: its ms by the fiber's monotonic clock and what it was asked.
 */
const setupFailed = (batch: Batch, timeline: Seekable, options: Options | undefined): Effect.Effect<void> =>
  Effect.map(monotonicMs, (end) => {
    const scale = options?.scale ?? 1
    batch.sink.emit({
      _tag: "WideEvent",
      unit: "frames/batch",
      ms: end - batch.start,
      ok: false,
      fields: {
        stage: "setup",
        frames: times(timeline, options?.fps).length,
        fps: perSecond(rateOf(options?.fps)),
        ...(Number.isFinite(scale) && { scale }),
        format: options?.format ?? "rgba",
        reuse: options?.reuse ?? "moving"
      }
    })
  })

/**
 * The frames of `timeline`, in order, each drawn by the program's rasterizer through one session (several at once
 * when the session draws several), its pictures, faces and grain set up once before the first, and its layers drawn
 * once and pasted (`reuse`). Under a sink that takes `WIDE`, a setup that fails is told (`setupFailed`); once set up,
 * the stream tells itself as it ends (`batchTold`).
 */
const open = /*#__PURE__*/ Effect.fn("effect-diagram/Frames/stream")(function*(timeline: Seekable, options?: Options) {
  const batch = yield* batchOf(yield* Observe.bound(Observe.WIDE))
  const frames = framesOf(timeline, options, batch)
  return yield* batch === undefined
    ? frames
    : Effect.onError(frames, () => setupFailed(batch, timeline, options))
})

/** `open`'s setup and its frames, counted into `batch` when there is one. */
const framesOf = /*#__PURE__*/ Effect.fnUntraced(function*(
  timeline: Seekable,
  options: Options | undefined,
  batch: Batch | undefined
) {
  const r = yield* Png.Rasterizer
  const scale = options?.scale ?? 1
  const format = options?.format ?? "rgba"
  const invalid = badScale(scale)
  if (invalid !== undefined) return yield* invalid
  if (r.session === undefined && format === "rgba") {
    return yield* new Png.PngError({ reason: "this rasterizer opens no sessions, so it draws PNG frames only" })
  }
  const rate = rateOf(options?.fps)
  const at = times(timeline, options?.fps)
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
  // The pictures are scaled down through the session, several at once; each drawing is handed those it names.
  const { images, named } = yield* picturesFor(picture, scale, manifest.images, session.concurrency)
  const picturesOf = picturesNamed(named, images)
  // Sprites by address while a frame may still paste them: each drawn once, by the first frame that needs it.
  const sprites = new Map<string, Effect.Effect<Uint8Array, Png.PngError>>()
  const svgOptions = svgOptionsFor(
    timeline,
    options,
    (href) => named.get(href) ?? (sprites.has(href) ? href : undefined),
    tiles
  )
  const reuse = options?.reuse ?? "moving"
  const layerOptions = { ...svgOptions, background: "transparent" }
  const planner = reuse === "none" ? undefined : Layers.planner({
    scale,
    reuse,
    write: (scene) => writeNear(scene, layerOptions, scale),
    key: (scene) => Svg.write(scene, layerOptions)
  })
  // A layer drawn once, to paste: planned once each, as a frame first needs it.
  const sprite = (fresh: Layers.Fresh): Effect.Effect<Uint8Array, Png.PngError> => {
    if (batch !== undefined) batch.layers++
    return picture(fresh.svg, new Map(picturesOf(fresh.hrefs)))
  }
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
    const out = { given, scene, layers: planner === undefined ? [] : planner.read(scene) }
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
      const repeat: Due = { index, time, svg: undefined, pictures: [], sprites: [] }
      if (now === undefined || now.given === shown) return repeat
      shown = now.given
      const plan = planner?.plan(now.scene, now.layers, readAt(index - 1)?.layers, readAt(index + 1)?.layers)
      for (const f of plan?.fresh ?? []) sprites.set(f.address, yield* Effect.cached(sprite(f)))
      for (const a of plan?.dropped ?? []) sprites.delete(a)
      const drawnScene = plan?.scene ?? now.scene
      const text = writeNear(drawnScene, svgOptions, scale)
      if (text === svg) return repeat
      svg = text
      const pasted: Array<readonly [string, Effect.Effect<Uint8Array, Png.PngError>]> = []
      for (const a of new Set(plan?.pastes ?? [])) {
        const s = sprites.get(a)
        if (s !== undefined) pasted.push([a, s])
      }
      return { index, time, svg: text, pictures: picturesOf(Layers.hrefsOf(drawnScene)), sprites: pasted }
    })
  // Raw frames are drawn into buffers released frames gave back: two for each frame the session draws at once.
  const buffers = leases(format === "rgba" ? 2 * Math.max(1, session.concurrency) : 0)
  const draw = (d: Due): Effect.Effect<Rendered, Png.PngError> => {
    if (d.svg === undefined) return Effect.succeed({ due: d, raster: undefined })
    const text = d.svg
    // The sprites it pastes, drawn through the session as many at once as it draws frames.
    return Effect.forEach(
      d.sprites,
      ([a, s]) => Effect.map(s, (bytes): readonly [string, Uint8Array] => [a, bytes]),
      { concurrency: session.concurrency }
    ).pipe(
      Effect.flatMap((pairs) =>
        Effect.gen(function*() {
          const images = new Map([...d.pictures, ...pairs])
          const target = buffers.take()
          const start = yield* monotonicMs
          const raster = yield* session.render(text, images.size === 0 ? undefined : images, target)
          yield* Metric.update(metrics.renderDuration, (yield* monotonicMs) - start)
          if (batch !== undefined) counted(batch, raster)
          // A buffer the session did not take over stays this side, for the next frame.
          if (target !== undefined && raster.filled !== true) buffers.give(target)
          if (raster.filled !== true) yield* Metric.update(metrics.allocatedBytes, raster.data.byteLength)
          return { due: d, raster }
        })
      )
    )
  }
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
      if (batch !== undefined) batch.repeated++
      return Metric.update(metrics.repeats, 1)
    }),
    Stream.mapAccum(() => buffers.none, still)
  )
  return batch === undefined ? frames : batchTold(frames, batch, {
    frames: at.length,
    fps: perSecond(rate),
    scale,
    format,
    reuse,
    engine: r,
    concurrency: session.concurrency,
    pictures: images.size,
    fonts: fonts.length,
    grains: tiles.size
  })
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
    Stream.unwrap(open(timeline, options))
)
