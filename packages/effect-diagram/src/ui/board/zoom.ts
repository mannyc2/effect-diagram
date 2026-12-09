/** The live board's zoom: the view's own placement, its math and its words. */
import type * as Scene from "../../Scene.ts"

/** The view's own placement: a scale about the drawing's origin, then a move, in scene units. */
export interface Zoom {
  readonly x: number
  readonly y: number
  readonly scale: number
}
export const UNZOOMED: Zoom = { x: 0, y: 0, scale: 1 }
/** A zoom in words, for the live region. */
export const zoomSaid = (z: Zoom) => `Zoomed to ${Math.round(z.scale * 100)}%.`

/** Zoomed by `by` about a point of the box, between 1 and 8 times, and panned so a quarter of the room still shows it. */
export const zoomed = (
  z: Zoom,
  scene: Scene.Scene,
  by: number,
  at: Scene.Point,
  pan: Scene.Point = { x: 0, y: 0 }
): Zoom => {
  if (!Number.isFinite(by) || by <= 0 || !Number.isFinite(z.scale) || z.scale <= 0) return z
  const scale = Math.min(8, Math.max(1, z.scale * by))
  const k = scale / z.scale
  const clamp = (v: number, size: number) => Math.min(size * 0.75, Math.max(size / 4 - size * scale, v))
  const nx = clamp(at.x - (at.x - z.x) * k + pan.x, scene.width)
  const ny = clamp(at.y - (at.y - z.y) * k + pan.y, scene.height)
  return Number.isFinite(nx) && Number.isFinite(ny) ? { scale, x: nx, y: ny } : z
}
