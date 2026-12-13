/**
 * Transitions between two scenes: each pair of marks tweens, entering marks fade in (staggered when asked) and
 * leaving ones fade out, and the scene's size moves with them. A transition is a pure function of time.
 *
 * Values move as `a·(1 − t) + b·t`, which lands on `b` exactly; numeric paint changes (`opacity`, `strokeWidth`)
 * lerp directly, while colour/dash changes cross-fade two copies (`~from` at `1 − p`, target at `p`) with
 * conflicting palette tokens namespaced (`~from`); from `duration` on, the scene is `to` itself (s4).
 */
import * as Patch from "@effect-diagram/doc/Patch"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Record from "effect/Record"
import { clamp01, curveOf, lerp, nonNeg } from "./curve.ts"
import { mixMatrix } from "./matrix.ts"
import type * as Motion from "./motionTypes.ts"
import { isShape, type Kind, pair, type Shape } from "./pair.ts"

type Mark = Scene.Mark
type Tween = (p: number, out: Array<Mark>) => void

/** A transition's length (ms) when its options give none. */
export const DURATION = 200
/** The cross-fade (ms) a reduced motion cuts with when its options give none. */
export const FADE = 150
const SEGMENTS = 24
export const ID: Scene.Matrix = [1, 0, 0, 1, 0, 0]
const PAINT_DISCRETE = ["fill", "stroke", "head", "tail", "blend", "cap"] as const
const FONT = ["family", "size", "weight", "style", "lineHeight"] as const
const OPTS: unique symbol = /*#__PURE__*/ Symbol.for("effect-diagram/Motion/options")

/** A weighted mean of what `get` reads off each peer, `fb` when none has it. */
const avg = <A>(list: ReadonlyArray<readonly [A, number]>, get: (x: A) => number | undefined, fb: number) => {
  let [sum, ws] = [0, 0]
  for (const [o, w] of list) {
    const v = get(o)
    if (v !== undefined) [sum, ws] = [sum + v * w, ws + w]
  }
  return Option.getOrElse(Number.divide(sum, ws), () => fb)
}

/** An image's box, corners and focus across its peers that are images, `t` (its transform) on top: the focus pans. */
const imageMix = (base: Scene.Image, peers: ReadonlyArray<readonly [Mark, number]>, t: object): Scene.Image => {
  const is = Array.filter(peers, (e): e is readonly [Scene.Image, number] => e[0]._tag === "Image")
  const f = (k: "x" | "y" | "width" | "height") => avg(is, (o) => o[k], base[k])
  const has = (k: "radius" | "focus") => base[k] !== undefined || Array.some(is, ([o]) => o[k] !== undefined)
  const focus = (k: 0 | 1) => avg(is, (o) => o.focus?.[k] ?? 0.5, base.focus?.[k] ?? 0.5)
  return {
    ...base,
    x: f("x"),
    y: f("y"),
    width: f("width"),
    height: f("height"),
    ...(has("radius") && { radius: avg(is, (o) => o.radius ?? 0, base.radius ?? 0) }),
    ...(has("focus") && { focus: [focus(0), focus(1)] }),
    ...t
  }
}

/** Blends one mark's numeric geometry and `transform` across weighted peer marks; shared by `Motion` and `Drag.between`. */
export const mixMarks = (base: Mark, peers: ReadonlyArray<readonly [Mark, number]>, withTransform = true): Mark => {
  const hasT = withTransform && (base.transform !== undefined || Array.some(peers, ([o]) => o.transform !== undefined))
  const atM = (i: 0 | 1 | 2 | 3 | 4 | 5) => avg(peers, (o) => (o.transform ?? ID)[i], (base.transform ?? ID)[i])
  const t: { readonly transform?: Scene.Matrix } = hasT
    ? { transform: [atM(0), atM(1), atM(2), atM(3), atM(4), atM(5)] }
    : {}
  // pattern-exception: PAT-04 — once per mark of every frame a transition makes (bench: frames of the motion bench's flowchart morph, 1440 to 390 px, 7.4% slower than 3f516fe6 through Effect's Array.filter and Array.some, 3.3% native)
  /* oxlint-disable effecttsgo/prefer-effect-array */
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
    case "Image":
      return imageMix(base, peers, t)
    case "Ellipse": {
      const es = peers.filter((e): e is readonly [Scene.Ellipse, number] => e[0]._tag === "Ellipse")
      const f = (k: "cx" | "cy" | "rx" | "ry") => avg(es, (o) => o[k], base[k])
      return { ...base, cx: f("cx"), cy: f("cy"), rx: f("rx"), ry: f("ry"), ...t }
    }
    case "Path": {
      const ps = peers.filter(
        (e): e is readonly [Scene.Path, number] => e[0]._tag === "Path" && sameCounts(e[0].outline, base.outline)
      )
      return {
        ...base,
        outline: {
          ...base.outline,
          contours: base.outline.contours.map((c, k) => ({
            ...c,
            points: c.points.map((v, i) => avg(ps, (o) => o.outline.contours[k]?.points[i], v))
          }))
        },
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
  /* oxlint-enable effecttsgo/prefer-effect-array */
}

// Tweens ------------------------------------------------------------------------------------------------------------

/** Whether two outlines have as many contours, each with as many numbers. */
const sameCounts = (a: Scene.Outline, b: Scene.Outline): boolean =>
  a.contours.length === b.contours.length &&
  Array.every(a.contours, (c, k) => c.points.length === (b.contours[k]?.points.length ?? -1))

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
  a === b || (a !== undefined && b !== undefined && a.length === b.length && Array.every(a, (v, i) => v === b[i]))
/** Whether two marks name the same effects, in order. */
const sameEffect = (a: Scene.Paint["effect"], b: Scene.Paint["effect"]) =>
  a === b || (a !== undefined && b !== undefined && sameList(Array.ensure(a), Array.ensure(b)))
const sameDiscrete = (a: Scene.Paint = {}, b: Scene.Paint = {}) =>
  Array.every(PAINT_DISCRETE, (k) => a[k] === b[k]) && sameList(a.dash, b.dash) && sameEffect(a.effect, b.effect)
/** Whether two marks are cut to the same shape. */
const sameClip = (a: Mark, b: Mark) =>
  a.clip === b.clip || (a.clip !== undefined && b.clip !== undefined && Patch.same(a.clip, b.clip))
const sameFont = (a: Scene.Text["font"], b: Scene.Text["font"]) => Array.every(FONT, (k) => a[k] === b[k])
/** A mark at `f` of its opacity; `f` is held to 0 to 1, so a curve past its end never shows a mark more than drawn. */
export const faded = (m: Mark, f: number): Mark => ({
  ...m,
  paint: { ...m.paint, opacity: (m.paint?.opacity ?? 1) * clamp01(f) }
})
const after = (t: Tween, f: (m: Mark, p: number) => Mark): Tween => (p, out) => {
  const from = out.length
  t(p, out)
  out.push(...Array.map(out.splice(from), (m) => f(m, p)))
}

const painted = (a: Mark, b: Mark, at: (p: number) => Mark): Tween => {
  const [ap, bp] = [a.paint ?? {}, b.paint ?? {}]
  const [op, sw, dO] = [ap.opacity !== bp.opacity, ap.strokeWidth !== bp.strokeWidth, ap.dashOffset !== bp.dashOffset]
  if (sameDiscrete(ap, bp) && sameClip(a, b)) {
    return !op && !sw && !dO ? (p, out) => void out.push(at(p)) : (p, out) => {
      const m = at(p)
      out.push({
        ...m,
        paint: {
          ...m.paint,
          ...(op && { opacity: lerp(ap.opacity ?? 1, bp.opacity ?? 1, clamp01(p)) }),
          ...(sw && { strokeWidth: Math.max(0, lerp(ap.strokeWidth ?? 1, bp.strokeWidth ?? 1, p)) }),
          ...(dO && { dashOffset: lerp(ap.dashOffset ?? 0, bp.dashOffset ?? 0, p) })
        }
      })
    }
  }
  // The earlier mark fades out in its own paint, cut to its own clip when the two are cut apart.
  const clip = a.clip === b.clip ? undefined : { clip: a.clip }
  return (p, out) => {
    const m = at(p)
    out.push(faded({ ...m, id: `${b.id}~from`, paint: ap, ...clip }, 1 - p), faded(m, p))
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

/** A contour of one shape against one of another: the points to move from and to, and whether the end closes. */
interface Paired {
  readonly from: ReadonlyArray<number>
  readonly to: ReadonlyArray<number>
  readonly closed: boolean
}

/** Two shapes of one contour each, cut to as many segments, a closed one turned to fit best; none when they cannot pair. */
const pairOne = (a: Shape, b: Shape, ca: Scene.Contour, cb: Scene.Contour): Paired | undefined => {
  const [sa, sb] = [segmentsOf(ca.points), segmentsOf(cb.points)]
  const n = sa === sb && ca.closed === cb.closed ? sa : Math.max(ca.closed || cb.closed ? SEGMENTS : 0, sa, sb)
  const cut = (m: Shape) => Scene.outline(m, n).contours[0]?.points ?? []
  const [pa, pb] = [sa === n ? ca.points : cut(a), sb === n ? cb.points : cut(b)]
  if (pa.length !== pb.length || pa.length < 8) return undefined
  return { from: pa, to: ca.closed && cb.closed ? rotate(pb, bestTurn(pa, pb)) : pb, closed: cb.closed }
}

/**
 * Contours of shapes with more than one, paired in order when they are as many and each pair has as many points; none
 * otherwise (Phase 2's morph pairs them by more).
 */
const pairMany = (oa: Scene.Outline, ob: Scene.Outline): ReadonlyArray<Paired> | undefined => {
  if (oa.contours.length !== ob.contours.length) return undefined
  const out: Array<Paired> = []
  for (const [k, ca] of oa.contours.entries()) {
    const cb = ob.contours[k]
    if (cb === undefined || ca.points.length !== cb.points.length || ca.points.length < 8) return undefined
    out.push({
      from: ca.points,
      to: ca.closed && cb.closed ? rotate(cb.points, bestTurn(ca.points, cb.points)) : cb.points,
      closed: cb.closed
    })
  }
  return out
}

const morph = (a: Shape, b: Shape): Tween => {
  const [oa, ob] = [Scene.outline(a), Scene.outline(b)]
  const [ca, cb] = [oa.contours[0], ob.contours[0]]
  const one = oa.contours.length === 1 && ob.contours.length === 1 && ca !== undefined && cb !== undefined
    ? pairOne(a, b, ca, cb)
    : undefined
  const pairs = one !== undefined ? [one] : oa.contours.length === 1 && ob.contours.length === 1
    ? undefined
    : pairMany(oa, ob)
  if (pairs === undefined) return crossFade<Mark>(a, b)
  if (b._tag === "Path" && Array.every(pairs, (q) => sameList(q.from, q.to))) return painted(a, b, () => b)
  const base = identity(b)
  return painted(a, b, (p) => ({
    ...base,
    _tag: "Path",
    outline: {
      contours: Array.map(pairs, (q) => ({
        // pattern-exception: PAT-04 — per point of every morphing outline, every frame (bench: the motion bench's four morphs, a frame 14 to 22% slower through Array.map)
        // oxlint-disable-next-line effecttsgo/prefer-effect-array
        points: q.from.map((v, i) => lerp(v, pt(q.to, i), p)),
        closed: q.closed
      })),
      fillRule: ob.fillRule
    }
  }))
}

const textTween = (a: Scene.Text, b: Scene.Text): Tween => {
  const [ba, bb] = [Scene.bounds([a]), Scene.bounds([b])]
  const move = (m: Scene.Text, p: number) => {
    const at = m === a ? ba : bb
    return Scene.move(m, { x: lerp(ba.x, bb.x, p) - at.x, y: lerp(ba.y, bb.y, p) - at.y })
  }
  return sameList(a.lines, b.lines) && a.anchor === b.anchor && sameFont(a.font, b.font)
    ? painted(a, b, (p) => move(b, p))
    : crossFade(a, b, move)
}

/** A mark with no size under 0: a box, a corner, an ellipse or an icon a curve shrinks past nothing stays nothing. */
const floored = (m: Mark): Mark => {
  switch (m._tag) {
    case "Rect":
    case "Image":
      return {
        ...m,
        width: Math.max(0, m.width),
        height: Math.max(0, m.height),
        ...(m.radius !== undefined && { radius: Math.max(0, m.radius) })
      }
    case "Ellipse":
      return { ...m, rx: Math.max(0, m.rx), ry: Math.max(0, m.ry) }
    case "Icon":
      return { ...m, size: Math.max(0, m.size) }
    default:
      return m
  }
}

const tweenOf = (a: Mark, b: Mark): Tween => {
  const two = (base: Mark, p: number) => {
    const m = mixMarks(base, [[a, 1 - p], [b, p]], false)
    return Number.between(p, { minimum: 0, maximum: 1 }) ? m : floored(m)
  }
  const t = (a._tag === "Rect" && b._tag === "Rect") || (a._tag === "Ellipse" && b._tag === "Ellipse")
    ? painted(a, b, (p) => two(b, p))
    : a._tag === "Text" && b._tag === "Text"
    ? textTween(a, b)
    : a._tag === "Icon" && b._tag === "Icon"
    ? (a.name === b.name ? painted(a, b, (p) => two(b, p)) : crossFade(a, b, (m, p) => two(m, p)))
    : a._tag === "Image" && b._tag === "Image"
    ? (samePicture(a, b) ? painted(a, b, (p) => two(b, p)) : crossFade(a, b, (m, p) => two(m, p)))
    : isShape(a) && isShape(b)
    ? morph(a, b)
    : crossFade(a, b)
  return sameList(a.transform, b.transform)
    ? t
    : after(t, (m, p) => ({ ...m, transform: mixMatrix(a.transform ?? ID, b.transform ?? ID, p) }))
}

/** Whether two images show one picture the same way: the same address and fit. */
const samePicture = (a: Scene.Image, b: Scene.Image) => a.href === b.href && (a.fit ?? "cover") === (b.fit ?? "cover")

/** Whether two images show one picture alike in their box: the same picture, corners and focus. */
const sameView = (a: Scene.Image, b: Scene.Image) =>
  samePicture(a, b) && (a.radius ?? 0) === (b.radius ?? 0) && sameList(a.focus, b.focus)

/** Whether two marks of one kind draw alike within their box: corners, points, words, glyph or picture. */
const alike = (a: Mark, b: Mark): boolean => {
  switch (a._tag) {
    case "Rect":
      return b._tag === "Rect" && (a.radius ?? 0) === (b.radius ?? 0)
    case "Ellipse":
      return true
    case "Path":
      return b._tag === "Path" && a.outline.fillRule === b.outline.fillRule && sameCounts(a.outline, b.outline) &&
        Array.every(a.outline.contours, (c, k) => {
          const d = b.outline.contours[k]
          return d !== undefined && c.closed === d.closed && sameList(c.points, d.points)
        })
    case "Text":
      return b._tag === "Text" && sameList(a.lines, b.lines) && a.anchor === b.anchor
    case "Icon":
      return b._tag === "Icon" && a.name === b.name && a.size === b.size
    case "Image":
      return b._tag === "Image" && sameView(a, b)
  }
}

/** A list of numbers as a key holds it: exactly, but none when it holds a NaN, which equals nothing. */
const nums = (list: ReadonlyArray<number> | undefined): string | undefined => {
  if (list === undefined) return "u"
  let out = ""
  for (const n of list) {
    if (globalThis.Number.isNaN(n)) return undefined
    out += `${n},`
  }
  return out
}

/**
 * Where a mark stands, the reduced form's pairing: its kind, transform and box as a key (none with a NaN), and
 * whether two marks there draw alike within it. A mark that stands where another did and draws alike stays put.
 */
const standing: Kind = {
  of: (m) => {
    const b = Scene.bounds([m])
    const [transform, box] = [nums(m.transform), nums([b.x, b.y, b.width, b.height])]
    return transform === undefined || box === undefined ? undefined : `${m._tag}|${transform}|${box}`
  },
  alike
}

// Transitions -------------------------------------------------------------------------------------------------------

/** One family of both scenes' defs: the later's, and each of the earlier's that differs from it as `name~from`. */
const mergeDefs = <D>(
  from: Readonly<Record<string, D>> | undefined,
  to: Readonly<Record<string, D>> | undefined,
  clash: Set<string>
): Readonly<Record<string, D>> | undefined => {
  if (from === undefined || to === undefined) return to ?? from
  const out: Record<string, D> = { ...from, ...to }
  for (const [k, d] of Record.toEntries(from)) {
    if (Record.has(to, k) && !Patch.same(to[k], d)) {
      clash.add(k)
      out[`${k}~from`] = d
    }
  }
  return out
}

/**
 * Both scenes' palettes and defs as one, the later's over the earlier's: a token or a def the two define apart
 * stays the earlier's as `name~from`, and the earlier scene's marks name it so.
 */
const mergePalettes = (from: Scene.Scene, to: Scene.Scene) => {
  const palette: Record<string, Scene.Swatch> = { ...from.palette, ...to.palette }
  const [clash, effects] = [new Set<string>(), new Set<string>()]
  for (const [k, s] of Record.toEntries(from.palette)) {
    const t = Record.get(to.palette, k)
    if (Option.isSome(t) && (s.light !== t.value.light || s.dark !== t.value.dark)) {
      clash.add(k)
      palette[`${k}~from`] = s
    }
  }
  const [fills, effect] = from.defs === undefined && to.defs === undefined
    ? [undefined, undefined]
    : [mergeDefs(from.defs?.fills, to.defs?.fills, clash), mergeDefs(from.defs?.effects, to.defs?.effects, effects)]
  const defs = fills === undefined && effect === undefined
    ? undefined
    : { ...(fills && { fills }), ...(effect && { effects: effect }) }
  if (clash.size === 0 && effects.size === 0) return { palette, defs, fromMarks: from.marks }
  const map = (k: string | undefined) => (k !== undefined && clash.has(k) ? `${k}~from` : k)
  // An effect renamed keeps its form: one name, or a list.
  const rename = (k: string) => (effects.has(k) ? `${k}~from` : k)
  const named = (e: Scene.Paint["effect"]) =>
    e === undefined ? e : typeof e === "string" ? rename(e) : Array.map(e, rename)
  return {
    palette,
    defs,
    fromMarks: Array.map(from.marks, (m) =>
      m.paint
        ? {
          ...m,
          paint: { ...m.paint, fill: map(m.paint.fill), stroke: map(m.paint.stroke), effect: named(m.paint.effect) }
        }
        : m)
  }
}

/**
 * Both scenes' groups as one, for the marks that leave: the later's, then each of the earlier's that the later has
 * not, or has otherwise, as `id~from` (a group whose parent is renamed is renamed with it). `rename` gives the name a
 * leaving mark's group goes by; none when the earlier scene has no groups.
 */
const mergeGroups = (from: Scene.Scene, to: Scene.Scene) => {
  const earlier = from.groups ?? []
  if (earlier.length === 0) return undefined
  const mine = new Map(Array.map(earlier, (g) => [g.id, g]))
  const theirs = new Map(Array.map(to.groups ?? [], (g) => [g.id, g]))
  const known = new Map<string, boolean>()
  // Whether the earlier scene's group needs its own name: the later has it otherwise, or its parent is renamed.
  const renamed = (id: string): boolean => {
    const done = known.get(id)
    if (done !== undefined) return done
    known.set(id, false) // A loop is cut where it closes.
    const [g, t] = [mine.get(id), theirs.get(id)]
    const out = g !== undefined && t !== undefined &&
      (!Patch.same(g, t) || (g.parent !== undefined && renamed(g.parent)))
    known.set(id, out)
    return out
  }
  const rename = (id: string) => (renamed(id) ? `${id}~from` : id)
  const extra = Array.flatMap(earlier, (g) =>
    theirs.has(g.id) && !renamed(g.id) ? [] : [{
      ...g,
      id: rename(g.id),
      ...(g.parent !== undefined && { parent: rename(g.parent) })
    }])
  return { groups: extra.length === 0 ? to.groups : [...(to.groups ?? []), ...extra], rename }
}

/** A transition this module built, with the options it was built from (for its reduced form). */
export interface BuiltTransition extends Motion.Transition {
  readonly [OPTS]?: Motion.TransitionOptions | undefined
}

/** A transition; with `kind`, a mark pairs only with one of its kind (`Kind`). */
export const between = (
  from: Scene.Scene,
  to: Scene.Scene,
  options: Motion.TransitionOptions = {},
  kind?: Kind
): Motion.Transition => {
  const duration = nonNeg(options.duration, DURATION)
  const ease = curveOf(options.easing, duration)
  const { defs, fromMarks, palette } = mergePalettes(from, to)
  const { entering, leaving, pairs } = pair(fromMarks, to.marks, options, kind)
  const ids = new Set(Array.map(to.marks, (m) => m.id))
  // A leaving mark is drawn through the earlier scene's groups, never the later's of the same name.
  const merged = mergeGroups(from, to)
  const regroup = (m: Mark): Mark =>
    merged === undefined || m.group === undefined || merged.rename(m.group) === m.group
      ? m
      : { ...m, group: merged.rename(m.group) }
  const left = Array.map(leaving, (m) => regroup(ids.has(m.id) ? { ...m, id: `${m.id}~from` } : m))
  const tweens = new Map<number, Array<Tween>>()
  for (const [a, b, j] of pairs) {
    const list = tweens.get(j) ?? []
    const k = list.length
    list.push(k === 0 ? tweenOf(a, b) : after(tweenOf(a, b), (m) => ({ ...m, id: `${m.id}~${k}` })))
    tweens.set(j, list)
  }
  const rank = new Map(Array.map(entering, (j, k) => [j, k]))
  const rawS = nonNeg(options.stagger, 0)
  const n = entering.length
  const stagger = n > 1 && rawS * (n - 1) >= duration ? duration / n : rawS
  const span = Math.max(1e-9, duration - stagger * Math.max(0, n - 1))
  // The camera moves from the one scene's to the other's, as a mark's transform does.
  const camera = from.camera === undefined && to.camera === undefined
    ? undefined
    : (p: number) => mixMatrix(from.camera ?? ID, to.camera ?? ID, p)
  // What every frame shares: the later scene with both scenes' palettes, defs and groups, made once.
  const own: Scene.Scene = merged === undefined || merged.groups === to.groups ? to : { ...to, groups: merged.groups }
  const shared: Scene.Scene = defs === undefined ? { ...own, palette } : { ...own, palette, defs }
  const at = (t: number): Scene.Scene => {
    if (!(t < duration)) return to
    if (t <= 0) return from
    const p = ease(t / duration)
    const marks = Array.map(left, (m) => faded(m, 1 - p))
    Array.forEach(to.marks, (m, j) => {
      const list = tweens.get(j)
      if (list !== undefined) { for (const tween of list) tween(p, marks) }
      else marks.push(faded(m, stagger === 0 ? p : ease(clamp01((t - (rank.get(j) ?? 0) * stagger) / span))))
    })
    const frame = {
      ...shared,
      // The canvas holds its size between the two: only what is drawn runs past.
      width: lerp(from.width, to.width, clamp01(p)),
      height: lerp(from.height, to.height, clamp01(p)),
      marks
    }
    return camera === undefined ? frame : { ...frame, camera: camera(p) }
  }
  const out: BuiltTransition = { from, to, duration, at, [OPTS]: options }
  return out
}

/** A transition's reduced form: marks that stay put stay, everything else cross-fades over `fade` ms. */
export const softly = (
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
    at: between(from, to, { ...options, duration: Math.min(fade, duration), easing: "linear", stagger: 0 }, standing)
      .at,
    [OPTS]: options
  }
}

/** A transition's reduced form, preserving `match` and `splits`, for callers that bundle no timeline. */
export const reducedTransition = (
  m: BuiltTransition,
  o?: { readonly fade?: number | undefined }
): Motion.Transition => {
  const prev = m[OPTS]
  return softly(m.from, m.to, {
    ...(prev?.match && { match: prev.match }),
    ...(prev?.splits && { splits: prev.splits }),
    duration: m.duration
  }, nonNeg(o?.fade, FADE))
}
