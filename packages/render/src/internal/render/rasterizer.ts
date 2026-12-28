/**
 * What a rasterizer is (`Png.Rasterizer`), what it is asked and what it returns, and why it fails (`Png.PngError`):
 * the contract every engine meets and `Png` and `Frames` draw through. `Png.ts` re-exports it.
 */
import * as Context from "effect/Context"
import type * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import type * as Scope from "effect/Scope"

/**
 * Why a PNG or a rasterizer failed: `reason` says it in words, and `cause` keeps what was thrown or failed beneath,
 * when there was something (a custom rasterizer's engine rejecting, say).
 */
export class PngError
  extends /*#__PURE__*/ Schema.TaggedError<PngError, { readonly "~effect-diagram/render/PngError": unique symbol }>()(
    "PngError",
    {
      reason: Schema.String,
      cause: /*#__PURE__*/ Schema.optionalKey(/*#__PURE__*/ Schema.Defect())
    }
  )
{
  override get message(): string {
    return this.reason
  }
}

/** How a session returns each frame: raw pixels (4 bytes a pixel, row by row, straight alpha) or PNG. */
export type Format = "rgba" | "png"

/** A session's setup: its scale and format, and what every frame may need. */
export interface SessionOptions {
  /** Device pixels per CSS pixel. */
  readonly scale: number
  readonly format: Format
  /**
   * TrueType or OpenType files the frames' text names, beside the default face, their bytes not changed after they were
   * given (`RasterizeOptions.fonts`).
   */
  readonly fonts?: ReadonlyArray<Uint8Array> | undefined
  /**
   * The bytes of each picture the frames name by an http(s) address they cannot load themselves (one on a domain that
   * never resolves, such as `.invalid`), keyed by that address.
   */
  readonly images?: ReadonlyMap<string, Uint8Array> | undefined
}

/** A frame as a session drew it: its bytes in the session's format and its size in device pixels. */
export interface Raster {
  readonly data: Uint8Array
  readonly width: number
  readonly height: number
  /** Whether `data` is the `target` handed to `Session.render`, refilled, rather than a new buffer. */
  readonly filled?: boolean | undefined
}

/**
 * Many frames with one setup. Each frame is SVG whose colours are written as they are (`colorMode: "literal"`) and
 * whose faces are the session's (`font: "none"`); `images` hands over pictures that frame alone draws, beside the
 * session's. `target` is a buffer the frame's raw pixels may be drawn into when it is exactly their size: the caller
 * gives it up, and the frame's `data` is that buffer refilled or, where the session draws into none, a new one.
 * `concurrency` is how many frames it draws at once.
 */
export interface Session {
  readonly render: (
    svg: string,
    images?: ReadonlyMap<string, Uint8Array>,
    target?: Uint8Array
  ) => Effect.Effect<Raster, PngError>
  readonly concurrency: number
}

/** How `rasterize` draws: device pixels per CSS pixel, the pictures the SVG names, and the faces it reads. */
export interface RasterizeOptions {
  readonly scale: number
  readonly images?: ReadonlyMap<string, Uint8Array> | undefined
  /**
   * TrueType or OpenType files beside the default face. Without them, the faces the SVG embeds as TrueType or
   * OpenType data URLs inside its `<style>` are read. Their bytes are not changed after they were given: a rasterizer
   * may keep what it made of them, as `Png.layerNative` does, and takes the same arrays for the same fonts.
   */
  readonly fonts?: ReadonlyArray<Uint8Array> | undefined
}

/**
 * SVG text to PNG bytes, `scale` device pixels per CSS pixel. The SVG is drawn as it is written: an SVG that reads
 * custom properties (`Svg.write`'s `"variables"`) is drawn without them, so a caller writes it with
 * `colorMode: "literal"`. `images` holds the bytes of each picture the SVG names by an http(s) address it cannot load
 * itself, keyed by that address: resvg asks for those alone, so a picture named by a relative path or a bare name is
 * not drawn. An address on a domain that never resolves (`.invalid`, RFC 2606) is one nothing fetches. `session`,
 * where a rasterizer has one, opens a session for many frames; without it, `Frames` rasterizes each frame as a PNG.
 * `engine` names what draws, for what `Png` and `Frames` tell a sink (`Observe`): `Png`'s layers give `resvg-wasm`,
 * `resvg-wasm-pool` and `resvg-native`.
 */
export class Rasterizer extends /*#__PURE__*/ Context.Service<Rasterizer, {
  readonly rasterize: (svg: string, options: RasterizeOptions) => Effect.Effect<Uint8Array, PngError>
  readonly session?: ((options: SessionOptions) => Effect.Effect<Session, PngError, Scope.Scope>) | undefined
  readonly engine?: string | undefined
}>()("effect-diagram/Png/Rasterizer") {}

export const badScale = (scale: number): PngError | undefined =>
  Number.isFinite(scale) && scale > 0
    ? undefined
    : new PngError({ reason: `scale must be a positive finite number, got ${scale}` })

/**
 * What was thrown or failed beneath as a reason: its message, and for a crash of resvg's WASM, whose message is only the
 * instruction it stopped at (`unreachable`), that it is one.
 */
const reasonOf = (cause: unknown): string =>
  cause instanceof WebAssembly.RuntimeError
    ? `resvg crashed on this drawing (${cause.message})`
    : cause instanceof Error
    ? cause.message
    : globalThis.String(cause)

/** What was thrown or failed beneath, kept as the error's `cause`, and what it says as the reason (`reasonOf`). */
export const failed = (cause: unknown) => new PngError({ reason: reasonOf(cause), cause })

/** resvg is an optional peer dependency: a host without it is told which package to install. */
export const missing = (pkg: string) => (cause: unknown) =>
  new PngError({
    reason: `PNGs need ${pkg}, an optional peer dependency that did not load (${
      failed(cause).reason
    }): install it beside effect-diagram, as \`bun add ${pkg}\``,
    cause
  })
