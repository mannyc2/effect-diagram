/**
 * The board's camera as its view draws it: the map of the scene into the view's px (the drawing's viewBox), as SVG and
 * as CSS for a layer the drawing's size, and the box of the scene it shows. The camera centres the scene on screen
 * (`Board.camera`): at home it maps nothing, and nothing is written.
 */
import * as Svg from "@effect-diagram/render/Svg"
import * as Camera from "@effect-diagram/scene/Camera"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import type * as Board from "../../Board.ts"
import { matrix } from "../drawing/paint.ts"

type Placing = Pick<Board.State<unknown>, "camera" | "scene">

/** The viewport the board's camera centres: the box of the scene on screen. */
const viewportOf = (s: Placing): Scene.Size => ({ width: s.scene.width, height: s.scene.height })

/** The camera's map, unless it maps nothing. */
const mapOf = (s: Placing) => {
  const m = Camera.toMatrix(s.camera, viewportOf(s))
  const still = m[0] === 1 && m[1] === 0 && m[2] === 0 && m[3] === 1 && m[4] === 0 && m[5] === 0
  return still ? undefined : m
}

/** The camera's map of the scene into the view's px, as SVG's `transform`; none at home. */
export const transformOf = (s: Placing): string | undefined => {
  const m = mapOf(s)
  return m === undefined ? undefined : matrix(m)
}

/** The camera's map as CSS for a layer the drawing's size: the move in percent of the box, then the turn and zoom. */
export const cssTransformOf = (s: Placing): string => {
  const m = mapOf(s)
  if (m === undefined) return ""
  const pct = (v: number, size: number) => `${size > 0 ? Svg.num((v / size) * 100) : 0}%`
  const [a, b, c, d] = Array.map([m[0], m[1], m[2], m[3]], Svg.num)
  const move = `translate(${pct(m[4], s.scene.width)},${pct(m[5], s.scene.height)})`
  return `;transform-origin:0 0;transform:${move} matrix(${a},${b},${c},${d},0,0)`
}

/** The box of the scene the camera shows: the view's corners read back through it. */
export const shownBox = (s: Placing): Scene.Box => {
  const v = viewportOf(s)
  const corners = Array.getSomes(
    Array.map(
      [{ x: 0, y: 0 }, { x: v.width, y: 0 }, { x: 0, y: v.height }, { x: v.width, y: v.height }],
      (p) => Camera.unproject(s.camera, v, p)
    )
  )
  if (!Array.isReadonlyArrayNonEmpty(corners)) return { x: 0, y: 0, width: v.width, height: v.height }
  const xs = Array.map(corners, (p) => p.x)
  const ys = Array.map(corners, (p) => p.y)
  const x = Array.min(xs, Number.Order)
  const y = Array.min(ys, Number.Order)
  return { x, y, width: Array.max(xs, Number.Order) - x, height: Array.max(ys, Number.Order) - y }
}
