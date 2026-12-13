/**
 * Cameras and frames: a scene of any size held to a fixed frame by the frame's fit, and a camera that frames a box
 * into a frame's safe box (the whole scene, without one), its zoom kept within limits, turned about the frame's
 * middle. One map for the scene (`scene.camera`), never one per mark: a group pinned to the viewport stays put. Pure.
 */
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Viewport from "@effect-diagram/scene/Viewport"
import * as Number from "effect/Number"
import { lerp } from "./curve.ts"

type Box = Scene.Box
type Matrix = Scene.Matrix

export const ID: Matrix = [1, 0, 0, 1, 0, 0]

/** What a camera frames: a box (where it is drawn before this camera), how far it turns, and the zoom it keeps to. */
export interface View {
  readonly box: Box
  readonly rotate: number
  readonly minZoom: number
  readonly maxZoom: number
}

export const whole = (scene: Scene.Scene): Box => ({ x: 0, y: 0, width: scene.width, height: scene.height })

/** `t` after `c`: the camera `c` applied over the map the scene already has. */
const after = (c: Matrix, t: Matrix): Matrix => [
  c[0] * t[0] + c[2] * t[1],
  c[1] * t[0] + c[3] * t[1],
  c[0] * t[2] + c[2] * t[3],
  c[1] * t[2] + c[3] * t[3],
  c[0] * t[4] + c[2] * t[5] + c[4],
  c[1] * t[4] + c[3] * t[5] + c[5]
]

/**
 * A scene held to a frame: the frame's size, the scene scaled by the frame's fit (whole inside it, filling it, or as
 * it is) and centred, through its camera. `home` is where the scene's own box lands.
 */
export const framed = (
  scene: Scene.Scene,
  frame: Viewport.Viewport
): { readonly scene: Scene.Scene; readonly home: Box } => {
  const [sx, sy] = [frame.width / scene.width, frame.height / scene.height]
  const raw = frame.fit === "none" ? 1 : frame.fit === "cover" ? Math.max(sx, sy) : Math.min(sx, sy)
  const k = globalThis.Number.isFinite(raw) && raw > 0 ? raw : 1
  const [e, f] = [(frame.width - k * scene.width) / 2, (frame.height - k * scene.height) / 2]
  const home = { x: e, y: f, width: k * scene.width, height: k * scene.height }
  const sized = { ...scene, width: frame.width, height: frame.height }
  if (k === 1 && e === 0 && f === 0) return { scene: sized, home }
  return { scene: { ...sized, camera: after([k, 0, 0, k, e, f], scene.camera ?? ID) }, home }
}

/** Where a camera frames into: the frame's safe box; none without a frame, for the whole scene. */
export const intoOf = (frame: Viewport.Viewport | undefined): Box | undefined =>
  frame === undefined ? undefined : Viewport.safeBox(frame)

/** How large a box `w` by `h`, turned by cosine `c` and sine `s`, fits `iw` by `ih`: turned, in the box around it. */
const fitOf = (w: number, h: number, c: number, s: number, iw: number, ih: number): number =>
  !(w > 0 && h > 0)
    ? 0
    : s === 0
    ? Math.min(iw / w, ih / h)
    : Math.min(iw / (Math.abs(w * c) + Math.abs(h * s)), ih / (Math.abs(w * s) + Math.abs(h * c)))

/** `p` of the way from one value to the next: the next itself from 1 on. */
const mixed = (from: number, to: number, p: number) => (p >= 1 ? to : lerp(from, to, p))

/**
 * The scene through a camera `p` of the way from view `a` to view `b` (the box and the turn lerped, `b`'s zoom limits
 * kept) that frames into `into` (the whole scene when none): as big as fits, held from `minZoom` to `maxZoom`, centred
 * and turned about its middle; the scene itself when that moves nothing. Every frame of a move: no view is made.
 */
export const shoot = (scene: Scene.Scene, a: View, b: View, p: number, into: Box | undefined): Scene.Scene => {
  const x = mixed(a.box.x, b.box.x, p)
  const y = mixed(a.box.y, b.box.y, p)
  const w = mixed(a.box.width, b.box.width, p)
  const h = mixed(a.box.height, b.box.height, p)
  const rotate = mixed(a.rotate, b.rotate, p)
  const r = (rotate * Math.PI) / 180
  const c = rotate === 0 ? 1 : Math.cos(r)
  const s = rotate === 0 ? 0 : Math.sin(r)
  const iw = into === undefined ? scene.width : into.width
  const ih = into === undefined ? scene.height : into.height
  const fits = fitOf(w, h, c, s, iw, ih)
  const k = Number.clamp(fits, { minimum: b.minZoom, maximum: b.maxZoom })
  if (!globalThis.Number.isFinite(k) || k <= 0) return scene
  const t = scene.camera ?? ID
  const ox = (into === undefined ? 0 : into.x) + iw / 2
  const oy = (into === undefined ? 0 : into.y) + ih / 2
  if (rotate === 0) {
    const e = ox - k * (x + w / 2)
    const f = oy - k * (y + h / 2)
    if (k === 1 && e === 0 && f === 0) return scene
    return { ...scene, camera: [k * t[0], k * t[1], k * t[2], k * t[3], k * t[4] + e, k * t[5] + f] }
  }
  const cx = x + w / 2
  const cy = y + h / 2
  const turned: Matrix = [k * c, k * s, -k * s, k * c, ox - k * (c * cx - s * cy), oy - k * (s * cx + c * cy)]
  return { ...scene, camera: after(turned, t) }
}

/** A box through a map, as the box around its four corners. */
export const mapped = (b: Box, m: Matrix | undefined): Box => {
  if (m === undefined) return b
  const xs = [b.x, b.x + b.width]
  const ys = [b.y, b.y + b.height]
  const px: Array<number> = []
  const py: Array<number> = []
  for (const cx of xs) {
    for (const cy of ys) {
      px.push(m[0] * cx + m[2] * cy + m[4])
      py.push(m[1] * cx + m[3] * cy + m[5])
    }
  }
  const [x0, y0] = [Number.ReducerMin.combineAll(px), Number.ReducerMin.combineAll(py)]
  return { x: x0, y: y0, width: Number.ReducerMax.combineAll(px) - x0, height: Number.ReducerMax.combineAll(py) - y0 }
}
