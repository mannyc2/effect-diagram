/**
 * The board's camera (`Board.camera`): a wheel zooms about the pointer (or pans, `CameraOptions.wheelBehavior`), a
 * pinch zooms about its middle, and `+`/`=`, `-` and `0` walk the zoom steps about the middle of the view. Every zoom
 * is anchored: the world point under the anchor stays under it (`Camera.zoomAt`), and the zoom stays in its bounds.
 */
import * as Camera from "@effect-diagram/scene/Camera"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as SubscriptionRef from "effect/SubscriptionRef"
import type { CameraOptions, Input, State } from "./boardTypes.ts"
import { type Live, set } from "./live.ts"

/** The zoom steps the keys walk when the page gives none. */
export const ZOOM_STEPS: ReadonlyArray<number> = [0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4]

type ZoomKey = "+" | "=" | "-" | "0"

/** Whether a key moves the camera. */
export const isZoomKey = (key: string): key is ZoomKey => key === "+" || key === "=" || key === "-" || key === "0"

const bounds = (options: CameraOptions | undefined) => {
  const steps = options?.zoomSteps ?? ZOOM_STEPS
  return {
    min: options?.minZoom ?? Math.min(...steps, 1),
    max: options?.maxZoom ?? Math.max(...steps, 1),
    steps: Array.sort(steps, (a: number, b: number) => (a < b ? -1 : a > b ? 1 : 0))
  }
}

/** The view's size, in its own px: the board's width when known, else the scene's. */
export const viewportOf = <M>(s: State<M>): Scene.Size => {
  const width = s.width !== undefined && s.width > 0 ? s.width : s.scene.width
  const scale = s.scene.width > 0 ? width / s.scene.width : 1
  return { width, height: s.scene.height * scale }
}

/** `camera` zoomed by `factor` about `anchor` (in the view's px), the zoom kept in its bounds. */
export const zoomed = (
  camera: Camera.Camera,
  factor: number,
  anchor: Scene.Point,
  viewport: Scene.Size,
  options: CameraOptions | undefined
): Camera.Camera => {
  const { max, min } = bounds(options)
  const target = Number.clamp(camera.zoom * factor, { minimum: min, maximum: max })
  return target === camera.zoom ? camera : Camera.zoomAt(camera, target / camera.zoom, anchor, viewport)
}

/** The next zoom step after `zoom`, up or down; the same zoom at either end. */
export const stepFrom = (zoom: number, up: boolean, options: CameraOptions | undefined): number => {
  const { steps } = bounds(options)
  const next = up ? Array.findFirst(steps, (z) => z > zoom + 1e-9) : Array.findLast(steps, (z) => z < zoom - 1e-9)
  return next._tag === "Some" ? next.value : zoom
}

/** A camera input: a wheel, a pinch or a zoom key. */
export type CameraInput =
  | Extract<Input, { readonly _tag: "Wheel" | "Pinch" }>
  | { readonly _tag: "Key"; readonly key: ZoomKey }

/** The camera after a camera input, in a view of `viewport` px: the same camera when the input moves nothing. */
export const cameraAfter = (
  camera: Camera.Camera,
  input: CameraInput,
  viewport: Scene.Size,
  options: CameraOptions | undefined
): Camera.Camera => {
  switch (input._tag) {
    case "Wheel": {
      const behavior = input.ctrl === true ? "zoom" : options?.wheelBehavior ?? "zoom"
      return behavior === "none"
        ? camera
        : behavior === "pan"
        ? Camera.panBy(camera, { x: input.deltaX / camera.zoom, y: input.deltaY / camera.zoom })
        : zoomed(camera, Math.pow(2, -input.deltaY / 500), input.at, viewport, options)
    }
    case "Pinch":
      return input.scale > 0 && input.scale < Infinity
        ? zoomed(camera, input.scale, input.at, viewport, options)
        : camera
    case "Key": {
      const zoom = input.key === "0" ? 1 : stepFrom(camera.zoom, input.key !== "-", options)
      const middle = { x: viewport.width / 2, y: viewport.height / 2 }
      return zoomed(camera, zoom / camera.zoom, middle, viewport, options)
    }
  }
}

/** A camera input handled on a board: its camera and its state move together. */
export const handleCamera = <M, E>(live: Live<M, E>, s: State<M>, input: CameraInput): Effect.Effect<void> =>
  Effect.gen(function*() {
    const camera = yield* SubscriptionRef.get(live.camera)
    const next = cameraAfter(camera, input, viewportOf(s), live.options.camera)
    if (next === camera) return
    yield* SubscriptionRef.set(live.camera, next)
    yield* set(live, { camera: next })
  })
