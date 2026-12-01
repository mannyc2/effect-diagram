/**
 * The PNG writer, as a service: an SVG drawn as a PNG's bytes. The MCP server's image tools and the command line's
 * `.png` ask for it, and the bins that run them provide resvg's, `effect-diagram/png`'s `layer`. Nothing else asks:
 * the contract's handlers answer each drawing as an SVG, which a page shows as it is, so a page that asks the
 * contract itself loads no writer, no native module and no platform. This module imports none of them.
 */
import { Context, type Effect, Schema } from "effect"

/**
 * How the SVG is drawn as a PNG: its scale or its size, and a colour behind it. Its words are set in the font the
 * writer was built with.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Options = Readonly<{
  /** Pixels per CSS pixel: 2 for a sharp picture on a high-density screen. */
  scale?: number | undefined
  /** The PNG's width in pixels, its height following the drawing's shape, in place of `scale`. */
  width?: number | undefined
  /** The PNG's height in pixels, its width following the drawing's shape, where no width is given. */
  height?: number | undefined
  /** A colour behind the drawing, such as white. Clear when left out. */
  background?: string | undefined
}>

/**
 * A PNG that couldn't be made, in the writer's words: the text is no SVG, a font file didn't load, or the writer itself didn't.
 * What the writer threw is its cause.
 *
 * @stability unstable
 * @category errors
 * @since 0.1.0
 */
export class PngFailed extends Schema.TaggedError<PngFailed>()("PngFailed", { message: Schema.String, cause: Schema.Defect() }) {}

/**
 * What the writer does: the SVG given, drawn as a PNG's bytes.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Writer = Readonly<{ png: (svg: string, options?: Options) => Effect.Effect<Uint8Array, PngFailed> }>

/**
 * The PNG writer: the service that draws an SVG as a PNG's bytes, which the MCP server's image tools and the command
 * line's `.png` ask for and `layer` provides.
 *
 * @stability unstable
 * @category services
 * @since 0.1.0
 */
export class Png extends Context.Service<Png, Writer>()("effect-diagram/png/Png") {}
