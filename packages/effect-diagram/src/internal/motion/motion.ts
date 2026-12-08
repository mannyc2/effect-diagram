/**
 * Motion's plain parts (L-plain): pairing, tweens, springs, timelines and a live timeline's state, all pure
 * functions of time. `Motion.ts` adds what touches a clock (frames, live playback) or draws (builds).
 *
 * Values move as `a·(1 − t) + b·t`, which lands on `b` exactly; numeric paint changes (`opacity`, `strokeWidth`)
 * lerp directly, while colour/dash changes cross-fade two copies (`~from` at `1 − p`, target at `p`) with
 * conflicting palette tokens namespaced (`~from`); from `duration` on, the scene is `to` itself (s4).
 */
import type * as Scene from "../../Scene.ts"
import * as Outlines from "../scene/outline.ts"
import * as Plain from "../scene/scene.ts"
import type * as Motion from "./motionTypes.ts"

type Mark = Scene.Mark
type Shape = Scene.Rect | Scene.Ellipse | Scene.Path
type Box = Scene.Box
type Tween = (p: number, out: Array<Mark>) => void
type Window = { readonly start: number; readonly end: number }

const DURATION = 200
const FADE = 150
const SEGMENTS = 24
const PADDING = 24
const ID: Scene.Matrix = [1, 0, 0, 1, 0, 0]
const EMPTY = /*#__PURE__*/ Plain.empty(0, 0)
const PAINT_DISCRETE = ["fill", "stroke", "head", "tail"] as const
const FONT = ["family", "size", "weight", "style", "lineHeight"] as const
const OPTS: unique symbol = /*#__PURE__*/ Symbol.for("effect-diagram/Motion/options")
const NARRATION: unique symbol = /*#__PURE__*/ Symbol.for("effect-diagram/Motion/narration")

/** Exact at both ends: `lerp(a, b, 1) === b` for every finite pair (today's `a + (b − a)·t` misses on 16.43%). */
export const lerp = (a: number, b: number, t: number): number => a * (1 - t) + b * t
const clamp01 = (x: number): number => (x <= 0 ? 0 : x >= 1 ? 1 : x)
const nonNeg = (x: number | undefined, fallback: number): number =>
  x !== undefined && Number.isFinite(x) ? Math.max(0, x) : fallback

/** Blends one mark's numeric geometry and `transform` across weighted peer marks; shared by `Motion` and `Drag.between`. */
export const mixMarks = (base: Mark, peers: ReadonlyArray<readonly [Mark, number]>, withTransform = true): Mark => {
  const avg = <A>(list: ReadonlyArray<readonly [A, number]>, get: (x: A) => number | undefined, fb: number) => {
    let [sum, ws] = [0, 0]
    for (const [o, w] of list) {
      const v = get(o)
      if (v !== undefined) [sum, ws] = [sum + v * w, ws + w]
    }
    return ws === 0 ? fb : sum / ws
  }
  const hasT = withTransform && (base.transform !== undefined || peers.some(([o]) => o.transform !== undefined))
  const atM = (i: 0 | 1 | 2 | 3 | 4 | 5) => avg(peers, (o) => (o.transform ?? ID)[i], (base.transform ?? ID)[i])
  const t: { readonly transform?: Scene.Matrix } = hasT
    ? { transform: [atM(0), atM(1), atM(2), atM(3), atM(4), atM(5)] }
    : {}
  switch (base._tag) {
    case "Rect": {
      const rs = peers.filter((e): e is readonly [Scene.Rect, number] => e[0]._tag === "Rect")
      const f = (k: "x" | "y" | "width" | "height") => avg(rs, (o) => o[k], base[k])
      const hasR = base.radius !== undefined || rs.some(([o]) => o.radius !== undefined)
      return {
        ...base,
        x: f("x"),
        y: f("y"),
        width: f("width"),
        height: f("height"),
        ...(hasR && { radius: avg(rs, (o) => o.radius ?? 0, base.radius ?? 0) }),
        ...t
      }
    }
    case "Ellipse": {
      const es = peers.filter((e): e is readonly [Scene.Ellipse, number] => e[0]._tag === "Ellipse")
      const f = (k: "cx" | "cy" | "rx" | "ry") => avg(es, (o) => o[k], base[k])
      return { ...base, cx: f("cx"), cy: f("cy"), rx: f("rx"), ry: f("ry"), ...t }
    }
    case "Path": {
      const n = base.outline.points.length
      const ps = peers.filter((e): e is readonly [Scene.Path, number] =>
        e[0]._tag === "Path" && e[0].outline.points.length === n
      )
      return {
        ...base,
        outline: { ...base.outline, points: base.outline.points.map((v, i) => avg(ps, (o) => o.outline.points[i], v)) },
        ...t
      }
    }
    case "Icon": {
      const is = peers.filter((e): e is readonly [Scene.Icon, number] => e[0]._tag === "Icon")
      return {
        ...base,
        x: avg(is, (o) => o.x, base.x),
        y: avg(is, (o) => o.y, base.y),
        size: avg(is, (o) => o.size, base.size),
        ...t
      }
    }
    case "Text": {
      const ts = peers.filter((e): e is readonly [Scene.Text, number] => e[0]._tag === "Text")
      return { ...base, x: avg(ts, (o) => o.x, base.x), y: avg(ts, (o) => o.y, base.y), ...t }
    }
    default:
      return base satisfies never
  }
}

const qr = (m: Scene.Matrix) => {
  const [sx, det] = [Math.hypot(m[0], m[1]), m[0] * m[3] - m[1] * m[2]]
  return sx > 1e-9 && det > 1e-9
    ? { sx, sy: det / sx, sh: (m[0] * m[2] + m[1] * m[3]) / (sx * sx), r: Math.atan2(m[1], m[0]) }
    : undefined
}

/** 2D affine matrix mix via QR decomposition for positive determinants (avoids 180° singular collapse). */
const mix = (x: Scene.Matrix, y: Scene.Matrix, p: number): Scene.Matrix => {
  if (p <= 0) return x
  if (p >= 1) return y
  const [a, b] = [qr(x), qr(y)]
  if (a !== undefined && b !== undefined) {
    let dr = b.r - a.r
    if (dr > Math.PI) dr -= 2 * Math.PI
    else if (dr < -Math.PI) dr += 2 * Math.PI
    const [r, sx, sy, sh] = [a.r + dr * p, lerp(a.sx, b.sx, p), lerp(a.sy, b.sy, p), lerp(a.sh, b.sh, p)]
    const [ca, sa] = [Math.cos(r), Math.sin(r)]
    return [ca * sx, sa * sx, ca * sx * sh - sa * sy, sa * sx * sh + ca * sy, lerp(x[4], y[4], p), lerp(x[5], y[5], p)]
  }
  // dprint-ignore: the six entries
  return [lerp(x[0], y[0], p), lerp(x[1], y[1], p), lerp(x[2], y[2], p), lerp(x[3], y[3], p), lerp(x[4], y[4], p), lerp(x[5], y[5], p)]
}

const middle = (b: Box): Scene.Point => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 })
const centre = (m: Mark): Scene.Point => middle(Outlines.bounds([m]))

/** CSS cubic-bezier timing: x(s) solved by bisection, monotone for control points in [0, 1]. */
const bezier = ([x1, y1, x2, y2]: readonly [number, number, number, number]) => (x: number): number => {
  const at = (a: number, b: number, s: number) => 3 * a * s * (1 - s) ** 2 + 3 * b * s * s * (1 - s) + s ** 3
  let [lo, hi] = [0, 1]
  for (let i = 0; i < 30; i++) [lo, hi] = at(x1, x2, (lo + hi) / 2) < x ? [(lo + hi) / 2, hi] : [lo, (lo + hi) / 2]
  return x <= 0 ? 0 : x >= 1 ? 1 : at(y1, y2, (lo + hi) / 2)
}
const settle = (x: number) => (1 - (1 + 9 * clamp01(x)) * Math.exp(-9 * clamp01(x))) / (1 - 10 * Math.exp(-9))
const CURVES = { ease: [0.25, 0.1, 0.25, 1], "ease-in-out": [0.42, 0, 0.58, 1] } as const
const easing = (name: Motion.TransitionOptions["easing"] = "ease-in-out"): (x: number) => number =>
  name === "linear" ? clamp01 : name === "spring" ? settle : bezier(CURVES[name])

// Pairing -----------------------------------------------------------------------------------------------------------

const isShape = (m: Mark): m is Shape => m._tag === "Rect" || m._tag === "Ellipse" || m._tag === "Path"
const compatible = (a: Mark, b: Mark) => (isShape(a) ? isShape(b) : a._tag === b._tag)
const keyOf = (kind: Exclude<Motion.Match, "near">) => (m: Mark): string | undefined => {
  const k = kind === "part" ? m.part : kind === "key" ? m.key : m.row
  return kind === "id" ? m.id : k === undefined ? undefined : `${m.role}\u0000${k}`
}
const sameWords = (m: Mark) => (m._tag === "Text" && m.key ? `${m.key}\u0000${m.lines.join("\n")}` : undefined)

const pair = (
  from: ReadonlyArray<Mark>,
  to: ReadonlyArray<Mark>,
  options: Motion.TransitionOptions,
  accept: (a: Mark, b: Mark) => boolean
) => {
  const pairs: Array<readonly [Mark, Mark, number]> = []
  const [usedFrom, usedTo] = [new Uint8Array(from.length), new Uint8Array(to.length)]
  const link = (i: number, j: number) => {
    const [a, b] = [from[i], to[j]]
    if (a !== undefined && b !== undefined) pairs.push([a, b, j])
    usedFrom[i] = usedTo[j] = 1
  }
  const allows = (i: number, j: number) => {
    const [a, b] = [from[i], to[j]]
    return a !== undefined && b !== undefined && compatible(a, b) && accept(a, b)
  }
  const fits = (i: number, j: number) => !usedTo[j] && allows(i, j)
  const named = (marks: ReadonlyArray<Mark>, names: ReadonlyArray<string>) =>
    marks.flatMap((m, i) => (names.includes(m.id) || (m.part !== undefined && names.includes(m.part)) ? [i] : []))
  for (const { pieces, whole } of options.splits ?? []) {
    const [wf, wt] = [named(from, [whole])[0], named(to, [whole])[0]]
    if (wf !== undefined) { for (const j of named(to, pieces)) if (fits(wf, j)) link(wf, j) }
    if (wt !== undefined) { for (const i of named(from, pieces)) if (!usedFrom[i] && allows(i, wt)) link(i, wt) }
  }
  const byKey = (key: (m: Mark) => string | undefined) => {
    const waiting = new Map<string, Array<number>>()
    to.forEach((m, j) => {
      const k = usedTo[j] ? undefined : key(m)
      if (k !== undefined) waiting.set(k, (waiting.get(k) ?? []).concat(j))
    })
    from.forEach((m, i) => {
      const k = usedFrom[i] ? undefined : key(m)
      const j = k === undefined ? undefined : waiting.get(k)?.find((c) => fits(i, c))
      if (j !== undefined) link(i, j)
    })
  }
  const nearest = () =>
    from.forEach((m, i) => {
      const [c, best] = [centre(m), { j: -1, d: Infinity }]
      to.forEach((n, j) => {
        const q = centre(n)
        const d = n.role === m.role && fits(i, j) ? (q.x - c.x) ** 2 + (q.y - c.y) ** 2 : Infinity
        if (d < best.d) [best.j, best.d] = [j, d]
      })
      if (!usedFrom[i] && best.j >= 0) link(i, best.j)
    })
  for (const kind of options.match ?? ["id", "part", "key", "row"]) {
    if (kind === "key") byKey(sameWords)
    if (kind === "near") nearest()
    else byKey(keyOf(kind))
  }
  return { pairs, entering: to.flatMap((_, j) => (usedTo[j] ? [] : [j])), leaving: from.filter((_, i) => !usedFrom[i]) }
}

// Tweens ------------------------------------------------------------------------------------------------------------

const segmentsOf = (points: ReadonlyArray<number>) => Math.max(0, Math.floor((points.length - 2) / 6))
const pt = (points: ReadonlyArray<number>, i: number) => points[i] ?? 0
const rotate = (points: ReadonlyArray<number>, k: number): ReadonlyArray<number> => {
  const n = segmentsOf(points)
  const out = [pt(points, 6 * k), pt(points, 6 * k + 1)]
  for (let s = 0; s < n; s++) for (let c = 0; c < 6; c++) out.push(pt(points, 2 + 6 * ((s + k) % n) + c))
  return out
}
const bestTurn = (a: ReadonlyArray<number>, b: ReadonlyArray<number>): number => {
  const n = segmentsOf(a)
  let [best, bestD] = [0, Infinity]
  for (let k = 0; k < n; k++) {
    let d = 0
    for (let s = 0; s < n && d < bestD; s++) {
      const [i, j] = [6 * s, 6 * ((s + k) % n)]
      d += (pt(a, i) - pt(b, j)) ** 2 + (pt(a, i + 1) - pt(b, j + 1)) ** 2
    }
    if (d < bestD) [best, bestD] = [k, d]
  }
  return best
}

const sameList = <A>(a: ReadonlyArray<A> | undefined, b: ReadonlyArray<A> | undefined) =>
  a === b || (a !== undefined && b !== undefined && a.length === b.length && a.every((v, i) => v === b[i]))
const sameDiscrete = (a: Scene.Paint = {}, b: Scene.Paint = {}) =>
  PAINT_DISCRETE.every((k) => a[k] === b[k]) && sameList(a.dash, b.dash)
const sameFont = (a: Scene.Text["font"], b: Scene.Text["font"]) => FONT.every((k) => a[k] === b[k])
const faded = (m: Mark, f: number): Mark => ({ ...m, paint: { ...m.paint, opacity: (m.paint?.opacity ?? 1) * f } })
const after = (t: Tween, f: (m: Mark, p: number) => Mark): Tween => (p, out) => {
  const from = out.length
  t(p, out)
  out.push(...out.splice(from).map((m) => f(m, p)))
}

const painted = (a: Mark, b: Mark, at: (p: number) => Mark): Tween => {
  const [ap, bp] = [a.paint ?? {}, b.paint ?? {}]
  const [op, sw] = [ap.opacity !== bp.opacity, ap.strokeWidth !== bp.strokeWidth]
  if (sameDiscrete(ap, bp)) {
    return !op && !sw ? (p, out) => void out.push(at(p)) : (p, out) => {
      const m = at(p)
      out.push({
        ...m,
        paint: {
          ...m.paint,
          ...(op && { opacity: lerp(ap.opacity ?? 1, bp.opacity ?? 1, p) }),
          ...(sw && { strokeWidth: lerp(ap.strokeWidth ?? 1, bp.strokeWidth ?? 1, p) })
        }
      })
    }
  }
  return (p, out) => {
    const m = at(p)
    out.push(faded({ ...m, id: `${b.id}~from`, paint: ap }, 1 - p), faded(m, p))
  }
}

const crossFade = <M extends Mark>(a: M, b: M, move: (m: M, p: number) => Mark = (m) => m): Tween => (p, out) =>
  void out.push({ ...faded(move(a, p), 1 - p), id: `${b.id}~from` }, faded(move(b, p), p))

const identity = (m: Shape) =>
  m._tag === "Rect"
    ? (({ _tag: _t, height: _h, radius: _r, width: _w, x: _x, y: _y, ...rest }) => rest)(m)
    : m._tag === "Ellipse"
    ? (({ _tag: _t, cx: _x, cy: _y, rx: _w, ry: _h, ...rest }) => rest)(m)
    : (({ _tag: _t, outline: _o, ...rest }) => rest)(m)

const morph = (a: Shape, b: Shape): Tween => {
  const [oa, ob] = [Outlines.outline(a), Outlines.outline(b)]
  const [sa, sb] = [segmentsOf(oa.points), segmentsOf(ob.points)]
  const n = sa === sb && oa.closed === ob.closed ? sa : Math.max(oa.closed || ob.closed ? SEGMENTS : 0, sa, sb)
  const [pa, pb] = [
    sa === n ? oa.points : Outlines.outline(a, n).points,
    sb === n ? ob.points : Outlines.outline(b, n).points
  ]
  if (pa.length !== pb.length || pa.length < 8) return crossFade<Mark>(a, b)
  const target = oa.closed && ob.closed ? rotate(pb, bestTurn(pa, pb)) : pb
  if (b._tag === "Path" && sameList(pa, target)) return painted(a, b, () => b)
  const base = identity(b)
  return painted(a, b, (p) => ({
    ...base,
    _tag: "Path",
    outline: { points: pa.map((v, i) => lerp(v, pt(target, i), p)), closed: ob.closed }
  }))
}

const textTween = (a: Scene.Text, b: Scene.Text): Tween => {
  const [ba, bb] = [Outlines.bounds([a]), Outlines.bounds([b])]
  const move = (m: Scene.Text, p: number) =>
    Outlines.move(m, lerp(ba.x, bb.x, p) - (m === a ? ba : bb).x, lerp(ba.y, bb.y, p) - (m === a ? ba : bb).y)
  return sameList(a.lines, b.lines) && a.anchor === b.anchor && sameFont(a.font, b.font)
    ? painted(a, b, (p) => move(b, p))
    : crossFade(a, b, move)
}

const tweenOf = (a: Mark, b: Mark): Tween => {
  const two = (base: Mark, p: number) => mixMarks(base, [[a, 1 - p], [b, p]], false)
  const t = (a._tag === "Rect" && b._tag === "Rect") || (a._tag === "Ellipse" && b._tag === "Ellipse")
    ? painted(a, b, (p) => two(b, p))
    : a._tag === "Text" && b._tag === "Text"
    ? textTween(a, b)
    : a._tag === "Icon" && b._tag === "Icon"
    ? (a.name === b.name ? painted(a, b, (p) => two(b, p)) : crossFade(a, b, (m, p) => two(m, p)))
    : isShape(a) && isShape(b)
    ? morph(a, b)
    : crossFade(a, b)
  return sameList(a.transform, b.transform)
    ? t
    : after(t, (m, p) => ({ ...m, transform: mix(a.transform ?? ID, b.transform ?? ID, p) }))
}

const still = (a: Mark, b: Mark): boolean => {
  if (a._tag !== b._tag || !sameList(a.transform, b.transform)) return false
  const [p, q] = [Outlines.bounds([a]), Outlines.bounds([b])]
  if (p.x !== q.x || p.y !== q.y || p.width !== q.width || p.height !== q.height) return false
  return a._tag === "Rect" && b._tag === "Rect"
    ? (a.radius ?? 0) === (b.radius ?? 0)
    : a._tag === "Path" && b._tag === "Path"
    ? a.outline.closed === b.outline.closed && sameList(a.outline.points, b.outline.points)
    : a._tag === "Text" && b._tag === "Text"
    ? sameList(a.lines, b.lines) && a.anchor === b.anchor
    : a._tag === "Icon" && b._tag === "Icon"
    ? a.name === b.name && a.size === b.size
    : true
}

const mergePalettes = (from: Scene.Scene, to: Scene.Scene) => {
  const palette: Record<string, Scene.Swatch> = { ...from.palette, ...to.palette }
  const clash = new Set<string>()
  for (const [k, s] of Object.entries(from.palette)) {
    const t = Object.hasOwn(to.palette, k) ? to.palette[k] : undefined
    if (t !== undefined && (s.light !== t.light || s.dark !== t.dark)) {
      clash.add(k)
      palette[`${k}~from`] = s
    }
  }
  if (clash.size === 0) return { palette, fromMarks: from.marks }
  const map = (k: string | undefined) => (k !== undefined && clash.has(k) ? `${k}~from` : k)
  return {
    palette,
    fromMarks: from.marks.map((
      m
    ) => (m.paint ? { ...m, paint: { ...m.paint, fill: map(m.paint.fill), stroke: map(m.paint.stroke) } } : m))
  }
}

interface BuiltTransition extends Motion.Transition {
  readonly [OPTS]?: Motion.TransitionOptions | undefined
}

export const between = (
  from: Scene.Scene,
  to: Scene.Scene,
  options: Motion.TransitionOptions = {},
  accept: (a: Mark, b: Mark) => boolean = () => true
): Motion.Transition => {
  const duration = nonNeg(options.duration, DURATION)
  const ease = easing(options.easing)
  const { fromMarks, palette } = mergePalettes(from, to)
  const { entering, leaving, pairs } = pair(fromMarks, to.marks, options, accept)
  const ids = new Set(to.marks.map((m) => m.id))
  const left = leaving.map((m) => (ids.has(m.id) ? { ...m, id: `${m.id}~from` } : m))
  const tweens = new Map<number, Array<Tween>>()
  for (const [a, b, j] of pairs) {
    const list = tweens.get(j) ?? []
    const k = list.length
    list.push(k === 0 ? tweenOf(a, b) : after(tweenOf(a, b), (m) => ({ ...m, id: `${m.id}~${k}` })))
    tweens.set(j, list)
  }
  const rank = new Map(entering.map((j, k) => [j, k]))
  const rawS = nonNeg(options.stagger, 0)
  const n = entering.length
  const stagger = n > 1 && rawS * (n - 1) >= duration ? duration / n : rawS
  const span = Math.max(1e-9, duration - stagger * Math.max(0, n - 1))
  const at = (t: number): Scene.Scene => {
    if (!(t < duration)) return to
    if (t <= 0) return from
    const p = ease(t / duration)
    const marks = left.map((m) => faded(m, 1 - p))
    to.marks.forEach((m, j) => {
      const list = tweens.get(j)
      if (list !== undefined) { for (const tween of list) tween(p, marks) }
      else marks.push(faded(m, stagger === 0 ? p : ease(clamp01((t - (rank.get(j) ?? 0) * stagger) / span))))
    })
    return { ...to, width: lerp(from.width, to.width, p), height: lerp(from.height, to.height, p), marks, palette }
  }
  const out: BuiltTransition = { from, to, duration, at, [OPTS]: options }
  return out
}

const softly = (
  from: Scene.Scene,
  to: Scene.Scene,
  options: Motion.TransitionOptions,
  fade: number
): BuiltTransition => {
  const duration = nonNeg(options.duration, DURATION)
  return {
    from,
    to,
    duration,
    at: between(from, to, { ...options, duration: Math.min(fade, duration), easing: "linear", stagger: 0 }, still).at,
    [OPTS]: options
  }
}

const springStep = (x0: number, v0: number, w: number, z: number, t: number): readonly [number, number] => {
  if (w <= 0) return [x0 + v0 * t, v0]
  if (z < 1) {
    const [wd, e] = [w * Math.sqrt(1 - z * z), Math.exp(-z * w * t)]
    const [c, sn, b] = [Math.cos(wd * t), Math.sin(wd * t), (v0 + z * w * x0) / wd]
    return [e * (x0 * c + b * sn), e * ((b * wd - z * w * x0) * c - (x0 * wd + z * w * b) * sn)]
  }
  if (z === 1) {
    const [e, b] = [Math.exp(-w * t), v0 + w * x0]
    return [(x0 + b * t) * e, (v0 - w * b * t) * e]
  }
  const r2 = -w * (z + (z > 1e150 ? z : Math.sqrt(z * z - 1)))
  const finite = Number.isFinite(r2)
  const r1 = finite ? (w * w) / r2 : 0
  const c1 = !finite || r1 === r2 ? x0 : (v0 - r2 * x0) / (r1 - r2)
  const [e1, e2] = [Math.exp(r1 * t), finite ? Math.exp(r2 * t) : 0]
  return [c1 * e1 + (x0 - c1) * e2, r1 * c1 * e1 + (e2 === 0 ? 0 : r2 * (x0 - c1) * e2)]
}

/** Closed-form damped spring with non-finite/negative guards and cancellation-free overdamped roots. */
export const spring = (s: Motion.Spring, dt: number, rest = 0.01): Motion.Spring & { readonly settled: boolean } => {
  if (!Number.isFinite(s.value) || !Number.isFinite(s.velocity) || !Number.isFinite(s.target)) {
    const target = Number.isFinite(s.target) ? s.target : 0
    return { ...s, target, value: target, velocity: 0, settled: true }
  }
  const [t, w, z, eps] = [
    nonNeg(dt, 0) / 1000,
    2 * Math.PI * nonNeg(s.frequency, 0),
    nonNeg(s.damping, 0),
    nonNeg(rest, 0.01)
  ]
  const [x, v] = springStep(s.value - s.target, s.velocity, w, z, t)
  if (!Number.isFinite(x) || !Number.isFinite(v)) return { ...s, value: s.target, velocity: 0, settled: true }
  const settled = Math.abs(x) < eps && Math.abs(v) < eps
  return { ...s, value: settled ? s.target : s.target + x, velocity: settled ? 0 : v, settled }
}

// Timelines ---------------------------------------------------------------------------------------------------------

type Narration = ReadonlyArray<{ readonly word: string; readonly time: number }>
type Along = Extract<Motion.Step, { readonly _tag: "Along" }>
type ShowStep = Extract<Motion.Step, { readonly _tag: "Show" }>
type WrapFirst = (tr: Motion.Transition) => Motion.Transition

interface Placed extends Motion.Timeline {
  readonly windows: ReadonlyArray<Window>
  readonly at: (time: number, overlays?: boolean) => Scene.Scene
  readonly [NARRATION]: Narration
}

const whole = (scene: Scene.Scene): Box => ({ x: 0, y: 0, width: scene.width, height: scene.height })
const startOf = (s: Motion.Start | undefined, narration: Narration, cursor: number): number =>
  s?._tag === "At"
    ? (Number.isFinite(s.time) ? s.time : cursor)
    : s?._tag === "Cue"
    ? narration.find((w) => w.word === s.word)?.time ?? cursor
    : cursor

const pathOf = (scene: Scene.Scene, step: Along) => {
  let o: Scene.Outline
  if ("points" in step.through) {
    if (step.through.points.length < 2) return undefined
    o = step.through
  } else {
    const stops = step.through.flatMap((name) => {
      const marks = scene.marks.filter((m) => m.id === name || m.part === name || m.parts?.includes(name))
      const p = scene.points[name] ?? (marks.length === 0 ? undefined : middle(Outlines.bounds(marks)))
      return p === undefined ? [] : [p]
    })
    if (stops[0] === undefined) return undefined
    const line = [stops[0].x, stops[0].y]
    for (const p of stops.slice(1)) Outlines.line(line, p.x, p.y)
    o = { points: line, closed: false }
  }
  if (step.from === undefined && step.to === undefined) return { outline: o, reverse: false }
  const [from, to] = [step.from ?? 0, step.to ?? 1]
  return from > to
    ? { outline: Outlines.trim(o, to, from), reverse: true }
    : { outline: Outlines.trim(o, from, to), reverse: false }
}

export const timeline = (
  steps: ReadonlyArray<Motion.Step>,
  narration: Narration = [],
  fade?: number,
  wrapFirst?: WrapFirst
): Placed => {
  const moving = fade === undefined
  const rawShows: Array<{ readonly index: number; readonly start: number; readonly step: ShowStep }> = []
  const reveals = new Map<string, Window>()
  const overlays: Array<Window & { readonly at: (t: number) => ReadonlyArray<Mark> }> = []
  const cameras: Array<Window & { readonly frame: ReadonlyArray<string> }> = []
  const alongs: Array<Window & { readonly step: Along }> = []
  const windows: Array<Window> = []
  let cursor = 0
  steps.forEach((step, i) => {
    const start = startOf(step.start, narration, cursor)
    const dur = step._tag === "Show"
      ? (rawShows.some((r) => r.start <= start) ? nonNeg(step.transition?.duration, DURATION) : 0)
      : nonNeg(step.duration, 0)
    const w = { start, end: start + dur }
    if (step._tag === "Show") rawShows.push({ index: i, start, step })
    else if (step._tag === "Reveal") {
      for (const p of step.parts) if ((reveals.get(p)?.start ?? Infinity) > start) reveals.set(p, w)
    } else if (step._tag === "Overlay") overlays.push({ ...w, at: moving ? step.at : step.reduced ?? step.at })
    else if (step._tag === "Camera") cameras.push({ ...w, frame: step.frame })
    else if (step._tag === "Along") alongs.push({ ...w, step })
    windows.push(w)
    cursor = w.end
  })
  rawShows.sort((a, b) => a.start - b.start || a.index - b.index)
  const shows: Array<Window & { readonly scene: Scene.Scene; readonly transition: Motion.Transition | undefined }> = []
  let last: Scene.Scene | undefined
  rawShows.forEach(({ index, start, step }, k) => {
    const raw = last === undefined
      ? undefined
      : moving
      ? between(last, step.scene, step.transition)
      : softly(last, step.scene, step.transition ?? {}, fade)
    const tr = raw !== undefined && k === 1 && wrapFirst !== undefined ? wrapFirst(raw) : raw
    const w = { start, end: start + (tr?.duration ?? 0) }
    windows[index] = w
    shows.push({ ...w, scene: (last = step.scene), transition: tr })
  })
  const end = windows.reduce((max, w) => Math.max(max, w.end), 0)
  const byStart = (a: Window, b: Window) => a.start - b.start
  const settled = (time: number) => shows.findLast((s) => s.start <= time)?.scene ?? shows[0]?.scene ?? EMPTY
  const views = cameras.sort(byStart).map((c) => {
    const scene = settled(c.start)
    const has = c.frame.length > 0 &&
      scene.marks.some((m) =>
        c.frame.includes(m.id) || (m.part !== undefined && c.frame.includes(m.part)) ||
        m.parts?.some((p) => c.frame.includes(p))
      )
    const box = has ? Plain.frame(scene, c.frame, PADDING) : whole(scene)
    return { ...c, scene, to: box.width > 0 && box.height > 0 ? box : whole(scene) }
  }).map((c, i, all) => ({ ...c, from: all[i - 1]?.to ?? whole(c.scene) }))
  const paths = alongs.sort(byStart).map((a) => ({ ...a, path: pathOf(settled(a.start), a.step) }))
  const revealed = Math.max(-Infinity, ...[...reveals.values()].map((w) => w.end))
  const ease = easing("ease-in-out")
  const reveal = (m: Mark, time: number): ReadonlyArray<Mark> => {
    const keys = [m.id, ...(m.part === undefined ? [] : [m.part]), ...(m.parts ?? [])]
    let w: Window | undefined
    for (const k of keys) {
      const r = reveals.get(k)
      if (r !== undefined && (w === undefined || r.start < w.start)) w = r
    }
    if (w === undefined || time >= w.end) return [m]
    if (time < w.start) return []
    const p = (time - w.start) / (w.end - w.start)
    return [
      m._tag === "Path" && !m.outline.closed && moving ? { ...m, outline: Outlines.trim(m.outline, 0, p) } : faded(m, p)
    ]
  }
  const along = (scene: Scene.Scene, a: (typeof paths)[number], time: number): Scene.Scene => {
    if (a.path === undefined) return scene
    const raw = !moving || time >= a.end || a.end <= a.start ? 1 : (time - a.start) / (a.end - a.start)
    const { point } = Outlines.pointAt(a.path.outline, { share: a.path.reverse ? 1 - raw : raw })
    return {
      ...scene,
      marks: scene.marks.map((m) => {
        if (m.id !== a.step.mark) return m
        const c = centre(m)
        return Outlines.move(m, point.x - c.x, point.y - c.y)
      })
    }
  }
  const camera = (scene: Scene.Scene, c: (typeof views)[number], time: number): Scene.Scene => {
    const p = !moving || time >= c.end || c.end <= c.start ? 1 : ease((time - c.start) / (c.end - c.start))
    const [x, y, w, h] = [
      lerp(c.from.x, c.to.x, p),
      lerp(c.from.y, c.to.y, p),
      lerp(c.from.width, c.to.width, p),
      lerp(c.from.height, c.to.height, p)
    ]
    const k = w > 0 && h > 0 ? Math.min(scene.width / w, scene.height / h) : 0
    const [e, f] = [scene.width / 2 - k * (x + w / 2), scene.height / 2 - k * (y + h / 2)]
    if (!Number.isFinite(k) || k <= 0 || (k === 1 && e === 0 && f === 0)) return scene
    const zoom = (t: Scene.Matrix) => [k * t[0], k * t[1], k * t[2], k * t[3], k * t[4] + e, k * t[5] + f] as const
    return { ...scene, marks: scene.marks.map((m) => ({ ...m, transform: zoom(m.transform ?? ID) })) }
  }
  const at = (time: number, withOverlays = true): Scene.Scene => {
    const first = shows[0]
    let scene = first !== undefined && (first.start <= 0 || time >= first.start) ? first.scene : EMPTY
    for (const show of shows) {
      if (show.start > time) break
      scene = show.transition !== undefined && time < show.end ? show.transition.at(time - show.start) : show.scene
    }
    if (time < revealed) scene = { ...scene, marks: scene.marks.flatMap((m) => reveal(m, time)) }
    const over = withOverlays ? overlays.filter((o) => o.start <= time && time <= o.end) : []
    if (over.length > 0) scene = Plain.overlay(scene, over.flatMap((o) => o.at(time - o.start)))
    for (const a of paths) if (a.start <= time) scene = along(scene, a, time)
    const view = views.findLast((c) => c.start <= time)
    return view === undefined ? scene : camera(scene, view, time)
  }
  return { duration: end, steps, at, windows, [NARRATION]: narration }
}

type Fade = { readonly fade?: number | undefined }

/** A transition's reduced form, preserving `match` and `splits`, for callers that bundle no timeline. */
export const reducedTransition = (m: BuiltTransition, o?: Fade): Motion.Transition => {
  const prev = m[OPTS]
  return softly(m.from, m.to, {
    ...(prev?.match && { match: prev.match }),
    ...(prev?.splits && { splits: prev.splits }),
    duration: m.duration
  }, nonNeg(o?.fade, FADE))
}

const isPlaced = (m: Motion.Timeline): m is Placed => NARRATION in m

export function reduced(motion: Motion.Transition, options?: Fade): Motion.Transition
export function reduced(motion: Motion.Timeline, options?: Fade): Motion.Timeline
export function reduced(m: Motion.Transition | Motion.Timeline, o?: Fade): Motion.Transition | Motion.Timeline {
  return "steps" in m
    ? timeline(m.steps, isPlaced(m) ? m[NARRATION] : undefined, nonNeg(o?.fade, FADE))
    : reducedTransition(m, o)
}

// A live timeline (tree-shaken away on pages that only use `Motion.between`) ----------------------------------------

/** Carries pre-interrupt mark velocity through a critically damped spring on `interrupt` (#21). */
const carrySpring = (prev: Scene.Scene, dt: number): WrapFirst => (tr) => {
  if (tr.duration <= 0 || dt <= 0) return tr
  const frequency = 9 / (2 * Math.PI * (tr.duration / 1000))
  const byPrev = new Map(prev.marks.map((m) => [m.id, m] as const))
  const byFrom = new Map(tr.from.marks.map((m) => [m.id, m] as const))
  const vOf = (id: string) => {
    const [p, f] = [byPrev.get(id), byFrom.get(id)]
    if (p === undefined || f === undefined) return undefined
    const [cp, cf] = [centre(p), centre(f)]
    const [vx, vy] = [((cf.x - cp.x) * 1000) / dt, ((cf.y - cp.y) * 1000) / dt]
    return vx === 0 && vy === 0 ? undefined : { vx, vy }
  }
  const vels = new Map<string, { readonly vx: number; readonly vy: number }>()
  for (const m of tr.to.marks) {
    const v = vOf(m.id)
    if (v !== undefined) vels.set(m.id, v)
  }
  if (vels.size === 0) return tr
  return {
    ...tr,
    at: (t) => {
      const sc = tr.at(t)
      if (t <= 0 || t >= tr.duration) return sc
      // Critically damped impulse response: x_vel(t) = v0 * t * exp(-w * t), read via `spring()`.
      const k = spring({ value: 0, velocity: 1, target: 0, frequency, damping: 1 }, t, 0).value
      return k === 0 ? sc : {
        ...sc,
        marks: sc.marks.map((m) => {
          const v = vels.get(m.id)
          return v === undefined ? m : Outlines.move(m, v.vx * k, v.vy * k)
        })
      }
    }
  }
}

export const player = (first: ReadonlyArray<Motion.Step>) => {
  let count = 0
  const number = (steps: ReadonlyArray<Motion.Step>) => steps.map((step) => ({ step, index: count++ }))
  let [steps, closed, origin] = [number(first), false, 0]
  let base: Scene.Scene | undefined
  let wrapFirst: WrapFirst | undefined
  let t0: number | undefined
  let made: Placed | undefined
  const told = new Set<string>()
  const shown = (): ReadonlyArray<Motion.Step> => (base === undefined ? [] : [{ _tag: "Show", scene: base }])
  const run = () => (made ??= timeline([...shown(), ...steps.map((s) => s.step)], undefined, undefined, wrapFirst))
  const finished = (now: number) => t0 !== undefined && now >= t0 + run().duration
  const due = (now: number): Array<Motion.LiveEvent> => {
    const [start, shift] = [t0, shown().length]
    if (start === undefined) return []
    const out: Array<Motion.LiveEvent> = []
    steps.forEach(({ index, step }, k) => {
      const w = run().windows[k + shift] ?? { start: Infinity, end: Infinity }
      const put = (at: number, tag: Motion.LiveEvent["_tag"]) => {
        if (start + at > now || told.has(`${index} ${tag}`)) return
        told.add(`${index} ${tag}`)
        const time = start + at - origin
        out.push(
          tag === "Finished" ? { _tag: tag, step: index, time, interrupted: false } : { _tag: tag, step: index, time }
        )
      }
      put(w.start, "Started")
      put(step._tag === "Hold" ? w.start : w.end, "Arrived")
      put(w.end, "Finished")
    })
    return out.sort((a, b) => a.time - b.time)
  }
  const restart = (now: number, scene: Scene.Scene, next: ReadonlyArray<Motion.Step>, wrap?: WrapFirst) => {
    told.clear()
    ;[base, wrapFirst, t0, steps, made] = [scene, wrap, now, number(next), undefined]
  }
  return {
    closed: () => closed,
    finished,
    close: () => {
      closed = true
    },
    append: (more: ReadonlyArray<Motion.Step>, now: number): Array<Motion.LiveEvent> => {
      if (closed || more.length === 0) return []
      if (finished(now)) {
        const events = due(now)
        restart(now, run().at(run().duration, false), more)
        return events
      }
      ;[steps, made] = [[...steps, ...number(more)], undefined]
      return []
    },
    interrupt: (more: ReadonlyArray<Motion.Step>, now: number): Array<Motion.LiveEvent> => {
      if (closed) return []
      const [start, events] = [t0, due(now)]
      if (start === undefined) [steps, made] = [number(more), undefined]
      else {
        const cut = steps.filter((s) => told.has(`${s.index} Started`) && !told.has(`${s.index} Finished`))
        const wasSpring = cut.some((s) => s.step._tag === "Show" && s.step.transition?.easing === "spring")
        for (const { index } of cut) {
          told.add(`${index} Finished`)
          events.push({ _tag: "Finished", step: index, time: now - origin, interrupted: true })
        }
        const elapsed = Math.max(0, now - start)
        const h = Math.min(1, elapsed)
        const nextSpring = more[0]?._tag === "Show" && more[0].transition?.easing === "spring"
        const wrap = (wasSpring || nextSpring) && more[0]?._tag === "Show" && h > 0
          ? carrySpring(run().at(elapsed - h, false), h)
          : undefined
        restart(now, run().at(elapsed, false), more, wrap)
      }
      return events
    },
    frame: (now: number) => {
      const start = t0 ?? now
      if (t0 === undefined) [t0, origin] = [now, now]
      return { scene: run().at(Math.min(now - start, run().duration)), events: due(now), finished: finished(now) }
    }
  }
}
