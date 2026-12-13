/**
 * The frames of a video: a seekable timeline (`Motion.timeline`'s, or anything with a `duration` and an `at`) drawn
 * at a fixed rate through a `Png.Rasterizer` session, each frame raw RGBA (for `ffmpeg -f rawvideo -pix_fmt rgba`)
 * or PNG, in order. Frame `i` shows time `i / fps`, and the last the end itself, as `Motion.frames` plays them.
 *
 * Before the first frame, every frame's scene is read once, for what the session takes once:
 * - Pictures: each address read once through `Assets`, and scaled down once to the most pixels any frame draws it at
 *   (with a quarter to spare), in halves so that a photograph keeps its detail; the session holds their bytes, and no
 *   frame carries a picture as text.
 * - Faces: each face the text names, inlined once through `Text.Fonts`; those resvg reads (TrueType, OpenType) are
 *   given to the session, and the default face is always there.
 * - Grain: the noise of each grain drawn once, as a seamless tile that the frames repeat.
 *
 * Then each frame's scene is written with literal colours (`Svg.write` with `colorMode: "literal"` and no faces) on
 * its `background` (the timeline's viewport's backdrop, else the canvas; `"transparent"` gives an alpha channel) and drawn. A frame
 * whose scene, or whose SVG, is the one before's is not drawn again: it carries that frame's bytes, marked `repeat`.
 * With no session, frames are drawn one by one as PNG.
 *
 * Layers are drawn once (`reuse`): a top-level group that holds effects or pictures, whose blends fall inside its own
 * effects, is drawn into a picture at the map one frame draws it at, and pasted by each frame that draws it again: in
 * place where it has only moved by whole pixels (the camera moves by whole pixels, so a pan keeps it exact), scaled
 * and turned while it moves, and drawn exactly wherever it rests. A layer off the canvas is not drawn at all.
 *
 * @stability unstable
 * @since 1.0.0
 */
import * as Scene from "@effect-diagram/scene/Scene"
import type * as Viewport from "@effect-diagram/scene/Viewport"
import * as Text from "@effect-diagram/text/Text"
import * as Effect from "effect/Effect"
import * as Base64 from "effect/encoding/Base64"
import { dual } from "effect/Function"
import * as Predicate from "effect/Predicate"
import * as Result from "effect/Result"
import * as Stream from "effect/Stream"
import * as String from "effect/String"
import * as Assets from "./Assets.ts"
import * as Layers from "./internal/render/layers.ts"
import { sizeOf } from "./internal/render/assets.ts"
import { stored } from "./internal/render/png.ts"
import { pictureAt } from "./internal/render/resvg.ts"
import { effectsOf, noiseTile } from "./internal/scene/svgDefs.ts"
import * as Png from "./Png.ts"
import * as Svg from "./Svg.ts"

/** What can be filmed: a length in ms, perhaps a fixed frame, and the scene at any time in it. */
export interface Seekable {
  readonly duration: number
  readonly frame?: Viewport.Viewport | undefined
  readonly at: (time: number) => Scene.Scene
}

/**
 * Whether a value is something to film: a length in ms (`duration`) and the scene at a time (`at`). Total: any value
 * may be asked; options never hold a seek.
 */
export const isSeekable = (u: unknown): u is Seekable =>
  Predicate.hasProperty(u, "at") && Predicate.isFunction(u.at) && Predicate.hasProperty(u, "duration") &&
  Predicate.isNumber(u.duration)

export interface Options {
  /** Frames a second (30). */
  readonly fps?: number | undefined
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

/** One frame: its place and time, its size in device pixels, and its bytes; `repeat` when the frame before drew it. */
export interface Still {
  readonly index: number
  readonly time: number
  readonly width: number
  readonly height: number
  readonly data: Uint8Array
  readonly repeat: boolean
}

const DEFAULT_FPS = 30

/** A frame rate: a positive finite number, else the default. */
const rateOf = (fps: number | undefined): number =>
  fps !== undefined && Number.isFinite(fps) && fps > 0 ? fps : DEFAULT_FPS

/** The time of every frame: `i / fps` up to the end, and the end itself last, as `Motion.frames` plays them. */
export const times: {
  (fps?: number): (timeline: Seekable) => ReadonlyArray<number>
  (timeline: Seekable, fps?: number): ReadonlyArray<number>
} = /*#__PURE__*/ dual(
  (args) => isSeekable(args[0]),
  (timeline: Seekable, fps?: number): ReadonlyArray<number> => {
    const rate = rateOf(fps)
    const duration = Number.isFinite(timeline.duration) && timeline.duration > 0 ? timeline.duration : 0
    const out: Array<number> = []
    for (let i = 0; i <= Math.ceil((duration * rate) / 1000); i++) out.push(Math.min((i * 1000) / rate, duration))
    return out
  }
)

/** How far past its own size a picture is kept: a quarter, so a frame that draws it a little larger stays sharp. */
const SPARE = 1.25

/** What every frame needs, found by reading each frame's scene once. */
interface Needs {
  /** Each picture's address and the most px across and down any frame draws its box at. */
  readonly pictures: Map<string, { readonly width: number; readonly height: number }>
  /** Each face the text names, by family, weight and style. */
  readonly fonts: Map<string, Text.Font>
  /** Each grain's size and seed. */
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

/** What a scene needs: its pictures at the size they are drawn, its faces and its grain. */
const read = (needs: Needs, scene: Scene.Scene, scale: number): void => {
  const k = scene.fit.scale * scale
  for (const m of scene.marks) {
    if (m._tag === "Text") {
      needs.fonts.set(`${m.font.family}\n${m.font.weight ?? 400}\n${m.font.style ?? "normal"}`, m.font)
    }
    if (m.paint?.effect !== undefined) grainsOf(needs, scene.defs, m.paint.effect)
    if (m._tag !== "Image") continue
    const s = stretch(Scene.worldTransform(scene, m)) * k
    const seen = needs.pictures.get(m.href)
    const [width, height] = [Math.abs(m.width) * s, Math.abs(m.height) * s]
    needs.pictures.set(m.href, {
      width: Math.max(width, seen?.width ?? 0),
      height: Math.max(height, seen?.height ?? 0)
    })
  }
  for (const g of scene.groups ?? []) grainsOf(needs, scene.defs, g.effect)
}

/** What every frame at these times needs: each scene the timeline gives read once. */
const needsOf = (timeline: Seekable, at: ReadonlyArray<number>, scale: number): Needs => {
  const needs: Needs = { pictures: new Map(), fonts: new Map(), grains: new Map() }
  let last: Scene.Scene | undefined
  for (const time of at) {
    const scene = timeline.at(time)
    if (scene !== last) read(needs, scene, scale)
    last = scene
  }
  return needs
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
const picturesFor = (draw: Draw, scale: number, wanted: Needs["pictures"], concurrency: number) =>
  Effect.gen(function*() {
    const found = yield* Assets.resolveAll([...wanted.keys()])
    const kept = yield* Effect.forEach(found, ([href, picture]) => {
      const [own, most] = [sizeOf(picture.bytes), wanted.get(href)]
      if (own === undefined || most === undefined || !(own.width > 0 && own.height > 0)) {
        return Effect.succeed(entry(href, picture.bytes))
      }
      const k = Math.min(1, Math.max(most.width / own.width, most.height / own.height) * SPARE)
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

const DATA_FONT = /^data:font\/(?:ttf|otf|sfnt);base64,/

/** The faces' files resvg reads (TrueType, OpenType), each inlined once through `Text.Fonts`. */
const facesFor = (fonts: Needs["fonts"]) =>
  Effect.gen(function*() {
    const service = yield* Text.Fonts
    const seen = new Set<string>()
    const out: Array<Uint8Array> = []
    for (const font of fonts.values()) {
      const src = (yield* service.inline(font)).src
      if (src === undefined || seen.has(src) || !DATA_FONT.test(src)) continue
      seen.add(src)
      const bytes = Base64.decode(String.replace(src, DATA_FONT, ""))
      if (Result.isSuccess(bytes)) out.push(bytes.success)
    }
    return out
  })

/** Each grain's tile, drawn once at the frames' scale, as a data URL. */
const tilesFor = (r: Rasterizer, grains: Needs["grains"], scale: number) =>
  Effect.gen(function*() {
    const tiles = new Map<string, string>()
    for (const [key, [size, seed]] of grains) {
      const png = yield* r.rasterize(noiseTile(size, seed), { scale })
      tiles.set(key, `data:image/png;base64,${Base64.encode(png)}`)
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

/**
 * The frames of `timeline`, in order, each drawn by the program's rasterizer through one session (several at once
 * when the session draws several), its pictures, faces and grain set up once before the first, and its layers drawn
 * once and pasted (`reuse`).
 */
export const stream: {
  (
    options?: Options
  ): (timeline: Seekable) => Stream.Stream<Still, Png.PngError | Text.FontError, Png.Rasterizer | Text.Fonts>
  (
    timeline: Seekable,
    options?: Options
  ): Stream.Stream<Still, Png.PngError | Text.FontError, Png.Rasterizer | Text.Fonts>
} = /*#__PURE__*/ dual((args) => isSeekable(args[0]), (
  timeline: Seekable,
  options?: Options
): Stream.Stream<Still, Png.PngError | Text.FontError, Png.Rasterizer | Text.Fonts> =>
  Stream.unwrap(Effect.gen(function*() {
    const [r, scale, format] = [yield* Png.Rasterizer, options?.scale ?? 1, options?.format ?? "rgba"]
    if (!(Number.isFinite(scale) && scale > 0)) {
      return yield* new Png.PngError({ reason: `scale must be a positive finite number, got ${scale}` })
    }
    const at = times(timeline, options?.fps)
    const needs = needsOf(timeline, at, scale)
    const [fonts, tiles] = [yield* facesFor(needs.fonts), yield* tilesFor(r, needs.grains, scale)]
    if (r.session === undefined && format === "rgba") {
      return yield* new Png.PngError({ reason: "this rasterizer opens no sessions, so it draws PNG frames only" })
    }
    const session = r.session === undefined ? oneByOne(r, scale) : yield* r.session({ scale, format, fonts })
    const picture = drawIn(session, format)
    // The pictures are scaled down through the session, several at once; each drawing is handed those it names.
    const { images, named } = yield* picturesFor(picture, scale, needs.pictures, session.concurrency)
    const picturesIn = (svg: string): Array<readonly [string, Uint8Array]> => {
      const out: Array<readonly [string, Uint8Array]> = []
      for (const [address, bytes] of images) if (String.includes(`"${address}"`)(svg)) out.push([address, bytes])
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
      picture(fresh.svg, new Map(picturesIn(fresh.svg)))
    // Each frame read once, in order and one ahead: a layer rests where the frame beside draws it the same.
    const reads = new Map<number, Read>()
    const readAt = (i: number): Read | undefined => {
      if (i < 0 || i >= at.length) return undefined
      const known = reads.get(i)
      if (known !== undefined) return known
      const given = timeline.at(at[i] ?? 0)
      const scene = planner === undefined ? given : Layers.snapped(given, scale)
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
        const text = Svg.write(plan?.scene ?? now.scene, svgOptions)
        if (text === svg) return repeat
        svg = text
        const pasted: Array<readonly [string, Effect.Effect<Uint8Array, Png.PngError>]> = []
        for (const a of new Set(plan?.pastes ?? [])) {
          const s = sprites.get(a)
          if (s !== undefined) pasted.push([a, s])
        }
        return { index, time, svg: text, pictures: picturesIn(text), sprites: pasted }
      })
    const none: Png.Raster = { data: new Uint8Array(0), width: 0, height: 0 }
    const draw = (d: Due): Effect.Effect<Drawn, Png.PngError> => {
      if (d.svg === undefined) return Effect.succeed({ due: d, raster: undefined })
      const text = d.svg
      // The sprites it pastes, drawn through the session as many at once as it draws frames.
      return Effect.forEach(
        d.sprites,
        ([a, s]) => Effect.map(s, (bytes): readonly [string, Uint8Array] => [a, bytes]),
        { concurrency: session.concurrency }
      ).pipe(
        Effect.flatMap((pairs) => {
          const images = new Map([...d.pictures, ...pairs])
          return session.render(text, images.size === 0 ? undefined : images)
        }),
        Effect.map((raster) => ({ due: d, raster }))
      )
    }
    // A repeat carries the bytes of the frame before it, which the ordered stream has just passed.
    const still = (before: Png.Raster, { due: d, raster }: Drawn): readonly [Png.Raster, ReadonlyArray<Still>] => {
      const now = raster ?? before
      const repeat = raster === undefined
      return [now, [{ index: d.index, time: d.time, width: now.width, height: now.height, data: now.data, repeat }]]
    }
    return Stream.range(0, at.length - 1).pipe(
      Stream.mapEffect(due),
      Stream.mapEffect(draw, { concurrency: session.concurrency }),
      Stream.mapAccum(() => none, still)
    )
  })))
