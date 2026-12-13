/**
 * Viewports: the fixed size a drawing is shown at, for video and for images posted where their size is set. A
 * viewport says its size in px, how a scene of another size takes it (`fit`), what shows behind it (`backdrop`), and
 * the margins a player's controls, captions or a profile may cover (`safe`). `safeBox` is where text must stay, which
 * `Scene.lint` checks when given it as `safeArea`, and where a timeline frames its camera.
 *
 * The presets are the common sizes: `vertical` (reels, shorts, stories), `landscape`, `square`, `slide` and `og`,
 * each taking options over its defaults. A viewport is plain data with its own brand (`isViewport`), so a spread keeps
 * it; `Schema` brands on decode and leaves the brand out on encode. "Frame" is kept for one rendered frame of an
 * animation (`Frames`).
 *
 * @since 1.0.0
 */
import { dual } from "effect/Function"
import * as Number from "effect/Number"
import * as Predicate from "effect/Predicate"
import * as Schema_ from "effect/Schema"
import type * as Scene from "./Scene.ts"

/** A viewport's brand: an own string key every viewport carries, so a spread keeps it. `isViewport` checks it. */
export const TypeId = "~effect-diagram/scene/Viewport" as const

/** The type of a viewport's brand. */
export type TypeId = typeof TypeId

/** Margins in px a viewport keeps text out of, from each edge; 0 when not given. */
export interface Margins {
  /** Kept clear from the top edge, in px. */
  readonly top?: number | undefined
  /** Kept clear from the right edge, in px. */
  readonly right?: number | undefined
  /** Kept clear from the bottom edge, in px. */
  readonly bottom?: number | undefined
  /** Kept clear from the left edge, in px. */
  readonly left?: number | undefined
}

/** How a scene of another size takes a viewport: whole inside it, filling it, or as it is. */
export type FitMode = "contain" | "cover" | "none"

/** A fixed viewport: its size in px, how a scene fits it, what shows behind it and the margins text keeps out of. */
export interface Viewport {
  /** The viewport's brand. */
  readonly [TypeId]: TypeId
  /** Its width in CSS px, above 0. */
  readonly width: number
  /** Its height in CSS px, above 0. */
  readonly height: number
  /** The margins text keeps out of: a player's controls, captions or a profile cover them. */
  readonly safe?: Margins | undefined
  /** How a scene of another size takes it (`"contain"` when not given). */
  readonly fit?: FitMode | undefined
  /** What shows behind the scene: the look's `"canvas"`, nothing (`"transparent"`), or any colour. */
  readonly backdrop?: string | undefined
}

/** What the constructors and presets take: any field of a viewport, over the preset's own. */
export interface ViewportOptions {
  /** Its width in CSS px. */
  readonly width?: number | undefined
  /** Its height in CSS px. */
  readonly height?: number | undefined
  /** The margins text keeps out of. */
  readonly safe?: Margins | undefined
  /** How a scene of another size takes it. */
  readonly fit?: FitMode | undefined
  /** What shows behind the scene. */
  readonly backdrop?: string | undefined
}

/** Whether a value is a viewport: it carries the viewport brand. Total: any value may be asked. */
export const isViewport = (u: unknown): u is Viewport => Predicate.hasProperty(u, TypeId) && u[TypeId] === TypeId

/**
 * A viewport as data, for configs, RPC and agents: decoding checks a finite size above 0 and brands it; encoding
 * leaves the brand out.
 */
export const Schema: Schema_.Codec<Viewport, unknown> = /*#__PURE__*/ (() => {
  const positive = Schema_.Finite.check(Schema_.isGreaterThan(0))
  const margin = Schema_.optionalKey(Schema_.Finite)
  return Schema_.Struct({
    [TypeId]: Schema_.tagDefaultOmit(TypeId),
    width: positive,
    height: positive,
    safe: Schema_.optionalKey(Schema_.Struct({ top: margin, right: margin, bottom: margin, left: margin })),
    fit: Schema_.optionalKey(Schema_.Literals(["contain", "cover", "none"])),
    backdrop: Schema_.optionalKey(Schema_.String)
  }).annotate({ identifier: "Viewport" })
})()

/** The given fields that are set, so an option left out keeps the preset's. */
const given = (options: ViewportOptions | undefined): ViewportOptions => {
  if (options === undefined) return {}
  const out: { -readonly [K in keyof ViewportOptions]: ViewportOptions[K] } = {}
  if (options.width !== undefined) out.width = options.width
  if (options.height !== undefined) out.height = options.height
  if (options.safe !== undefined) out.safe = options.safe
  if (options.fit !== undefined) out.fit = options.fit
  if (options.backdrop !== undefined) out.backdrop = options.backdrop
  return out
}

/**
 * A viewport of the given size and fields. The size is taken as given: `Schema` is what checks it, for a viewport
 * from outside the program.
 */
export const make = (options: ViewportOptions & { readonly width: number; readonly height: number }): Viewport => ({
  [TypeId]: TypeId,
  ...given(options),
  width: options.width,
  height: options.height
})

const preset = (width: number, height: number, own: ViewportOptions = {}) => (options?: ViewportOptions): Viewport => {
  const set = given(options)
  return make({ ...own, ...set, width: set.width ?? width, height: set.height ?? height })
}

/**
 * A vertical short video, as reels, shorts and stories take it: 1080 by 1920, its top 220 px and bottom 420 px kept
 * clear of the platforms' own controls and captions.
 */
export const vertical: (options?: ViewportOptions) => Viewport = /*#__PURE__*/ preset(1080, 1920, {
  safe: { top: 220, bottom: 420 }
})

/** A widescreen video: 1920 by 1080. */
export const landscape: (options?: ViewportOptions) => Viewport = /*#__PURE__*/ preset(1920, 1080)

/** A square post: 1080 by 1080. */
export const square: (options?: ViewportOptions) => Viewport = /*#__PURE__*/ preset(1080, 1080)

/** A presentation slide: 1600 by 900, 60 px kept clear at the top and bottom and 80 px at the sides. */
export const slide: (options?: ViewportOptions) => Viewport = /*#__PURE__*/ preset(1600, 900, {
  safe: { top: 60, right: 80, bottom: 60, left: 80 }
})

/** A link's preview image (Open Graph): 1200 by 630. */
export const og: (options?: ViewportOptions) => Viewport = /*#__PURE__*/ preset(1200, 630)

/** The viewport with another fit. Subject first, or piped. */
export const withFit: {
  (fit: FitMode): (self: Viewport) => Viewport
  (self: Viewport, fit: FitMode): Viewport
} = /*#__PURE__*/ dual(
  (args) => isViewport(args[0]),
  (self: Viewport, fit: FitMode): Viewport => ({ ...self, fit })
)

/** The viewport with other margins. Subject first, or piped. */
export const withSafe: {
  (safe: Margins): (self: Viewport) => Viewport
  (self: Viewport, safe: Margins): Viewport
} = /*#__PURE__*/ dual(
  (args) => isViewport(args[0]),
  (self: Viewport, safe: Margins): Viewport => ({ ...self, safe })
)

/** The viewport with another backdrop. Subject first, or piped. */
export const withBackdrop: {
  (backdrop: string): (self: Viewport) => Viewport
  (self: Viewport, backdrop: string): Viewport
} = /*#__PURE__*/ dual(
  (args) => isViewport(args[0]),
  (self: Viewport, backdrop: string): Viewport => ({ ...self, backdrop })
)

/**
 * The box inside a viewport's margins, in its px: where text stays clear of what covers the edges. Any viewport-sized
 * value is taken (its width, height and margins).
 */
export const safeBox = (
  self: { readonly width: number; readonly height: number; readonly safe?: Margins | undefined }
): Scene.Box => {
  const { top = 0, right = 0, bottom = 0, left = 0 } = self.safe ?? {}
  return {
    x: left,
    y: top,
    width: Number.max(0, self.width - left - right),
    height: Number.max(0, self.height - top - bottom)
  }
}
