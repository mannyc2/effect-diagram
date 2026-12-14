/**
 * Cameras: how one space shows in another. A `Camera` looks at a world point (`x`, `y`) at the middle of a viewport,
 * zoomed (`zoom` screen px per world px) and turned (`rotate` degrees clockwise): `project` takes a world point to the
 * screen and `unproject` brings it back. `zoomAt` zooms about a point of the screen, so what is under the pointer stays
 * under it; `fitBox` frames a box; `interpolate` flies from one camera to another along van Wijk and Nuij's path
 * (zoom out, pan, zoom in) or with the zoom's logarithm moving evenly; `toMatrix` gives the SVG map a scene's
 * `camera` takes. A camera is plain data with its own brand (`isCamera`), so a spread keeps it.
 *
 * A `Placement` is where a drawing sits in another space: its origin at `x`, `y`, scaled, then turned `rotate` degrees
 * clockwise about that origin (R-CHAR-03). `toSpace` and `fromSpace` carry points (and outlines) between a drawing
 * and the space it sits in, and `compose` stacks placements, or cameras, one inside another. `Scene.place` makes a
 * placement from a drawing and where its points should land.
 *
 * Board, Stage, Motion and Render share this one camera, from Layer 0.
 *
 * @since 1.0.0
 */
import * as Array from "effect/Array"
import { dual } from "effect/Function"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as Schema_ from "effect/Schema"
import * as Outlines from "./internal/scene/outline.ts"
import type { Box, Matrix, Outline, Placement, Point } from "./internal/scene/sceneTypes.ts"
import type { Size } from "./Scene.ts"

export type {
  /** Where a drawing sits in another space: origin, scale, then a clockwise turn in degrees about the origin. */
  Placement
} from "./internal/scene/sceneTypes.ts"

/** A camera's brand: an own string key every camera carries, so a spread keeps it. `isCamera` checks it. */
export const TypeId = "~effect-diagram/scene/Camera" as const

/** The type of a camera's brand. */
export type TypeId = typeof TypeId

/** A camera: the world point at the middle of the viewport, its zoom, and its clockwise turn in degrees. */
export interface Camera {
  /** The camera's brand. */
  readonly [TypeId]: TypeId
  /** The world x at the middle of the viewport. */
  readonly x: number
  /** The world y at the middle of the viewport. */
  readonly y: number
  /** Screen px per world px, above 0. */
  readonly zoom: number
  /** Its clockwise turn, in degrees. */
  readonly rotate: number
}

/** How `fitBox` frames a box: the room it leaves, the zoom it keeps within, and whether the box fits whole. */
export interface FitCameraOptions {
  /** Room around the box, in screen px (24). */
  readonly padding?: number | undefined
  /** The least zoom (0.1). */
  readonly minZoom?: number | undefined
  /** The most zoom (8). */
  readonly maxZoom?: number | undefined
  /** `"contain"` shows the whole box (the default); `"cover"` fills the viewport with it. */
  readonly fit?: "contain" | "cover" | undefined
}

/** How `interpolate` flies between two cameras. */
export interface InterpolateOptions {
  /** `"van-wijk-nuij"`, zooming out to pan and in again (the default), or `"log-zoom"`, the zoom's log moving evenly. */
  readonly mode?: "van-wijk-nuij" | "log-zoom" | undefined
  /** How far a van Wijk–Nuij flight zooms out to pan: its ρ (1.42). */
  readonly rho?: number | undefined
  /** The screen width in px the flight is planned for, which sets how far a pan counts against a zoom (1000). */
  readonly span?: number | undefined
}

/** Whether a value is a camera: it carries the camera brand. Total: any value may be asked. */
export const isCamera = (u: unknown): u is Camera => Predicate.hasProperty(u, TypeId) && u[TypeId] === TypeId

/** A camera as data: decoding checks finite numbers and a zoom above 0 and brands it; encoding leaves the brand out. */
export const Schema: Schema_.Codec<Camera, unknown> = /*#__PURE__*/ (() =>
  Schema_.Struct({
    [TypeId]: Schema_.tagDefaultOmit(TypeId),
    x: Schema_.Finite,
    y: Schema_.Finite,
    zoom: Schema_.Finite.check(Schema_.isGreaterThan(0)),
    rotate: Schema_.Finite
  }).annotate({ identifier: "Camera" }))()

/** A camera at the given point, zoom and turn: the origin, 1 and 0 when not given. */
export const make = (options?: {
  readonly x?: number | undefined
  readonly y?: number | undefined
  readonly zoom?: number | undefined
  readonly rotate?: number | undefined
}): Camera => ({
  [TypeId]: TypeId,
  x: options?.x ?? 0,
  y: options?.y ?? 0,
  zoom: options?.zoom ?? 1,
  rotate: options?.rotate ?? 0
})

/** The camera that changes nothing: the origin at the middle, zoom 1, no turn. */
export const identity: Camera = /*#__PURE__*/ make()

const rad = (deg: number): number => (deg * Math.PI) / 180

/** `v` turned by `deg` degrees clockwise (on a screen whose y points down). */
const turn = (v: Point, deg: number): Point => {
  const [c, s] = [Math.cos(rad(deg)), Math.sin(rad(deg))]
  return { x: c * v.x - s * v.y, y: s * v.x + c * v.y }
}

/** A finite number, else `fallback`. */
const finite = (v: number | undefined, fallback: number): number =>
  v !== undefined && globalThis.Number.isFinite(v) ? v : fallback

/** The camera that frames a world box in a viewport of the given size, centred, unturned. */
export const fitBox = (box: Box, viewport: Size, options?: FitCameraOptions): Camera => {
  const padding = finite(options?.padding, 24)
  const [least, most] = [finite(options?.minZoom, 0.1), finite(options?.maxZoom, 8)]
  const room = {
    width: Number.max(1, viewport.width - 2 * padding),
    height: Number.max(1, viewport.height - 2 * padding)
  }
  const [across, down] = [room.width / box.width, room.height / box.height]
  const wanted = options?.fit === "cover" ? Number.max(across, down) : Number.min(across, down)
  const zoom = Number.clamp(globalThis.Number.isNaN(wanted) ? most : wanted, { minimum: least, maximum: most })
  return make({ x: box.x + box.width / 2, y: box.y + box.height / 2, zoom })
}

/** The camera moved by a world distance. Subject first, or piped. */
export const panBy: {
  (delta: Point): (self: Camera) => Camera
  (self: Camera, delta: Point): Camera
} = /*#__PURE__*/ dual(
  (args) => isCamera(args[0]),
  (self: Camera, delta: Point): Camera => ({ ...self, x: self.x + delta.x, y: self.y + delta.y })
)

/** Where a world point shows on the screen of a viewport of the given size. */
export const project = (camera: Camera, viewport: Size, world: Point): Point => {
  const v = turn({ x: (world.x - camera.x) * camera.zoom, y: (world.y - camera.y) * camera.zoom }, camera.rotate)
  return { x: viewport.width / 2 + v.x, y: viewport.height / 2 + v.y }
}

/** The world point that shows at a screen point; none when the camera's zoom is not a finite number above 0. */
export const unproject = (camera: Camera, viewport: Size, screen: Point): Option.Option<Point> => {
  if (!(camera.zoom > 0 && globalThis.Number.isFinite(camera.zoom))) return Option.none()
  const v = turn({ x: screen.x - viewport.width / 2, y: screen.y - viewport.height / 2 }, -camera.rotate)
  return Option.some({ x: camera.x + v.x / camera.zoom, y: camera.y + v.y / camera.zoom })
}

/**
 * The camera zoomed by `factor` about a screen point, which keeps showing the same world point. A factor that is not
 * a finite number above 0 leaves the camera as it is. Subject first, or piped.
 */
export const zoomAt: {
  (factor: number, anchorScreen: Point, viewport: Size): (self: Camera) => Camera
  (self: Camera, factor: number, anchorScreen: Point, viewport: Size): Camera
} = /*#__PURE__*/ dual(
  (args) => isCamera(args[0]),
  (self: Camera, factor: number, anchorScreen: Point, viewport: Size): Camera => {
    const zoom = self.zoom * factor
    if (!(factor > 0 && globalThis.Number.isFinite(zoom) && zoom > 0)) return self
    return Option.match(unproject(self, viewport, anchorScreen), {
      onNone: () => self,
      onSome: (world) => {
        const v = turn(
          { x: anchorScreen.x - viewport.width / 2, y: anchorScreen.y - viewport.height / 2 },
          -self.rotate
        )
        return { ...self, zoom, x: world.x - v.x / zoom, y: world.y - v.y / zoom }
      }
    })
  }
)

/** Two cameras as one: what `inner` shows, seen through `outer` (each about the viewport's middle). */
const composeCameras = (outer: Camera, inner: Camera): Camera => {
  const back = turn({ x: outer.x / inner.zoom, y: outer.y / inner.zoom }, -inner.rotate)
  return make({
    x: inner.x + back.x,
    y: inner.y + back.y,
    zoom: outer.zoom * inner.zoom,
    rotate: outer.rotate + inner.rotate
  })
}

/**
 * Two cameras, or two placements, as one: a drawing placed at `inner` inside a drawing placed at `outer`; a view
 * through `inner` seen through `outer`. Subject (the outer one) first, or piped.
 */
export const compose: {
  (inner: Camera): (outer: Camera) => Camera
  (inner: Placement): (outer: Placement) => Placement
  (outer: Camera, inner: Camera): Camera
  (outer: Placement, inner: Placement): Placement
} = /*#__PURE__*/ dual(
  2,
  (outer: Camera | Placement, inner: Camera | Placement): Camera | Placement => {
    // The overloads pair a camera with a camera and a placement with a placement; a mix keeps the outer one.
    if (isCamera(outer)) return isCamera(inner) ? composeCameras(outer, inner) : outer
    return isCamera(inner) ? outer : Outlines.compose(outer, inner)
  }
)

/** A drawing's point, or outline (R-CHAR-17), in the space a placement maps it into (R-CHAR-03). */
export const toSpace: {
  (point: Point): (placement: Placement) => Point
  (outline: Outline): (placement: Placement) => Outline
  (placement: Placement, point: Point): Point
  (placement: Placement, outline: Outline): Outline
} = /*#__PURE__*/ dual(2, Outlines.toSpace)

/** A point of the space a placement maps into, back in the drawing's own space; the origin when its scale is 0. */
export const fromSpace: {
  (point: Point): (placement: Placement) => Point
  (placement: Placement, point: Point): Point
} = /*#__PURE__*/ dual(2, Outlines.fromSpace)

/** The SVG map (`x' = a x + c y + e`, `y' = b x + d y + f`) a camera makes in a viewport of the given size. */
export const toMatrix = (camera: Camera, viewport: Size): Matrix => {
  const [c, s] = [Math.cos(rad(camera.rotate)) * camera.zoom, Math.sin(rad(camera.rotate)) * camera.zoom]
  return [
    c,
    s,
    -s,
    c,
    viewport.width / 2 - (c * camera.x - s * camera.y),
    viewport.height / 2 - (s * camera.x + c * camera.y)
  ]
}

const SMALL = 1e-12

/**
 * van Wijk and Nuij's flight (InfoVis 2003): centre and visible width at `t`. d3 writes `r = log(sqrt(b² + 1) - b)`
 * and the centre's share `cosh r0 tanh(ρs + r0) - sinh r0`, each of which takes a large number from one all but equal
 * at a deep zoom; here they are `-asinh(b)` and `sinh(ρs) / cosh(ρs + r0)`, the same with nothing so taken.
 */
const flight = (
  from: readonly [number, number, number],
  to: readonly [number, number, number],
  t: number,
  rho: number
): readonly [number, number, number] => {
  const [ux0, uy0, w0] = from
  const [ux1, uy1, w1] = to
  const [dx, dy] = [ux1 - ux0, uy1 - uy0]
  const d2 = dx * dx + dy * dy
  const [rho2, rho4] = [rho * rho, rho ** 4]
  if (d2 < SMALL) {
    const S = Math.log(w1 / w0) / rho
    return [ux0 + t * dx, uy0 + t * dy, w0 * Math.exp(rho * t * S)]
  }
  const d1 = Math.sqrt(d2)
  const b0 = (w1 * w1 - w0 * w0 + rho4 * d2) / (2 * w0 * rho2 * d1)
  const b1 = (w1 * w1 - w0 * w0 - rho4 * d2) / (2 * w1 * rho2 * d1)
  const [r0, r1] = [-Math.asinh(b0), -Math.asinh(b1)]
  const s = (t * (r1 - r0)) / rho
  const u = (w0 / (rho2 * d1)) * (Math.sinh(rho * s) / Math.cosh(rho * s + r0))
  return [ux0 + u * dx, uy0 + u * dy, (w0 * Math.cosh(r0)) / Math.cosh(rho * s + r0)]
}

/** The camera a share `t` of the way along the log-zoom: the centre moved evenly, and the zoom's logarithm. */
const logZoom = (from: Camera, to: Camera, t: number, rotate: number): Camera => {
  const zoom = Math.exp(Math.log(from.zoom) + (Math.log(to.zoom) - Math.log(from.zoom)) * t)
  return make({ x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t, zoom, rotate })
}

/**
 * The camera a share `t` of the way from one to another (`from` at 0 and before, `to` at 1 and after): along van
 * Wijk and Nuij's path, which zooms out to pan and in again so the flight feels shortest, or with the zoom's logarithm
 * moving evenly (`"log-zoom"`), so the zoom seems to go at one speed; the log-zoom too where the flight's numbers
 * overflow (views past 1e150 px wide). The turn moves evenly.
 */
export const interpolate = (from: Camera, to: Camera, t: number, options?: InterpolateOptions): Camera => {
  if (!(t > 0)) return from
  if (t >= 1) return to
  const rotate = from.rotate + (to.rotate - from.rotate) * t
  if (options?.mode === "log-zoom") return logZoom(from, to, t, rotate)
  const span = finite(options?.span, 1000)
  const [x, y, w] = flight(
    [from.x, from.y, span / from.zoom],
    [to.x, to.y, span / to.zoom],
    t,
    finite(options?.rho, 1.42)
  )
  return Array.every([x, y, w], (v) => globalThis.Number.isFinite(v)) && w > 0
    ? make({ x, y, zoom: span / w, rotate })
    : logZoom(from, to, t, rotate)
}
