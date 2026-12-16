/**
 * `clipAwareHitLaw` (spec 02 §4 item 9): a press finds a mark only where its clip shows it. A box is cut to a clip (a
 * box, an ellipse or a diamond given as an outline) that is its own, its group's, or the group's around its group,
 * and drawn through a map that turns, scales and moves it. A point well inside both the box and the clip hits the
 * box; a point well inside the box and well outside the clip does not, and hits what lies under the box instead.
 *
 * The law works where the point is in the box's own coordinates, where a box, an ellipse and a diamond each have a
 * closed form, and asks `Scene.hit` at the point where it is drawn: being inside a shape does not change with the map.
 *
 * @stability unstable
 * @since 1.0.0
 */
import * as Scene from "@effect-diagram/scene/Scene"
import * as Arbitrary from "effect/Arbitrary"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import { broken, check } from "../internal/testing/run.ts"
import type { LawResult } from "./law.ts"
import type { LawOptions } from "./models.ts"

const within = (minimum: number, maximum: number) => Schema.Finite.check(Schema.isBetween({ minimum, maximum }))

/**
 * A box cut to a clip, the map it is drawn through, and a point pressed.
 *
 * - The box is `width` by `height` at `(x, y)`.
 * - The clip's centre is at the shares `across` and `down` of the box, and it reaches `hx` and `hy` from there: a box
 *   (`Rect`), an ellipse, or a diamond with its corners on the axes (`Outline`).
 * - `on` says whose clip it is: the mark's own, its group's, or the group's around its group.
 * - The map turns by `turn`, scales by `sx` and `sy` (no less than a half, so a pixel here is half a pixel drawn at
 *   least) and moves by `(tx, ty)`.
 * - The point is at the shares `u` and `v` of the box, from a quarter outside it to a quarter past it.
 * - `under` puts a box with no clip under everything, for a hidden press to fall through to.
 */
const Case = /*#__PURE__*/ Schema.Struct({
  x: /*#__PURE__*/ within(-500, 500),
  y: /*#__PURE__*/ within(-500, 500),
  width: /*#__PURE__*/ within(60, 400),
  height: /*#__PURE__*/ within(60, 400),
  shape: /*#__PURE__*/ Schema.Literals(["Rect", "Ellipse", "Outline"]),
  across: /*#__PURE__*/ within(0, 1),
  down: /*#__PURE__*/ within(0, 1),
  hx: /*#__PURE__*/ within(20, 150),
  hy: /*#__PURE__*/ within(20, 150),
  on: /*#__PURE__*/ Schema.Literals(["mark", "group", "outer"]),
  turn: /*#__PURE__*/ within(0, 6.28),
  sx: /*#__PURE__*/ within(0.5, 3),
  sy: /*#__PURE__*/ within(0.5, 3),
  tx: /*#__PURE__*/ within(-1000, 1000),
  ty: /*#__PURE__*/ within(-1000, 1000),
  u: /*#__PURE__*/ within(-0.25, 1.25),
  v: /*#__PURE__*/ within(-0.25, 1.25),
  under: Schema.Boolean
})
type Case = typeof Case.Type

/** A box 200 by 100 at the origin, cut to a box 80 by 80 about (50, 50), drawn as it is. */
const plain: Case = {
  x: 0,
  y: 0,
  width: 200,
  height: 100,
  shape: "Rect",
  across: 0.25,
  down: 0.5,
  hx: 40,
  hy: 40,
  on: "mark",
  turn: 0,
  sx: 1,
  sy: 1,
  tx: 0,
  ty: 0,
  u: 0.25,
  v: 0.5,
  under: true
}

/**
 * By hand, on `plain`'s box: (50, 50) is the clip's centre, so the box is hit; (150, 50) is in the box and 60 px past
 * the clip's right edge (x = 90), so the press falls to what is under, or to nothing. The same two points under each
 * owner of the clip, an ellipse and a diamond, and a map that turns a quarter, doubles and moves.
 */
const examples = (): ReadonlyArray<Case> => [
  plain,
  { ...plain, u: 0.75 },
  { ...plain, u: 0.75, under: false },
  { ...plain, on: "group", shape: "Ellipse", turn: 1.5708, sx: 2, sy: 0.5, tx: 300, ty: -200 },
  { ...plain, on: "group", shape: "Ellipse", turn: 1.5708, sx: 2, sy: 0.5, tx: 300, ty: -200, u: 0.75, under: false },
  { ...plain, on: "outer", shape: "Outline", turn: 0.7, sx: 0.5, sy: 3 },
  { ...plain, on: "outer", shape: "Outline", turn: 0.7, sx: 0.5, sy: 3, u: 0.75 }
]

/** The point pressed, in the box's own coordinates. */
const pressed = (c: Case): Scene.Point => ({ x: c.x + c.u * c.width, y: c.y + c.v * c.height })
const centre = (c: Case): Scene.Point => ({ x: c.x + c.across * c.width, y: c.y + c.down * c.height })

/** How far out of the clip the point is, as a share of the clip's reach: under 1 inside it, over 1 outside. */
const reach = (c: Case): number => {
  const p = pressed(c)
  const o = centre(c)
  const dx = Math.abs(p.x - o.x) / c.hx
  const dy = Math.abs(p.y - o.y) / c.hy
  return c.shape === "Rect" ? Math.max(dx, dy) : c.shape === "Ellipse" ? Math.hypot(dx, dy) : dx + dy
}

/** Whether the point is in the box shrunk to nine tenths about its centre: at least 3 px inside it. */
const wellInBox = (c: Case): boolean => Math.abs(c.u - 0.5) <= 0.45 && Math.abs(c.v - 0.5) <= 0.45

const clipOf = (c: Case): Scene.ClipShape => {
  const o = centre(c)
  switch (c.shape) {
    case "Rect":
      return { _tag: "Rect", x: o.x - c.hx, y: o.y - c.hy, width: 2 * c.hx, height: 2 * c.hy }
    case "Ellipse":
      return { _tag: "Ellipse", cx: o.x, cy: o.y, rx: c.hx, ry: c.hy }
    case "Outline":
      return {
        _tag: "Outline",
        outline: Scene.polyline([
          { x: o.x + c.hx, y: o.y },
          { x: o.x, y: o.y + c.hy },
          { x: o.x - c.hx, y: o.y },
          { x: o.x, y: o.y - c.hy }
        ], { closed: true })
      }
  }
}

const matrixOf = (c: Case): Scene.Matrix => {
  const cos = Math.cos(c.turn)
  const sin = Math.sin(c.turn)
  return [c.sx * cos, c.sx * sin, -c.sy * sin, c.sy * cos, c.tx, c.ty]
}

/** The scene: maybe a box with no clip under everything (`b`), and the box cut to its clip (`a`). */
const sceneOf = (c: Case): Scene.Scene => {
  const clip = clipOf(c)
  const transform = matrixOf(c)
  const a: Scene.Rect = {
    _tag: "Rect",
    id: "a",
    part: "a",
    role: "node",
    x: c.x,
    y: c.y,
    width: c.width,
    height: c.height
  }
  const b: Scene.Rect = { _tag: "Rect", id: "b", part: "b", role: "node", x: -1e5, y: -1e5, width: 2e5, height: 2e5 }
  const under = Scene.overlay(Scene.empty(2000, 2000), c.under ? [b] : [])
  if (c.on === "mark") return Scene.overlay(under, [{ ...a, transform, clip }])
  if (c.on === "group") return Scene.group(under, { id: "g", transform, clip }, [a])
  return Scene.modify(under, (s) => ({
    groups: [{ id: "o", transform, clip }, { id: "g", parent: "o" }],
    marks: [...s.marks, { ...a, group: "g" }]
  }))
}

/** A hit-test as the law asks it: the mark under a point of the scene, within `slop` px. */
export type HitTest = (scene: Scene.Scene, at: Scene.Point, slop: number) => Option.Option<Scene.Mark>

/**
 * A press finds a mark only where its clip shows it: for a box cut to a clip (a box, an ellipse or an outline; its
 * own, its group's, or the group's around its group) and drawn through a map that turns, scales and moves it,
 * `Scene.hit` at no slop gives the box at a point inside both the box and the clip, and at a point inside the box and
 * outside the clip gives what lies under the box (none when nothing does). Points within a tenth of either edge are
 * not asked: a curve's hit is measured to half a pixel.
 *
 * `hit` is the hit-test checked, `Scene.hit` unless given: a hit-test that reads no clip, or only a mark's own, fails.
 */
export const clipAwareHitLaw = (
  options?: Pick<LawOptions, "runs" | "seed" | "replay">,
  hit: HitTest = Scene.hit
): Effect.Effect<LawResult> =>
  check("clipAwareHit", Arbitrary.schema(Case), examples(), (c) => {
    const out = reach(c)
    if (!wellInBox(c) || (out > 0.9 && out < 1.1)) return Effect.void
    const p = pressed(c)
    const t = matrixOf(c)
    const at = { x: t[0] * p.x + t[2] * p.y + t[4], y: t[1] * p.x + t[3] * p.y + t[5] }
    const got = Option.match(hit(sceneOf(c), at, 0), { onNone: () => "nothing", onSome: (m) => m.id })
    const want = out <= 0.9 ? "a" : c.under ? "b" : "nothing"
    return got === want
      ? Effect.void
      : broken(c, `a press ${out <= 0.9 ? "inside" : "outside"} the ${c.on}'s clip hit ${got}, not ${want}`)
  }, options)
