/**
 * The frames of a video: a seekable timeline (`Motion.timeline`'s, or anything with a `duration` and an `at`) drawn
 * at a fixed rate through a `Png.Rasterizer` session, each frame raw RGBA (for `ffmpeg -f rawvideo -pix_fmt rgba`)
 * or PNG, in order. Frame `i` is tick `i` at the rate (`Fps`: a whole number, or a ratio such as `[30000, 1001]`),
 * at `i × 1000 × den / num` ms, worked out from the tick each time, so no error builds up; the last is the end
 * itself, as `Motion.frames` plays them. A seekable that counts frames itself (`atFrame`) is asked by tick.
 *
 * Before the first frame, what every frame needs is known once (`Manifest`), for what the session takes once:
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
 * Then each frame's scene is written with literal colours (`Svg.write` with `colorMode: "literal"` and no faces), its
 * lines that keep their width (`strokeScaling: "fixed"`) drawn so that resvg keeps them, on its `background` (the
 * timeline's viewport's backdrop, else the canvas; `"transparent"` gives an alpha channel), and drawn. A frame whose
 * scene, or whose SVG, is the one before's is not drawn again: it carries that frame's bytes, marked `repeat`. The
 * pictures a frame names are read off its marks. With no session, frames are drawn one by one as PNG.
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
 * `effect/Metric`s (`metrics`).
 *
 * @stability unstable
 * @since 1.0.0
 */
import * as Scene from "@effect-diagram/scene/Scene"
import * as Units from "@effect-diagram/scene/Units"
import type * as Viewport from "@effect-diagram/scene/Viewport"
import type * as Text from "@effect-diagram/text/Text"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import * as Base64 from "effect/encoding/Base64"
import { dual } from "effect/Function"
import * as Metric from "effect/Metric"
import * as Predicate from "effect/Predicate"
import * as Stream from "effect/Stream"
import * as Assets from "./Assets.ts"
import { sizeOf } from "./internal/render/assets.ts"
import { bakeFixedStrokes } from "./internal/render/bake.ts"
import { facesOf, fontKey, fontsInto } from "./internal/render/faces.ts"
import * as Layers from "./internal/render/layers.ts"
import { stored } from "./internal/render/png.ts"
import { pictureAt } from "./internal/render/resvg.ts"
import { effectsOf, noiseTile } from "./internal/scene/svgDefs.ts"
import * as Png from "./Png.ts"
import * as Svg from "./Svg.ts"

/** Frames a second: a whole number (30), or a ratio of two whole numbers (`[30000, 1001]` for 29.97). */
export type Fps = number | readonly [number, number]

/**
 * What every frame of a seekable needs, known before the first is drawn: the faces its text names, each picture's
 * address with the most CSS px across and down any frame draws its box at (through every map, the camera's zoom
 * included), and each grain's size and seed. `dynamic` says frames may name what it does not, so the frames are read
 * through first.
 */
export interface Manifest {
  readonly fonts: ReadonlyArray<Text.Font>
  readonly images: ReadonlyMap<string, Scene.Size>
  readonly grains: ReadonlyArray<readonly [size: number, seed: number]>
  readonly dynamic?: boolean | undefined
}

/**
 * What can be filmed: a length in ms, perhaps a fixed frame, and the scene at any time in it; perhaps the scene at a
 * tick of a rate (`atFrame`, asked instead of `at`), and what every frame needs (`manifest`, so no frame is read
 * before it is drawn).
 * @stability unstable
 */
export interface Seekable {
  readonly duration: number
  readonly frame?: Viewport.Viewport | undefined
  readonly at: (time: number) => Scene.Scene
  readonly atFrame?: ((frame: Units.Tick, fps: Fps) => Scene.Scene) | undefined
  readonly manifest?: (() => Manifest) | undefined
}

/**
 * Whether a value is something to film: a length in ms (`duration`) and the scene at a time (`at`). Total: any value
 * may be asked; options never hold a seek.
 */
export const isSeekable = (u: unknown): u is Seekable =>
  Predicate.hasProperty(u, "at") && Predicate.isFunction(u.at) && Predicate.hasProperty(u, "duration") &&
  Predicate.isNumber(u.duration)

export interface Options {
  /** Frames a second (30): a whole number, or a ratio (`[30000, 1001]`). */
  readonly fps?: Fps | undefined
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

/** A rate as a ratio of whole numbers: as given when it is one, else the default. */
const rateOf = (fps: Fps | undefined): readonly [number, number] => {
  const [num, den] = typeof fps === "number" ? [fps, 1] : fps ?? [DEFAULT_FPS, 1]
  return Number.isFinite(num) && Number.isFinite(den) && num > 0 && den > 0 ? [num, den] : [DEFAULT_FPS, 1]
}

/** The time of tick `i` at a rate, in ms: worked out from the tick, so no error builds up from frame to frame. */
const msAt = (i: number, [num, den]: readonly [number, number]): number => (i * 1000 * den) / num

/**
 * The time of every frame: tick `i` up to the end, and the end itself last, as `Motion.frames` plays them.
 * @stability unstable
 */
export const times: {
  (fps?: Fps): (timeline: Seekable) => ReadonlyArray<number>
  (timeline: Seekable, fps?: Fps): ReadonlyArray<number>
} = /*#__PURE__*/ dual(
  (args) => isSeekable(args[0]),
  (timeline: Seekable, fps?: Fps): ReadonlyArray<number> => {
    const rate = rateOf(fps)
    const duration = Number.isFinite(timeline.duration) && timeline.duration > 0 ? timeline.duration : 0
    const out: Array<number> = []
    const last = Math.ceil((duration * rate[0]) / (1000 * rate[1]))
    for (let i = 0; i <= last; i++) out.push(Math.min(msAt(i, rate), duration))
    return out
  }
)

/** How far past its own size a picture is kept: a quarter, so a frame that draws it a little larger stays sharp. */
const SPARE = 1.25

/** What a manifest is built from, as each scene is read. */
interface Needs {
  readonly images: Map<string, Scene.Size>
  readonly fonts: Map<string, Text.Font>
  readonly grains: Map<string, readonly [number, number]>
}

/** How much a matrix scales at most: its longer column. */
const stretch = (m: Scene.Matrix): number => Math.max(Math.hypot(m[0], m[1]), Math.hypot(m[2], m[3]))

/** The grain an effect list names, by size and seed. */
const grainsOf = (needs: Needs, defs: Scene.Defs | undefined, names: string | ReadonlyArray<string> | undefined) => {
  for (const e of effectsOf(defs, names)) {
    if (e._tag !== "Grain" || e.amount <= 0) continue
    const [size, seed] = [e.size ?? 1, e.seed ?? 0]
    needs.grains.set(`${size} ${seed}`, [size, seed])
  }
}

/** What a scene needs: its pictures at the CSS px they are drawn at, its faces and its grain. */
const read = (needs: Needs, scene: Scene.Scene): void => {
  fontsInto(needs.fonts, scene)
  for (const m of scene.marks) {
    if (m.paint?.effect !== undefined) grainsOf(needs, scene.defs, m.paint.effect)
    if (m._tag !== "Image") continue
    const s = stretch(Scene.worldTransform(scene, m)) * scene.fit.scale
    const seen = needs.images.get(m.href)
    needs.images.set(m.href, {
      width: Math.max(Math.abs(m.width) * s, seen?.width ?? 0),
      height: Math.max(Math.abs(m.height) * s, seen?.height ?? 0)
    })
  }
  for (const g of scene.groups ?? []) grainsOf(needs, scene.defs, g.effect)
}

/**
 * What every frame of these scenes needs, each scene read once (a scene given again in a row is read once): a
 * seekable that knows its scenes gives this as its `manifest`.
 */
export const manifestOf = (scenes: Iterable<Scene.Scene>): Manifest => {
  const needs: Needs = { images: new Map(), fonts: new Map(), grains: new Map() }
  let last: Scene.Scene | undefined
  for (const scene of scenes) {
    if (scene !== last) read(needs, scene)
    last = scene
  }
  return { fonts: [...needs.fonts.values()], images: needs.images, grains: [...needs.grains.values()] }
}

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
  background: options?.background ?? timeline.frame?.backdrop ?? "canvas",
  images,
  noise: (size, seed) => tiles.get(`${size} ${seed}`),
  idPrefix: "f-"
})

type Rasterizer = typeof Png.Rasterizer.Service

/** SVG drawn at the frames' scale into bytes a later drawing reads as a picture, with the pictures it names. */
type Draw = (svg: string, images: ReadonlyMap<string, Uint8Array>) => Effect.Effect<Uint8Array, Png.PngError>

/** Through a session: PNG, stored as it is when the session gives raw pixels (the fastest PNG to read back). */
const drawIn = (session: Png.Session, format: Png.Format): Draw => (svg, images) =>
  Effect.map(session.render(svg, images), (s) => (format === "rgba" ? stored(s.width, s.height, s.data) : s.data))

/**
 * A picture scaled to `width` by `height` px, in halves first so that each step reads every pixel it drops (a
 * photograph keeps its detail).
 */
const shrink = (
  draw: Draw,
  scale: number,
  bytes: Uint8Array,
  from: Scene.Size,
  to: Scene.Size
): Effect.Effect<Uint8Array, Png.PngError> =>
  Effect.gen(function*() {
    let [now, size] = [bytes, from]
    while (size.width > 2 * to.width && size.height > 2 * to.height) {
      const half = { width: Math.ceil(size.width / 2), height: Math.ceil(size.height / 2) }
      now = yield* drawn(draw, scale, now, half)
      size = half
    }
    return yield* drawn(draw, scale, now, to)
  })

/** A picture drawn to fill `size` px exactly, at the frames' scale. */
const drawn = (
  draw: Draw,
  scale: number,
  bytes: Uint8Array,
  size: Scene.Size
): Effect.Effect<Uint8Array, Png.PngError> => {
  const [w, h] = [size.width / scale, size.height / scale]
  return draw(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><image href="${
      pictureAt(0)
    }" width="${w}" height="${h}" preserveAspectRatio="none"/></svg>`,
    new Map([[pictureAt(0), bytes]])
  )
}

const entry = (href: string, bytes: Uint8Array): readonly [string, Uint8Array] => [href, bytes]

/**
 * Each picture's bytes under its reserved address: read once, and scaled down once where every frame draws it smaller
 * than it is, `concurrency` at a time. Pictures nothing resolves are left out (they draw as placeholders).
 */
const picturesFor = (draw: Draw, scale: number, wanted: Manifest["images"], concurrency: number) =>
  Effect.gen(function*() {
    const found = yield* Assets.resolveAll([...wanted.keys()])
    const kept = yield* Effect.forEach(found, ([href, picture]) => {
      const [own, css] = [sizeOf(picture.bytes), wanted.get(href)]
      if (own === undefined || css === undefined || !(own.width > 0 && own.height > 0)) {
        return Effect.succeed(entry(href, picture.bytes))
      }
      const k = Math.min(1, Math.max((css.width * scale) / own.width, (css.height * scale) / own.height) * SPARE)
      const to = { width: Math.max(1, Math.ceil(own.width * k)), height: Math.max(1, Math.ceil(own.height * k)) }
      return to.width < own.width && to.height < own.height
        ? Effect.map(shrink(draw, scale, picture.bytes, own, to), (bytes) => entry(href, bytes))
        : Effect.succeed(entry(href, picture.bytes))
    }, { concurrency })
    const [named, images] = [new Map<string, string>(), new Map<string, Uint8Array>()]
    for (const [href, bytes] of kept) {
      const at = pictureAt(images.size)
      named.set(href, at)
      images.set(at, bytes)
    }
    return { named, images }
  })

/** Each grain's tile, drawn once at the frames' scale, as a data URL. */
const tilesFor = (r: Rasterizer, grains: Manifest["grains"], scale: number) =>
  Effect.gen(function*() {
    const tiles = new Map<string, string>()
    for (const [size, seed] of grains) {
      const png = yield* r.rasterize(noiseTile(size, seed), { scale })
      tiles.set(`${size} ${seed}`, `data:image/png;base64,${Base64.encode(png)}`)
    }
    return tiles
  })

/** A session over a rasterizer without one: each frame a PNG, one at a time. */
const oneByOne = (r: Rasterizer, scale: number): Png.Session => ({
  concurrency: 1,
  render: (svg, images) =>
    Effect.map(r.rasterize(svg, { scale, ...(images !== undefined && { images }) }), (data) => {
      const size = sizeOf(data)
      return { data, width: size?.width ?? 0, height: size?.height ?? 0 }
    })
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
interface Drawn {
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
const KEEP = 1024

/**
 * A drawn frame's buffer while frames still show it: each emitted frame holds it once, and so does the stream while
 * it is the last drawn (a repeat to come shows it again); the last to let go gives it back.
 */
interface Lease {
  readonly data: Uint8Array
  holds: number
}

/**
 * Buffers given back by released frames, for the frames still to draw: at most `most`. A buffer a session did not
 * fill is kept for the next frame; one it took over and filled comes back with the frame.
 */
const buffersOf = (most: number) => {
  const free: Array<Uint8Array> = []
  const give = (data: Uint8Array) => {
    if (data.byteLength > 0 && free.length < most) free.push(data)
  }
  const letGo = (lease: Lease) => {
    lease.holds--
    if (lease.holds === 0) give(lease.data)
  }
  return { take: (): Uint8Array | undefined => free.pop(), give, letGo }
}

/**
 * The frames of `timeline`, in order, each drawn by the program's rasterizer through one session (several at once
 * when the session draws several), its pictures, faces and grain set up once before the first, and its layers drawn
 * once and pasted (`reuse`).
 */
const open = /*#__PURE__*/ Effect.fn("effect-diagram/Frames/stream")(function*(timeline: Seekable, options?: Options) {
  const [r, scale, format] = [yield* Png.Rasterizer, options?.scale ?? 1, options?.format ?? "rgba"]
  if (!(Number.isFinite(scale) && scale > 0)) {
    return yield* new Png.PngError({ reason: `scale must be a positive finite number, got ${scale}` })
  }
  if (r.session === undefined && format === "rgba") {
    return yield* new Png.PngError({ reason: "this rasterizer opens no sessions, so it draws PNG frames only" })
  }
  const rate = rateOf(options?.fps)
  const at = times(timeline, options?.fps)
  const evaluate = (i: number): Scene.Scene =>
    timeline.atFrame === undefined ? timeline.at(at[i] ?? 0) : timeline.atFrame(Units.Tick.set(i), rate)
  // The scenes a seekable with no manifest was read through for, kept for the drawing (up to KEEP of them).
  const kept = new Map<number, Scene.Scene>()
  const given = timeline.manifest?.()
  const manifest = given !== undefined && given.dynamic !== true ? given : manifestOf(
    (function*() {
      for (let i = 0; i < at.length; i++) {
        const scene = evaluate(i)
        if (kept.size < KEEP) kept.set(i, scene)
        yield scene
      }
    })()
  )
  const needed = new Map<string, Text.Font>()
  for (const f of manifest.fonts) needed.set(fontKey(f), f)
  const [fonts, tiles] = [yield* facesOf(needed.values()), yield* tilesFor(r, manifest.grains, scale)]
  const session = r.session === undefined ? oneByOne(r, scale) : yield* r.session({ scale, format, fonts })
  const picture = drawIn(session, format)
  // The pictures are scaled down through the session, several at once; each drawing is handed those it names.
  const { images, named } = yield* picturesFor(picture, scale, manifest.images, session.concurrency)
  /** The pictures a scene's marks name, by their reserved addresses: read off the marks, not the SVG. */
  const picturesOf = (hrefs: Iterable<string>): Array<readonly [string, Uint8Array]> => {
    const out: Array<readonly [string, Uint8Array]> = []
    const seen = new Set<string>()
    for (const href of hrefs) {
      const address = named.get(href)
      const bytes = address === undefined ? undefined : images.get(address)
      if (address === undefined || bytes === undefined || seen.has(address)) continue
      seen.add(address)
      out.push([address, bytes])
    }
    return out
  }
  // Sprites by address while a frame may still paste them: each drawn once, by the first frame that needs it.
  const sprites = new Map<string, Effect.Effect<Uint8Array, Png.PngError>>()
  const svgOptions = svgOptionsFor(
    timeline,
    options,
    (href) => named.get(href) ?? (sprites.has(href) ? href : undefined),
    tiles
  )
  const reuse = options?.reuse ?? "moving"
  const planner = reuse === "none" ? undefined : Layers.planner({
    scale,
    reuse,
    write: (scene) => Svg.write(scene, { ...svgOptions, background: "transparent" })
  })
  const sprite = (fresh: Layers.Fresh): Effect.Effect<Uint8Array, Png.PngError> =>
    picture(fresh.svg, new Map(picturesOf(fresh.hrefs)))
  // Each frame read once, in order and one ahead: a layer rests where the frame beside draws it the same.
  const reads = new Map<number, Read>()
  const readAt = (i: number): Read | undefined => {
    if (i < 0 || i >= at.length) return undefined
    const known = reads.get(i)
    if (known !== undefined) return known
    const given = kept.get(i) ?? evaluate(i)
    kept.delete(i)
    const baked = bakeFixedStrokes(given)
    const scene = planner === undefined ? baked : Layers.snapped(baked, scale)
    const out = { given, scene, layers: planner === undefined ? [] : planner.read(scene) }
    reads.set(i, out)
    reads.delete(i - 3)
    return out
  }
  let [shown, svg]: [Scene.Scene | undefined, string | undefined] = [undefined, undefined]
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
      const text = Svg.write(drawnScene, svgOptions)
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
  const buffers = buffersOf(format === "rgba" ? 2 * Math.max(1, session.concurrency) : 0)
  const draw = (d: Due): Effect.Effect<Drawn, Png.PngError> => {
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
          const start = yield* Clock.currentTimeMillis
          const raster = yield* session.render(text, images.size === 0 ? undefined : images, target)
          yield* Metric.update(metrics.renderDuration, (yield* Clock.currentTimeMillis) - start)
          // A buffer the session did not take over stays this side, for the next frame.
          if (target !== undefined && raster.filled !== true) buffers.give(target)
          if (raster.filled !== true) yield* Metric.update(metrics.allocatedBytes, raster.data.byteLength)
          return { due: d, raster }
        })
      )
    )
  }
  const none: Lease = { data: new Uint8Array(0), holds: 1 }
  const sizes = new Map<Lease, Png.Raster>()
  // A repeat carries the bytes of the frame before it, which the ordered stream has just passed.
  const still = (before: Lease, { due: d, raster }: Drawn): readonly [Lease, ReadonlyArray<Frame>] => {
    const lease = raster === undefined ? before : { data: raster.data, holds: 1 }
    if (raster !== undefined) {
      sizes.set(lease, raster)
      sizes.delete(before)
      buffers.letGo(before)
    }
    const size = sizes.get(lease) ?? { width: 0, height: 0 }
    lease.holds++
    let held = true
    const release = Effect.sync(() => {
      if (!held) return
      held = false
      buffers.letGo(lease)
    })
    const frame: Frame = {
      index: d.index,
      timeMs: d.time,
      width: size.width,
      height: size.height,
      data: lease.data,
      repeat: raster === undefined,
      release
    }
    return [lease, [frame]]
  }
  return Stream.range(0, at.length - 1).pipe(
    Stream.mapEffect(due),
    Stream.mapEffect(draw, { concurrency: session.concurrency }),
    Stream.tap((d) => (d.raster === undefined ? Metric.update(metrics.repeats, 1) : Effect.void)),
    Stream.mapAccum(() => none, still)
  )
})

/**
 * The frames of `timeline`, in order, each drawn by the program's rasterizer through one session (several at once
 * when the session draws several), its pictures, faces and grain set up once before the first, and its layers drawn
 * once and pasted (`reuse`). The session closes, and its workers end, when the stream does, however early.
 * @stability unstable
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
