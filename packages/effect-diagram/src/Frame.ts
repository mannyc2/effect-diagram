/**
 * Fixed frames, for video and for images posted where their size is set: the size a drawing is held to, how a scene
 * of another size takes it, what shows behind it, and the margins a player's controls, captions or a profile may
 * cover. The presets are the common sizes, without margins: each platform draws its own controls, so the margins
 * are the author's to give (`{ ...Frame.reel, safe: { top: 220, bottom: 420 } }`). `safeBox` is where text must
 * stay, which `Scene.lint` checks when given it as `safeArea`.
 *
 * @since 1.0.0
 */
import type * as Scene from "./Scene.ts"

/** Margins in px a frame keeps text out of, from each edge; none when not given. */
export interface Margins {
  readonly top?: number | undefined
  readonly right?: number | undefined
  readonly bottom?: number | undefined
  readonly left?: number | undefined
}

/** A fixed frame: its size in px, how a scene fits it, what shows behind it and the margins text keeps out of. */
export interface Frame {
  readonly width: number
  readonly height: number
  /** How a scene of another size takes the frame: whole inside it (`"contain"`), filling it (`"cover"`), or as is. */
  readonly fit?: "contain" | "cover" | "none" | undefined
  /** What shows behind the scene: the look's `"canvas"`, nothing (`"transparent"`), or any colour. */
  readonly background?: string | undefined
  readonly safe?: Margins | undefined
}

/** A vertical short video, as reels, shorts and stories take it: 1080 by 1920. */
export const reel: Frame = { width: 1080, height: 1920 }

/** A widescreen video: 1920 by 1080. */
export const video: Frame = { width: 1920, height: 1080 }

/** A square post: 1080 by 1080. */
export const square: Frame = { width: 1080, height: 1080 }

/** A link's preview image (Open Graph): 1200 by 630. */
export const og: Frame = { width: 1200, height: 630 }

/** The box inside a frame's margins, in its px: where text stays clear of what covers the edges. */
export const safeBox = (frame: Frame): Scene.Box => {
  const { top = 0, right = 0, bottom = 0, left = 0 } = frame.safe ?? {}
  return {
    x: left,
    y: top,
    width: Math.max(0, frame.width - left - right),
    height: Math.max(0, frame.height - top - bottom)
  }
}
