/**
 * The verbs (r10 §4, R-CHAR-45): each step kind as a pure function of time, with its reduced form (R-CHAR-36),
 * from the library's primitives: springs that keep their velocity (`Motion.spring`, R-CHAR-10), arc length and
 * trims (`Scene.pointAt`, `Scene.trim`, R-CHAR-08), morphs and split and merge (`Motion.between`, R-CHAR-15, 16,
 * 17, 18) and squash along an axis (`Scene.deform` in `Shapes`, R-CHAR-12). Every length comes from where the step
 * starts (R-CHAR-25) and is capped (`Script.longest`), and the full and reduced forms end in the same state.
 *
 * A step also lists what it does to the page: `touches`, each one CSS class on the elements of an anchor at one
 * time (a press squashes the part it strikes, a trace lights the edge it ran along, a draw shows each part as it
 * lands), and an action (`ui:` anchors) or an edit.
 */
import * as Motion from "effect-diagram/Motion"
import * as Scene from "effect-diagram/Scene"
import {
  blend,
  blinkLayer,
  type Layer,
  type Mood,
  moodLayer,
  type Piece,
  type Pose,
  REST,
  type Rig,
  talkLayer
} from "./Rig.ts"
import { sayLength, type Step } from "./Script.ts"
import { type Body, dot, marks as shapeMarks, polygon } from "./Shapes.ts"
import { centre, nearest, seat, type Stage, type Target } from "./Stage.ts"

type Mark = Scene.Mark
type Point = Scene.Point

/** Where a step leaves the character, and where the next one starts. Velocity in px/s. */
export interface State {
  readonly x: number
  readonly y: number
  readonly vx: number
  readonly vy: number
  readonly mood: Mood
  /** While split: the pieces, each where it went. */
  readonly pieces: ReadonlyArray<Piece>
}

export type Cls = "ch-building" | "ch-shown" | "ch-pressed" | "ch-pulse"

/** One class on an anchor's elements, `at` ms into the step; and, on a `ui:` anchor, its action. */
export interface Touch {
  readonly at: number
  readonly anchor: string
  readonly cls: Cls
  readonly action?: string | undefined
}

/** What the geometry test measures at a step's arrival, on the drawn marks. */
export interface Check {
  readonly mark: string
  /** centre: the mark's centre within 2 px of `point`; touch: its outline within 2 px of the anchor's box. */
  readonly mode: "centre" | "touch" | "tip"
  readonly anchor: string
  readonly point: Point
}

export interface Played {
  readonly duration: number
  /** When it reaches its target, ms from its start. */
  readonly arrive: number
  readonly checks: ReadonlyArray<Check>
  readonly at: (t: number) => ReadonlyArray<Mark>
  readonly reduced: (t: number) => ReadonlyArray<Mark>
  readonly end: State
  readonly touches: ReadonlyArray<Touch>
  readonly reducedTouches: ReadonlyArray<Touch>
  /** What a reader is told in words (a line said). */
  readonly says?: string | undefined
  /** The part of the page it plays on, which the page scrolls to show when the step starts off screen. */
  readonly focus?: Scene.Box | undefined
}

const R = REST.radius
const FADE = 150
const ease = (u: number): number => (u <= 0 ? 0 : u >= 1 ? 1 : u < 0.5 ? 2 * u * u : 1 - 2 * (1 - u) * (1 - u))
const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v)
const dist = (a: Point, b: Point): number => Math.hypot(b.x - a.x, b.y - a.y)
const lerp = Motion.lerp
const at = (s: State): Point => ({ x: s.x, y: s.y })
const still = (s: State, p: Point, mood = s.mood): State => ({ ...s, x: p.x, y: p.y, vx: 0, vy: 0, mood })

/** The rig of a moment: a body pose, then the face (a mood, blinks) and the mouth. */
const rig = (pose: Pose, mood: Mood, t: number, extra: ReadonlyArray<Layer> = []): Rig =>
  blend(REST, [{ pose, weight: 1 }, moodLayer(mood), blinkLayer(t, 3100, Math.round(t / 7919)), ...extra])

const draw = (b: Body, extra: ReadonlyArray<Mark> = []): ReadonlyArray<Mark> => shapeMarks(b, extra)

/** Resting where it is: a slow breath, blinks, the mood on the face. */
const breathe = (p: Point, mood: Mood, t: number, extra: ReadonlyArray<Layer> = [], opacity?: number) =>
  draw({
    x: p.x,
    y: p.y,
    rig: rig({ squash: -0.03 * (1 - Math.cos((t / 2600) * 2 * Math.PI)), axis: Math.PI / 2 }, mood, t, extra),
    opacity
  })

/** The reduced form of a move: fade out where it was, nothing in between, fade in where it lands. */
const fadeMove = (from: Point, to: Point, mood: Mood, duration: number, arrive = duration) => (t: number) =>
  t < FADE
    ? breathe(from, mood, t, [], 1 - t / FADE)
    : t >= arrive - FADE
    ? breathe(to, mood, t, [], clamp((t - (arrive - FADE)) / FADE, 0, 1))
    : []

/** A damped spring from a value and velocity to a target: its value at `t` ms (R-CHAR-10). */
const springAt = (value: number, velocity: number, target: number, frequency: number, damping: number) => (t: number) =>
  Motion.spring({ value, velocity, target, frequency, damping }, t, 0.2)

/** A roll to a point on two critically damped springs that start with the velocity the last step left. */
const roll = (from: State, to: Point, cap: number) => {
  const d = dist(from, to)
  const f = d > 400 ? 1.9 : 1.6
  const [sx, sy] = [springAt(from.x, from.vx, to.x, f, 1), springAt(from.y, from.vy, to.y, f, 1)]
  let arrive = 0
  while (arrive < cap && Math.hypot(sx(arrive).value - to.x, sy(arrive).value - to.y) > 0.8) arrive += 8
  const duration = Math.min(cap, arrive + 60)
  const pos = (t: number) => {
    if (t >= arrive) return { x: to.x, y: to.y, vx: 0, vy: 0 }
    const [a, b] = [sx(t), sy(t)]
    return { x: a.value, y: b.value, vx: a.velocity, vy: b.velocity }
  }
  const frame = (t: number, mood: Mood, extra: ReadonlyArray<Mark> = []) => {
    const p = pos(t)
    const speed = Math.hypot(p.vx, p.vy)
    const look = speed < 1 ? { x: 0, y: 0 } : { x: p.vx / speed, y: p.vy / speed }
    return draw({
      x: p.x,
      y: p.y,
      rig: rig({ squash: Math.min(0.16, speed / 5000), axis: Math.atan2(p.vy, p.vx), look }, mood, t),
      spin: (p.x - from.x) / R
    }, extra)
  }
  return { arrive: Math.min(arrive, duration), duration, frame, pos }
}

/** A hop to a point: crouch, a parabola stretched in the air, a landing squash that springs back. */
const hop = (from: Point, to: Point, slam = false) => {
  const d = dist(from, to)
  const [crouch, settle] = [100, slam ? 300 : 220]
  const air = clamp(300 + d * 0.45, 320, slam ? 700 : 1000)
  const lift = clamp(30 + d * 0.2, 30, slam ? 160 : 120)
  const land = crouch + air
  const squashIn = springAt(slam ? -0.5 : -0.32, 0, 0, 4, 0.45)
  const frame = (t: number, mood: Mood) => {
    if (t < crouch) {
      return draw({
        x: from.x,
        y: from.y,
        rig: rig({ squash: -0.25 * Math.sin((t / crouch) * Math.PI * 0.5), axis: Math.PI / 2 }, mood, t)
      })
    }
    if (t < land) {
      const u = (t - crouch) / air
      const k = slam ? u * u * (3 - 2 * u) : u
      const [x, y] = [lerp(from.x, to.x, k), lerp(from.y, to.y, k) - lift * 4 * u * (1 - u)]
      const [vx, vy] = [to.x - from.x, to.y - from.y - lift * 4 * (1 - 2 * u)]
      return draw({ x, y, rig: rig({ squash: 0.18 * Math.sin(u * Math.PI), axis: Math.atan2(vy, vx) }, mood, t) })
    }
    return draw({ x: to.x, y: to.y, rig: rig({ squash: squashIn(t - land).value, axis: Math.PI / 2 }, mood, t) })
  }
  return { arrive: land, duration: land + settle, frame }
}

/** A zip: stretches into a line toward the point, then the tail snaps after the head. */
const zip = (from: Point, to: Point) => {
  const d = dist(from, to)
  const [reach, snap] = [clamp(120 + d * 0.3, 150, 600), 260]
  const axis = Math.atan2(to.y - from.y, to.x - from.x)
  const tail = springAt(1, 0, 0, 3.2, 0.7)
  const frame = (t: number, mood: Mood) => {
    if (t < reach) {
      const k = ease(t / reach)
      return draw({ x: lerp(from.x, to.x, k), y: lerp(from.y, to.y, k), rig: rig({ length: d * k, axis }, mood, t) })
    }
    const k = clamp(tail(t - reach).value, -0.08, 1)
    return draw({ x: to.x, y: to.y, rig: rig({ length: Math.max(0, d * k), squash: k < 0 ? k : 0, axis }, mood, t) })
  }
  return { arrive: reach + snap, duration: reach + snap, frame }
}

/** A part's outline as a mark of the overlay. */
const shape = (id: string, outline: Scene.Outline): Mark => ({ _tag: "Path", id, role: "decoration", outline })
const scene = (marks: ReadonlyArray<Mark>): Scene.Scene => ({ ...Scene.empty(0, 0), marks })
const bodyMark = (p: Point): Mark => ({
  _tag: "Path",
  id: "ch-body",
  role: "decoration",
  outline: Scene.outline(dot("ch-body", p.x, p.y, R), 12)
})

/** The arrow a reduced `point` shows beside its target: a small triangle whose tip touches it. */
const arrowMark = (tip: Point, from: Point, opacity: number): Mark => {
  const a = Math.atan2(tip.y - from.y, tip.x - from.x)
  const [ux, uy, nx, ny] = [Math.cos(a), Math.sin(a), -Math.sin(a), Math.cos(a)]
  const base = { x: tip.x - ux * 16, y: tip.y - uy * 16 }
  const m = shape(
    "ch-arrow",
    polygon([tip.x, tip.y, base.x + nx * 8, base.y + ny * 8, base.x - nx * 8, base.y - ny * 8])
  )
  return opacity >= 1 ? m : { ...m, paint: { opacity } }
}

const touch = (at: number, anchor: string, cls: Cls): Touch => ({
  at,
  anchor,
  cls,
  ...(anchor.startsWith("ui:") && (cls === "ch-pressed" || cls === "ch-pulse") ? { action: anchor.slice(3) } : {})
})

const isLine = (t: Target) => t.line && Scene.length(t.outline) > 1

const outlineCentre = (o: Scene.Outline): Point => centre(Scene.bounds([shape("o", o)]))

// THE VERBS --------------------------------------------------------------------------------------------------------

const go = (s: Extract<Step, { _tag: "go" }>, from: State, tg: Target): Played => {
  const to = seat(tg, R)
  const by = s.by ?? "roll"
  const end = still(from, to, from.mood)
  const check = (mode: Check["mode"]): ReadonlyArray<Check> => [{ mark: "ch-body", mode, anchor: tg.anchor, point: to }]
  const m = by === "roll" ? roll(from, to, 1600) : by === "hop" ? hop(at(from), to) : zip(at(from), to)
  return {
    duration: m.duration,
    arrive: m.arrive,
    checks: check(by === "hop" ? "touch" : "centre"),
    at: (t) => m.frame(t, from.mood),
    reduced: fadeMove(at(from), to, from.mood, m.duration, m.arrive),
    end,
    touches: [],
    reducedTouches: [],
    focus: tg.box
  }
}

const trace = (tg: Target, from: State): Played => {
  const e = tg.outline
  const L = Math.max(1, Scene.length(e))
  const [p0, p1] = [Scene.pointAt(e, { share: 0 }).point, Scene.pointAt(e, { share: 1 }).point]
  const lead = dist(from, p0) < 2 ? undefined : zip(at(from), p0)
  const t1 = lead?.duration ?? 0
  const run = clamp(L / 0.45, 300, 2000)
  const t2 = t1 + run
  const duration = t2 + 220
  const span = Math.min(1, (3.6 * R) / L)
  const trail = (to: number, opacity = 1): Mark => {
    const m = shape("ch-trail", Scene.trim(e, 0, to))
    return opacity >= 1 ? m : { ...m, paint: { opacity } }
  }
  const full = (t: number): ReadonlyArray<Mark> => {
    if (lead !== undefined && t < t1) return lead.frame(t, from.mood)
    if (t < t2) {
      const s = ease((t - t1) / run)
      const spine = Scene.trim(e, Math.max(0, s - span), Math.max(s, 0.002))
      return draw({ x: p1.x, y: p1.y, rig: rig({ thinning: 0.55 }, from.mood, t), spine }, [trail(s)])
    }
    const v = ease((t - t2) / 220)
    const spine = Scene.trim(e, Math.min(0.998, 1 - span + span * v), 1)
    return draw({ x: p1.x, y: p1.y, rig: rig({ thinning: 0.55 }, from.mood, t), spine }, [trail(1, 1 - v)])
  }
  return {
    duration,
    arrive: duration,
    checks: [{ mark: "ch-body", mode: "centre", anchor: tg.anchor, point: p1 }],
    at: full,
    reduced: fadeMove(at(from), p1, from.mood, duration),
    end: still(from, p1),
    touches: [touch(t2, tg.anchor, "ch-pulse")],
    reducedTouches: [touch(0, tg.anchor, "ch-pulse")],
    focus: tg.box
  }
}

const look = (toward: Point | "reader", from: State): Played => {
  const d = toward === "reader" ? { x: 0, y: 0.35 } : { x: toward.x - from.x, y: toward.y - from.y }
  const n = Math.max(1e-6, Math.hypot(d.x, d.y))
  const dir = toward === "reader" ? { x: 0, y: 0.35 } : { x: d.x / n, y: d.y / n }
  const duration = 400
  const frame = (lean: boolean) => (t: number) => {
    const k = ease(t / 250)
    const pose: Pose = {
      look: { x: dir.x * k, y: dir.y * k },
      ...(lean && toward !== "reader" ? { squash: 0.07 * k, axis: Math.atan2(dir.y, dir.x) } : {})
    }
    return draw({ x: from.x, y: from.y, rig: rig(pose, from.mood, t) })
  }
  return {
    duration,
    arrive: 250,
    checks: [],
    at: frame(true),
    reduced: frame(false),
    end: still(from, at(from)),
    touches: [],
    reducedTouches: []
  }
}

/** The shortest reach of a point: the arrowhead (1.7 r) and a little line, so the tip can land on the target. */
const REACH = 1.7 * R + 12

const point = (tg: Target, from: State, hold: number): Played => {
  const q0 = nearest(tg, from)
  const d0 = dist(from, q0)
  // Far away it rolls up to 150 px off; too close (already sitting on it) it backs off to its shortest reach.
  const [far, near] = [d0 > 220, d0 < REACH]
  const away = (len: number): Point =>
    d0 < 0.5
      ? { x: q0.x, y: q0.y - len }
      : { x: q0.x + ((from.x - q0.x) / d0) * len, y: q0.y + ((from.y - q0.y) / d0) * len }
  const stand = far ? away(150) : near ? away(REACH) : at(from)
  const lead = far || near ? roll(from, stand, far ? 800 : 500) : undefined
  const t0 = lead?.duration ?? 0
  const q = nearest(tg, stand)
  const d = Math.max(1, dist(stand, q))
  const u = { x: (q.x - stand.x) / d, y: (q.y - stand.y) / d }
  const axis = Math.atan2(u.y, u.x)
  const reachLen = Math.max(0, d - 1.7 * R)
  const [ts, tb] = [260, 420]
  const back = springAt(1, 0, 0, 3, 0.45)
  const duration = t0 + ts + hold + tb
  const full = (t: number): ReadonlyArray<Mark> => {
    if (lead !== undefined && t < t0) return lead.frame(t, from.mood)
    const k = t < t0 + ts
      ? ease((t - t0) / ts)
      : t < t0 + ts + hold
      ? 1
      : clamp(back(t - t0 - ts - hold).value, -0.1, 1)
    const len = reachLen * Math.max(0, k)
    const look = { x: u.x, y: u.y }
    return draw({
      x: stand.x + u.x * len,
      y: stand.y + u.y * len,
      rig: rig({ length: len, axis, arrow: clamp(k, 0, 1), look, squash: k < 0 ? k : 0 }, from.mood, t)
    })
  }
  const reduced = (t: number): ReadonlyArray<Mark> => {
    const body = far ? fadeMove(at(from), stand, from.mood, t0, t0)(Math.min(t, t0 - 1e-3)) : []
    const shown = t >= t0 ? breathe(stand, from.mood, t, [{ pose: { look: u }, weight: 1 }]) : body
    const a = t < t0 ? 0 : clamp(Math.min((t - t0) / FADE, (duration - t) / FADE), 0, 1)
    return a > 0 ? [...shown, arrowMark(q, stand, a)] : shown
  }
  return {
    duration,
    arrive: t0 + ts,
    checks: [{ mark: "ch-body", mode: "tip", anchor: tg.anchor, point: q }],
    at: full,
    reduced,
    end: still(from, stand),
    touches: [],
    reducedTouches: [],
    focus: tg.box
  }
}

const press = (tg: Target, from: State): Played => {
  const to = seat(tg, R)
  const h = hop(at(from), to, true)
  return {
    duration: h.duration,
    arrive: h.arrive,
    checks: [{ mark: "ch-body", mode: "touch", anchor: tg.anchor, point: to }],
    at: (t) => h.frame(t, from.mood),
    reduced: fadeMove(at(from), to, from.mood, h.duration, h.arrive),
    end: still(from, to),
    touches: [touch(h.arrive, tg.anchor, "ch-pressed")],
    reducedTouches: [touch(h.arrive, tg.anchor, "ch-pulse")],
    focus: tg.box
  }
}

const become = (tg: Target, from: State, hold: number): Played => {
  const c = outlineCentre(tg.outline)
  const to = seat(tg, R)
  const tm = clamp(300 + dist(from, c) * 0.4, 350, 900)
  const tp = 300
  const into = Motion.between(scene([bodyMark(at(from))]), scene([shape("ch-body", tg.outline)]), {
    duration: tm,
    easing: "ease-in-out"
  })
  const out = Motion.between(scene([shape("ch-body", tg.outline)]), scene([bodyMark(to)]), {
    duration: tp,
    easing: "spring"
  })
  const duration = tm + hold + tp
  const full = (t: number): ReadonlyArray<Mark> =>
    t < tm
      ? into.at(t).marks
      : t < tm + hold
      ? [shape("ch-body", tg.outline)]
      : t < duration
      ? out.at(t - tm - hold).marks
      : breathe(to, from.mood, t)
  const ghost = (opacity: number): Mark => ({ ...shape("ch-ghost", tg.outline), paint: { opacity } })
  const reduced = (t: number): ReadonlyArray<Mark> => {
    if (t < FADE) return [...breathe(at(from), from.mood, t, [], 1 - t / FADE), ghost(t / FADE)]
    if (t < duration - FADE) return [ghost(1)]
    const k = clamp((t - (duration - FADE)) / FADE, 0, 1)
    return [ghost(1 - k), ...breathe(to, from.mood, t, [], k)]
  }
  return {
    duration,
    arrive: tm,
    checks: [{ mark: "ch-body", mode: "centre", anchor: tg.anchor, point: c }],
    at: full,
    reduced,
    end: still(from, to),
    touches: [],
    reducedTouches: [],
    focus: tg.box
  }
}

const PIECE = 7

const split = (targets: ReadonlyArray<Target>, from: State): Played => {
  const spots = targets.map((tg) => outlineCentre(tg.outline))
  const ids = spots.map((_, i) => `ch-piece-${i}`)
  const pieces = spots.map((p, i): Piece => ({ id: ids[i]!, x: p.x, y: p.y, radius: PIECE }))
  const duration = clamp(400 + Math.max(...spots.map((p) => dist(from, p))) * 0.5, 500, 1200)
  const apart = Motion.between(scene([bodyMark(at(from))]), scene(pieces.map((p) => dot(p.id, p.x, p.y, p.radius))), {
    duration,
    easing: "ease-in-out",
    splits: [{ whole: "ch-body", pieces: ids }]
  })
  const dots = (opacity: number) => pieces.map((p) => ({ ...dot(p.id, p.x, p.y, p.radius), paint: { opacity } }))
  return {
    duration,
    arrive: duration,
    checks: pieces.map((p, i) => ({
      mark: p.id,
      mode: "centre" as const,
      anchor: targets[i]!.anchor,
      point: { x: p.x, y: p.y }
    })),
    at: (t) => (t < duration ? apart.at(t).marks : dots(1)),
    reduced: (t) => (t < FADE ? [...breathe(at(from), from.mood, t, [], 1 - t / FADE), ...dots(t / FADE)] : dots(1)),
    end: { ...still(from, at(from)), pieces },
    touches: [],
    reducedTouches: [],
    focus: Scene.bounds(targets.map((tg) => ({ _tag: "Rect", id: tg.anchor, role: "decoration", ...tg.box })))
  }
}

const merge = (to: Point, from: State): Played => {
  const pieces = from.pieces
  const travel = pieces.length === 0 ? 0 : clamp(400 + Math.max(...pieces.map((p) => dist(p, to))) * 0.5, 500, 900)
  const grow = 260
  const duration = travel + grow
  const together = Motion.between(
    scene(pieces.map((p) => dot(p.id, p.x, p.y, p.radius))),
    scene(pieces.map((p) => dot(p.id, to.x, to.y, PIECE))),
    { duration: Math.max(1, travel), easing: "ease-in-out" }
  )
  const swell = springAt(0.35, 0, 1, 3.4, 0.55)
  const full = (t: number): ReadonlyArray<Mark> => {
    if (t < travel) return together.at(t).marks
    const k = clamp(swell(t - travel).value, 0.3, 1.2)
    return draw({ x: to.x, y: to.y, rig: rig({ radius: R * k }, from.mood, t) })
  }
  const reduced = (t: number): ReadonlyArray<Mark> => {
    const k = clamp(t / FADE, 0, 1)
    return [
      ...pieces.map((p) => ({ ...dot(p.id, p.x, p.y, p.radius), paint: { opacity: 1 - k } })),
      ...breathe(to, from.mood, t, [], k)
    ].filter((m) => m.paint?.opacity !== 0)
  }
  return {
    duration,
    arrive: duration,
    checks: [{ mark: "ch-body", mode: "centre", anchor: "", point: to }],
    at: full,
    reduced,
    end: { ...still(from, to), pieces: [] },
    touches: [],
    reducedTouches: []
  }
}

/** Split, the character is its pieces: each a dot where it went, bobbing a little. */
const scattered = (from: State) => (t: number): ReadonlyArray<Mark> =>
  from.pieces.map((p, i) => dot(p.id, p.x, p.y - 1.5 * Math.sin((t / 900 + i / 3) * 2 * Math.PI), p.radius))

const say = (text: string, mood: Mood | undefined, from: State): Played => {
  const duration = sayLength(text)
  const face = mood ?? from.mood
  const frame = from.pieces.length > 0
    ? scattered(from)
    : (t: number) => breathe(at(from), face, t, [talkLayer(t, duration * 0.7)])
  return {
    duration,
    arrive: 0,
    checks: [],
    at: frame,
    reduced: frame,
    end: still(from, at(from), face),
    touches: [],
    reducedTouches: [],
    says: text
  }
}

const wait = (ms: number, from: State): Played => {
  const frame = from.pieces.length > 0 ? scattered(from) : (t: number) => breathe(at(from), from.mood, t)
  return {
    duration: ms,
    arrive: 0,
    checks: [],
    at: frame,
    reduced: frame,
    end: still(from, at(from)),
    touches: [],
    reducedTouches: []
  }
}

const react = (kind: "cheer" | "shrug" | "nod" | "bonk", from: State): Played => {
  const mood: Mood = kind === "cheer" ? "happy" : kind === "shrug" ? "unsure" : kind === "bonk" ? "oops" : from.mood
  const duration = kind === "cheer" ? 900 : kind === "shrug" ? 800 : kind === "nod" ? 700 : 1000
  const wobble = springAt(-0.5, 0, 0, 3.6, 0.3)
  const pose = (t: number): [Pose, number] => {
    const u = t / duration
    if (kind === "cheer") {
      const up = Math.sin(Math.min(1, u * 1.6) * Math.PI)
      return [{ squash: 0.2 * up, axis: Math.PI / 2 }, -34 * up]
    }
    if (kind === "shrug") return [{ squash: -0.08 * Math.sin(u * Math.PI), axis: Math.PI / 2 }, 0]
    if (kind === "nod") return [{ squash: -0.15 * Math.abs(Math.sin(u * Math.PI * 2)), axis: Math.PI / 2 }, 0]
    return [{ squash: clamp(wobble(t).value, -0.6, 0.6), axis: Math.PI / 2 }, 0]
  }
  const full = (t: number) => {
    const [p, dy] = pose(t)
    return draw({ x: from.x, y: from.y + dy, rig: rig(p, mood, t) })
  }
  return {
    duration,
    arrive: 0,
    checks: [],
    at: full,
    reduced: (t) => breathe(at(from), mood, t),
    end: still(from, at(from)),
    touches: [],
    reducedTouches: []
  }
}

/**
 * Builds a drawn block on its layout, which holds still (R-CHAR-30, 31): the block's marks hide, then each part in
 * reading order lands: a node pops off the body as a piece that morphs into its outline, an edge is rolled out
 * along its line; as each lands, its own marks show. Long drawings go faster, to fit `budget` ms.
 */
const build = (block: string, stage: Stage, from: State, budget = 8000): Played => {
  const targets = stage.order(block).flatMap((p) => {
    const tg = stage.target(`${block}#${p}`)
    return tg === undefined ? [] : [tg]
  })
  const first = targets[0]
  const lead = first === undefined ? undefined : roll(from, seat(first, R), 600)
  const t0 = lead?.duration ?? 0
  const lengths = targets.map((tg) => (isLine(tg) ? 120 + Math.min(900, Scene.length(tg.outline) / 0.6) : 460))
  const sum = lengths.reduce((a, b) => a + b, 0)
  const k = sum > budget ? budget / sum : 1
  const starts: Array<number> = []
  let cursor = t0
  for (const l of lengths) {
    starts.push(cursor)
    cursor += l * k
  }
  const duration = cursor + 200
  const last = targets.at(-1)
  const endAt = last === undefined
    ? at(from)
    : isLine(last)
    ? Scene.pointAt(last.outline, { share: 1 }).point
    : seat(last, R)
  const morphs = targets.map((tg, i) => {
    if (isLine(tg)) return undefined
    const p = seat(tg, R)
    return Motion.between(scene([dot("ch-piece-0", p.x, p.y - R * 0.2, 6)]), scene([shape("ch-piece-0", tg.outline)]), {
      duration: (lengths[i]! - 140) * k,
      easing: "ease"
    })
  })
  const full = (t: number): ReadonlyArray<Mark> => {
    if (lead !== undefined && t < t0) return lead.frame(t, from.mood)
    const i = starts.findLastIndex((s) => s <= t)
    const tg = targets[i]
    if (tg === undefined || t >= cursor) return breathe(endAt, "happy", t)
    const local = t - starts[i]!
    if (isLine(tg)) {
      const s = ease(clamp((local - 120 * k) / ((lengths[i]! - 120) * k), 0, 1))
      const p = Scene.pointAt(tg.outline, { share: s }).point
      const trail = shape("ch-trail", Scene.trim(tg.outline, 0, Math.max(0.002, s)))
      return draw({
        x: p.x,
        y: p.y - R * 0.6,
        rig: rig({ squash: -0.1, axis: Math.PI / 2 }, "curious", t),
        spin: s * 6
      }, [trail])
    }
    const p = seat(tg, R)
    const morph = morphs[i]!
    const into = local < 140 * k ? [] : morph.at(local - 140 * k).marks
    const prev = i === 0
      ? seat(first!, R)
      : isLine(targets[i - 1]!)
      ? Scene.pointAt(targets[i - 1]!.outline, { share: 1 }).point
      : seat(targets[i - 1]!, R)
    const q = clamp(local / (140 * k), 0, 1)
    return draw({
      x: lerp(prev.x, p.x, ease(q)),
      y: lerp(prev.y, p.y, ease(q)),
      rig: rig({ squash: -0.12 * Math.sin(q * Math.PI), axis: Math.PI / 2 }, "curious", t)
    }, into)
  }
  const shownAt = targets.map((_, i) => starts[i]! + lengths[i]! * k)
  const reducedAt = targets.map((_, i) => t0 + ((cursor - t0) * (i + 1)) / Math.max(1, targets.length))
  const reduced = (t: number): ReadonlyArray<Mark> =>
    t < FADE
      ? breathe(at(from), from.mood, t, [], 1 - t / FADE)
      : t >= duration - FADE
      ? breathe(endAt, "happy", t, [], clamp((t - duration + FADE) / FADE, 0, 1))
      : []
  return {
    duration,
    arrive: t0,
    checks: first === undefined
      ? []
      : [{ mark: "ch-body", mode: "centre", anchor: first.anchor, point: seat(first, R) }],
    at: full,
    reduced,
    end: still(from, endAt),
    touches: [touch(0, block, "ch-building"), ...targets.map((tg, i) => touch(shownAt[i]!, tg.anchor, "ch-shown"))],
    reducedTouches: [
      touch(0, block, "ch-building"),
      ...targets.map((tg, i) => touch(reducedAt[i]!, tg.anchor, "ch-shown"))
    ],
    focus: stage.target(block)?.box
  }
}

/** The moment an edit lands: a nod where the character stands; the page changes at its lowest point. */
export const APPLY = 260
const edit = (from: State): Played => {
  const nod = react("nod", from)
  return { ...nod, duration: 700, arrive: APPLY }
}

/** A step played from a state on a stage. The script was checked, so its anchors are there. */
export const play = (step: Step, from: State, stage: Stage): Played => {
  const t = (a: string): Target => {
    const tg = stage.target(a)
    if (tg === undefined) throw new Error(`no anchor ${a} on the stage`)
    return tg
  }
  switch (step._tag) {
    case "go":
      return go(step, from, t(step.to))
    case "trace":
      return trace(t(step.path), from)
    case "look":
      return look(step.at === "reader" ? "reader" : centre(t(step.at).box), from)
    case "point":
      return point(t(step.at), from, step.hold ?? 900)
    case "press":
      return press(t(step.at), from)
    case "become":
      return become(t(step.mark), from, step.hold ?? 900)
    case "split":
      return split(step.to.map(t), from)
    case "merge":
      return merge(step.at === undefined ? at(from) : seat(t(step.at), R), from)
    case "say":
      return say(step.text, step.mood, from)
    case "draw":
      return build(step.block, stage, from)
    case "edit":
      return edit(from)
    case "wait":
      return wait(step.ms, from)
    case "react":
      return react(step.kind, from)
  }
}

/** Draws added by an edit shown with `draw`: the blocks it added, each built in turn, within the edit's time. */
export const drawAdded = (blocks: ReadonlyArray<string>, from: State, stage: Stage): ReadonlyArray<Played> => {
  const out: Array<Played> = []
  let s = from
  for (const b of blocks) {
    const p = build(b, stage, s, 7600 / Math.max(1, blocks.length))
    out.push(p)
    s = p.end
  }
  return out
}

/** Where the character starts: at home, still, neutral. */
export const start = (stage: Stage): State => ({
  x: stage.home.x,
  y: stage.home.y,
  vx: 0,
  vy: 0,
  mood: "neutral",
  pieces: []
})
