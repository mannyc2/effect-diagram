/**
 * Cameras and frames: a scene of any size held to a fixed frame by the frame's fit, and a camera that frames a box
 * into a frame's safe box (the whole scene, without one), its zoom kept within limits, turned about the frame's
 * middle. The camera itself, its flight and its map are the scene package's. One map for the scene (`scene.camera`),
 * never one per mark: a group pinned to the viewport stays put. Pure.
 */
import * as Camera from "@effect-diagram/scene/Camera"
import * as Geometry from "@effect-diagram/scene/Geometry"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Viewport from "@effect-diagram/scene/Viewport"
import * as Array from "effect/Array"
import * as Number from "effect/Number"

type Box = Scene.Box

/** What a camera frames: a box (where it is drawn before this camera), how far it turns, and the zoom it keeps to. */
export interface View {
  readonly box: Box
  readonly rotate: number
  readonly minZoom: number
  readonly maxZoom: number
}

export const whole = (scene: Scene.Scene): Box => ({ x: 0, y: 0, width: scene.width, height: scene.height })

/** A view onto a box, unturned, as near as it fits. */
export const onto = (box: Box): View => ({ box, rotate: 0, minZoom: 0, maxZoom: Infinity })

/** The scene through a map laid over the one it has: the scene itself when the map moves nothing. */
const through = (scene: Scene.Scene, m: Scene.Matrix): Scene.Scene =>
  Array.every(m, (v, i) => v === Geometry.ID[i])
    ? scene
    : { ...scene, camera: Geometry.times(m, scene.camera ?? Geometry.ID) }

/** A scene as it is held, and the view of its own box there: where a camera that comes home goes. */
export interface Held {
  readonly scene: Scene.Scene
  readonly home: View
}

/**
 * A scene held to a frame, if any: the frame's size, the scene scaled by the frame's fit (whole inside it, filling it,
 * or as it is) and centred, through its camera.
 */
export const framed = (scene: Scene.Scene, frame: Viewport.Viewport | undefined): Held => {
  if (frame === undefined) return { scene, home: onto(whole(scene)) }
  const sx = frame.width / scene.width
  const sy = frame.height / scene.height
  const raw = frame.fit === "none" ? 1 : frame.fit === "cover" ? Math.max(sx, sy) : Math.min(sx, sy)
  const k = globalThis.Number.isFinite(raw) && raw > 0 ? raw : 1
  const width = k * scene.width
  const height = k * scene.height
  const box = { x: (frame.width - width) / 2, y: (frame.height - height) / 2, width, height }
  const inFrame = { ...scene, width: frame.width, height: frame.height }
  return { scene: through(inFrame, [k, 0, 0, k, box.x, box.y]), home: onto(box) }
}

/** Where a camera frames into: the frame's safe box; none without a frame, for the whole scene. */
export const intoOf = (frame: Viewport.Viewport | undefined): Box | undefined =>
  frame === undefined ? undefined : Viewport.safeBox(frame)

/** The camera onto a box, turned: as near as all of it fits into `into`, within `limits`' zoom. */
const aimOf = (box: Box, rotate: number, into: Box, limits: View): Camera.Camera => {
  const c = Math.abs(Math.cos(Geometry.rad(rotate)))
  const s = Math.abs(Math.sin(Geometry.rad(rotate)))
  const fits = box.width > 0 && box.height > 0
    ? Math.min(into.width / (box.width * c + box.height * s), into.height / (box.width * s + box.height * c))
    : 0
  const zoom = Number.clamp(fits, { minimum: limits.minZoom, maximum: limits.maxZoom })
  return Camera.make({ ...Geometry.center(box), zoom, rotate })
}

/**
 * How far a camera resting on `view` zooms, framing into `into` (the whole scene when none): 1 frames the scene as
 * the frame holds it (home), more zooms in.
 */
export const zoomOf = (view: View, into: Box | undefined, scene: Scene.Scene): number =>
  aimOf(view.box, view.rotate, into ?? whole(scene), view).zoom

/**
 * The camera `p` of the way from view `a` to view `b` that frames into `into`: as big as fits, held to `a`'s zoom limits
 * where it starts and `b`'s where it ends, centred and turned about its middle. The box and the turn are lerped unless a
 * `flight` is given: then the camera flies from one aim to the other along `Camera.interpolate`'s path, planned for the
 * frame's width.
 */
const between = (a: View, b: View, p: number, into: Box, flight?: Camera.InterpolateOptions): Camera.Camera => {
  // A curve that first goes back takes the camera back too. A view that grows from its start would shrink to nothing
  // there, and stops at half its size.
  const grows = Math.max(b.box.width / a.box.width, b.box.height / a.box.height)
  const least = flight === undefined && grows > 1 ? -0.5 / (grows - 1) : -Infinity
  const t = Number.clamp(p, { minimum: least, maximum: 1 })
  const side = (k: keyof Box) => Geometry.lerp(a.box[k], b.box[k], t)
  const lerped = () => {
    const box = { x: side("x"), y: side("y"), width: side("width"), height: side("height") }
    const end = aimOf(box, Geometry.lerp(a.rotate, b.rotate, t), into, b)
    return { ...end, zoom: Geometry.lerp(aimOf(box, end.rotate, into, a).zoom, end.zoom, t) }
  }
  const from = aimOf(a.box, a.rotate, into, a)
  const to = aimOf(b.box, b.rotate, into, b)
  return flight !== undefined && from.zoom > 0 && to.zoom > 0
    ? Camera.interpolate(from, to, t, { ...flight, span: into.width })
    : lerped()
}

const films = ({ zoom }: Camera.Camera): boolean => globalThis.Number.isFinite(zoom) && zoom > 0

/**
 * The scene through a camera `p` of the way from view `a` to view `b` that frames into `into` (the whole scene when
 * none); the scene itself when that moves nothing.
 */
export const shoot = (
  scene: Scene.Scene,
  a: View,
  b: View,
  p: number,
  into: Box = whole(scene),
  flight?: Camera.InterpolateOptions
): Scene.Scene => {
  const aim = between(a, b, p, into, flight)
  if (!films(aim)) return scene
  const m = Camera.toMatrix(aim, into)
  return through(scene, [m[0], m[1], m[2], m[3], m[4] + into.x, m[5] + into.y])
}

/** All that a camera shows in `into`, at the zoom it has. */
const seenBy = ({ rotate, x, y, zoom }: Camera.Camera, into: Box): View => {
  const width = into.width / zoom
  const height = into.height / zoom
  return { box: { x: x - width / 2, y: y - height / 2, width, height }, rotate, minZoom: zoom, maxZoom: zoom }
}

/** What a camera on its way sees, as a view another can start from: `shoot`'s, all it shows at the zoom it has. */
export const midway = (a: View, b: View, p: number, into: Box, flight?: Camera.InterpolateOptions): View => {
  const aim = between(a, b, p, into, flight)
  return films(aim) ? seenBy(aim, into) : b
}

/** The way home for a scene as `drawn` through the cameras that came after it was held: those are taken back. */
export const homeFrom = (drawn: Scene.Scene, { home, scene }: Held, into: Box = whole(drawn)): View => {
  const held = Geometry.invert(scene.camera ?? Geometry.ID) ?? Geometry.ID
  const m = Geometry.times(drawn.camera ?? Geometry.ID, held)
  const aim = aimOf(home.box, home.rotate, into, home)
  const zoom = aim.zoom / Math.hypot(m[0], m[1])
  const turned = Geometry.deg(Math.atan2(m[1], m[0]))
  const back = Camera.make({ ...Geometry.apply(m, aim), zoom, rotate: aim.rotate - turned })
  return films(back) ? seenBy(back, into) : home
}

/** A box through a map, as the box around its four corners. */
export const mapped = (b: Box, m: Scene.Matrix | undefined): Box => {
  const x = b.x + b.width
  const y = b.y + b.height
  return m === undefined ? b : Geometry.boxOfFlat(Geometry.mapFlat(m, [b.x, b.y, x, b.y, x, y, b.x, y])) ?? b
}
