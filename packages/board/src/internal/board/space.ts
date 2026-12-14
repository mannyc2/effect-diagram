/**
 * Where the board's view px fall on its scene. The board's camera centres a viewport, the box of the scene on screen
 * (a view px is a scene unit at zoom 1, as the view's viewBox draws them): its `(x, y)` is the scene point at the
 * viewport's middle. Until the page moves it, the camera frames the drawing as drawn (`home`) and follows it as it
 * changes, so a sample's px are the scene's own. A drag reads the same camera with its point at the viewport's
 * `(0, 0)` (`Drag.StartOptions.camera`, the drag semantics' point 7), and keeps the one of its press. Plain.
 */
import * as Camera from "@effect-diagram/scene/Camera"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Option from "effect/Option"

/** How far a press moves before it drags, in the view's px: the board's input, its cast and its pointer chart's. */
export const SLOP = 3

/** Whether the pointer has left the press point by more than the slop, in the view's px. */
export const past = (at: Scene.Point, from: Scene.Point): boolean =>
  Math.sqrt((at.x - from.x) ** 2 + (at.y - from.y) ** 2) > SLOP

/** The viewport the board's camera centres: the box of the scene on screen. */
export const viewportOf = (scene: Scene.Scene): Scene.Size => ({ width: scene.width, height: scene.height })

/** The camera that frames a scene as drawn: the scene's middle at the viewport's, zoom 1, unturned. */
export const home = (scene: Scene.Scene): Camera.Camera => Camera.make({ x: scene.width / 2, y: scene.height / 2 })

/** Whether a camera frames the scene as drawn (`home`). */
export const atHome = (camera: Camera.Camera, scene: Scene.Scene): boolean =>
  camera.x === scene.width / 2 && camera.y === scene.height / 2 && camera.zoom === 1 && camera.rotate === 0

/** A viewport of no size: a camera read over it has its point at the view's `(0, 0)`. */
const ORIGIN: Scene.Size = { width: 0, height: 0 }

/**
 * The board's camera as a drag reads it: its point the scene point at the viewport's `(0, 0)`, its zoom and turn kept.
 * A camera with no zoom to read through is read as `home`.
 */
export const dragCamera = (camera: Camera.Camera, scene: Scene.Scene): Camera.Camera =>
  Option.match(Camera.unproject(camera, viewportOf(scene), { x: 0, y: 0 }), {
    onNone: () => Camera.identity,
    onSome: (at) => Camera.make({ x: at.x, y: at.y, zoom: camera.zoom, rotate: camera.rotate })
  })

/**
 * A drag's camera (`dragCamera`) as the board's again: its point the scene point at the viewport's middle, its zoom and
 * turn kept. A camera with no zoom to read through is read as `home`.
 */
export const centred = (drag: Camera.Camera, scene: Scene.Scene): Camera.Camera =>
  Option.match(Camera.unproject(drag, ORIGIN, { x: scene.width / 2, y: scene.height / 2 }), {
    onNone: () => home(scene),
    onSome: (at) => Camera.make({ x: at.x, y: at.y, zoom: drag.zoom, rotate: drag.rotate })
  })

/** The scene point a view px shows through a drag's camera (`dragCamera`). */
export const sceneAt = (drag: Camera.Camera, at: Scene.Point): Scene.Point =>
  Option.getOrElse(Camera.unproject(drag, ORIGIN, at), () => at)

/** Where a scene point shows in the view's px through a drag's camera (`dragCamera`). */
export const screenAt = (drag: Camera.Camera, point: Scene.Point): Scene.Point => Camera.project(drag, ORIGIN, point)

/** The scene point a view px shows on a board: its camera centring the scene on screen. */
export const toScene = (
  s: { readonly camera: Camera.Camera; readonly scene: Scene.Scene },
  at: Scene.Point
): Scene.Point => sceneAt(dragCamera(s.camera, s.scene), at)

/** Where a scene point shows in a board's view px: its camera centring the scene on screen. */
export const toScreen = (
  s: { readonly camera: Camera.Camera; readonly scene: Scene.Scene },
  point: Scene.Point
): Scene.Point => screenAt(dragCamera(s.camera, s.scene), point)
