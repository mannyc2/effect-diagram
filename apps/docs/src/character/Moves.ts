/**
 * What a verb plays, and the moves the verbs are made of (r10 §4). A step played is a pure function of time with its
 * reduced form (R-CHAR-36), where it leaves the character, what it does to the page and what the geometry test
 * measures when it arrives. The moves: a roll on springs that keep their velocity (`Motion.spring`, R-CHAR-10), a
 * hop, a zip, a breath where it rests, and the reduced form's fade out and in.
 */
import * as Motion from "effect-diagram/Motion"
import * as Scene from "effect-diagram/Scene"
import * as String from "effect/String"
import { blend, blinkLayer, type Layer, type Mood, moodLayer, type Piece, type Pose, REST, type Rig } from "./Rig.ts"
import { type Body, dot, marks as shapeMarks } from "./Shapes.ts"
import { centre, type Target } from "./Stage.ts"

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

export const R = REST.radius
export const FADE = 150
export const ease = (u: number): number => (u <= 0 ? 0 : u >= 1 ? 1 : u < 0.5 ? 2 * u * u : 1 - 2 * (1 - u) * (1 - u))
export const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v)
export const dist = (a: Point, b: Point): number => Math.hypot(b.x - a.x, b.y - a.y)
export const lerp = Motion.lerp
export const at = (s: State): Point => ({ x: s.x, y: s.y })
export const still = (s: State, p: Point, mood = s.mood): State => ({ ...s, x: p.x, y: p.y, vx: 0, vy: 0, mood })

/** The rig of a moment: a body pose, then the face (a mood, blinks) and the mouth. */
export const rig = (pose: Pose, mood: Mood, t: number, extra: ReadonlyArray<Layer> = []): Rig =>
  blend(REST, [{ pose, weight: 1 }, moodLayer(mood), blinkLayer(t, 3100, Math.round(t / 7919)), ...extra])

export const draw = (b: Body, extra: ReadonlyArray<Mark> = []): ReadonlyArray<Mark> => shapeMarks(b, extra)

/** Resting where it is: a slow breath, blinks, the mood on the face. */
export const breathe = (p: Point, mood: Mood, t: number, extra: ReadonlyArray<Layer> = [], opacity?: number) =>
  draw({
    x: p.x,
    y: p.y,
    rig: rig({ squash: -0.03 * (1 - Math.cos((t / 2600) * 2 * Math.PI)), axis: Math.PI / 2 }, mood, t, extra),
    opacity
  })

/** The reduced form of a move: fade out where it was, nothing in between, fade in where it lands. */
export const fadeMove = (from: Point, to: Point, mood: Mood, duration: number, arrive = duration) => (t: number) =>
  t < FADE
    ? breathe(from, mood, t, [], 1 - t / FADE)
    : t >= arrive - FADE
    ? breathe(to, mood, t, [], clamp((t - (arrive - FADE)) / FADE, 0, 1))
    : []

/** A damped spring from a value and velocity to a target: its value at `t` ms (R-CHAR-10). */
export const springAt =
  (value: number, velocity: number, target: number, frequency: number, damping: number) => (t: number) =>
    Motion.spring({ value, velocity, target, frequency, damping }, t, 0.2)

/** A roll to a point on two critically damped springs that start with the velocity the last step left. */
export const roll = (from: State, to: Point, cap: number) => {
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
export const hop = (from: Point, to: Point, slam = false) => {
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
export const zip = (from: Point, to: Point) => {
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
export const shape = (id: string, outline: Scene.Outline): Mark => ({ _tag: "Path", id, role: "decoration", outline })
export const scene = (marks: ReadonlyArray<Mark>): Scene.Scene => ({ ...Scene.empty(0, 0), marks })
export const bodyMark = (p: Point): Mark => ({
  _tag: "Path",
  id: "ch-body",
  role: "decoration",
  outline: Scene.outline(dot("ch-body", p.x, p.y, R), 12)
})

export const touch = (at: number, anchor: string, cls: Cls): Touch => ({
  at,
  anchor,
  cls,
  ...(String.startsWith(anchor, "ui:") && (cls === "ch-pressed" || cls === "ch-pulse")
    ? { action: String.slice(anchor, 3) }
    : {})
})

export const isLine = (t: Target) => t.line && Scene.length(t.outline) > 1

export const outlineCentre = (o: Scene.Outline): Point => centre(Scene.bounds([shape("o", o)]))
