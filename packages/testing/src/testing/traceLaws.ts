/**
 * The scene's geometry laws, on shapes drawn from a Schema: a ray traced at a mark stops on its outline, at the
 * crossing farthest along (`traceOnBoundary`); a mark moved, turned, scaled or sheared traces the same point mapped
 * (`traceAffine`); a trace is never a point that is not a number (`traceTotal`); and the scene's index answers as a
 * brute force over its marks' boxes does (`indexAgrees`).
 *
 * @stability unstable
 * @since 1.0.0
 */
import * as Geometry from "@effect-diagram/scene/Geometry"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Arbitrary from "effect/Arbitrary"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import { dist } from "../internal/testing/measure.ts"
import { broken, check } from "../internal/testing/run.ts"
import { finite, int } from "../internal/testing/schemas.ts"
import type { CheckOptions, LawError } from "./models.ts"

const Box = /*#__PURE__*/ Schema.TaggedStruct("Box", {
  x: /*#__PURE__*/ finite(-500, 500),
  y: /*#__PURE__*/ finite(-500, 500),
  width: /*#__PURE__*/ finite(1, 400),
  height: /*#__PURE__*/ finite(1, 400),
  radius: /*#__PURE__*/ finite(0, 60)
})
const Oval = /*#__PURE__*/ Schema.TaggedStruct("Oval", {
  cx: /*#__PURE__*/ finite(-500, 500),
  cy: /*#__PURE__*/ finite(-500, 500),
  rx: /*#__PURE__*/ finite(1, 300),
  ry: /*#__PURE__*/ finite(1, 300)
})
const Star = /*#__PURE__*/ Schema.TaggedStruct("Star", {
  cx: /*#__PURE__*/ finite(-500, 500),
  cy: /*#__PURE__*/ finite(-500, 500),
  corners: /*#__PURE__*/ int(3, 12),
  radii: /*#__PURE__*/ Schema.Array(/*#__PURE__*/ finite(5, 300)),
  turn: /*#__PURE__*/ finite(0, 6.28),
  hole: /*#__PURE__*/ finite(0, 0.45)
})
/**
 * A spur: an open path through a centre, along a way (`angle`): a side across that way `near` on, then back `back`
 * behind the centre, then out along the way to `far` past the side; its last side runs along a ray from the centre.
 */
const Spur = /*#__PURE__*/ Schema.TaggedStruct("Spur", {
  cx: /*#__PURE__*/ finite(-500, 500),
  cy: /*#__PURE__*/ finite(-500, 500),
  angle: /*#__PURE__*/ finite(0, 6.28),
  near: /*#__PURE__*/ finite(1, 100),
  half: /*#__PURE__*/ finite(1, 100),
  back: /*#__PURE__*/ finite(1, 200),
  far: /*#__PURE__*/ finite(0, 300)
})
/** A mark with no area: a point (`length` 0), or a level or upright line, drawn as a box or as a path. */
const Flat = /*#__PURE__*/ Schema.TaggedStruct("Flat", {
  x: /*#__PURE__*/ finite(-500, 500),
  y: /*#__PURE__*/ finite(-500, 500),
  length: /*#__PURE__*/ finite(0, 400),
  upright: Schema.Boolean,
  path: Schema.Boolean
})
/** A shape to trace from inside: a box (its corners maybe round), an ellipse, a star (maybe with a hole), or a spur. */
const Bounded = /*#__PURE__*/ Schema.Union([Box, Oval, Star, Spur])
/** Any shape to trace: one of those, or one with no area. */
const Shape = /*#__PURE__*/ Schema.Union([Box, Oval, Star, Spur, Flat])
type Shape = typeof Shape.Type

/** A map with a determinant over 0: turned, scaled on each axis, sheared and moved. */
const Map = /*#__PURE__*/ Schema.Struct({
  turn: /*#__PURE__*/ finite(0, 6.28),
  sx: /*#__PURE__*/ finite(0.25, 4),
  sy: /*#__PURE__*/ finite(0.25, 4),
  shear: /*#__PURE__*/ finite(-1, 1),
  tx: /*#__PURE__*/ finite(-1000, 1000),
  ty: /*#__PURE__*/ finite(-1000, 1000)
})
type Map = typeof Map.Type

/** A direction: an angle and a length. */
const Direction = /*#__PURE__*/ Schema.Struct({
  angle: /*#__PURE__*/ finite(0, 6.28),
  length: /*#__PURE__*/ finite(0.1, 10)
})
type Direction = typeof Direction.Type

const Case = /*#__PURE__*/ Schema.Struct({ shape: Bounded, map: Map, direction: Direction })
type Case = typeof Case.Type
/** A case with any shape, one with no area too. */
const Mapped = /*#__PURE__*/ Schema.Struct({ shape: Shape, map: Map, direction: Direction })
type Mapped = typeof Mapped.Type

const matrixOf = (m: Map): Scene.Matrix => {
  const c = Math.cos(m.turn)
  const s = Math.sin(m.turn)
  return [m.sx * c, m.sx * s, m.shear * c - m.sy * s, m.shear * s + m.sy * c, m.tx, m.ty]
}
const linear = (t: Scene.Matrix, p: Scene.Point): Scene.Point => ({
  x: t[0] * p.x + t[2] * p.y,
  y: t[1] * p.x + t[3] * p.y
})
const vectorOf = (d: Direction): Scene.Point => ({ x: Math.cos(d.angle) * d.length, y: Math.sin(d.angle) * d.length })

/** A shape's kinds, matched and told apart by tag; taken from the proxy once, here. */
const { $is: isShape, $match: matchShape } = /*#__PURE__*/ Data.taggedEnum<Shape>()
const isSpur = /*#__PURE__*/ isShape("Spur")

/** A mark, and the point inside it a ray starts from. */
type Marked = readonly [Scene.Mark, Scene.Point]

/** What every shape's mark shares: its id, role and paint. */
const BASE = { id: "law", role: "node" as const, paint: { fill: "surface", stroke: "ink", strokeWidth: 2 } }

/** A shape as a mark, and the point inside it a ray starts from. */
const markOf: (shape: Shape) => Marked = /*#__PURE__*/ matchShape({
  Box: (shape): Marked => [
    {
      ...BASE,
      _tag: "Rect",
      x: shape.x,
      y: shape.y,
      width: shape.width,
      height: shape.height,
      radius: shape.radius
    },
    { x: shape.x + shape.width / 2, y: shape.y + shape.height / 2 }
  ],
  Oval: (shape): Marked => [
    { ...BASE, _tag: "Ellipse", cx: shape.cx, cy: shape.cy, rx: shape.rx, ry: shape.ry },
    { x: shape.cx, y: shape.cy }
  ],
  Star: (shape): Marked => {
    const radius = (i: number) => shape.radii[i % Math.max(1, shape.radii.length)] ?? 100
    const ring = (n: number, r: (i: number) => number, sign: number) =>
      Array.makeBy(n, (i) => {
        const a = shape.turn + (sign * 2 * Math.PI * i) / n
        return { x: shape.cx + Math.cos(a) * r(i), y: shape.cy + Math.sin(a) * r(i) }
      })
    const outer = Scene.polyline(ring(shape.corners, radius, 1), { closed: true }).contours
    // A hole well inside: a star's sides come no nearer its centre than half its least radius.
    const least = Number.ReducerMin.combineAll(Array.makeBy(shape.corners, radius))
    const inner = shape.hole < 0.05
      ? []
      : Scene.polyline(ring(shape.corners, () => shape.hole * least, -1), { closed: true }).contours
    return [
      { ...BASE, _tag: "Path", outline: Scene.cubicOutline([...outer, ...inner], "evenodd") },
      { x: shape.cx, y: shape.cy }
    ]
  },
  Spur: (shape): Marked => {
    const ex = Math.cos(shape.angle)
    const ey = Math.sin(shape.angle)
    const on = (t: number, side: number) => ({ x: shape.cx + t * ex - side * ey, y: shape.cy + t * ey + side * ex })
    const points = [
      on(shape.near, shape.half),
      on(shape.near, -shape.half),
      on(-shape.back, 0),
      on(shape.near + 1 + shape.far, 0)
    ]
    return [{ ...BASE, _tag: "Path", outline: Scene.polyline(points) }, { x: shape.cx, y: shape.cy }]
  },
  Flat: (shape): Marked => {
    const [w, h] = shape.upright ? [0, shape.length] : [shape.length, 0]
    const ends = [{ x: shape.x, y: shape.y }, { x: shape.x + w, y: shape.y + h }]
    return [
      shape.path
        ? { ...BASE, _tag: "Path", outline: Scene.polyline(ends) }
        : { ...BASE, _tag: "Rect", x: shape.x, y: shape.y, width: w, height: h, radius: 0 },
      { x: shape.x + w / 2, y: shape.y + h / 2 }
    ]
  }
})

/** The way a case's ray goes where the mark is drawn: a spur's along its last side, any other shape's as drawn. */
const towards = (c: Case, t: Scene.Matrix): Scene.Point =>
  isSpur(c.shape)
    ? linear(t, { x: Math.cos(c.shape.angle) * c.direction.length, y: Math.sin(c.shape.angle) * c.direction.length })
    : vectorOf(c.direction)

/** A mark's outline where it is drawn through `t`, each closed contour's way back to its start written out. */
const drawnCubics = (mark: Scene.Mark, t: Scene.Matrix | undefined): ReadonlyArray<ReadonlyArray<number>> =>
  Array.map(Scene.outline(mark).contours, (c) => {
    const p = [...c.points]
    const x0 = p[0] ?? 0
    const y0 = p[1] ?? 0
    const xn = p.at(-2) ?? 0
    const yn = p.at(-1) ?? 0
    if (c.closed && p.length >= 8 && (xn !== x0 || yn !== y0)) {
      p.push(xn + (x0 - xn) / 3, yn + (y0 - yn) / 3, xn + ((x0 - xn) * 2) / 3, yn + ((y0 - yn) * 2) / 3, x0, y0)
    }
    return t === undefined ? p : Array.flatMap(Array.makeBy(p.length / 2, (i) => i), (i) => {
      const q = Geometry.apply(t, { x: p[2 * i] ?? 0, y: p[2 * i + 1] ?? 0 })
      return [q.x, q.y]
    })
  })

const at = (p: ReadonlyArray<number>, i: number, s: number): Scene.Point => {
  const v = (k: number) => p[i + k] ?? 0
  const u = 1 - s
  const f = (k: number) => u * u * u * v(k) + 3 * u * u * s * v(k + 2) + 3 * u * s * s * v(k + 4) + s * s * s * v(k + 6)
  return { x: f(0), y: f(1) }
}

const SAMPLES = 256
const tolerance = (p: Scene.Point): number => 1e-6 * (1 + Math.abs(p.x) + Math.abs(p.y))

/** How far a point is from cubics: sampled along each, then closed in on near the nearest sample. */
const away = (cubics: ReadonlyArray<ReadonlyArray<number>>, q: Scene.Point): number => {
  let best = Infinity
  for (const p of cubics) {
    for (let i = 0; i + 7 < p.length; i += 6) {
      const d = (s: number) => {
        const b = at(p, i, s)
        return dist(b, q)
      }
      let s0 = 0
      let d0 = d(0)
      for (let k = 1; k <= SAMPLES; k++) {
        if (d(k / SAMPLES) < d0) {
          s0 = k / SAMPLES
          d0 = d(k / SAMPLES)
        }
      }
      let lo = Math.max(0, s0 - 1 / SAMPLES)
      let hi = Math.min(1, s0 + 1 / SAMPLES)
      for (let k = 0; k < 80; k++) {
        const a = lo + (hi - lo) / 3
        const b = hi - (hi - lo) / 3
        if (d(a) < d(b)) hi = b
        else lo = a
      }
      best = Math.min(best, d0, d((lo + hi) / 2))
    }
  }
  return best
}

/** How far along the ray `o + t d` the ends of a cubic are that lie on its line (within a billionth of their size). */
const endsOn = (p: ReadonlyArray<number>, i: number, o: Scene.Point, d: Scene.Point): Array<number> =>
  Array.filterMap(
    [at(p, i, 0), at(p, i, 1)],
    (b) =>
      Math.abs((b.x - o.x) * d.y - (b.y - o.y) * d.x) / Math.hypot(d.x, d.y) <= tolerance(b) / 1000
        ? Result.succeed(((b.x - o.x) * d.x + (b.y - o.y) * d.y) / (d.x * d.x + d.y * d.y))
        : Result.failVoid
  )

/** Where `side` changes sign between `lo` and `hi`, halved 60 times; undefined when it does not change there. */
const crossing = (side: (s: number) => number, from: number, to: number): number | undefined => {
  let lo = from
  let hi = to
  const f0 = side(lo)
  const f1 = side(hi)
  if (f0 === 0 || f0 > 0 === f1 > 0) return undefined
  for (let j = 0; j < 60; j++) {
    const mid = (lo + hi) / 2
    if (side(mid) > 0 === f0 > 0) lo = mid
    else hi = mid
  }
  return (lo + hi) / 2
}

/**
 * How far along the ray `o + t d` its last crossing of the cubics is: each sampled where it changes side, halved, and
 * each cubic's ends that lie on the ray's line (a side that runs along the ray is met where it ends).
 */
const farthest = (cubics: ReadonlyArray<ReadonlyArray<number>>, o: Scene.Point, d: Scene.Point): number => {
  const nx = -d.y
  const ny = d.x
  const dd = d.x * d.x + d.y * d.y
  let best = -Infinity
  for (const p of cubics) {
    for (let i = 0; i + 7 < p.length; i += 6) {
      best = Math.max(best, ...endsOn(p, i, o, d))
      const side = (s: number) => {
        const b = at(p, i, s)
        return nx * (b.x - o.x) + ny * (b.y - o.y)
      }
      for (let k = 0; k < SAMPLES; k++) {
        const s = crossing(side, k / SAMPLES, (k + 1) / SAMPLES)
        if (s === undefined) continue
        const b = at(p, i, s)
        best = Math.max(best, ((b.x - o.x) * d.x + (b.y - o.y) * d.y) / dd)
      }
    }
  }
  return best
}

const finitePoint = (p: Scene.Point): boolean => globalThis.Number.isFinite(p.x) && globalThis.Number.isFinite(p.y)

const shapes: ReadonlyArray<Case> = [
  {
    shape: { _tag: "Box", x: 0, y: 0, width: 100, height: 60, radius: 12 },
    map: { turn: 0.5, sx: 2, sy: 0.5, shear: 0.3, tx: 40, ty: -30 },
    direction: { angle: 0.7, length: 1 }
  },
  {
    shape: { _tag: "Star", cx: 10, cy: 20, corners: 5, radii: [100, 40], turn: 0.2, hole: 0.3 },
    map: { turn: 2, sx: 1, sy: 1.5, shear: 0, tx: 0, ty: 0 },
    direction: { angle: 2.1, length: 3 }
  },
  {
    shape: { _tag: "Spur", cx: 100, cy: 25, angle: 0, near: 10, half: 25, back: 100, far: 89 },
    map: { turn: 0, sx: 1, sy: 1, shear: 0, tx: 0, ty: 0 },
    direction: { angle: 0, length: 1 }
  }
]

/** A line with no area, traced across. */
const across: Mapped = {
  shape: { _tag: "Flat", x: 0, y: 0, length: 100, upright: false, path: true },
  map: { turn: 0.5, sx: 2, sy: 0.5, shear: 0.3, tx: 40, ty: -30 },
  direction: { angle: 0.7, length: 1 }
}

/**
 * A ray traced at a mark stops on its outline: from a point inside the mark (given as `origin`), along a direction, the
 * point `Scene.trace` gives lies on the ray and within 1e-6 (and a millionth of its size) of the outline where it is
 * drawn, and no crossing of the ray with the outline lies farther along (a side that runs along the ray is met where it
 * ends). Over boxes with round corners, ellipses, stars with holes and spurs traced along their last side, each through
 * a map drawn from a Schema.
 */
export const traceOnBoundary = (options?: CheckOptions): Effect.Effect<void, LawError> =>
  check("traceOnBoundary", Arbitrary.schema(Case), shapes, (c) =>
    Effect.gen(function*() {
      const [local, inside] = markOf(c.shape)
      const t = matrixOf(c.map)
      const mark = { ...local, transform: t }
      const o = Geometry.apply(t, inside)
      const d = towards(c, t)
      const got = Scene.trace(mark, d, { origin: o })
      if (Option.isNone(got)) return yield* broken(c, "no point from inside the mark")
      const p = got.value
      const tol = tolerance(p)
      const cubics = drawnCubics(local, t)
      const off = away(cubics, p)
      if (!(off <= tol)) return yield* broken(c, `${p.x}, ${p.y} is ${off} from the outline`)
      const len = Math.hypot(d.x, d.y)
      const aside = Math.abs((p.x - o.x) * d.y - (p.y - o.y) * d.x) / len
      if (!(aside <= tol)) return yield* broken(c, `${p.x}, ${p.y} is ${aside} off the ray`)
      const along = ((p.x - o.x) * d.x + (p.y - o.y) * d.y) / (len * len)
      const last = farthest(cubics, o, d)
      if (!(along > 0) || last * len > along * len + tol) {
        return yield* broken(c, `the ray crosses the outline ${(last - along) * len} px past the point traced`)
      }
    }), options)

/**
 * A mark mapped traces the same point mapped: tracing a mark drawn through a map (turned, scaled on each axis,
 * sheared and moved) along the map of a direction gives the map of the point the mark traces along the direction,
 * within a millionth of its size; a mark with no area (a point, a level or upright line) too.
 */
export const traceAffine = (options?: CheckOptions): Effect.Effect<void, LawError> =>
  check("traceAffine", Arbitrary.schema(Mapped), [...shapes, across], (c) =>
    Effect.gen(function*() {
      const [mark] = markOf(c.shape)
      const t = matrixOf(c.map)
      const d = vectorOf(c.direction)
      const plain = Scene.trace(mark, d)
      const mapped = Scene.trace({ ...mark, transform: t }, linear(t, d))
      if (Option.isNone(plain) || Option.isNone(mapped)) return yield* broken(c, "a trace gave no point")
      const want = Geometry.apply(t, plain.value)
      const gap = dist(mapped.value, want)
      if (!(gap <= tolerance(want))) {
        return yield* broken(c, `traced at ${mapped.value.x}, ${mapped.value.y}, not the map's ${want.x}, ${want.y}`)
      }
    }), options)

/** Any trace: a shape, a map that may flatten, a direction that may be 0, and options of each kind. */
const Total = /*#__PURE__*/ Schema.Struct({
  shape: Shape,
  map: Map,
  flat: Schema.Boolean,
  direction: /*#__PURE__*/ Schema.Struct({ x: /*#__PURE__*/ finite(-10, 10), y: /*#__PURE__*/ finite(-10, 10) }),
  hit: /*#__PURE__*/ Schema.Literals(["outermost", "first"]),
  origin: /*#__PURE__*/ Schema.Union([
    /*#__PURE__*/ Schema.Literals(["anchor", "polylabel"]),
    /*#__PURE__*/ Schema.Struct({ x: /*#__PURE__*/ finite(-2000, 2000), y: /*#__PURE__*/ finite(-2000, 2000) })
  ]),
  stroke: /*#__PURE__*/ Schema.Literals(["path", "outer"]),
  setback: /*#__PURE__*/ finite(0, 20),
  scaling: /*#__PURE__*/ Schema.Literals(["scale", "fixed"])
})
type Total = typeof Total.Type

const totals: ReadonlyArray<Total> = [
  {
    shape: { _tag: "Box", x: 0, y: 0, width: 10, height: 10, radius: 0 },
    map: { turn: 0, sx: 1, sy: 1, shear: 0, tx: 0, ty: 0 },
    flat: false,
    direction: { x: 0, y: 0 },
    hit: "outermost",
    origin: "anchor",
    stroke: "outer",
    setback: 4,
    scaling: "fixed"
  },
  {
    shape: { _tag: "Star", cx: 0, cy: 0, corners: 3, radii: [], turn: 0, hole: 0 },
    map: { turn: 1, sx: 1, sy: 1, shear: 0, tx: 0, ty: 0 },
    flat: true,
    direction: { x: 1, y: 0 },
    hit: "first",
    origin: "polylabel",
    stroke: "path",
    setback: 0,
    scaling: "scale"
  },
  {
    shape: { _tag: "Flat", x: 10, y: 20, length: 0, upright: false, path: false },
    map: { turn: 0, sx: 1, sy: 1, shear: 0, tx: 0, ty: 0 },
    flat: false,
    direction: { x: 1, y: 1 },
    hit: "outermost",
    origin: "anchor",
    stroke: "path",
    setback: 0,
    scaling: "scale"
  }
]

/**
 * A trace is total: whatever the shape (one with no area too), map (one that flattens everything too), direction (0
 * too), origin, crossing, stroke and setback, `Scene.trace` gives none or a point whose coordinates are numbers; and
 * from the mark's own centre, along a direction that is not 0, always a point. Through a map that flattens everything
 * the mark is drawn as the one point the map moves to, and the trace is that point, no farther from it than the
 * setback and a mitre's reach of the stroke (4 half-widths of 2 px, where the stroke is fixed and its outer edge asked).
 */
export const traceTotal = (options?: CheckOptions): Effect.Effect<void, LawError> =>
  check("traceTotal", Arbitrary.schema(Total), totals, (c) =>
    Effect.gen(function*() {
      const [local] = markOf(c.shape)
      const t: Scene.Matrix = c.flat ? [0, 0, 0, 0, c.map.tx, c.map.ty] : matrixOf(c.map)
      const mark = { ...local, transform: t, paint: { ...local.paint, strokeScaling: c.scaling } }
      const got = Scene.trace(mark, c.direction, {
        hit: c.hit,
        origin: c.origin,
        stroke: c.stroke,
        setback: c.setback
      })
      if (Option.isSome(got) && !finitePoint(got.value)) {
        return yield* broken(c, `traced at ${got.value.x}, ${got.value.y}`)
      }
      const plain = c.origin === "anchor" && (c.direction.x !== 0 || c.direction.y !== 0)
      if (plain && Option.isNone(got)) return yield* broken(c, "no point from the mark's own centre")
      if (plain && c.flat && Option.isSome(got)) {
        const reach = c.setback + (c.stroke === "outer" && c.scaling === "fixed" ? 4 : 0)
        const off = Math.hypot(got.value.x - c.map.tx, got.value.y - c.map.ty)
        if (!(off <= reach + tolerance(got.value))) {
          return yield* broken(c, `a mark drawn as the point ${c.map.tx}, ${c.map.ty} traced ${off} px from it`)
        }
      }
    }), options)

/** A scene of marks made from a seed, maybe in a group with a map, and the boxes and points it is asked about. */
const Spread = /*#__PURE__*/ Schema.Struct({
  seed: /*#__PURE__*/ int(0, 1_000_000),
  marks: /*#__PURE__*/ int(0, 300),
  grouped: Schema.Boolean,
  boxes: /*#__PURE__*/ Schema.Array(
    /*#__PURE__*/ Schema.Struct({
      x: /*#__PURE__*/ finite(-1200, 1200),
      y: /*#__PURE__*/ finite(-1200, 1200),
      width: /*#__PURE__*/ finite(0, 800),
      height: /*#__PURE__*/ finite(0, 800)
    })
  ),
  points: /*#__PURE__*/ Schema.Array(
    /*#__PURE__*/ Schema.Struct({ x: /*#__PURE__*/ finite(-1500, 1500), y: /*#__PURE__*/ finite(-1500, 1500) })
  ),
  k: /*#__PURE__*/ int(0, 12),
  every: /*#__PURE__*/ int(1, 3)
})
type Spread = typeof Spread.Type

/** A small fast generator of numbers in [0, 1) from a seed (mulberry32). */
const random = (seed: number): () => number => {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const sceneOf = (s: Spread): Scene.Scene => {
  const next = random(s.seed)
  const span = (lo: number, hi: number) => lo + (hi - lo) * next()
  const marks = Array.makeBy(s.marks, (i): Scene.Mark => {
    const x = span(-1000, 1000)
    const y = span(-1000, 1000)
    const w = span(0, 200)
    const h = span(0, 200)
    const kind = next()
    return kind < 0.4
      ? { _tag: "Rect", id: `m${i}`, role: "node", x, y, width: w, height: h }
      : kind < 0.7
      ? { _tag: "Ellipse", id: `m${i}`, role: "node", cx: x, cy: y, rx: w / 2, ry: h / 2 }
      : {
        _tag: "Path",
        id: `m${i}`,
        role: "edge",
        outline: Scene.polyline([{ x, y }, { x: x + w, y: y + span(-100, 100) }, { x: x + span(-50, 50), y: y + h }])
      }
  })
  const empty = Scene.empty(2000, 2000)
  return s.grouped
    ? Scene.group(empty, { id: "g", transform: [1.5, 0.25, -0.5, 2, 30, -40] }, marks)
    : Scene.overlay(empty, marks)
}

const meets = (a: Scene.Box, b: Scene.Box): boolean =>
  a.x <= b.x + b.width && b.x <= a.x + a.width && a.y <= b.y + b.height && b.y <= a.y + a.height
const gap = (b: Scene.Box, p: Scene.Point): number =>
  Math.hypot(Math.max(b.x - p.x, 0, p.x - (b.x + b.width)), Math.max(b.y - p.y, 0, p.y - (b.y + b.height)))
interface Gap {
  readonly d: number
  readonly i: number
}
const ByGap: Order.Order<Gap> = /*#__PURE__*/ Order.combine(
  /*#__PURE__*/ Order.mapInput(Order.Number, (e: Gap) => e.d),
  /*#__PURE__*/ Order.mapInput(Order.Number, (e: Gap) => e.i)
)
const same = (a: ReadonlyArray<string>, b: ReadonlyArray<string>): boolean =>
  a.length === b.length && Array.every(a, (x, i) => x === b[i])

/**
 * The scene's index answers as a brute force does: on scenes of up to 300 boxes, ellipses and lines (in a group that
 * turns, scales and moves them, or in none), `Scene.index(scene).search` gives exactly the ids, in the scene's order,
 * of the marks whose boxes where drawn (`Scene.boundsOf`) meet each box asked about, and `kNearest` exactly the `k`
 * ids nearest each point by those boxes, those its filter keeps, nearest first and then in the scene's order.
 */
export const indexAgrees = (options?: CheckOptions): Effect.Effect<void, LawError> =>
  check(
    "indexAgrees",
    Arbitrary.schema(Spread),
    [{
      seed: 7,
      marks: 200,
      grouped: true,
      boxes: [{ x: -100, y: -100, width: 300, height: 200 }],
      points: [{ x: 0, y: 0 }],
      k: 5,
      every: 2
    }],
    (s) =>
      Effect.gen(function*() {
        const scene = sceneOf(s)
        const index = Scene.index(scene)
        const boxes = Array.map(scene.marks, (m, i) => ({ id: m.id, i, box: Scene.boundsOf(scene, [m.id]) }))
        const asked = [...s.boxes, Scene.boundsOf(scene)]
        for (const q of asked) {
          const want = Array.map(Array.filter(boxes, (b) => meets(b.box, q)), (b) => b.id)
          const got = index.search(q)
          if (!same(got, want)) {
            return yield* broken({ ...s, box: q }, `search found ${got.length} marks, a brute force ${want.length}`)
          }
        }
        const keep = (id: string) => globalThis.Number(String.slice(id, 1)) % s.every === 0
        for (const p of s.points) {
          const ranked = Array.sort(
            Array.map(Array.filter(boxes, (b) => keep(b.id)), (b) => ({ d: gap(b.box, p), i: b.i, id: b.id })),
            ByGap
          )
          const want = Array.map(ranked.slice(0, s.k), (b) => b.id)
          const got = index.kNearest(p, s.k, keep)
          if (!same(got, want)) {
            return yield* broken(
              { ...s, point: p },
              `kNearest gave ${Array.join(got, " ")}, a brute force ${Array.join(want, " ")}`
            )
          }
        }
      }),
    options
  )
