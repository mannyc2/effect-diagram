/**
 * The cases the Visual laws draw, and no user calls: a box's and a move's Schema, and for `connectAttached` three nodes
 * of a kind (a box, a box with a slot, a ring) in a row, maybe in a posed group, with where each is and the group's map
 * worked out by hand, and why a drawn link is not on its nodes. No Effect.
 */
import * as Scene from "@effect-diagram/scene/Scene"
import * as Visual from "@effect-diagram/scene/Visual"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"

/** A whole number in a range. */
export const int = (minimum: number, maximum: number) => Schema.Int.check(Schema.isBetween({ minimum, maximum }))

/** A node's size. */
export const BoxSchema = /*#__PURE__*/ Schema.Struct({ w: /*#__PURE__*/ int(4, 80), h: /*#__PURE__*/ int(4, 80) })
export type Box = typeof BoxSchema.Type

/** How far Stage 2 moves a node. */
export const MoveSchema = /*#__PURE__*/ Schema.Struct({
  dx: /*#__PURE__*/ int(-120, 120),
  dy: /*#__PURE__*/ int(-120, 120)
})
export type Move = typeof MoveSchema.Type

const RouteSchema = /*#__PURE__*/ Schema.Literals(["straight", "curved", "orthogonal"])

/** The pose of the group the nodes and their links are drawn in: none, or a move, a turn and a scale. */
const GroupPoseSchema = /*#__PURE__*/ Schema.Struct({
  posed: Schema.Boolean,
  x: /*#__PURE__*/ int(-200, 200),
  y: /*#__PURE__*/ int(-200, 200),
  rotate: /*#__PURE__*/ int(-180, 180),
  scale: /*#__PURE__*/ Schema.Finite.check(/*#__PURE__*/ Schema.isBetween({ minimum: 0.5, maximum: 2 }))
})
type GroupPose = typeof GroupPoseSchema.Type

/**
 * A node's outline, in its w × h box: the box; a box with a slot cut down from its top in its right half (concave: a
 * ray from its centre to its right crosses the slot's two walls before its right side); or a ring, a box with a hole
 * of half its size, the hole given as the first contour.
 */
const KindSchema = /*#__PURE__*/ Schema.Literals(["box", "slot", "ring"])
type Kind = typeof KindSchema.Type

export const AttachSchema = /*#__PURE__*/ Schema.Struct({
  boxes: /*#__PURE__*/ Schema.Tuple([BoxSchema, BoxSchema, BoxSchema]),
  kinds: /*#__PURE__*/ Schema.Tuple([KindSchema, KindSchema, KindSchema]),
  moves: /*#__PURE__*/ Schema.Tuple([MoveSchema, MoveSchema, MoveSchema]),
  route: RouteSchema,
  group: GroupPoseSchema
})
export type AttachCase = typeof AttachSchema.Type

export const GUIDE_ATTACH: AttachCase = {
  boxes: [{ w: 40, h: 30 }, { w: 30, h: 50 }, { w: 50, h: 20 }],
  kinds: ["box", "box", "box"],
  moves: [{ dx: 0, dy: 0 }, { dx: 20, dy: 60 }, { dx: -40, dy: -30 }],
  route: "orthogonal",
  group: { posed: false, x: 0, y: 0, rotate: 0, scale: 1 }
}

export const GUIDE_POSED: AttachCase = {
  boxes: [{ w: 40, h: 30 }, { w: 30, h: 50 }, { w: 50, h: 20 }],
  kinds: ["box", "box", "box"],
  moves: [{ dx: 0, dy: 0 }, { dx: 20, dy: 60 }, { dx: -40, dy: -30 }],
  route: "straight",
  group: { posed: true, x: 120, y: -40, rotate: 90, scale: 1.5 }
}

export const GUIDE_SHAPED: AttachCase = {
  boxes: [{ w: 40, h: 30 }, { w: 30, h: 50 }, { w: 50, h: 20 }],
  kinds: ["slot", "ring", "slot"],
  moves: [{ dx: 0, dy: 0 }, { dx: 0, dy: 0 }, { dx: 0, dy: 0 }],
  route: "straight",
  group: { posed: false, x: 0, y: 0, rotate: 0, scale: 1 }
}

/** A node of a kind in a w × h box, bound to its ref, its mark's id the ref's name. */
const shapeOf = (kind: Kind, b: Box, r: Visual.Ref): Visual.Visual<"sync"> => {
  const w = b.w
  const h = b.h
  const square = (x0: number, y0: number, x1: number, y1: number) =>
    Scene.polyline([{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }], { closed: true }).contours
  const drawn = kind === "slot"
    ? Visual.polygon([
      { x: 0, y: 0 },
      { x: (5 * w) / 8, y: 0 },
      { x: (5 * w) / 8, y: (3 * h) / 4 },
      { x: (3 * w) / 4, y: (3 * h) / 4 },
      { x: (3 * w) / 4, y: 0 },
      { x: w, y: 0 },
      { x: w, y: h },
      { x: 0, y: h }
    ])
    : kind === "ring"
    ? Visual.path(
      Scene.cubicOutline([...square(w / 4, h / 4, (3 * w) / 4, (3 * h) / 4), ...square(0, 0, w, h)], "evenodd")
    )
    : Visual.rect({ width: w, height: h })
  return drawn.pipe(Visual.bind(r), Visual.withId(r.id))
}

const ROW_GAP = 60

/** Where a row of boxes (gap 60, centred across) puts each, worked out by hand: each after the last, centred in the tallest. */
const rowBoxes = (bs: ReadonlyArray<Box>): ReadonlyArray<Scene.Box> => {
  const tallest = Array.reduce(bs, 0, (m, b) => Number.max(m, b.h))
  let x = 0
  return Array.map(bs, (b) => {
    const at = { x, y: (tallest - b.h) / 2, width: b.w, height: b.h }
    x += b.w + ROW_GAP
    return at
  })
}

/**
 * The group's map from its own frame to the scene's, written out from the pose: scaled and turned clockwise about the
 * centre of the group's box (the row's), then moved. Its inverse is the same steps undone in reverse.
 */
const groupMaps = (g: GroupPose, row: Scene.Box) => {
  const ox = row.x + row.width / 2
  const oy = row.y + row.height / 2
  const r = (g.rotate * Math.PI) / 180
  const c = Math.cos(r)
  const s = Math.sin(r)
  const k = g.posed ? g.scale : 1
  const [tx, ty, cc, ss] = g.posed ? [g.x, g.y, c, s] : [0, 0, 1, 0]
  const there = (p: Scene.Point): Scene.Point => {
    const x = (p.x - ox) * k
    const y = (p.y - oy) * k
    return { x: ox + tx + cc * x - ss * y, y: oy + ty + ss * x + cc * y }
  }
  const back = (p: Scene.Point): Scene.Point => {
    const x = p.x - ox - tx
    const y = p.y - oy - ty
    return { x: ox + (cc * x + ss * y) / k, y: oy + (-ss * x + cc * y) / k }
  }
  return { there, back, scale: k }
}

/** How far a point is from a box's outline. */
const offOutline = (p: Scene.Point, b: Scene.Box): number => {
  const inside = Number.between(p.x, { minimum: b.x, maximum: b.x + b.width }) &&
    Number.between(p.y, { minimum: b.y, maximum: b.y + b.height })
  if (inside) return Number.min(Number.min(p.x - b.x, b.x + b.width - p.x), Number.min(p.y - b.y, b.y + b.height - p.y))
  const dx = Number.max(Number.max(b.x - p.x, 0), p.x - b.x - b.width)
  const dy = Number.max(Number.max(b.y - p.y, 0), p.y - b.y - b.height)
  return Math.hypot(dx, dy)
}

/** A path mark's points where the scene draws them: through its whole map (its groups' poses and its own). */
const pointsOf = (scene: Scene.Scene) => (m: Scene.Mark): ReadonlyArray<Scene.Point> => {
  if (m._tag !== "Path") return []
  const t = Scene.worldTransform(scene, m)
  return Array.flatMap(m.outline.contours, (c) =>
    Array.makeBy(Math.floor(c.points.length / 2), (i) => {
      const x = c.points[2 * i] ?? 0
      const y = c.points[2 * i + 1] ?? 0
      return { x: t[0] * x + t[2] * y + t[4], y: t[1] * x + t[3] * y + t[5] }
    }))
}

const markOf = (scene: Scene.Scene, id: string) => Array.findFirst(scene.marks, (m) => m.id === id)

/**
 * Why a drawn link is not attached to its moved nodes, if it is not: its first point on the first box's outline (when
 * given) and its last on the second's, within half a pixel where drawn; for an orthogonal one, every segment on an axis.
 * The points are taken back into the group's frame, where the boxes are worked out.
 */
export const detached = (
  scene: Scene.Scene,
  id: string,
  ends: readonly [Scene.Box | undefined, Scene.Box],
  orthogonal: boolean,
  maps: ReturnType<typeof groupMaps>
): Option.Option<string> => {
  const drawn = Option.match(markOf(scene, id), { onNone: () => [], onSome: pointsOf(scene) })
  const points = Array.map(drawn, maps.back)
  const first = points[0]
  const last = points[points.length - 1]
  if (first === undefined || last === undefined) return Option.some(`${id} is not drawn as a path`)
  const off = maps.scale * Number.max(ends[0] === undefined ? 0 : offOutline(first, ends[0]), offOutline(last, ends[1]))
  if (off > 0.5) return Option.some(`${id} ends ${Number.round(off, 2)} px off its node`)
  if (!orthogonal) return Option.none()
  const slanted = Array.some(
    Array.zip(points, Array.drop(points, 1)),
    ([a, b]) => Math.abs(a.x - b.x) > 1e-6 && Math.abs(a.y - b.y) > 1e-6
  )
  return slanted ? Option.some(`${id} has a segment off the axes`) : Option.none()
}

/** A case's row of nodes, a connector between each two and a callout on the first, in a posed group if asked. */
export const attachedVisual = (c: AttachCase, refs: ReadonlyArray<Visual.Ref>): Visual.Visual<"sync"> => {
  const links = Array.map(
    Array.zip(refs, Array.drop(refs, 1)),
    ([a, b], i) => Visual.connect(a.right, b.left, { route: c.route, arrow: "none", id: `e${i}` })
  )
  const first = refs[0] ?? Visual.ref("n0")
  const note = Visual.callout(first.top, Visual.rect({ width: 10, height: 6 }), { id: "note" })
  const shapes = Array.map(refs, (r, i) => shapeOf(c.kinds[i] ?? "box", c.boxes[i] ?? { w: 10, h: 10 }, r))
  const row = Visual.row(shapes, { gap: ROW_GAP, align: "center" }).pipe(Visual.withOverlay([...links, note]))
  return c.group.posed
    ? row.pipe(
      Visual.withId("g"),
      Visual.withPose({ x: c.group.x, y: c.group.y, rotate: c.group.rotate, scale: c.group.scale })
    )
    : row
}

/** Where a case puts each node once moved, in the group's frame, and the group's map: worked out by hand. */
export const placedOf = (c: AttachCase) => {
  const rest = rowBoxes(c.boxes)
  const whole = Array.reduce(rest, { x: 0, y: 0, width: 0, height: 0 }, (u, b) => ({
    x: 0,
    y: 0,
    width: Number.max(u.width, b.x + b.width),
    height: Number.max(u.height, b.y + b.height)
  }))
  const boxAt = (i: number): Scene.Box => {
    const b = rest[i] ?? { x: 0, y: 0, width: 0, height: 0 }
    const m = c.moves[i]
    return { ...b, x: b.x + (m?.dx ?? 0), y: b.y + (m?.dy ?? 0) }
  }
  return { boxAt, maps: groupMaps(c.group, whole) }
}
