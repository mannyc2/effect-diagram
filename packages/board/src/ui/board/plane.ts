/**
 * The board's camera as its view draws it: the map of the scene into the view's px (the drawing's viewBox), as SVG and
 * as CSS for a layer the drawing's size, and the box of the scene it shows. A board's camera centres the scene on screen
 * (`Board.camera`), a stage's a viewport of no size (`Viewed.viewport`): at home either maps nothing, and nothing is
 * written.
 */
import * as Svg from "@effect-diagram/render/Svg"
import * as Camera from "@effect-diagram/scene/Camera"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import type { Viewed } from "../../internal/stage/stageTypes.ts"

type Placing = Pick<Viewed, "camera" | "scene" | "viewport">

/** The viewport the camera centres: the scene's box unless the drawing gives another. */
const viewportOf = (s: Placing): Scene.Size => s.viewport ?? { width: s.scene.width, height: s.scene.height }

/** The camera's map, unless it maps nothing. */
const mapOf = (s: Placing) => {
  const m = Camera.toMatrix(s.camera, viewportOf(s))
  const still = m[0] === 1 && m[1] === 0 && m[2] === 0 && m[3] === 1 && m[4] === 0 && m[5] === 0
  return still ? undefined : m
}

/** The camera's map of the scene into the view's px, as SVG's `transform`; none at home. */
export const transformOf = (s: Placing): string | undefined => {
  const m = mapOf(s)
  return m === undefined ? undefined : Svg.matrix(m)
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

/** The camera moved so that a point of the scene shows at the middle of the view, its zoom and turn kept. */
export const centredOn = (s: Placing, at: Scene.Point): Camera.Camera =>
  Option.match(Camera.unproject(s.camera, viewportOf(s), { x: s.scene.width / 2, y: s.scene.height / 2 }), {
    onNone: () => s.camera,
    onSome: (now) => Camera.panBy(s.camera, { x: at.x - now.x, y: at.y - now.y })
  })

/** The box of the scene the camera shows: the view's corners read back through it. */
export const shownBox = (s: Placing): Scene.Box => {
  const { height, width } = s.scene
  const corners = Array.getSomes(
    Array.map(
      [{ x: 0, y: 0 }, { x: width, y: 0 }, { x: 0, y: height }, { x: width, y: height }],
      (p) => Camera.unproject(s.camera, viewportOf(s), p)
    )
  )
  if (!Array.isReadonlyArrayNonEmpty(corners)) return { x: 0, y: 0, width, height }
  const xs = Array.map(corners, (p) => p.x)
  const ys = Array.map(corners, (p) => p.y)
  const x = Array.min(xs, Number.Order)
  const y = Array.min(ys, Number.Order)
  return { x, y, width: Array.max(xs, Number.Order) - x, height: Array.max(ys, Number.Order) - y }
}
