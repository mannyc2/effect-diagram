/**
 * The verbs (r10 §4, R-CHAR-45): each step kind as a pure function of time, with its reduced form (R-CHAR-36),
 * from the library's primitives: springs that keep their velocity (`Motion.spring`, R-CHAR-10), arc length and
 * trims (`Scene.pointAt`, `Scene.trim`, R-CHAR-08), morphs and split and merge (`Motion.between`, R-CHAR-15, 16,
 * 17, 18) and squash along an axis (`Scene.deform` in `Shapes`, R-CHAR-12). Every length comes from where the step
 * starts (R-CHAR-25) and is capped (`Script.longest`), and the full and reduced forms end in the same state.
 *
 * A step also lists what it does to the page: `touches`, each one CSS class on the elements of an anchor at one
 * time (a press squashes the part it strikes, a trace lights the edge it ran along, a draw shows each part as it
 * lands), and an action (`ui:` anchors) or an edit. What a step plays and the moves the verbs share are in
 * `Moves.ts`; the `draw` verb, which builds a whole drawing, in `Build.ts`.
 */
import * as Motion from "effect-diagram/Motion"
import * as Scene from "effect-diagram/Scene"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import { build } from "./Build.ts"
import {
  at,
  bodyMark,
  breathe,
  type Check,
  clamp,
  dist,
  draw,
  ease,
  FADE,
  fadeMove,
  hop,
  outlineCentre,
  type Played,
  R,
  rig,
  roll,
  scene,
  shape,
  springAt,
  type State,
  still,
  touch,
  zip
} from "./Moves.ts"
import { type Mood, type Piece, type Pose, talkLayer } from "./Rig.ts"
import { sayLength, type Step } from "./Script.ts"
import { dot, polygon } from "./Shapes.ts"
import { centre, nearest, seat, type Stage, type Target } from "./Stage.ts"

export type { Check, Cls, Played, State, Touch } from "./Moves.ts"

type Mark = Scene.Mark
type Point = Scene.Point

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
  const spots = Array.map(targets, (tg) => outlineCentre(tg.outline))
  const ids = Array.map(spots, (_, i) => `ch-piece-${i}`)
  const pieces = Array.map(spots, (p, i): Piece => ({ id: ids[i]!, x: p.x, y: p.y, radius: PIECE }))
  const duration = clamp(400 + Number.ReducerMax.combineAll(Array.map(spots, (p) => dist(from, p))) * 0.5, 500, 1200)
  const whole = scene([bodyMark(at(from))])
  const apart = Motion.between(whole, scene(Array.map(pieces, (p) => dot(p.id, p.x, p.y, p.radius))), {
    duration,
    easing: "ease-in-out",
    splits: [{ whole: "ch-body", pieces: ids }]
  })
  const dots = (opacity: number) => Array.map(pieces, (p) => ({ ...dot(p.id, p.x, p.y, p.radius), paint: { opacity } }))
  return {
    duration,
    arrive: duration,
    checks: Array.map(pieces, (p, i) => ({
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
    focus: Scene.bounds(Array.map(targets, (tg) => ({ _tag: "Rect", id: tg.anchor, role: "decoration", ...tg.box })))
  }
}

const merge = (to: Point, from: State): Played => {
  const pieces = from.pieces
  const travel = pieces.length === 0
    ? 0
    : clamp(400 + Number.ReducerMax.combineAll(Array.map(pieces, (p) => dist(p, to))) * 0.5, 500, 900)
  const grow = 260
  const duration = travel + grow
  const together = Motion.between(
    scene(Array.map(pieces, (p) => dot(p.id, p.x, p.y, p.radius))),
    scene(Array.map(pieces, (p) => dot(p.id, to.x, to.y, PIECE))),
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
    return Array.filter([
      ...Array.map(pieces, (p) => ({ ...dot(p.id, p.x, p.y, p.radius), paint: { opacity: 1 - k } })),
      ...breathe(to, from.mood, t, [], k)
    ], (m) => m.paint?.opacity !== 0)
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
  Array.map(from.pieces, (p, i) => dot(p.id, p.x, p.y - 1.5 * Math.sin((t / 900 + i / 3) * 2 * Math.PI), p.radius))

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
      return split(Array.map(step.to, t), from)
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
