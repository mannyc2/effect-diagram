/**
 * Motion's plain parts (L-plain): pairing, tweens, springs, timelines and a live timeline's state, all pure
 * functions of time. `Motion.ts` adds what touches a clock (frames, live playback) or draws (builds).
 *
 * Values move as `a·(1 − t) + b·t`, which lands on `b` exactly; a paint change is a cross-fade of two copies (the
 * old paint under, the new over it at opacity t), so palette tokens stay tokens and both schemes stay right; and
 * from the end of a transition on, the scene is the target scene itself, not an interpolation of it (s4).
 */
import type * as Motion from "../Motion.ts"
import type * as Scene from "../Scene.ts"
import * as Plain from "./scene.ts"

type Mark = Scene.Mark
type Shape = Scene.Rect | Scene.Ellipse | Scene.Path
type Box = Scene.Box
type Tween = (p: number, out: Array<Mark>) => void
type Window = { readonly start: number; readonly end: number }

/** The standard look's motion in ms (a scene names its look only, so a transition starts from these). */
const DURATION = 200
const FADE = 150
/** Fewest segments a morphing closed outline gets, so a box's corners and a wedge's arc have points to travel. */
const SEGMENTS = 24
/** Room a camera leaves around what it frames, in px. */
const PADDING = 24
const ID: Scene.Matrix = [1, 0, 0, 1, 0, 0]
const EMPTY = /*#__PURE__*/ Plain.empty(0, 0)
const PAINT = ["fill", "stroke", "strokeWidth", "opacity", "head", "tail"] as const
const FONT = ["family", "size", "weight", "style", "lineHeight"] as const

/** Exact at both ends: `lerp(a, b, 1) === b` for every finite pair (today's `a + (b − a)·t` misses on 16.43%). */
export const lerp = (a: number, b: number, t: number): number => a * (1 - t) + b * t
const clamp01 = (x: number): number => (x <= 0 ? 0 : x >= 1 ? 1 : x)
// dprint-ignore: the six entries
const mix = (x: Scene.Matrix, y: Scene.Matrix, p: number): Scene.Matrix => [
  lerp(x[0], y[0], p), lerp(x[1], y[1], p), lerp(x[2], y[2], p), lerp(x[3], y[3], p), lerp(x[4], y[4], p), lerp(x[5], y[5], p)
]
const middle = (b: Box): Scene.Point => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 })
const centre = (m: Mark): Scene.Point => middle(Plain.bounds([m]))

/** CSS cubic-bezier timing: x(s) solved by bisection, monotone for control points in [0, 1]. */
const bezier = ([x1, y1, x2, y2]: readonly [number, number, number, number]) => (x: number): number => {
  const at = (a: number, b: number, s: number) => 3 * a * s * (1 - s) ** 2 + 3 * b * s * s * (1 - s) + s ** 3
  let [lo, hi] = [0, 1]
  for (let i = 0; i < 30; i++) [lo, hi] = at(x1, x2, (lo + hi) / 2) < x ? [(lo + hi) / 2, hi] : [lo, (lo + hi) / 2]
  return x <= 0 ? 0 : x >= 1 ? 1 : at(y1, y2, (lo + hi) / 2)
}
/** A critically damped spring, scaled to land on 1. */
const settle = (x: number) => (1 - (1 + 9 * clamp01(x)) * Math.exp(-9 * clamp01(x))) / (1 - 10 * Math.exp(-9))
const CURVES = { ease: [0.25, 0.1, 0.25, 1], "ease-in-out": [0.42, 0, 0.58, 1] } as const
const easing = (name: Motion.TransitionOptions["easing"] = "ease-in-out"): (x: number) => number =>
  name === "linear" ? clamp01 : name === "spring" ? settle : bezier(CURVES[name])

// Pairing -----------------------------------------------------------------------------------------------------------

const isShape = (m: Mark): m is Shape => m._tag === "Rect" || m._tag === "Ellipse" || m._tag === "Path"
/** Marks that can turn into each other: texts into texts, icons into icons, shapes into shapes. */
const compatible = (a: Mark, b: Mark) => (isShape(a) ? isShape(b) : a._tag === b._tag)
/** Part, key and row pair within one role, so a node never turns into its own label. */
const keyOf = (kind: Exclude<Motion.Match, "near">) => (m: Mark): string | undefined => {
  const k = kind === "part" ? m.part : kind === "key" ? m.key : m.row
  return kind === "id" ? m.id : k === undefined ? undefined : `${m.role}\u0000${k}`
}
/** Texts with one key and the same words pair across roles first: an axis label travels to its legend entry. */
const sameWords = (m: Mark) => (m._tag === "Text" && m.key ? `${m.key}\u0000${m.lines.join("\n")}` : undefined)

/**
 * Pairs marks across two scenes: given splits first, then each kind of match in order; `accept` can refuse a pair.
 * What is left enters (by its index in `to`) or leaves.
 */
const pair = (
  from: ReadonlyArray<Mark>,
  to: ReadonlyArray<Mark>,
  options: Motion.TransitionOptions,
  accept: (a: Mark, b: Mark) => boolean
) => {
  const pairs: Array<readonly [Mark, Mark]> = []
  const [usedFrom, usedTo] = [new Uint8Array(from.length), new Uint8Array(to.length)]
  const link = (i: number, j: number) => {
    const [a, b] = [from[i], to[j]]
    if (a !== undefined && b !== undefined) pairs.push([a, b])
    usedFrom[i] = usedTo[j] = 1
  }
  const named = (marks: ReadonlyArray<Mark>, names: ReadonlyArray<string>) =>
    marks.flatMap((m, i) => (names.includes(m.id) || (m.part !== undefined && names.includes(m.part)) ? [i] : []))
  for (const { pieces, whole } of options.splits ?? []) {
    const [wf, wt] = [named(from, [whole])[0], named(to, [whole])[0]]
    if (wf !== undefined) { for (const j of named(to, pieces)) if (!usedTo[j]) link(wf, j) }
    if (wt !== undefined) { for (const i of named(from, pieces)) if (!usedFrom[i]) link(i, wt) }
  }
  const fits = (i: number, j: number) => {
    const [a, b] = [from[i], to[j]]
    return !usedTo[j] && a !== undefined && b !== undefined && compatible(a, b) && accept(a, b)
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

// Tweens: prepared once per pair, evaluated per frame ----------------------------------------------------------------

const segmentsOf = (points: ReadonlyArray<number>) => Math.max(0, Math.floor((points.length - 2) / 6))
const pt = (points: ReadonlyArray<number>, i: number) => points[i] ?? 0

/** A closed outline started `k` segments on. */
const rotate = (points: ReadonlyArray<number>, k: number): ReadonlyArray<number> => {
  const n = segmentsOf(points)
  const out = [pt(points, 6 * k), pt(points, 6 * k + 1)]
  for (let s = 0; s < n; s++) for (let c = 0; c < 6; c++) out.push(pt(points, 2 + 6 * ((s + k) % n) + c))
  return out
}

/** The start segment of `b` that brings its points nearest to `a`'s, by the sum of squared distances. */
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
const samePaint = (a: Scene.Paint = {}, b: Scene.Paint = {}) =>
  PAINT.every((k) => a[k] === b[k]) && sameList(a.dash, b.dash)
const sameFont = (a: Scene.Text["font"], b: Scene.Text["font"]) => FONT.every((k) => a[k] === b[k])

const withOpacity = (paint: Scene.Paint = {}, f: number): Scene.Paint => ({
  ...paint,
  opacity: (paint.opacity ?? 1) * f
})
/** A mark with its opacity scaled: entering marks grow from 0, leaving ones fall to 0. */
const faded = (m: Mark, f: number): Mark => ({ ...m, paint: withOpacity(m.paint, f) })

/** A tween whose marks change once drawn: a transform carried along, an id made unique. */
const after = (t: Tween, f: (m: Mark, p: number) => Mark): Tween => (p, out) => {
  const from = out.length
  t(p, out)
  out.push(...out.splice(from).map((m) => f(m, p)))
}

/** One geometry over time in the target's paint, or while the paint changes, the old one under the new fading in. */
const painted = (a: Mark, b: Mark, at: (p: number) => Mark, same = samePaint(a.paint, b.paint)): Tween => (p, out) => {
  const m = at(p)
  if (same) out.push(m)
  else out.push({ ...m, id: `${b.id}~from`, paint: a.paint ?? {} }, faded(m, p))
}

/** Two marks that cannot become each other: the old one fades out as the new one fades in, both moving. */
const crossFade = <M extends Mark>(a: M, b: M, move: (m: M, p: number) => Mark = (m) => m): Tween => (p, out) =>
  void out.push({ ...faded(move(a, p), 1 - p), id: `${b.id}~from` }, faded(move(b, p), p))

/** A shape's fields but its geometry, so a morphing shape is already the part it becomes. */
const identity = (m: Shape) => {
  if (m._tag === "Rect") return (({ _tag: _t, height: _h, radius: _r, width: _w, x: _x, y: _y, ...rest }) => rest)(m)
  if (m._tag === "Ellipse") return (({ _tag: _t, cx: _x, cy: _y, rx: _w, ry: _h, ...rest }) => rest)(m)
  return (({ _tag: _t, outline: _o, ...rest }) => rest)(m)
}

/** Shapes of other kinds, or paths: equal segment counts, a closed target turned to start nearest the source. */
const morph = (a: Shape, b: Shape): Tween => {
  const [oa, ob] = [Plain.outline(a), Plain.outline(b)]
  const [sa, sb] = [segmentsOf(oa.points), segmentsOf(ob.points)]
  const n = sa === sb && oa.closed === ob.closed ? sa : Math.max(oa.closed || ob.closed ? SEGMENTS : 0, sa, sb)
  const [pa, pb] = [
    sa === n ? oa.points : Plain.outline(a, n).points,
    sb === n ? ob.points : Plain.outline(b, n).points
  ]
  if (pa.length !== pb.length || pa.length < 8) return crossFade<Mark>(a, b)
  const target = oa.closed && ob.closed ? rotate(pb, bestTurn(pa, pb)) : pb
  if (b._tag === "Path" && sameList(pa, target)) return painted(a, b, () => b)
  const base = identity(b)
  return painted(a, b, (p) => {
    const points = new Array<number>(pa.length)
    for (let i = 0; i < pa.length; i++) points[i] = lerp(pt(pa, i), pt(target, i), p)
    return { ...base, _tag: "Path", outline: { points, closed: ob.closed } }
  })
}

const textTween = (a: Scene.Text, b: Scene.Text): Tween => {
  // Texts move by their boxes' top-left corners, so a change of anchor does not jump.
  const [ba, bb] = [Plain.bounds([a]), Plain.bounds([b])]
  const move = (m: Scene.Text, p: number) =>
    Plain.move(m, lerp(ba.x, bb.x, p) - (m === a ? ba : bb).x, lerp(ba.y, bb.y, p) - (m === a ? ba : bb).y)
  const same = sameList(a.lines, b.lines) && a.anchor === b.anchor && sameFont(a.font, b.font)
  return same ? painted(a, b, (p) => move(b, p)) : crossFade(a, b, move)
}

const rectAt = (a: Scene.Rect, b: Scene.Rect, p: number): Mark => {
  const [x, y] = [lerp(a.x, b.x, p), lerp(a.y, b.y, p)]
  const [width, height] = [lerp(a.width, b.width, p), lerp(a.height, b.height, p)]
  return { ...b, x, y, width, height, radius: lerp(a.radius ?? 0, b.radius ?? 0, p) }
}
const ellipseAt = (a: Scene.Ellipse, b: Scene.Ellipse, p: number): Mark => {
  return { ...b, cx: lerp(a.cx, b.cx, p), cy: lerp(a.cy, b.cy, p), rx: lerp(a.rx, b.rx, p), ry: lerp(a.ry, b.ry, p) }
}
const iconAt = (a: Scene.Icon, b: Scene.Icon, m: Scene.Icon, p: number): Mark => {
  return { ...m, x: lerp(a.x, b.x, p), y: lerp(a.y, b.y, p), size: lerp(a.size, b.size, p) }
}

const tweenOf = (a: Mark, b: Mark): Tween => {
  const t = a._tag === "Rect" && b._tag === "Rect"
    ? painted(a, b, (p) => rectAt(a, b, p))
    : a._tag === "Ellipse" && b._tag === "Ellipse"
    ? painted(a, b, (p) => ellipseAt(a, b, p))
    : a._tag === "Text" && b._tag === "Text"
    ? textTween(a, b)
    : a._tag === "Icon" && b._tag === "Icon"
    ? (a.name === b.name ? painted(a, b, (p) => iconAt(a, b, b, p)) : crossFade(a, b, (m, p) => iconAt(a, b, m, p)))
    : isShape(a) && isShape(b)
    ? morph(a, b)
    : crossFade(a, b)
  if (sameList(a.transform, b.transform)) return t
  return after(t, (m, p) => ({ ...m, transform: mix(a.transform ?? ID, b.transform ?? ID, p) }))
}

/** A pair that does not move: a reduced transition keeps it (its opacity and colour still change). */
const still = (a: Mark, b: Mark) => {
  const [p, q] = [Plain.bounds([a]), Plain.bounds([b])]
  return a._tag === b._tag && p.x === q.x && p.y === q.y && p.width === q.width && p.height === q.height
}

/**
 * The transition from one scene to another. Pairing and outline matching happen here, once; `at` only
 * interpolates, and from `duration` on it returns `to` itself.
 */
export const between = (
  from: Scene.Scene,
  to: Scene.Scene,
  options: Motion.TransitionOptions = {},
  accept: (a: Mark, b: Mark) => boolean = () => true
): Motion.Transition => {
  const duration = Math.max(0, options.duration ?? DURATION)
  const ease = easing(options.easing)
  const { entering, leaving, pairs } = pair(from.marks, to.marks, options, accept)
  const ids = new Set(to.marks.map((m) => m.id))
  const left = leaving.map((m) => (ids.has(m.id) ? { ...m, id: `${m.id}~from` } : m))
  // A whole that pieces merge into is drawn once per piece until it settles, each copy with its own id.
  const tweens = new Map<Mark, Array<Tween>>()
  for (const [a, b] of pairs) {
    const k = tweens.get(b)?.length ?? 0
    const t = k === 0 ? tweenOf(a, b) : after(tweenOf(a, b), (m) => ({ ...m, id: `${m.id}~${k}` }))
    tweens.set(b, [...(tweens.get(b) ?? []), t])
  }
  const rank = new Map(entering.map((j, k) => [j, k]))
  const stagger = Math.max(0, options.stagger ?? 0)
  const span = Math.max(1, duration - stagger * Math.max(0, entering.length - 1))
  const palette = { ...from.palette, ...to.palette }
  const at = (t: number): Scene.Scene => {
    if (!(t < duration)) return to
    if (t <= 0) return from
    const p = ease(t / duration)
    const marks = left.map((m) => faded(m, 1 - p))
    to.marks.forEach((m, j) => {
      const list = tweens.get(m)
      if (list !== undefined) { for (const tween of list) tween(p, marks) }
      else marks.push(faded(m, stagger === 0 ? p : ease(clamp01((t - (rank.get(j) ?? 0) * stagger) / span))))
    })
    return { ...to, width: lerp(from.width, to.width, p), height: lerp(from.height, to.height, p), marks, palette }
  }
  return { from, to, duration, at }
}

/** For readers who ask for less motion: what moves cross-fades within `fade` ms; opacity and colour still change. */
const softly = (from: Scene.Scene, to: Scene.Scene, options: Motion.TransitionOptions, fade: number) => {
  const duration = Math.max(0, options.duration ?? DURATION)
  const short = { ...options, duration: Math.min(fade, duration), easing: "linear", stagger: 0 } as const
  return { from, to, duration, at: between(from, to, short, still).at }
}

/**
 * The spring `dt` ms later, in closed form (under-, critically and over-damped), so frame rate never changes its
 * path; settled, it sits on its target with no velocity.
 */
export const spring = (s: Motion.Spring, dt: number, rest = 0.01): Motion.Spring & { readonly settled: boolean } => {
  const [t, w, z] = [Math.max(0, dt) / 1000, 2 * Math.PI * s.frequency, s.damping]
  const [x0, v0] = [s.value - s.target, s.velocity]
  let [x, v] = [x0 + v0 * t, v0]
  if (w > 0 && z < 1) {
    const [wd, e] = [w * Math.sqrt(1 - z * z), Math.exp(-z * w * t)]
    const [c, sn, b] = [Math.cos(wd * t), Math.sin(wd * t), (v0 + z * w * x0) / wd]
    ;[x, v] = [e * (x0 * c + b * sn), e * ((b * wd - z * w * x0) * c - (x0 * wd + z * w * b) * sn)]
  } else if (w > 0 && z === 1) {
    const [e, b] = [Math.exp(-w * t), v0 + w * x0]
    ;[x, v] = [(x0 + b * t) * e, (v0 - w * b * t) * e]
  } else if (w > 0) {
    const [r1, r2] = [-z * w + w * Math.sqrt(z * z - 1), -z * w - w * Math.sqrt(z * z - 1)]
    const [c1, e1, e2] = [(v0 - r2 * x0) / (r1 - r2), Math.exp(r1 * t), Math.exp(r2 * t)]
    ;[x, v] = [c1 * e1 + (x0 - c1) * e2, r1 * c1 * e1 + r2 * (x0 - c1) * e2]
  }
  const settled = Math.abs(x) < rest && Math.abs(v) < rest
  return { ...s, value: settled ? s.target : s.target + x, velocity: settled ? 0 : v, settled }
}

// Timelines ---------------------------------------------------------------------------------------------------------

type Narration = ReadonlyArray<{ readonly word: string; readonly time: number }>
type Along = Extract<Motion.Step, { readonly _tag: "Along" }>
/** A timeline with each step's place on it (for a live timeline's events) and its scenes without overlays. */
export interface Placed extends Motion.Timeline {
  readonly windows: ReadonlyArray<Window>
  readonly at: (time: number, overlays?: boolean) => Scene.Scene
}

const narrations = /*#__PURE__*/ new WeakMap<Motion.Timeline, Narration>()
const whole = (scene: Scene.Scene): Box => ({ x: 0, y: 0, width: scene.width, height: scene.height })

/** The path an `Along` takes: its outline, or a polyline through named points or the centres of named marks. */
const pathOf = (scene: Scene.Scene, step: Along): Scene.Outline => {
  const stops = "points" in step.through ? [] : step.through.flatMap((name) => {
    const marks = scene.marks.filter((m) => m.id === name || m.part === name || m.parts?.includes(name))
    const p = scene.points[name] ?? (marks.length === 0 ? undefined : middle(Plain.bounds(marks)))
    return p === undefined ? [] : [p]
  })
  const line = [stops[0]?.x ?? 0, stops[0]?.y ?? 0]
  for (const p of stops.slice(1)) Plain.line(line, p.x, p.y)
  const o = "points" in step.through ? step.through : { points: line, closed: false }
  return step.from === undefined && step.to === undefined ? o : Plain.trim(o, step.from ?? 0, step.to ?? 1)
}

/**
 * Steps on one time line: each after the previous by default, at a time, or on a narration word. A `Show`
 * transitions from the scene the last `Show` settled on (one that starts during another's transition cuts it);
 * revealed parts are hidden until their reveal; a camera keeps its frame, and a mark sent along a path stays where
 * it arrived. Transitions, frames and paths are prepared here, so `at` costs an interpolation. With `fade`, the
 * reduced form.
 */
export const timeline = (steps: ReadonlyArray<Motion.Step>, narration: Narration = [], fade?: number): Placed => {
  const moving = fade === undefined
  const shows: Array<Window & { readonly scene: Scene.Scene; readonly transition: Motion.Transition | undefined }> = []
  const reveals = new Map<string, Window>()
  const overlays: Array<Window & { readonly at: (t: number) => ReadonlyArray<Mark> }> = []
  const cameras: Array<Window & { readonly frame: ReadonlyArray<string> }> = []
  const alongs: Array<Window & { readonly step: Along }> = []
  const windows: Array<Window> = []
  let [cursor, end] = [0, 0]
  let last: Scene.Scene | undefined
  const go = (a: Scene.Scene, b: Scene.Scene, o: Motion.TransitionOptions = {}) =>
    fade === undefined ? between(a, b, o) : softly(a, b, o, fade)
  for (const step of steps) {
    const s = step.start
    const cue = s?._tag === "Cue" ? narration.find((w) => w.word === s.word)?.time : undefined
    const start = s?._tag === "At" ? s.time : cue ?? cursor
    const transition = step._tag === "Show" && last !== undefined ? go(last, step.scene, step.transition) : undefined
    const w = { start, end: start + (step._tag === "Show" ? transition?.duration ?? 0 : Math.max(0, step.duration)) }
    if (step._tag === "Show") shows.push({ ...w, scene: (last = step.scene), transition })
    if (step._tag === "Reveal") {
      for (const p of step.parts) if ((reveals.get(p)?.start ?? Infinity) > start) reveals.set(p, w)
    }
    if (step._tag === "Overlay") overlays.push({ ...w, at: moving ? step.at : step.reduced ?? step.at })
    if (step._tag === "Camera") cameras.push({ ...w, frame: step.frame })
    if (step._tag === "Along") alongs.push({ ...w, step })
    windows.push(w)
    ;[cursor, end] = [w.end, Math.max(end, w.end)]
  }
  const byStart = (a: Window, b: Window) => a.start - b.start
  shows.sort(byStart)
  /** The scene the last show settled on by `time`: what a camera frames and a path runs through. */
  const settled = (time: number) => shows.findLast((s) => s.start <= time)?.scene ?? shows[0]?.scene ?? EMPTY
  const views = cameras.sort(byStart).map((c) => {
    const scene = settled(c.start)
    return { ...c, scene, to: c.frame.length === 0 ? whole(scene) : Plain.frame(scene, c.frame, PADDING) }
  }).map((c, i, all) => ({ ...c, from: all[i - 1]?.to ?? whole(c.scene) }))
  const paths = alongs.sort(byStart).map((a) => ({ ...a, path: pathOf(settled(a.start), a.step) }))
  const revealed = Math.max(-Infinity, ...[...reveals.values()].map((w) => w.end))
  const ease = easing("ease-in-out")
  /** A mark as its reveal shows it at `time`: hidden before, growing (a line) or fading in during, itself after. */
  const reveal = (m: Mark, time: number): ReadonlyArray<Mark> => {
    const w = reveals.get(m.id) ?? (m.part === undefined ? undefined : reveals.get(m.part)) ??
      m.parts?.map((p) => reveals.get(p)).find((r) => r !== undefined)
    if (w === undefined || time >= w.end) return [m]
    if (time < w.start) return []
    const p = (time - w.start) / (w.end - w.start)
    return [
      m._tag === "Path" && !m.outline.closed && moving ? { ...m, outline: Plain.trim(m.outline, 0, p) } : faded(m, p)
    ]
  }
  /** The scene with a mark moved along a path: at even speed, or for less motion, there from the start. */
  const along = (scene: Scene.Scene, a: (typeof paths)[number], time: number): Scene.Scene => {
    const share = !moving || time >= a.end ? 1 : (time - a.start) / (a.end - a.start)
    const { point } = Plain.pointAt(a.path, { share })
    const go = (m: Mark, c: Scene.Point) => Plain.move(m, point.x - c.x, point.y - c.y)
    return { ...scene, marks: scene.marks.map((m) => (m.id === a.step.mark ? go(m, centre(m)) : m)) }
  }
  /** The scene through a camera: its box eased from the last one's (a cut, for less motion), fit to the scene. */
  const camera = (scene: Scene.Scene, c: (typeof views)[number], time: number): Scene.Scene => {
    const p = !moving || time >= c.end ? 1 : ease((time - c.start) / (c.end - c.start))
    const [x, y] = [lerp(c.from.x, c.to.x, p), lerp(c.from.y, c.to.y, p)]
    const [w, h] = [lerp(c.from.width, c.to.width, p), lerp(c.from.height, c.to.height, p)]
    const k = Math.min(scene.width / w, scene.height / h)
    const [e, f] = [scene.width / 2 - k * (x + w / 2), scene.height / 2 - k * (y + h / 2)]
    if (!Number.isFinite(k) || (k === 1 && e === 0 && f === 0)) return scene
    const zoom = (t: Scene.Matrix) => [k * t[0], k * t[1], k * t[2], k * t[3], k * t[4] + e, k * t[5] + f] as const
    return { ...scene, marks: scene.marks.map((m) => ({ ...m, transform: zoom(m.transform ?? ID) })) }
  }
  const at = (time: number, withOverlays = true): Scene.Scene => {
    let scene = shows[0]?.scene ?? EMPTY
    for (const show of shows) {
      if (show.start > time) break
      scene = show.transition !== undefined && time < show.end ? show.transition.at(time - show.start) : show.scene
    }
    if (time < revealed) scene = { ...scene, marks: scene.marks.flatMap((m) => reveal(m, time)) }
    const over = withOverlays ? overlays.filter((o) => o.start <= time && time < o.end) : []
    if (over.length > 0) scene = Plain.overlay(scene, over.flatMap((o) => o.at(time - o.start)))
    for (const a of paths) if (a.start <= time) scene = along(scene, a, time)
    const view = views.findLast((c) => c.start <= time)
    return view === undefined ? scene : camera(scene, view, time)
  }
  const made = { duration: end, steps, at, windows }
  narrations.set(made, narration)
  return made
}

type Fade = { readonly fade?: number | undefined }

/** A transition's reduced form, for a caller (the board) that plays no timeline and so bundles none. */
export const reducedTransition = (m: Motion.Transition, o?: Fade): Motion.Transition =>
  softly(m.from, m.to, { duration: m.duration }, Math.max(0, o?.fade ?? FADE))

export function reduced(motion: Motion.Transition, options?: Fade): Motion.Transition
export function reduced(motion: Motion.Timeline, options?: Fade): Motion.Timeline
export function reduced(m: Motion.Transition | Motion.Timeline, o?: Fade): Motion.Transition | Motion.Timeline {
  return "steps" in m ? timeline(m.steps, narrations.get(m), Math.max(0, o?.fade ?? FADE)) : reducedTransition(m, o)
}

// A live timeline ---------------------------------------------------------------------------------------------------

/**
 * A live timeline (`Motion.live`) as plain state: a run of steps from the scene on screen when it began (overlays
 * aside), numbered in the order they came, and which of their events were told. Times are the clock's, in ms.
 */
export const player = (first: ReadonlyArray<Motion.Step>) => {
  let count = 0
  const number = (steps: ReadonlyArray<Motion.Step>) => steps.map((step) => ({ step, index: count++ }))
  let [steps, closed, origin] = [number(first), false, 0]
  let base: Scene.Scene | undefined
  let t0: number | undefined
  let made: Placed | undefined
  const told = new Set<string>()
  const shown = (): ReadonlyArray<Motion.Step> => (base === undefined ? [] : [{ _tag: "Show", scene: base }])
  const run = () => (made ??= timeline([...shown(), ...steps.map((s) => s.step)]))
  const finished = (now: number) => t0 !== undefined && now >= t0 + run().duration
  /** The run's events due by `now`, each told once, in time order. */
  const due = (now: number): Array<Motion.LiveEvent> => {
    const [start, shift] = [t0, shown().length]
    if (start === undefined) return []
    return steps.flatMap(({ index, step }, k) => {
      const w = run().windows[k + shift] ?? { start: Infinity, end: Infinity }
      const arrive = step._tag === "Hold" ? w.start : w.end
      const marks = [["Started", w.start], ["Arrived", arrive], ["Finished", w.end]] as const
      return marks.filter(([tag, at]) => start + at <= now && !told.has(`${index} ${tag}`)).map(([tag, at]) => {
        told.add(`${index} ${tag}`)
        return { _tag: tag, step: index, time: start + at - origin }
      })
    }).sort((a, b) => a.time - b.time)
  }
  const restart = (now: number, scene: Scene.Scene, next: ReadonlyArray<Motion.Step>) => {
    ;[base, t0, steps, made] = [scene, now, number(next), undefined]
  }
  return {
    closed: () => closed,
    finished,
    close: (): Array<Motion.LiveEvent> => {
      closed = true
      return []
    },
    append: (more: ReadonlyArray<Motion.Step>, now: number): Array<Motion.LiveEvent> => {
      if (finished(now)) restart(now, run().at(run().duration, false), more)
      else [steps, made] = [[...steps, ...number(more)], undefined]
      return []
    },
    /** Cuts the steps under way (each `Finished`, interrupted) and drops those not begun. */
    interrupt: (more: ReadonlyArray<Motion.Step>, now: number): Array<Motion.LiveEvent> => {
      const [start, events] = [t0, due(now)]
      if (start === undefined) [steps, made] = [number(more), undefined]
      else {
        const cut = steps.filter((s) => told.has(`${s.index} Started`) && !told.has(`${s.index} Finished`))
        for (const { index } of cut) {
          told.add(`${index} Finished`)
          events.push({ _tag: "Finished", step: index, time: now - origin, interrupted: true })
        }
        restart(now, run().at(now - start, false), more)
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
