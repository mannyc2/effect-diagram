/** The live board's zoom: the view's own placement, its math and its words. */
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Number from "effect/Number"

/** The view's own placement: a scale about the drawing's origin, then a move, in scene units. */
export interface Zoom {
  readonly x: number
  readonly y: number
  readonly scale: number
}
/** The size of the scene on screen, all the zoom reads of it. */
export interface Size {
  readonly width: number
  readonly height: number
}
export const UNZOOMED: Zoom = { x: 0, y: 0, scale: 1 }
/** A zoom in words, for the live region. */
export const zoomSaid = (z: Zoom) => `Zoomed to ${Math.round(z.scale * 100)}%.`

/** Zoomed by `by` about a point of the box, between 1 and 8 times, and panned so a quarter of the room still shows it. */
export const zoomed = (
  z: Zoom,
  scene: Size,
  by: number,
  at: Scene.Point,
  pan: Scene.Point = { x: 0, y: 0 }
): Zoom => {
  if (!globalThis.Number.isFinite(by) || by <= 0 || !globalThis.Number.isFinite(z.scale) || z.scale <= 0) return z
  const scale = Number.clamp(z.scale * by, { minimum: 1, maximum: 8 })
  const k = scale / z.scale
  // A scale of at least 1 keeps the minimum at or under the maximum.
  const clamp = (v: number, size: number) => Number.clamp(v, { minimum: size / 4 - size * scale, maximum: size * 0.75 })
  const nx = clamp(at.x - (at.x - z.x) * k + pan.x, scene.width)
  const ny = clamp(at.y - (at.y - z.y) * k + pan.y, scene.height)
  return globalThis.Number.isFinite(nx) && globalThis.Number.isFinite(ny) ? { scale, x: nx, y: ny } : z
}
