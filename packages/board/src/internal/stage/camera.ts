/**
 * The stage's camera (`Stage.camera`, `CameraOptions`). The stage is given no viewport, so its camera is read the way
 * a drag reads `StartOptions.camera`: its `(x, y)` is the scene point at the view's `(0, 0)`, and a view point `p`
 * shows the scene point `(x, y) + p / zoom` (`Camera.unproject` over a 0 × 0 viewport). A wheel zooms about its point
 * (`wheelBehavior` "zoom", the default; also any wheel with Control, `ctrl`, as a trackpad's pinch comes, or with
 * Command, `meta`, unless the wheel does nothing), pans by its deltas ("pan"), or does nothing ("none"); a pinch zooms
 * by its `scale` about its point; `+` and `=` step up through `zoomSteps`, `-` down, and `0` goes back to zoom 1,
 * about the middle of the scene's room as the view shows it at zoom 1. Every zoom is anchored (the scene point under
 * the anchor stays under it) and kept within `minZoom` and `maxZoom`, which default to the steps' ends.
 */
import * as Camera from "@effect-diagram/scene/Camera"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import type { CameraOptions, Input } from "./stageTypes.ts"

/** The zoom steps the keys walk when the page gives none. */
export const ZOOM_STEPS: ReadonlyArray<number> = [0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4]

/** The viewport the stage's camera is read in: none, so its `(x, y)` is the scene point at the view's `(0, 0)`. */
const AT_ORIGIN: Scene.Size = { width: 0, height: 0 }

/** The scene point a view point shows. */
export const toScene = (camera: Camera.Camera, at: Scene.Point): Scene.Point =>
  Option.getOrElse(Camera.unproject(camera, AT_ORIGIN, at), () => at)

/** The view point a scene point shows at. */
export const toView = (camera: Camera.Camera, at: Scene.Point): Scene.Point => Camera.project(camera, AT_ORIGIN, at)

/** The zoom steps in order, and the bounds every zoom is kept within. */
export interface Bounds {
  readonly steps: ReadonlyArray<number>
  readonly min: number
  readonly max: number
}

const isZoom = (z: number): boolean => z > 0 && globalThis.Number.isFinite(z)

/** The steps (each a zoom above 0), and the bounds: `minZoom` and `maxZoom` where given, else the steps' ends and 1. */
export const boundsOf = (options: CameraOptions | undefined): Bounds => {
  const steps = Array.sort(Array.filter(options?.zoomSteps ?? ZOOM_STEPS, isZoom), Number.Order)
  const least = options?.minZoom !== undefined && isZoom(options.minZoom) ? options.minZoom : Math.min(...steps, 1)
  const most = options?.maxZoom !== undefined && isZoom(options.maxZoom) ? options.maxZoom : Math.max(...steps, 1)
  return { steps, min: Math.min(least, most), max: Math.max(least, most) }
}

/** `camera` zoomed by `factor` about `anchor` (view px), the zoom kept in bounds: the same camera where none changes. */
export const zoomed = (camera: Camera.Camera, factor: number, anchor: Scene.Point, bounds: Bounds): Camera.Camera => {
  if (!isZoom(factor)) return camera
  const zoom = Number.clamp(camera.zoom * factor, { minimum: bounds.min, maximum: bounds.max })
  return zoom === camera.zoom ? camera : Camera.zoomAt(camera, zoom / camera.zoom, anchor, AT_ORIGIN)
}

/** The next zoom step above `zoom` (or below), kept in bounds; `zoom` itself past the last step. */
export const stepFrom = (zoom: number, up: boolean, bounds: Bounds): number => {
  const next = up
    ? Array.findFirst(bounds.steps, (z) => z > zoom + 1e-9)
    : Array.findLast(bounds.steps, (z) => z < zoom - 1e-9)
  return Number.clamp(Option.getOrElse(next, () => zoom), { minimum: bounds.min, maximum: bounds.max })
}

/** The keys that move the camera. */
export type ZoomKey = "+" | "=" | "-" | "0"

/** Whether a key moves the camera. */
export const isZoomKey = (key: string): key is ZoomKey => key === "+" || key === "=" || key === "-" || key === "0"

/**
 * A wheel, with Command held (`meta`) apart from Control (`ctrl`), as the board's view gives it. C4's frozen `Input`
 * does not name `meta`, so a host sets it on the wheel it gives, and the camera reads it here.
 */
export type CameraWheel = Extract<Input, { readonly _tag: "Wheel" }> & { readonly meta?: boolean | undefined }

/** An input that moves the camera: a wheel, a pinch or a zoom key. */
export type CameraInput =
  | CameraWheel
  | Extract<Input, { readonly _tag: "Pinch" }>
  | { readonly _tag: "Key"; readonly key: ZoomKey }

/** The camera moved by a wheel's deltas, in view px. */
const panned = (camera: Camera.Camera, dx: number, dy: number): Camera.Camera => {
  const [from, to] = [toScene(camera, { x: 0, y: 0 }), toScene(camera, { x: dx, y: dy })]
  return Camera.panBy(camera, { x: to.x - from.x, y: to.y - from.y })
}

/**
 * A wheel's zoom for `deltaY` px: `2 ^ (-deltaY / 500)`, 500 px of wheel up doubling it. With Control (`ctrl`),
 * `exp(-deltaY / 100)`: Chrome sends a trackpad's pinch of `s` as Control wheels summing to `-100 ln s`, so the camera
 * follows the fingers. Each such wheel's zoom is capped at `2 ^ (max(|deltaY|, 100) / 500)`, a plain wheel's for its
 * own delta or for 100 px, the more: a mouse's notch with Control, 100 px or more, zooms as without it (`2 ^ 0.2` for
 * 100 px, not e), and notches the browser coalesced into one wheel as that many notches. The cap first binds at
 * `20 ln 2` = 13.86 px, past any wheel of a pinch's (a few px each). Command alone (`meta`) keeps a plain wheel's
 * zoom: a Mac's two-finger scroll with Command held sends a few px a wheel, and with its momentum would zoom to the
 * most at a pinch's. A delta that is not finite zooms nothing.
 */
const wheelZoom = (deltaY: number, ctrl: boolean): number => {
  if (!ctrl) return Math.pow(2, -deltaY / 500)
  const d = Math.abs(deltaY)
  const by = Math.min(Math.exp(d / 100), Math.pow(2, Math.max(d, 100) / 500))
  return deltaY < 0 ? by : 1 / by
}

/**
 * The camera after a camera input, over a scene `room` px in size: the same camera where the input moves nothing. A
 * wheel zooms by `wheelZoom`: `2 ^ (-deltaY / 500)`, 500 px of wheel up doubling it, and with `ctrl`, a trackpad's
 * pinch, by `exp(-deltaY / 100)`, each wheel's capped at a plain wheel's zoom for 100 px or for its own delta. One with
 * `ctrl` or `meta` zooms under "pan" too.
 */
export const cameraAfter = (
  camera: Camera.Camera,
  input: CameraInput,
  room: Scene.Size,
  options: CameraOptions | undefined
): Camera.Camera => {
  const bounds = boundsOf(options)
  switch (input._tag) {
    case "Wheel": {
      const behavior = options?.wheelBehavior ?? "zoom"
      if (behavior === "none") return camera
      return behavior === "pan" && input.ctrl !== true && input.meta !== true
        ? panned(camera, input.deltaX, input.deltaY)
        : zoomed(camera, wheelZoom(input.deltaY, input.ctrl === true), input.at, bounds)
    }
    case "Pinch":
      return zoomed(camera, input.scale, input.at, bounds)
    case "Key": {
      const zoom = input.key === "0" ? 1 : stepFrom(camera.zoom, input.key !== "-", bounds)
      return zoomed(camera, zoom / camera.zoom, { x: room.width / 2, y: room.height / 2 }, bounds)
    }
  }
}
