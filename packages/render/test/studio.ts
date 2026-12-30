/**
 * A rasterizer of the tests' own, for `Png` and `Frames`: it draws nothing, notes all it is handed, and gives back a
 * picture of the SVG's size at the scale asked, whose first four bytes say which drawing it is (1, 2, …). So a frame
 * tells which SVG it shows, and a picture handed to a later drawing tells which drawing made it.
 */
import type * as Frames from "@effect-diagram/render/Frames"
import * as Png from "@effect-diagram/render/Png"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Text from "@effect-diagram/text/Text"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Stream from "effect/Stream"
import { inflateSync } from "node:zlib"
import { pngOf } from "./pictures.ts"
import { type Node, read, tagged } from "./svgText.ts"

/** One drawing of a session: what it was handed, and which it is, from 1. */
export interface Drawing {
  readonly number: number
  readonly svg: string
  readonly images: ReadonlyMap<string, Uint8Array> | undefined
  readonly target: Uint8Array | undefined
}

/** A session as it was opened, and whether it is closed. */
export interface Opened {
  readonly options: Png.SessionOptions
  closed: boolean
}

export interface Studio {
  /** Every call in the order it came: `rasterize`, `open`, `render 1`, `close`. */
  readonly calls: Array<string>
  readonly rasterized: Array<{ readonly svg: string; readonly options: Png.RasterizeOptions }>
  readonly sessions: Array<Opened>
  readonly drawings: Array<Drawing>
  readonly layer: Layer.Layer<Png.Rasterizer>
}

export interface Way {
  /** How many drawings the session makes at once (1). */
  readonly concurrency?: number
  /** Whether it opens sessions (yes). */
  readonly sessions?: boolean
  /** Whether a session draws into a buffer of the right size it is handed (yes). */
  readonly fills?: boolean
  /** What each byte of its raw pixels is, by its place, but for the first four (0). */
  readonly pixels?: (at: number) => number
  /** Runs before a drawing is given back. */
  readonly before?: (drawing: Drawing) => Effect.Effect<void, Png.PngError>
}

/** An SVG's size at a scale, in whole pixels. */
const sizeAt = (svg: string, scale: number): Scene.Size => {
  const { height, width } = read(svg).attributes
  return { width: Math.ceil(Number(width) * scale), height: Math.ceil(Number(height) * scale) }
}

/** A picture's bytes with a number in the four at `at`. */
const marked = <B extends Uint8Array>(bytes: B, at: number, number: number): B => {
  new DataView(bytes.buffer, bytes.byteOffset).setUint32(at, number)
  return bytes
}

/** Which drawing a frame shows. */
export const numberIn = (rgba: Uint8Array): number => new DataView(rgba.buffer, rgba.byteOffset).getUint32(0)

export const studio = ({ before, concurrency = 1, fills = true, pixels, sessions = true }: Way = {}): Studio => {
  const calls: Studio["calls"] = []
  const rasterized: Studio["rasterized"] = []
  const opened: Studio["sessions"] = []
  const drawings: Studio["drawings"] = []
  const render = (options: Png.SessionOptions): Png.Session["render"] => (svg, images, target) =>
    Effect.gen(function*() {
      const drawing = { number: drawings.length + 1, svg, images, target }
      drawings.push(drawing)
      calls.push(`render ${drawing.number}`)
      if (before !== undefined) yield* before(drawing)
      const { height, width } = sizeAt(svg, options.scale)
      if (options.format === "png") {
        const data = new Uint8Array(37)
        data.set(pngOf(width, height))
        return { data: marked(data, 33, drawing.number), width, height }
      }
      const into = fills && target?.byteLength === width * height * 4 ? target : undefined
      const raw = into ?? new Uint8Array(width * height * 4)
      if (pixels !== undefined) { for (let i = 4; i < raw.length; i++) raw[i] = pixels(i) }
      return {
        data: marked(raw, 0, drawing.number),
        width,
        height,
        filled: into !== undefined
      }
    })
  const layer = Layer.succeed(
    Png.Rasterizer,
    Png.Rasterizer.of({
      engine: "studio",
      rasterize: (svg, options) =>
        Effect.sync(() => {
          rasterized.push({ svg, options })
          calls.push("rasterize")
          const { height, width } = sizeAt(svg, options.scale)
          return pngOf(width, height)
        }),
      ...(sessions && {
        session: (options: Png.SessionOptions) =>
          Effect.acquireRelease(
            Effect.sync(() => {
              const session: Opened = { options, closed: false }
              opened.push(session)
              calls.push("open")
              return session
            }),
            (session) =>
              Effect.sync(() => {
                session.closed = true
                calls.push("close")
              })
          ).pipe(Effect.as({ concurrency, render: render(options) }))
      })
    })
  )
  return { calls, rasterized, sessions: opened, drawings, layer }
}

/** A film `durationMs` long that shows `scene` at each time. */
export const over = (durationMs: number, scene: (ms: number) => Scene.Scene): Frames.Seekable => ({
  durationMs,
  sample: scene
})

/** Every frame of a stream, drawn by a studio. */
export const collected = <E>(
  frames: Stream.Stream<Frames.Frame, E, Png.Rasterizer | Text.Fonts>,
  by: Studio
): Effect.Effect<ReadonlyArray<Frames.Frame>, E> =>
  Stream.runCollect(frames).pipe(Effect.provide([by.layer, Text.layerFontsBuiltin]))

/** The drawing a frame of raw pixels shows. */
export const shownBy = (by: Studio, frame: Frames.Frame | undefined): Drawing => {
  const found = frame === undefined ? undefined : by.drawings[numberIn(frame.data) - 1]
  if (found === undefined) throw new Error("the frame shows no drawing")
  return found
}

/** The pictures an SVG draws, but for those it only defines. */
export const imagesIn = (svg: string): ReadonlyArray<Node> => tagged(read(svg), "image")

/** A PNG's chunks: each one's type, its data and the checksum it carries. */
export const chunksOf = (png: Uint8Array) => {
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength)
  const out: Array<
    { readonly type: string; readonly data: Uint8Array; readonly crc: number; readonly of: Uint8Array }
  > = []
  for (let at = 8; at < png.length;) {
    const length = view.getUint32(at)
    const of = png.subarray(at + 4, at + 8 + length)
    out.push({
      type: Array.join(Array.map([...of.subarray(0, 4)], (c) => globalThis.String.fromCharCode(c)), ""),
      data: of.subarray(4),
      crc: view.getUint32(at + 8 + length),
      of
    })
    at += 12 + length
  }
  return out
}

/** The pixels of a PNG of RGBA whose rows are written as they are (filter none), read by Node's own zlib. */
export const unpacked = (png: Uint8Array) => {
  const chunks = chunksOf(png)
  const header = chunks[0]?.data ?? new Uint8Array(13)
  const view = new DataView(header.buffer, header.byteOffset)
  const width = view.getUint32(0)
  const height = view.getUint32(4)
  const raw = inflateSync(chunks[1]?.data ?? new Uint8Array())
  const rows = Array.makeBy(height, (y) => raw.subarray(y * (width * 4 + 1), (y + 1) * (width * 4 + 1)))
  const rgba = new Uint8Array(width * height * 4)
  for (const [y, row] of rows.entries()) rgba.set(row.subarray(1), y * width * 4)
  return { width, height, filters: Array.map(rows, (row) => row[0]), size: raw.length, rgba }
}
