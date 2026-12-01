/**
 * Parcel's moves: each verb acted by a box with no hands or feet, with what a box and the post have, its body, its
 * edges and corners, its top flaps, its packing tape, its label, and what is inside it. A step is the whole box
 * shifting its weight, as the flour sack takes one; a flap stays a hinge and the tape a strip, never an arm or a leg.
 *
 * Each move is a `Perform.Move`: a pure function of t with a length and a contact time, its targets given as plain
 * data in the scene's space (a point, a box, an edge), and for each t how what it touches should move, as
 * `{ t, target, dx, dy, sx, sy, rotate, origin }`. Each starts where its `from` says the box stands and says where it
 * ends, so the next starts there and `Perform.seq` plays them one after another. A mood (`Actor.mood`) retimes each
 * without reshaping it.
 *
 * @since 0.1.0
 */
import { Picture } from "../../src/index.ts"
import { Time } from "../../src/score/act/index.ts"
import * as Layout from "./Layout.ts"
import * as Motion from "./Motion.ts"
import * as P from "./Perform.ts"
import * as Poses from "./Poses.ts"
import type * as Props from "./Props.ts"
import type * as Rig from "./Rig.ts"

type Point = P.Point
type Values = Readonly<Record<string, number>>

const { clamp, lerp, smooth, span } = P

const dirOf = (from: number, to: number): 1 | -1 => (to >= from ? 1 : -1)

// ---------------------------------------------------------------------------------------------- poses

const calm = (model: Rig.Model): Rig.Model => Poses.apply(Poses.apply(model, "eyes-rest"), "smile")
const glad = (model: Rig.Model): Rig.Model => Poses.apply(Poses.apply(model, "eyes-rest"), "grin")
const laughing = (model: Rig.Model): Rig.Model => Poses.apply(Poses.apply(model, "eyes-shut"), "laugh")
const determined = (model: Rig.Model): Rig.Model =>
  P.put(Poses.apply(Poses.apply(model, "eyes-cross"), "mouth-rest"), { "mouth.open": 0.2, "mouth.wide": 0.6, "mouth.teeth": 1, "mouth.smile": -0.05 })
const yell = (model: Rig.Model): Rig.Model => P.put(Poses.apply(Poses.apply(model, "eyes-wide"), "mouth-rest"), { "mouth.open": 0.85, "mouth.round": 0.25, "mouth.smile": 0.3, "mouth.wide": 0.2 })
const scrunch = (model: Rig.Model): Rig.Model =>
  P.put(Poses.apply(Poses.apply(model, "eyes-shut"), "mouth-rest"), { "brows.angle": -0.6, "mouth.open": 0.1, "mouth.wide": 0.8, "mouth.teeth": 1, "mouth.smile": -0.2 })
const strain = (model: Rig.Model): Rig.Model =>
  P.put(Poses.apply(Poses.apply(model, "eyes-shut"), "mouth-rest"), { "brows.angle": -0.7, "mouth.open": 0.3, "mouth.wide": 0.9, "mouth.teeth": 1, "mouth.smile": -0.3 })
const curious = (model: Rig.Model): Rig.Model => P.put(Poses.apply(Poses.apply(model, "eyes-wide"), "oh"), { "brows.left.raise": 0.6, "brows.right.raise": 0.2 })
const bored = (model: Rig.Model): Rig.Model => Poses.apply(Poses.apply(model, "eyes-sleepy"), "hmm")
const alarmed = (model: Rig.Model): Rig.Model => Poses.apply(Poses.apply(model, "eyes-wide"), "gasp")
const dazed = (model: Rig.Model): Rig.Model => P.put(Poses.apply(Poses.apply(model, "eyes-cross"), "oh"), { "brows.angle": 0.6 })
const asleep = (model: Rig.Model): Rig.Model => P.put(Poses.apply(Poses.apply(model, "eyes-shut"), "oh"), { "mouth.open": 0.15 })

/** The body's numbers, by their names under `body.`. */
const body = (model: Rig.Model, values: Values): Rig.Model => P.put(model, Object.fromEntries(Object.entries(values).map(([key, value]) => [`body.${key}`, value])))

/** Both flaps open by an angle each, the left first. */
const flaps = (model: Rig.Model, left: number, right = left): Rig.Model => P.put(model, { "flaps.left.open": left, "flaps.right.open": right })

/** The box tipped over its leading edge, its face turned back toward upright, as a face on a box on its side reads best. */
const leaned = (model: Rig.Model, tip: number): Rig.Model => body(model, { tip, spin: -tip * 0.85 })

/** The box squashed as a box squashes: shorter, its panels bowed out by as much, its top edge sagging. */
const squashed = (model: Rig.Model, by: number): Rig.Model => body(model, { squash: by, bulge: clamp((1 - by) * 3.2, 0, 1), sag: clamp((1 - by) * 2.4, -0.6, 1) })

/** The box stretched tall, its top edge bowed up a little. */
const stretched = (model: Rig.Model, by: number): Rig.Model => body(model, { squash: by, bulge: 0, sag: clamp(-(by - 1) * 1.6, -0.6, 0) })

/**
 * The actor standing at rest, turned toward a direction, 0 square to the eye, smiling, its flaps shut and still.
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const standing = (actor: P.Actor, dir: number): Rig.Model => P.handless(calm(P.facing(Poses.apply(Poses.apply(actor.model, "neutral"), "flaps-shut"), dir)))

/** How far a box's half-width and half-height reach in the scene. */
const half = (actor: P.Actor): Readonly<{ w: number; h: number; d: number }> => {
  const U = P.unitOf(actor)
  return { w: actor.model.body.w * U, h: actor.model.body.h * U, d: actor.model.body.d * U }
}

/**
 * The middle of a word said beside a box standing on its foot at `x` in `model`'s pose, clear of the box's own outline
 * on side `dir`, with room for the word's pop.
 *
 * @stability unstable
 * @category getters
 * @since 0.1.0
 */
export const besideX = (actor: P.Actor, model: Rig.Model, x: number, dir: number, size: number, text: string): number => {
  const reach = (Layout.extremeAt(model, { x: dir, y: 0 }).x - Layout.footAt(model).x) * actor.scale
  return x + reach + dir * (Picture.words(text, { size, weight: 900 }).width * 0.6 + 0.2 * P.unitOf(actor))
}

/** A share of packing peanuts thrown up at a point: the box's dust. */
const peanuts = (t: number, at: Point, size: number, angle?: number): P.Spark => ({ kind: "dust", t, life: 0.45, at, size, ...(angle === undefined ? {} : { angle }) })

// ---------------------------------------------------------------------------------------------- hops

/** A hop's beats: a crouch, slow and lower each frame; a launch at once; the air; a landing deeper than the crouch. */
type HopBeats = Readonly<{ t0: number; crouch: number; air: number; land: number; up: number }>

const hopBeats = (actor: P.Actor, t0: number, from: Point, to: Point, crouch = 0.3): HopBeats => {
  const U = P.unitOf(actor)
  const tempo = P.tempoOf(actor)
  const air = clamp(0.34 + Math.hypot(to.x - from.x, to.y - from.y) / (10 * U), 0.38, 0.8) * Math.sqrt(tempo.time)
  return { t0, crouch: t0 + crouch * tempo.time, air, land: t0 + crouch * tempo.time + air, up: Math.max(0, from.y - to.y) }
}

/**
 * The keys of a hop from a pose to land in another: the crouch with the flaps folded, the launch stretched with the
 * flaps flared, tucked at the top with the flaps folded, spread before the landing, and the landing flatter than the
 * crouch, then two beats back up, tall and a little short, as the flour sack recovers.
 */
const hopKeys = (actor: P.Actor, from: Rig.Model, into: Rig.Model, b: HopBeats, dir: number, settle = true): ReadonlyArray<P.Key> => [
  { t: b.t0, model: determined(flaps(squashed(body(from, { rack: -dir * 0.08 }), 0.8), 0)), dur: b.crouch - b.t0, ease: smooth },
  { t: b.crouch, model: flaps(body(stretched(alarmed(from), 1.22), { rack: dir * 0.12 }), 1.5), dur: 0.033 },
  { t: b.crouch + b.air * 0.45, model: flaps(body(stretched(glad(from), 1.04), { rack: dir * 0.22 }), 0.5), dur: b.air * 0.3, ease: smooth },
  { t: b.land - b.air * 0.22, model: flaps(body(stretched(curious(from), 1.12), { rack: -dir * 0.05 }), 1.3), dur: b.air * 0.18 },
  // The landing arrives on the contact frame, in one frame, with nothing between.
  { ...Time.arriving(b.land, 0.001), model: flaps(squashed(into, 0.72), 0.2) },
  ...(settle
    ? [
      { t: b.land + 0.1 * P.tempoOf(actor).time, model: stretched(into, 1.1), dur: 0.1 },
      { t: b.land + 0.22 * P.tempoOf(actor).time, model: squashed(into, 0.95), dur: 0.08 },
      { t: b.land + 0.32 * P.tempoOf(actor).time, model: into, dur: 0.1 }
    ]
    : [])
]

/**
 * A hop from a point of one floor to a point of another: the crouch slow and the launch instant, a leading top edge
 * racked forward in the air, the flaps folding and flaring as Luxo Jr.'s arms do, and a landing flatter than its
 * crouch, which rocks to rest. Its contact is the landing.
 *
 * @stability unstable
 * @category moves
 * @since 0.1.0
 */
export const hop = (actor: P.Actor, spec: Readonly<{ from: Point; to: Point; height?: number | undefined; name?: string | undefined }>): P.Move => {
  const { from, to } = spec
  const U = P.unitOf(actor)
  const dir = dirOf(from.x, to.x)
  const S = standing(actor, dir)
  const b = hopBeats(actor, 0.02, from, to)
  const height = (spec.height ?? 0.9 * U) * P.tempoOf(actor).lift + b.up * 0.4
  const length = b.land + 0.55 * P.tempoOf(actor).time
  return P.build({
    name: spec.name ?? "hop",
    verb: "travel",
    length,
    contact: b.land,
    contacts: [{ t: b.land, by: "bottom", target: "floor", at: to, kind: "land" }],
    keys: [{ t: 0, model: S }, ...hopKeys(actor, S, S, b, dir)],
    spots: [{ t: 0, at: from }, { t: b.crouch, at: to, dur: b.air }],
    shift: (t) => ({ x: 0, y: -height * 4 * span(t, b.crouch, b.land) * (1 - span(t, b.crouch, b.land)) }),
    scale: actor.scale,
    floor: (t) => (t < b.crouch ? from.y : t >= b.land ? to.y : undefined),
    sparks: [peanuts(b.crouch, from, 0.6 * U), peanuts(b.land, to, 0.9 * U)],
    settles: [{ t: b.land + 0.3 * P.tempoOf(actor).time, first: 0.07, toward: dir }],
    trail: [[b.crouch, b.land]],
    seed: actor.seed,
    from: actor.model,
    then: actor.then
  })
}

/**
 * Hops in a chain along a floor, as Luxo Jr. chases his ball: about one every 0.4 s, the leading top edge tipped
 * forward, barely touching down between them; a sad box takes the same hops slower and lower. Its contact is the last
 * landing.
 *
 * @stability unstable
 * @category moves
 * @since 0.1.0
 */
export const hops = (actor: P.Actor, spec: Readonly<{ from: Point; to: Point }>): P.Move => {
  const { from, to } = spec
  const U = P.unitOf(actor)
  const tempo = P.tempoOf(actor)
  const dir = dirOf(from.x, to.x)
  const S = standing(actor, dir)
  const count = Math.max(1, Math.round(Math.abs(to.x - from.x) / (1.6 * U)))
  const air = 0.3 * tempo.time
  const ground = (actor.mood === "eager" ? 0.05 : actor.mood === "sad" ? 0.45 : 0.12) * tempo.time
  const t0 = 0.22 * tempo.time
  const landAt = (i: number): number => t0 + i * (air + ground) + air
  const pointAt = (i: number): Point => ({ x: lerp(from.x, to.x, (i + 1) / count), y: lerp(from.y, to.y, (i + 1) / count) })
  const height = 0.65 * U * tempo.lift
  const lastLand = landAt(count - 1)
  const length = lastLand + 0.5 * tempo.time
  const leaning = (model: Rig.Model): Rig.Model => (actor.mood === "sad" ? bored(flaps(model, 2.4)) : model)
  const keys: Array<P.Key> = [{ t: 0, model: leaning(S) }, { t: 0.02, model: determined(flaps(squashed(leaning(S), 0.82), 0)), dur: t0 - 0.02, ease: smooth }]
  for (let i = 0; i < count; i++) {
    const up = landAt(i) - air
    keys.push(
      { t: up, model: flaps(body(stretched(leaning(glad(S)), 1.16), { rack: dir * 0.3 }), actor.mood === "sad" ? 2.5 : 1.2), dur: 0.05 },
      { t: up + air * 0.5, model: flaps(body(stretched(leaning(glad(S)), 1.04), { rack: dir * 0.24 }), actor.mood === "sad" ? 2.6 : 0.4), dur: air * 0.3 },
      { ...Time.arriving(landAt(i), 0.001), model: flaps(body(squashed(leaning(S), 0.8), { rack: dir * 0.1 }), actor.mood === "sad" ? 2.4 : 0.1) }
    )
  }
  keys.push({ t: lastLand + 0.12 * tempo.time, model: stretched(leaning(glad(S)), 1.08), dur: 0.1 }, { t: lastLand + 0.25 * tempo.time, model: leaning(S), dur: 0.12 })
  const inAir = (t: number): number => {
    for (let i = 0; i < count; i++) if (t >= landAt(i) - air && t < landAt(i)) return i
    return -1
  }
  return P.build({
    name: "hops",
    verb: "travel",
    length,
    contact: lastLand,
    contacts: Array.from({ length: count }, (_, i): P.Contact => ({ t: landAt(i), by: "bottom", target: "floor", at: pointAt(i), kind: "land" })),
    keys: [keys[0] ?? { t: 0, model: S }, ...keys.slice(1)],
    spots: [{ t: 0, at: from }, ...Array.from({ length: count }, (_, i): P.Spot => ({ t: landAt(i) - air, at: pointAt(i), dur: air }))],
    shift: (t) => {
      const i = inAir(t)
      if (i < 0) return { x: 0, y: 0 }
      const u = span(t, landAt(i) - air, landAt(i))
      return { x: 0, y: -height * 4 * u * (1 - u) }
    },
    scale: actor.scale,
    floor: (t) => {
      if (inAir(t) >= 0) return undefined
      let floor = from.y
      for (let i = 0; i < count; i++) if (t >= landAt(i)) floor = pointAt(i).y
      return floor
    },
    sparks: Array.from({ length: count }, (_, i) => peanuts(landAt(i), pointAt(i), 0.6 * U, dir > 0 ? Math.PI : 0)),
    settles: [{ t: lastLand + 0.3 * tempo.time, first: 0.06, toward: dir }],
    trail: actor.mood === "eager" ? [[t0, lastLand]] : [],
    seed: actor.seed,
    from: actor.model,
    then: actor.then
  })
}

// ---------------------------------------------------------------------------------------------- scoot, flop and waddle

/**
 * A scoot, as an inchworm goes, for a short way: the base slides on under a top that stays put, so the box racks back,
 * then the top comes over to catch up. It never leaves the floor.
 *
 * @stability unstable
 * @category moves
 * @since 0.1.0
 */
export const scoot = (actor: P.Actor, spec: Readonly<{ from: Point; to: Point }>): P.Move => {
  const { from, to } = spec
  const tempo = P.tempoOf(actor)
  const dir = dirOf(from.x, to.x)
  const { w } = half(actor)
  const S = standing(actor, dir)
  const distance = Math.abs(to.x - from.x)
  const most = w * 0.42
  const count = Math.max(1, Math.ceil(distance / most))
  const step = distance / count
  const cycle = 0.36 * tempo.time
  const t0 = 0.1
  const length = t0 + count * cycle + 0.3 * tempo.time
  /** How far the base and the top have gone at a time. */
  const progress = (t: number): Readonly<{ base: number; top: number }> => {
    const u = (t - t0) / cycle
    if (u <= 0) return { base: 0, top: 0 }
    if (u >= count) return { base: distance, top: distance }
    const k = Math.floor(u)
    const f = u - k
    return { base: step * (k + smooth(span(f, 0, 0.5))), top: step * (k + Motion.backOut(span(f, 0.45, 1), 0.12)) }
  }
  return P.build({
    name: "scoot",
    verb: "travel",
    length,
    contact: t0 + count * cycle,
    contacts: [{ t: t0 + count * cycle, by: "bottom", target: "floor", at: to, kind: "arrive" }],
    keys: [{ t: 0, model: S }, { t: t0, model: determined(S), dur: 0.1 }, { t: t0 + count * cycle, model: glad(S), dur: 0.15 }],
    spots: [{ t: 0, at: from }],
    shift: (t) => ({ x: dir * progress(t).base, y: lerp(0, to.y - from.y, span(t, t0, t0 + count * cycle)) }),
    adjust: (t, model) => {
      const p = progress(t)
      // The top stays where it was while the base slides on, then comes over: the rack is the gap, in half-widths.
      const plant = Math.sin(Math.PI * clamp(((t - t0) / cycle) % 1, 0, 1))
      return body(model, { rack: clamp((dir * (p.top - p.base)) / w, -0.6, 0.6), squash: model.body.squash * (1 - 0.04 * plant) })
    },
    scale: actor.scale,
    floor: (t) => lerp(from.y, to.y, span(t, t0, t0 + count * cycle)),
    sparks: Array.from({ length: count }, (_, k) => peanuts(t0 + (k + 0.5) * cycle, { x: from.x + dir * step * (k + 0.5), y: from.y }, 0.35 * w, dir > 0 ? Math.PI : 0)),
    seed: actor.seed,
    from: actor.model,
    then: actor.then
  })
}

/**
 * Tipping over edge over edge: each step a flop, square to the eye, over the bottom edge it goes toward. It leans back
 * a little, holds, then falls as a tipped box falls, slow off the mark and fastest as it lands, its face turning against
 * the roll so it stays upright and shut tight; it lands flat on the next face with a squash that bows its panels, a
 * dent where the corner hit, packing peanuts and a short skid, and stands up as a box again. Its contacts are the
 * landings.
 *
 * @stability unstable
 * @category moves
 * @since 0.1.0
 */
export const flop = (actor: P.Actor, spec: Readonly<{ from: Point; to: Point }>): P.Move => {
  const { from, to } = spec
  const tempo = P.tempoOf(actor)
  const dir = dirOf(from.x, to.x)
  const S = standing(actor, 0)
  // How far one flop goes: from the box's middle to its middle laid on its side, measured on the picture.
  const laid = body(S, { tip: -dir * Math.PI / 2, spin: dir * Math.PI / 2 })
  const reach = Math.abs(Layout.middleAt(laid).x - Layout.groundAt(laid).x) * actor.scale
  const count = Math.max(1, Math.round(Math.abs(to.x - from.x) / reach))
  const skid = reach * 0.12
  const step = (Math.abs(to.x - from.x) - skid * count) / count
  const beat = 0.5 * tempo.time
  const lean = 0.12 * tempo.time
  const fallFor = 0.26 * Math.sqrt(tempo.time)
  const startOf = (k: number): number => 0.15 + k * beat
  const landOf = (k: number): number => startOf(k) + lean + fallFor
  const lastLand = landOf(count - 1)
  const length = lastLand + 0.55 * tempo.time
  /** Where a flop is: which one, and how far over, from 0 standing to 1 laid on its side. */
  const flopAt = (t: number): Readonly<{ k: number; over: number; back: number; since: number }> => {
    let k = 0
    for (let i = 0; i < count; i++) if (t >= startOf(i)) k = i
    const back = Math.sin(Math.PI * span(t, startOf(k), startOf(k) + lean))
    const over = P.fall(span(t, startOf(k) + lean, landOf(k)))
    return { k, over: t >= landOf(k) ? 0 : over, back: t >= startOf(k) + lean ? 0 : back, since: t - landOf(k) }
  }
  const landed = (k: number): number => from.x + dir * (k + 1) * (step + skid)
  return P.build({
    name: "flop",
    verb: "travel",
    length,
    contact: lastLand,
    contacts: Array.from({ length: count }, (_, k): P.Contact => ({ t: landOf(k), by: "bottom", target: "floor", at: { x: landed(k) - dir * skid, y: from.y }, kind: "land" })),
    keys: [
      { t: 0, model: S },
      { t: 0.05, model: determined(S), dur: 0.1 },
      { t: startOf(0) + lean, model: scrunch(S), dur: 0.08 },
      { t: lastLand + 0.1 * tempo.time, model: glad(S), dur: 0.12 },
      { t: lastLand + 0.35 * tempo.time, model: calm(S), dur: 0.15 }
    ],
    spots: [{ t: 0, at: from }],
    shift: (t) => {
      const f = flopAt(t)
      // Each landing stands the box up a flop further on; a short skid follows it.
      const done = t >= landOf(f.k) ? f.k + 1 : f.k
      const sliding = t >= landOf(f.k) ? Motion.backOut(span(t, landOf(f.k), landOf(f.k) + 0.14), 0.05) : 0
      const base = done === 0 ? 0 : done * step + (done - 1) * skid + (t >= landOf(f.k) ? skid * sliding : skid)
      return { x: dir * (done === 0 ? 0 : base), y: 0 }
    },
    adjust: (t, model) => {
      const f = flopAt(t)
      const tip = -dir * (f.over * Math.PI / 2) + dir * 0.12 * f.back
      // Landed, it is a box standing again, squashed by the landing as wide as it lay, and coming back up.
      const landing = f.since >= 0 && f.since < 0.3 ? 1 - Motion.backOut(span(f.since, 0, 0.14), 0.12) : 0
      const dents = Math.min(1, 0.25 * (t >= landOf(f.k) ? f.k + 1 : f.k))
      const out = body(model, { tip, spin: -tip, squash: model.body.squash * (1 - 0.22 * landing), bulge: landing, sag: 0.6 * landing })
      return P.put(out, { [dir > 0 ? "dents.right" : "dents.left"]: dents, "flaps.left.open": out.flaps.left.open + 0.5 * landing, "flaps.right.open": out.flaps.right.open + 0.5 * landing })
    },
    scale: actor.scale,
    floor: () => from.y,
    sparks: Array.from({ length: count }, (_, k) => peanuts(landOf(k), { x: landed(k) - dir * (step + skid) + dir * reach, y: from.y }, 0.7 * half(actor).w, dir > 0 ? 0 : Math.PI)),
    settles: [{ t: lastLand + 0.18, first: 0.05, toward: dir }],
    seed: actor.seed,
    from: actor.model,
    then: actor.then
  })
}

/**
 * A waddle, as movers walk a wardrobe: the box tipped onto one bottom corner, that side swung forward and set down,
 * then the other, its top racked a little over the corner it stands on. Slow and heavy, with a dip as each corner
 * lands.
 *
 * @stability unstable
 * @category moves
 * @since 0.1.0
 */
export const waddle = (actor: P.Actor, spec: Readonly<{ from: Point; to: Point }>): P.Move => {
  const { from, to } = spec
  const tempo = P.tempoOf(actor)
  const dir = dirOf(from.x, to.x)
  const { w } = half(actor)
  const S = standing(actor, dir)
  const count = Math.max(2, Math.ceil(Math.abs(to.x - from.x) / (w * 0.5)))
  const step = Math.abs(to.x - from.x) / count
  const pace = 0.34 * tempo.time
  const t0 = 0.12
  const t1 = t0 + count * pace
  const length = t1 + 0.4 * tempo.time
  const phaseOf = (t: number): Readonly<{ k: number; u: number }> => {
    const u = (t - t0) / pace
    if (u <= 0 || u >= count) return { k: -1, u: 0 }
    return { k: Math.floor(u), u: u - Math.floor(u) }
  }
  return P.build({
    name: "waddle",
    verb: "travel",
    length,
    contact: t1,
    contacts: Array.from({ length: count }, (_, k): P.Contact => ({ t: t0 + (k + 1) * pace, by: "bottom", target: "floor", at: { x: from.x + dir * step * (k + 1), y: from.y }, kind: "step" })),
    keys: [{ t: 0, model: S }, { t: t0, model: determined(S), dur: 0.1 }, { t: t1, model: glad(S), dur: 0.15 }],
    spots: [{ t: 0, at: from }],
    shift: (t) => {
      const { k, u } = phaseOf(t)
      const done = t >= t1 ? count : k < 0 ? 0 : k + smooth(span(u, 0.15, 0.85))
      return { x: dir * step * done, y: 0 }
    },
    adjust: (t, model) => {
      const { k, u } = phaseOf(t)
      if (k < 0) return model
      // Each step lifts the other corner: up and back down, the side that lifts swinging forward.
      const side = k % 2 === 0 ? 1 : -1
      const lift = Math.sin(Math.PI * u)
      const dip = u > 0.85 ? 1 - Math.min(1, (u - 0.85) / 0.15) : 0
      return body(model, { tip: side * 0.17 * lift, turn: model.body.turn + side * dir * 0.12 * lift, rack: -side * 0.18 * lift, squash: model.body.squash * (1 - 0.05 * dip) })
    },
    scale: actor.scale,
    floor: () => from.y,
    seed: actor.seed,
    from: actor.model,
    then: actor.then
  })
}

/**
 * Travel between two points of a floor, chosen by the gap and the box: a scoot under a body's width, flops for a few
 * widths when the box is near square, and hops for further or for an oblong box; to another floor, a hop.
 *
 * @stability unstable
 * @category moves
 * @since 0.1.0
 */
export const travel = (actor: P.Actor, spec: Readonly<{ from: Point; to: Point }>): P.Move => {
  const { from, to } = spec
  const { w } = half(actor)
  const gap = Math.abs(to.x - from.x)
  const { body } = actor.model
  // A flop lands the box on its next side, so only a box near square stands the same after one; others hop.
  const square = Math.min(body.w, body.h) / Math.max(body.w, body.h) >= 0.8
  if (Math.abs(to.y - from.y) > 2) return hop(actor, spec)
  if (gap < 2 * w) return scoot(actor, spec)
  if (gap < 7 * w && square) return flop(actor, spec)
  return hops(actor, spec)
}

// ---------------------------------------------------------------------------------------------- getting close

/** A way to a spot to act from: a scoot when it is near, a hop when it is far, nothing when it is there. */
type Approach = Readonly<{ spots: P.Plan["spots"]; ready: number; shift: (t: number) => Point; adjust: (t: number, model: Rig.Model) => Rig.Model; floor: (t: number) => number | undefined; sparks: ReadonlyArray<P.Spark> }>

const approach = (actor: P.Actor, from: Point, to: Point): Approach => {
  const U = P.unitOf(actor)
  const { w } = half(actor)
  const far = Math.hypot(to.x - from.x, to.y - from.y)
  const none = { shift: () => ({ x: 0, y: 0 }), adjust: (_: number, model: Rig.Model) => model }
  if (far < 1) return { spots: [{ t: 0, at: from }], ready: 0.05, floor: () => from.y, sparks: [], ...none }
  if (far < 1.4 * w && Math.abs(to.y - from.y) < 1) {
    const move = scoot(actor, { from, to })
    const ready = move.contact
    return {
      spots: [{ t: 0, at: from }],
      ready,
      shift: (t) => ({ x: move.at(t).place.x - from.x, y: 0 }),
      adjust: (t, model) => (t < ready ? body(model, { rack: move.at(t).model.body.rack }) : model),
      floor: () => from.y,
      sparks: []
    }
  }
  // A quick hop: a short crouch, an arc a third of a unit over the higher end, a squash as it lands.
  const air = clamp(0.24 + far / (12 * U), 0.28, 0.5) * Math.sqrt(P.tempoOf(actor).time)
  const t0 = 0.12
  const arc = (0.45 * U + Math.max(0, from.y - to.y) * 0.5) * P.tempoOf(actor).lift
  return {
    spots: [{ t: 0, at: from }, { t: t0, at: to, dur: air }],
    ready: t0 + air + 0.12,
    shift: (t) => {
      const u = span(t, t0, t0 + air)
      return { x: 0, y: -arc * 4 * u * (1 - u) }
    },
    adjust: (t, model) => {
      if (t < t0) return squashed(model, 1 - 0.18 * Math.sin((Math.PI * t) / t0))
      if (t < t0 + air) return flaps(stretched(model, 1.1), 1.1 * Math.sin((Math.PI * (t - t0)) / air))
      const land = span(t, t0 + air, t0 + air + 0.12)
      return land < 1 ? squashed(model, 1 - 0.2 * Math.sin(Math.PI * land)) : model
    },
    floor: (t) => (t < t0 ? from.y : t < t0 + air ? undefined : to.y),
    sparks: [peanuts(t0 + air, to, 0.5 * U)]
  }
}

/** The plan's parts for a move that gets close first, merged with its own. */
const after = (a: Approach, own?: (t: number, model: Rig.Model) => Rig.Model) => (t: number, model: Rig.Model): Rig.Model => {
  const moved = t < a.ready + 0.2 ? a.adjust(t, model) : model
  return own === undefined ? moved : own(t, moved)
}

/**
 * The stand spot from which a part of the box, posed, reaches a point across, `gap` short of it.
 *
 * @stability unstable
 * @category getters
 * @since 0.1.0
 */
export const spotFor = (actor: P.Actor, model: Rig.Model, by: Exclude<P.Touch, "prop">, toward: Point, point: Point, floor: number, gap = 0): Point => {
  const anchor = P.anchorOf(model)
  const touch = P.touchOn(model, by, toward)
  return { x: point.x - (touch.x - anchor.x) * actor.scale - Math.sign(toward.x) * gap, y: floor }
}

// ---------------------------------------------------------------------------------------------- press

/**
 * A press, the box as the stamp: a crouch, slow and lower each frame; a launch at once onto the target; and a slam
 * onto its top on the contact frame, flatter than the crouch, the target squashed under it, the whole picture held
 * three frames and shaken, the box kicked up off it, a postmark ring left on the target and the flaps slapping shut
 * two frames after. It recovers in two beats and rocks to rest standing on the target.
 *
 * @stability unstable
 * @category moves
 * @since 0.1.0
 */
export const slam = (actor: P.Actor, spec: Readonly<{ from: Point; target: P.Target; at?: Point | undefined; word?: string | undefined }>): P.Move => {
  const { from, target } = spec
  const U = P.unitOf(actor)
  const tempo = P.tempoOf(actor)
  const box = target.box
  const L = spec.at ?? { x: box.x + box.width / 2, y: box.y }
  const dir = dirOf(from.x, L.x)
  const S = standing(actor, dir)
  const b = hopBeats(actor, 0.04, from, L, 0.33)
  const tc = b.land
  const length = tc + 0.75 * tempo.time
  // High enough to come down on it from above, and no higher: a slam onto a raised button arcs over its edge.
  const height = (0.8 * U + b.up * 0.3) * tempo.lift
  const origin = { x: box.x + box.width / 2, y: box.y + box.height }
  const poseAt = (t: number): P.TargetPose => {
    const k = P.press(t - tc, 0.12)
    return { t, target: target.id, dx: 0, dy: 0, sx: 1 + 0.12 * k, sy: 1 - 0.28 * k, rotate: 0, origin }
  }
  const top = (t: number): Point => (t < tc ? L : P.posed(poseAt(t), L))
  const keys: P.Plan["keys"] = [
    { t: 0, model: S },
    ...hopKeys(actor, S, S, b, dir, false),
    { ...Time.arriving(tc, 0.001), model: yell(flaps(squashed(S, 0.68), 1.4)) },
    { t: tc + 0.04, model: yell(flaps(squashed(S, 0.68), 0)), dur: 0.04 },
    { t: tc + 0.16 * tempo.time, model: glad(stretched(S, 1.14)), dur: 0.1 },
    { t: tc + 0.32 * tempo.time, model: squashed(glad(S), 0.93), dur: 0.08 },
    { t: tc + 0.46 * tempo.time, model: flaps(glad(S), 0.5), dur: 0.12 }
  ]
  return P.build({
    name: "slam",
    verb: "press",
    length,
    contact: tc,
    contacts: [{ t: tc, by: "bottom", target: target.id, at: top(tc), kind: "press" }],
    keys,
    spots: [{ t: 0, at: from }, { t: b.crouch, at: L, dur: b.air }],
    shift: (t) => {
      const u = span(t, b.crouch, b.land)
      return { x: 0, y: -height * 4 * u * (1 - u) }
    },
    pin: (t) => (t >= tc ? { by: "bottom", at: top(t), toward: { x: 0, y: 1 } } : undefined),
    scale: actor.scale,
    look: (t) => (t > b.crouch && t < tc ? L : undefined),
    floor: (t) => (t < b.crouch ? from.y : t >= tc ? top(t).y : undefined),
    targets: (t) => (t < tc ? [P.rest(target.id, t, origin)] : [poseAt(t)]),
    marks: [{ kind: "postmark", at: P.middleOf(box), age: 1, life: 1, size: Math.min(box.height * 0.8, 1.1 * U) }],
    sparks: [
      peanuts(b.crouch, from, 0.6 * U),
      { kind: "burst", t: tc, life: 0.3, at: { x: L.x, y: L.y }, size: 1.5 * U },
      { kind: "postmark", t: tc, life: length - tc, at: P.middleOf(box), size: Math.min(box.height * 0.8, 1.1 * U) },
      peanuts(tc, L, 1.2 * U),
      { kind: "word", t: tc, life: 0.7, at: { x: besideX(actor, squashed(S, 0.68), L.x, -dir, 0.6 * U, spec.word ?? "THUMP!"), y: L.y - 0.9 * U }, size: 0.6 * U, text: spec.word ?? "THUMP!" }
    ],
    freezes: [{ t: tc, hold: 0.1, shake: 2, kick: { x: 0, y: -0.06 * U } }],
    settles: [{ t: tc + 0.5 * tempo.time, first: 0.06, toward: dir }],
    trail: [[b.crouch, tc]],
    seed: actor.seed,
    from: actor.model,
    then: actor.then
  })
}

// ---------------------------------------------------------------------------------------------- poke

/**
 * A poke: a lean toward the target and a beat of looking at it; a snap onto the near bottom corner, in one frame, and a
 * wobble as it finds its balance there; one jab, the leading top corner on the point on the contact frame, held two
 * frames; then a pull back to see what happened, and down again with a rock.
 *
 * @stability unstable
 * @category moves
 * @since 0.1.0
 */
export const poke = (actor: P.Actor, spec: Readonly<{ from: Point; floor?: number | undefined; target: P.Target; at?: Point | undefined }>): P.Move => {
  const { from, target } = spec
  const ground = spec.floor ?? from.y
  const U = P.unitOf(actor)
  const tempo = P.tempoOf(actor)
  const box = target.box
  const dir = dirOf(from.x, P.middleOf(box).x)
  const Pt = spec.at ?? { x: dir > 0 ? box.x : box.x + box.width, y: box.y + box.height / 2 }
  const toward = { x: dir, y: 0 }
  const S = standing(actor, dir)
  const aim = determined(body(S, { rack: dir * 0.1 }))
  // Tipped over its leading edge when the point is in reach of a corner so, hopped up to it when it is higher.
  const tip = P.tipTo(aim, "corner", toward, ground - Pt.y, actor.scale)
  const up = Math.abs(tip) < 0.3
  const lean = up ? -dir * 0.35 : tip
  const K = spotFor(actor, body(aim, { tip: lean }), "corner", toward, Pt, ground, 0.16 * U)
  const a = approach(actor, from, K)
  const tl = a.ready + 0.08
  const ts = tl + 0.34 * tempo.time
  const tj = ts + 0.3 * tempo.time
  const tc = tj + (up ? 0.16 : 0.07)
  const tb = tc + 0.16
  const td = tb + 0.4 * tempo.time
  const length = td + 0.45 * tempo.time
  const origin = { x: dir > 0 ? box.x + box.width : box.x, y: box.y + box.height / 2 }
  const poseAt = (t: number): P.TargetPose => {
    const k = P.press(t - tc, 0.05)
    return { t, target: target.id, dx: dir * 0.05 * U * k, dy: 0, sx: 1 - 0.04 * k, sy: 1 + 0.02 * k, rotate: dir * 2 * k, origin }
  }
  const keys: P.Plan["keys"] = [
    { t: 0, model: S },
    { t: tl, model: curious(body(S, { rack: dir * 0.18 })), dur: 0.12 },
    // Dead still, then onto the corner in one frame, and easing into balance there.
    { t: ts, model: curious(body(S, { tip: lean * 0.7 })), dur: 0.034, ease: (p) => p },
    { t: ts + 0.034, model: curious(body(S, { tip: lean * 0.82 })), dur: 0.3 * tempo.time, ease: smooth },
    ...(up ? [{ t: tj, model: determined(squashed(body(S, { tip: lean * 0.5 }), 0.85)), dur: 0.06 }, { t: tj + 0.06, model: determined(stretched(body(aim, { tip: lean }), 1.12)), dur: tc - tj - 0.06, ease: P.fall }] : [{ t: tj, model: body(aim, { tip }), dur: tc - tj, ease: P.fall }]),
    { t: tb, model: alarmed(body(S, { tip: lean * 0.55, rack: -dir * 0.1 })), dur: 0.12 },
    { t: td, model: glad(S), dur: 0.14, ease: P.fall }
  ]
  const held = (t: number): number => (t < tc ? span(t, up ? tj + 0.05 : tj, tc) : 1 - span(t, tc + 0.05, tb + 0.1))
  const pinned = (t: number): boolean => t >= tj && t < tb + 0.1
  return P.build({
    name: "poke",
    verb: "poke",
    length,
    contact: tc,
    contacts: [{ t: tc, by: "corner", target: target.id, at: P.posed(poseAt(tc), Pt), kind: "press", toward }],
    keys,
    spots: a.spots,
    shift: a.shift,
    adjust: after(a),
    pin: (t) => (pinned(t) ? { by: "corner", at: P.posed(poseAt(t), Pt), toward, weight: held(t), ...(up ? {} : { floor: ground }) } : undefined),
    scale: actor.scale,
    look: (t) => (t < td ? Pt : undefined),
    floor: (t) => (up && pinned(t) ? undefined : a.floor(t)),
    targets: (t) => (t < tc ? [P.rest(target.id, t, origin)] : [poseAt(t)]),
    sparks: [...a.sparks, { kind: "burst", t: tc, life: 0.22, at: Pt, size: 0.6 * U }, { kind: "word", t: tc, life: 0.5, at: { x: Pt.x + dir * 0.5 * U, y: Pt.y - 0.9 * U }, size: 0.45 * U, text: "boop" }],
    freezes: [{ t: tc, hold: 0.067, shake: 1, kick: { x: -dir * 0.04 * U, y: 0 } }],
    settles: [{ t: td + 0.14, first: 0.06, toward: dir }],
    emotes: [{ kind: "question", t: tb + 0.05, dur: 0.6 }],
    seed: actor.seed,
    from: actor.model,
    then: actor.then
  })
}

// ---------------------------------------------------------------------------------------------- shared

/** A plan built with each touch's point measured where the box's part is on its frame, for a touch whose height the box's own shape decides. */
const measured = (plan: P.Plan): P.Move => {
  const first = P.build(plan)
  return P.build({ ...plan, contacts: plan.contacts.map((contact, i) => ({ ...contact, at: P.touchAt(first.at(first.contacts[i]?.t ?? contact.t), contact.by, contact.toward) })) })
}

/** Whether a part of the box reaches some height of a box: the band it reaches and the box's span overlap. */
const reaches = (model: Rig.Model, by: Exclude<P.Touch, "prop">, toward: Point, ground: number, scale: number, most: number, on: P.Box): boolean => {
  const { low, high } = P.reachOf(model, by, toward, scale, most)
  return Math.max(ground - high, on.y) <= Math.min(ground - low, on.y + on.height)
}

/**
 * A point moved up or down, as little as it takes, into the band of heights a part of the box reaches, kept on a box
 * where it can be.
 *
 * @stability unstable
 * @category getters
 * @since 0.1.0
 */
export const inReach = (model: Rig.Model, by: Exclude<P.Touch, "prop">, toward: Point, point: Point, ground: number, scale: number, most: number, on?: P.Box): Point => {
  const { low, high } = P.reachOf(model, by, toward, scale, most)
  const top = Math.max(ground - high + 0.5, on?.y ?? -Infinity)
  const bottom = Math.min(ground - low - 0.5, on === undefined ? Infinity : on.y + on.height)
  return { x: point.x, y: top <= bottom ? clamp(point.y, top, bottom) : clamp(point.y, ground - high + 0.5, ground - low - 0.5) }
}

/**
 * The way from the box's middle toward a point across, leaning no more than half a step up or down, for a face to meet
 * it at its height.
 *
 * @stability unstable
 * @category getters
 * @since 0.1.0
 */
export const towardHeight =(actor: P.Actor, dir: number, ground: number, y: number): Point => {
  const tall = heightOf(actor)
  const k = clamp((y - (ground - tall / 2)) / tall, -0.5, 0.5)
  const long = Math.hypot(1, k)
  return { x: dir / long, y: k / long }
}

/**
 * How tall the box stands in the scene, at rest: from its feet to the top of its crown, at its scale.
 *
 * @stability unstable
 * @category getters
 * @since 0.1.0
 */
export const heightOf = (actor: P.Actor): number => {
  const S = standing(actor, 1)
  return (P.anchorOf(S).y - Layout.crownOf(S).top.y) * actor.scale
}

/**
 * Tugs in a row as one share of the way: each a heave over the first part of its beat.
 *
 * @stability unstable
 * @category getters
 * @since 0.1.0
 */
export const tugged = (t: number, start: number, beat: number, count: number): number => {
  let sum = 0
  for (let i = 0; i < count; i++) sum += smooth(span(t, start + i * beat, start + i * beat + beat * 0.45)) / count
  return sum
}

/** The pose of something moved by a share of a way, from rest about a point, stretched a little along it while it moves. */
const moved = (target: string, t: number, by: Point, k: number, stretch: number, origin: Point): P.TargetPose => {
  const long = Math.max(1, Math.hypot(by.x, by.y))
  return { t, target, dx: by.x * k, dy: by.y * k, sx: 1 + stretch * Math.abs(by.x) / long, sy: 1 + stretch * Math.abs(by.y) / long, rotate: 0, origin }
}

// ---------------------------------------------------------------------------------------------- grab and pull: the bite

/**
 * Whether the flaps can bite a target from its floor: some height of its near edge is in the jaw's reach.
 *
 * @stability unstable
 * @category moves
 * @since 0.1.0
 */
export const bites = (actor: P.Actor, spec: Readonly<{ from: Point; target: P.Target; floor?: number | undefined }>): boolean => {
  const dir = dirOf(spec.from.x, P.middleOf(spec.target.box).x)
  return reaches(scrunch(standing(actor, dir)), "flaps", { x: dir, y: 0 }, spec.floor ?? spec.from.y, actor.scale, 1.65, spec.target.box)
}

/**
 * A grab, as the box grabs: a bite by the flaps when the jaw reaches the target, else the tape fired from where it stands.
 *
 * @stability unstable
 * @category moves
 * @since 0.1.0
 */
export const grab = (actor: P.Actor, spec: Readonly<{ from: Point; target: P.Target; by: Point; at?: Point | undefined; floor?: number | undefined }>): P.Move =>
  bites(actor, spec) ? bite(actor, spec) : grapple(actor, { from: spec.from, target: spec.target, by: spec.by, at: spec.at })

/**
 * A grab and a pull by the flaps, as a jaw: a look, a wind-up back on its heels with the flaps creeping open, a lunge
 * with the jaw wide, the flaps snapping shut on the point on the contact frame, held two frames; then two heaves back,
 * the box racked against the pull and the target dragged `by`, and a release that springs the flaps open. Its bottom
 * stays on its floor throughout: it tips over its leading edge as far as the point is low.
 *
 * @stability unstable
 * @category moves
 * @since 0.1.0
 */
export const bite = (actor: P.Actor, spec: Readonly<{ from: Point; target: P.Target; by: Point; at?: Point | undefined; floor?: number | undefined }>): P.Move => {
  const { from, target, by } = spec
  const ground = spec.floor ?? from.y
  const U = P.unitOf(actor)
  const tempo = P.tempoOf(actor)
  const box = target.box
  const dir = dirOf(from.x, P.middleOf(box).x)
  const toward = { x: dir, y: 0 }
  const S = standing(actor, dir)
  // The near edge, as high as the jaw reaches when the middle is too low or too high for it.
  const G = spec.at ?? inReach(scrunch(S), "flaps", toward, { x: dir > 0 ? box.x : box.x + box.width, y: P.middleOf(box).y }, ground, actor.scale, 1.65, box)
  const jaw = leaned(scrunch(S), P.tipTo(scrunch(S), "flaps", toward, ground - G.y, actor.scale, 1.65))
  const a = approach(actor, from, spotFor(actor, jaw, "flaps", toward, G, ground))
  const tl = a.ready + 0.06
  const tw = tl + 0.34 * tempo.time
  const tc = tw + 0.2 * tempo.time
  const t1 = tc + 0.14
  const beat = (0.4 + Math.hypot(by.x, by.y) / (10 * U)) * tempo.time
  const tr = t1 + 2 * beat
  const length = tr + 0.8 * tempo.time
  const poseAt = (t: number): P.TargetPose => {
    if (t < tc) return P.rest(target.id, t, G)
    const pinch = P.press(t - tc, 0.05)
    const heave = t < tr ? Math.sin(Math.PI * ((t - t1) / beat) % Math.PI) * (t > t1 ? 1 : 0) : 0
    const pose = moved(target.id, t, by, tugged(t, t1, beat, 2) + 0.05 * P.knock(t - tr), 0.05 * Math.abs(heave), G)
    return { ...pose, sx: pose.sx - 0.05 * pinch, sy: pose.sy - 0.03 * pinch }
  }
  const keys: P.Plan["keys"] = [
    { t: 0, model: S },
    { t: tl, model: curious(body(S, { rack: dir * 0.12 })), dur: 0.12 },
    // The wind-up: back on its heels, the jaw creeping open.
    { t: tw - 0.22 * tempo.time, model: determined(flaps(body(S, { tip: dir * 0.1, rack: -dir * 0.12 }), 0.7)), dur: 0.2 * tempo.time, ease: smooth },
    { t: tw, model: yell(flaps(leaned(S, jaw.body.tip * 0.7), 1.8)), dur: 0.1 },
    // Shut on it in one frame.
    { ...Time.arriving(tc, 0.001), model: flaps(jaw, 0) },
    { t: t1, model: strain(flaps(body(jaw, { rack: -dir * 0.22, bulge: 0.4 }), 0)), dur: 0.12 },
    { t: t1 + beat * 0.6, model: determined(flaps(body(jaw, { rack: -dir * 0.08 }), 0)), dur: 0.1 },
    { t: t1 + beat, model: strain(flaps(body(jaw, { rack: -dir * 0.25, bulge: 0.5 }), 0)), dur: 0.12 },
    // Shut on the release, sprung open the instant after it: the release is the jaw's last touch.
    { ...Time.arriving(tr, 0.001), model: alarmed(flaps(leaned(S, jaw.body.tip * 0.6), 0)) },
    { t: tr, model: alarmed(flaps(leaned(S, jaw.body.tip * 0.6), 1.4)), dur: 0.001 },
    { t: tr + 0.2 * tempo.time, model: glad(flaps(S, 0.5)), dur: 0.14, ease: P.fall },
    { t: tr + 0.45 * tempo.time, model: glad(S), dur: 0.12 }
  ]
  return P.build({
    name: "bite",
    verb: "grab",
    length,
    contact: tc,
    contacts: [
      { t: tc, by: "flaps", target: target.id, at: G, kind: "grab" },
      { t: tr, by: "flaps", target: target.id, at: P.posed(poseAt(tr), G), kind: "release" }
    ],
    keys,
    spots: a.spots,
    shift: a.shift,
    adjust: after(a),
    pin: (t) => (t >= tw && t < tr + 0.12 ? { by: "flaps", at: P.posed(poseAt(t), G), toward, floor: ground, most: 1.65, weight: t < tc ? span(t, tw, tc) : 1 - span(t, tr, tr + 0.12) } : undefined),
    scale: actor.scale,
    look: (t) => (t < tr ? P.posed(poseAt(t), G) : undefined),
    floor: (t) => a.floor(t),
    targets: (t) => [poseAt(t)],
    after: [poseAt(length)],
    sparks: [...a.sparks, { kind: "burst", t: tc, life: 0.2, at: G, size: 0.5 * U }, { kind: "word", t: tc, life: 0.5, at: { x: G.x + dir * 0.4 * U, y: G.y - 1.1 * U }, size: 0.42 * U, text: "chomp" }, peanuts(t1, { x: from.x, y: ground }, 0.5 * U)],
    freezes: [{ t: tc, hold: 0.067, shake: 1.5 }],
    settles: [{ t: tr + 0.45 * tempo.time, first: 0.05, toward: -dir }],
    flapLag: 0,
    seed: actor.seed,
    from: actor.model,
    then: actor.then
  })
}

// ---------------------------------------------------------------------------------------------- pull: the tape

/**
 * A pull by the packing tape, as a grapple: an aim, a wind-up, the tape fired out straight, sticking to the point with
 * a thwack held two frames; then heaves, the box leaning back over its heel, each reeling the target `by` a share
 * nearer; and the tape let go, zipping back into its roll. With `by` up it is a haul, the page dragged up as a scroll.
 *
 * @stability unstable
 * @category moves
 * @since 0.1.0
 */
export const grapple = (actor: P.Actor, spec: Readonly<{ from: Point; target: P.Target; by: Point; at?: Point | undefined; name?: string | undefined }>): P.Move => {
  const { from, target, by } = spec
  const U = P.unitOf(actor)
  const tempo = P.tempoOf(actor)
  const A = spec.at ?? P.middleOf(target.box)
  const dir = dirOf(from.x, A.x)
  const S = standing(actor, dir)
  const far = Math.hypot(A.x - from.x, A.y - (from.y - heightOf(actor) * 0.5))
  const tf = 0.12 + 0.36 * tempo.time
  const tc = tf + 0.1 + far / (16 * U)
  const tugs = Math.max(1, Math.min(3, Math.round(Math.hypot(by.x, by.y) / (1.2 * U))))
  const beat = 0.44 * tempo.time
  const t1 = tc + 0.26 * tempo.time
  const tr = t1 + tugs * beat
  const length = tr + 0.7 * tempo.time
  const poseAt = (t: number): P.TargetPose => {
    if (t < tc) return P.rest(target.id, t, A)
    const thwack = P.press(t - tc, 0.04)
    const pose = moved(target.id, t, by, tugged(t, t1, beat, tugs) + 0.05 * P.knock(t - (tr - beat * 0.55)), 0, A)
    return { ...pose, sx: 1 - 0.03 * thwack, sy: 1 - 0.03 * thwack }
  }
  const heave = strain(body(S, { tip: dir * 0.22, rack: -dir * 0.2 }))
  const keys: Array<P.Key> = [
    { t: 0, model: S },
    { t: 0.12, model: curious(body(S, { rack: -dir * 0.1 })), dur: 0.14 },
    { t: tf - 0.14 * tempo.time, model: determined(squashed(body(S, { rack: -dir * 0.14 }), 0.9)), dur: 0.12 },
    { t: tf, model: yell(stretched(body(S, { rack: dir * 0.16 }), 1.06)), dur: 0.05 },
    { ...Time.arriving(tc, 0.001), model: determined(body(S, { rack: dir * 0.04 })) }
  ]
  for (let i = 0; i < tugs; i++) keys.push({ t: t1 + i * beat - 0.1 * tempo.time, model: determined(body(S, { tip: -dir * 0.05 })), dur: 0.08 }, { t: t1 + i * beat, model: heave, dur: beat * 0.32 })
  keys.push({ t: tr, model: glad(flaps(S, 0.6)), dur: 0.12 }, { t: tr + 0.3 * tempo.time, model: glad(S), dur: 0.14 })
  const slack = (t: number): number => (t < tc ? 0.25 : t < t1 ? 1 - span(t, tc + 0.05, t1) : t < tr ? 0.15 * (1 - Math.sin(Math.PI * Math.min(1, ((t - t1) % beat) / (beat * 0.4)))) : 0.6)
  const named = spec.name ?? (Math.abs(by.y) > Math.abs(by.x) ? "haul" : "grapple")
  return P.build({
    name: named,
    verb: "pull",
    length,
    contact: tc,
    contacts: [
      { t: tc, by: "tape", target: target.id, at: A, kind: "grab" },
      { t: tr, by: "tape", target: target.id, at: P.posed(poseAt(tr), A), kind: "release" }
    ],
    keys: [{ t: 0, model: S }, ...keys.slice(1)],
    spots: [{ t: 0, at: from }],
    adjust: (t, model) => P.put(model, { "tape.slack": slack(t) }),
    pin: (t) => (t >= tf && t < tr + 0.15 ? { by: "tape", at: P.posed(poseAt(t), A), weight: t < tc ? 1 - (1 - span(t, tf, tc)) ** 2 : 1 - span(t, tr, tr + 0.15) } : undefined),
    scale: actor.scale,
    look: (t) => (t < tr ? P.posed(poseAt(t), A) : undefined),
    floor: () => from.y,
    targets: (t) => [poseAt(t)],
    after: [poseAt(length)],
    sparks: [
      { kind: "word", t: tf, life: 0.4, at: { x: from.x - dir * 0.6 * U, y: from.y - heightOf(actor) - 0.3 * U }, size: 0.38 * U, text: "thwip" },
      { kind: "burst", t: tc, life: 0.2, at: A, size: 0.45 * U },
      ...Array.from({ length: tugs }, (_, i) => peanuts(t1 + i * beat, from, 0.45 * U, dir > 0 ? 0 : Math.PI))
    ],
    freezes: [{ t: tc, hold: 0.067, shake: 1 }],
    settles: [{ t: tr + 0.3 * tempo.time, first: 0.05, toward: dir }],
    seed: actor.seed,
    from: actor.model,
    then: actor.then
  })
}

// ---------------------------------------------------------------------------------------------- push

/**
 * A push by the body: the box leans its side into the target, bulging as it meets it, then shoves it `by` across in
 * heaves, each a lean in over its leading edge and a breath back, its bottom on its floor; then it steps back and
 * looks. The face touches where the box's own height puts it; the contact's point is measured on its frame.
 *
 * @stability unstable
 * @category moves
 * @since 0.1.0
 */
export const shove = (actor: P.Actor, spec: Readonly<{ from: Point; target: P.Target; by: number; floor?: number | undefined }>): P.Move => {
  const { from, target } = spec
  const ground = spec.floor ?? from.y
  const U = P.unitOf(actor)
  const tempo = P.tempoOf(actor)
  const box = target.box
  const dir = spec.by >= 0 ? 1 : -1
  const near = { x: dir > 0 ? box.x : box.x + box.width, y: P.middleOf(box).y }
  const far = { x: dir > 0 ? box.x + box.width : box.x, y: P.middleOf(box).y }
  const toward = towardHeight(actor, dir, ground, near.y)
  const S = standing(actor, dir)
  // The belly leads, bowed out by the push, never the top over what it pushes.
  const leaning = strain(squashed(body(S, { rack: -dir * 0.04 }), 0.9))
  const a = approach(actor, from, spotFor(actor, leaning, "face", toward, near, ground, 0.3 * U))
  const count = Math.max(1, Math.ceil(Math.abs(spec.by) / (0.7 * U)))
  const tl = a.ready + 0.05
  const tc = tl + 0.36 * tempo.time
  const beat = 0.46 * tempo.time
  const t1 = tc + 0.16
  const tr = t1 + count * beat
  const length = tr + 0.65 * tempo.time
  const poseAt = (t: number): P.TargetPose => {
    if (t < tc) return P.rest(target.id, t, far)
    const k = tugged(t, t1, beat, count)
    const squeeze = 0.05 * P.press(t - tc, 0.06) + 0.025 * Math.sin(Math.PI * Math.min(1, Math.max(0, (t - t1) % beat) / (beat * 0.45))) * (t > t1 && t < tr ? 1 : 0)
    return { t, target: target.id, dx: spec.by * k + dir * 0.03 * U * P.knock(t - tr + beat * 0.55), dy: 0, sx: 1 - squeeze, sy: 1 + squeeze * 0.4, rotate: 0, origin: far }
  }
  const keys: Array<P.Key> = [
    { t: 0, model: S },
    { t: tl, model: determined(body(S, { rack: -dir * 0.12 })), dur: 0.16 },
    { ...Time.arriving(tc, 0.001), model: leaning }
  ]
  for (let i = 0; i < count; i++)
    keys.push(
      { t: t1 + i * beat, model: strain(squashed(body(S, { rack: -dir * 0.08 }), 0.86)), dur: beat * 0.3 },
      { t: t1 + i * beat + beat * 0.6, model: determined(squashed(body(S, { rack: dir * 0.03 }), 0.95)), dur: beat * 0.3 }
    )
  keys.push({ t: tr, model: glad(body(S, { tip: dir * 0.04 })), dur: 0.16 }, { t: tr + 0.3 * tempo.time, model: glad(S), dur: 0.14 })
  return measured({
    name: "shove",
    verb: "push",
    length,
    contact: tc,
    contacts: [{ t: tc, by: "face", target: target.id, at: near, kind: "push", toward }],
    keys: [{ t: 0, model: S }, ...keys.slice(1)],
    spots: a.spots,
    shift: a.shift,
    adjust: after(a),
    pin: (t) => (t >= tl && t < tr + 0.12 ? { by: "face", at: P.posed(poseAt(t), near), toward, axis: "x", weight: t < tc ? P.fall(span(t, tl, tc)) : 1 - span(t, tr, tr + 0.12) } : undefined),
    scale: actor.scale,
    look: (t) => (t < tr ? P.posed(poseAt(t), far) : undefined),
    floor: (t) => a.floor(t),
    targets: (t) => [poseAt(t)],
    after: [poseAt(length)],
    sparks: [...a.sparks, { kind: "burst", t: tc, life: 0.18, at: near, size: 0.4 * U }, ...Array.from({ length: count }, (_, i) => peanuts(t1 + i * beat, { x: near.x - dir * 1.4 * U + (spec.by * i) / count, y: ground }, 0.45 * U, dir > 0 ? Math.PI : 0))],
    emotes: [{ kind: "sweat", t: t1 + beat * 0.3, dur: Math.max(0.6, tr - t1) }],
    freezes: [{ t: tc, hold: 0.067, shake: 1 }],
    settles: [{ t: tr + 0.3 * tempo.time, first: 0.04, toward: -dir }],
    seed: actor.seed,
    from: actor.model,
    then: actor.then
  })
}

// ---------------------------------------------------------------------------------------------- carry: swallow, travel, unpack

/** The box's mouth open: standing toward a way, its flaps wide. */
const opened = (actor: P.Actor, dir: number): Rig.Model => curious(flaps(standing(actor, dir), 1.75))

/**
 * The box with its mouth on a point: standing toward a way, its flaps wide, tipped over its leading edge until the
 * mouth is as high as the point, as far as it tips.
 *
 * @stability unstable
 * @category moves
 * @since 0.1.0
 */
export const mouthed = (actor: P.Actor, dir: number, point: Point, ground: number): Rig.Model =>
  leaned(opened(actor, dir), P.tipTo(opened(actor, dir), "flaps", { x: dir, y: 0 }, ground - point.y, actor.scale, 1.5))

/**
 * Where the box's open mouth meets a point: the point itself when the mouth reaches it, else as near over or under it
 * as the mouth reaches; an item there flies up or down to it.
 *
 * @stability unstable
 * @category moves
 * @since 0.1.0
 */
export const mouthFor = (actor: P.Actor, point: Point, ground: number, dir: number): Point => inReach(opened(actor, dir), "flaps", { x: dir, y: 0 }, point, ground, actor.scale, 1.5)

/**
 * Where the box stands to put its mouth on a point of a floor, coming from one way.
 *
 * @stability unstable
 * @category moves
 * @since 0.1.0
 */
export const mouthSpot = (actor: P.Actor, point: Point, ground: number, dir: number): Point => {
  const at = mouthFor(actor, point, ground, dir)
  return spotFor(actor, mouthed(actor, dir, at, ground), "flaps", { x: dir, y: 0 }, at, ground)
}

/**
 * A pick-up by swallowing: a look, the flaps creeping open, a lean in until the mouth is on the item's middle, the item
 * drawn in, turning and shrinking into the box, and the flaps shut on it with a gulp; it stands up full, its panels
 * bulging. The item's pose ends shrunk to nothing, for a page to hide it until it is put down.
 *
 * @stability unstable
 * @category moves
 * @since 0.1.0
 */
export const swallow = (actor: P.Actor, spec: Readonly<{ from: Point; item: P.Target; floor?: number | undefined }>): P.Move => {
  const { from, item } = spec
  const ground = spec.floor ?? from.y
  const U = P.unitOf(actor)
  const tempo = P.tempoOf(actor)
  const C = P.middleOf(item.box)
  const dir = dirOf(from.x, C.x)
  const toward = { x: dir, y: 0 }
  const S = standing(actor, dir)
  const M = mouthFor(actor, C, ground, dir)
  const mouth = mouthed(actor, dir, M, ground)
  const a = approach(actor, from, mouthSpot(actor, M, ground, dir))
  const tl = a.ready + 0.06
  const to = tl + 0.34 * tempo.time
  const tc = to + 0.22 * tempo.time
  const tg = tc + 0.18
  const length = tg + 0.85 * tempo.time
  const poseAt = (t: number): P.TargetPose => {
    // Drawn up to the mouth, wobbling, then shrunk into it, turning.
    const pre = smooth(span(t, tc - 0.2, tc))
    const s = P.fall(span(t, tc, tg))
    const size = (1 + 0.05 * Math.sin(Math.PI * pre)) * (1 - s)
    return { t, target: item.id, dx: (M.x - C.x) * pre, dy: (M.y - C.y) * pre, sx: size, sy: size, rotate: dir * (5 * Math.sin(2 * Math.PI * pre) + 40 * s), origin: C }
  }
  return P.build({
    name: "swallow",
    verb: "carry",
    length,
    contact: tc,
    contacts: [{ t: tc, by: "flaps", target: item.id, at: M, kind: "pick" }],
    keys: [
      { t: 0, model: S },
      { t: tl, model: curious(body(S, { rack: dir * 0.12 })), dur: 0.12 },
      { t: to - 0.22 * tempo.time, model: curious(flaps(body(S, { tip: dir * 0.08 }), 0.9)), dur: 0.2 * tempo.time, ease: smooth },
      { t: to, model: yell(flaps(leaned(S, mouth.body.tip * 0.7), 1.9)), dur: 0.1 },
      { t: tc - 0.08, model: yell(mouth), dur: 0.08 },
      // The gulp: shut in one frame, squashed by what went in.
      { ...Time.arriving(tg, 0.001), model: scrunch(flaps(squashed(leaned(S, mouth.body.tip * 0.6), 0.9), 0)) },
      { t: tg + 0.14, model: glad(body(squashed(S, 0.93), { bulge: 0.9 })), dur: 0.12 },
      { t: tg + 0.4 * tempo.time, model: glad(body(S, { bulge: 0.35 })), dur: 0.16 }
    ],
    spots: a.spots,
    shift: a.shift,
    adjust: after(a),
    pin: (t) => (t >= to && t < tg + 0.1 ? { by: "flaps", at: M, toward, floor: ground, most: 1.5, weight: t < tc ? span(t, to, tc - 0.05) : 1 - span(t, tg - 0.04, tg + 0.1) } : undefined),
    scale: actor.scale,
    look: (t) => (t < tg ? C : undefined),
    floor: (t) => a.floor(t),
    targets: (t) => [poseAt(t)],
    after: [poseAt(length)],
    sparks: [...a.sparks, { kind: "word", t: tg, life: 0.5, at: { x: M.x, y: M.y - 1.3 * U }, size: 0.42 * U, text: "gulp" }, peanuts(tg, M, 0.6 * U)],
    emotes: [{ kind: "sparkle", t: tg + 0.2, dur: 0.7 }],
    settles: [{ t: tg + 0.3, first: 0.05, toward: -dir }],
    flapLag: 0,
    seed: actor.seed,
    from: actor.model,
    then: actor.then
  })
}

/**
 * A put-down by unpacking: a look at where it goes, the flaps opening, a lean in until the mouth is on the spot, and
 * the item coming out of the box there, growing to its size with a bounce and settling on its spot on the contact
 * frame, a few packing peanuts falling out with it; then it stands back up, pleased.
 *
 * @stability unstable
 * @category moves
 * @since 0.1.0
 */
export const unpack = (actor: P.Actor, spec: Readonly<{ from: Point; item: P.Target; to: Point; floor?: number | undefined }>): P.Move => {
  const { from, item, to: T } = spec
  const ground = spec.floor ?? from.y
  const U = P.unitOf(actor)
  const tempo = P.tempoOf(actor)
  const C = P.middleOf(item.box)
  const dir = dirOf(from.x, T.x)
  const toward = { x: dir, y: 0 }
  const S = standing(actor, dir)
  const full = body(S, { bulge: 0.35 })
  const M = mouthFor(actor, T, ground, dir)
  const mouth = mouthed(actor, dir, M, ground)
  const a = approach(actor, from, mouthSpot(actor, M, ground, dir))
  const tl = a.ready + 0.06
  const to = tl + 0.3 * tempo.time
  const tc = to + 0.34 * tempo.time
  const length = tc + 0.9 * tempo.time
  // Out of the mouth growing to its size, then down or up to its spot with a bounce.
  const tp = tc + 0.16
  const poseAt = (t: number): P.TargetPose => {
    const e = smooth(span(t, tc - 0.2, tc))
    const d = P.fall(span(t, tc, tp))
    const size = e + 0.1 * P.knock(t - tp)
    return { t, target: item.id, dx: lerp(M.x, T.x, d) - C.x, dy: lerp(M.y, T.y, d) - C.y, sx: size, sy: size, rotate: dir * 40 * (1 - e), origin: C }
  }
  return P.build({
    name: "unpack",
    verb: "carry",
    length,
    contact: tc,
    contacts: [{ t: tc, by: "flaps", target: item.id, at: M, kind: "drop" }],
    keys: [
      { t: 0, model: glad(full) },
      { t: tl, model: curious(body(full, { rack: dir * 0.1 })), dur: 0.12 },
      { t: to - 0.18 * tempo.time, model: curious(flaps(body(full, { tip: dir * 0.06 }), 0.9)), dur: 0.16 * tempo.time, ease: smooth },
      { t: to, model: determined(flaps(leaned(S, mouth.body.tip * 0.75), 1.9)), dur: 0.12 },
      { t: tc - 0.2, model: yell(mouth), dur: 0.1 },
      { t: tc + 0.12, model: glad(flaps(leaned(S, mouth.body.tip * 0.4), 1.3)), dur: 0.12 },
      { t: tc + 0.4 * tempo.time, model: laughing(flaps(S, 1.7)), dur: 0.12 },
      { t: tc + 0.65 * tempo.time, model: glad(S), dur: 0.16 }
    ],
    spots: a.spots,
    shift: a.shift,
    adjust: after(a),
    pin: (t) => (t >= to && t < tc + 0.12 ? { by: "flaps", at: M, toward, floor: ground, most: 1.5, weight: t < tc ? span(t, to, tc - 0.2) : 1 - span(t, tc + 0.02, tc + 0.12) } : undefined),
    scale: actor.scale,
    look: (t) => (t < tc + 0.2 ? T : undefined),
    floor: (t) => a.floor(t),
    targets: (t) => [poseAt(t)],
    after: [poseAt(length)],
    sparks: [...a.sparks, peanuts(tc - 0.05, T, 0.8 * U), { kind: "word", t: tc + 0.05, life: 0.6, at: { x: T.x + dir * 0.3 * U, y: T.y - 1.2 * U }, size: 0.42 * U, text: "ta-da" }],
    emotes: [{ kind: "sparkle", t: tc + 0.1, dur: 0.7 }],
    settles: [{ t: tc + 0.65 * tempo.time, first: 0.05, toward: -dir }],
    flapLag: 0,
    seed: actor.seed,
    from: actor.model,
    then: actor.then
  })
}

/**
 * A carry, as delivery: the item swallowed, the box travelling full to beside where it goes, and the item unpacked
 * there. A drag and drop: its contacts are the pick and the drop, and the item's poses take it from its place to
 * nothing to its new place.
 *
 * @stability unstable
 * @category moves
 * @since 0.1.0
 */
export const carry = (actor: P.Actor, spec: Readonly<{ from: Point; item: P.Target; to: Point; floor?: number | undefined; toFloor?: number | undefined }>): P.Move => {
  const first = swallow(actor, { from: spec.from, item: spec.item, floor: spec.floor })
  const at = { x: first.end.x, y: first.end.y }
  const ground = spec.toFloor ?? at.y
  const near = mouthSpot(actor, spec.to, ground, dirOf(at.x, spec.to.x))
  const far = Math.abs(near.x - at.x) > 2.4 * half(actor).w || Math.abs(ground - at.y) > 2
  const last = unpack(actor, { from: far ? { x: near.x, y: ground } : at, item: spec.item, to: spec.to, floor: ground })
  const moves: readonly [P.Move, ...ReadonlyArray<P.Move>] = far ? [first, travel(actor, { from: at, to: { x: near.x, y: ground } }), last] : [first, last]
  const whole = P.seq(moves)
  return { ...whole, name: "carry", verb: "carry", contact: whole.contacts.find((contact) => contact.kind === "drop")?.t ?? whole.contact }
}

// ---------------------------------------------------------------------------------------------- read and type: the beam

/**
 * A read by the scanner beam from the label: the beam turns on and sweeps each line of the target from its start to
 * its end and back to the next, as a Larson scanner sweeps, the eyes following it; then, for a select, it spreads over
 * the whole target and the target is lit with a blink and a chirp.
 *
 * @stability unstable
 * @category moves
 * @since 0.1.0
 */
export const scan = (actor: P.Actor, spec: Readonly<{ from: Point; target: P.Target; lines?: number | undefined; select?: boolean | undefined }>): P.Move => {
  const { from, target } = spec
  const U = P.unitOf(actor)
  const tempo = P.tempoOf(actor)
  const box = target.box
  const n = Math.max(1, spec.lines ?? Math.round(box.height / 24))
  const dir = dirOf(from.x, P.middleOf(box).x)
  const S = standing(actor, dir)
  const lineH = box.height / n
  const narrow = clamp((lineH * 0.3) / U, 0.04, 0.4)
  const wide = clamp((box.width * 0.5) / U, 0.1, 4)
  const tb = 0.36 * tempo.time
  const sweep = clamp(box.width / (5 * U), 0.32, 0.9) * tempo.time
  const back = 0.1
  const lineAt = (i: number): number => tb + 0.14 + i * (sweep + back)
  const ts = lineAt(n)
  const select = spec.select ?? true
  const tc = ts + 0.14
  const length = tc + 0.75 * tempo.time
  const pad = Math.min(6, box.width * 0.05)
  const startOf = (i: number): Point => ({ x: dir > 0 ? box.x + pad : box.x + box.width - pad, y: box.y + (i + 0.5) * lineH })
  const endOf = (i: number): Point => ({ x: dir > 0 ? box.x + box.width - pad : box.x + pad, y: box.y + (i + 0.5) * lineH })
  const middle = P.middleOf(box)
  const aim = (t: number): Point => {
    if (t < lineAt(0)) return startOf(0)
    if (t >= ts) return { x: lerp(endOf(n - 1).x, middle.x, smooth(span(t, ts, tc))), y: lerp(endOf(n - 1).y, middle.y, smooth(span(t, ts, tc))) }
    const i = Math.min(n - 1, Math.floor((t - lineAt(0)) / (sweep + back)))
    const u = span(t, lineAt(i), lineAt(i) + sweep)
    if (t < lineAt(i) + sweep || i === n - 1) return { x: lerp(startOf(i).x, endOf(i).x, u), y: startOf(i).y }
    const v = smooth(span(t, lineAt(i) + sweep, lineAt(i + 1)))
    return { x: lerp(endOf(i).x, startOf(i + 1).x, v), y: lerp(startOf(i).y, startOf(i + 1).y, v) }
  }
  const spread = (t: number): number => (select ? lerp(narrow, wide, smooth(span(t, ts, tc))) : narrow)
  return P.build({
    name: "scan",
    verb: "read",
    length,
    contact: tc,
    contacts: [{ t: tc, by: "beam", target: target.id, at: middle, kind: select ? "select" : "read" }],
    keys: [
      { t: 0, model: S },
      { t: 0.1, model: curious(body(S, { rack: dir * 0.08 })), dur: 0.14 },
      { t: lineAt(0), model: determined(S), dur: 0.12 },
      { ...Time.arriving(tc, 0.001), model: glad(squashed(S, 0.94)) },
      { t: tc + 0.12, model: glad(stretched(S, 1.04)), dur: 0.1 },
      { t: tc + 0.3, model: glad(S), dur: 0.12 }
    ],
    spots: [{ t: 0, at: from }],
    adjust: (t, model) => P.put(model, { "beam.spread": spread(t) }),
    pin: (t) => (t >= tb && t < tc + 0.45 ? { by: "beam", at: aim(t), weight: t < tc ? span(t, tb, tb + 0.12) : 1 - span(t, tc + 0.3, tc + 0.45) } : undefined),
    scale: actor.scale,
    look: (t) => (t < tc + 0.3 ? aim(t) : undefined),
    floor: () => from.y,
    targets: (t) => [P.rest(target.id, t, middle)],
    sparks: select ? [{ kind: "select", t: tc, life: length - tc, at: middle, size: box.width, box }, { kind: "word", t: tc, life: 0.45, at: { x: middle.x, y: box.y - 0.5 * U }, size: 0.36 * U, text: "bip!" }] : [],
    settles: [{ t: tc + 0.3, first: 0.03, toward: dir }],
    seed: actor.seed,
    from: actor.model,
    then: actor.then
  })
}

/**
 * Typing into a field by the beam: it turns on at the field's start and each key lands as a tap of the whole box, the
 * letter inked into the field and the beam stepping to the caret, so the beam follows the caret. Each key is a touch,
 * with the key it types.
 *
 * @stability unstable
 * @category moves
 * @since 0.1.0
 */
export const typing = (actor: P.Actor, spec: Readonly<{ from: Point; field: P.Target; text: string; size?: number | undefined }>): P.Move => {
  const { from, field, text } = spec
  const tempo = P.tempoOf(actor)
  const box = field.box
  const dir = dirOf(from.x, P.middleOf(box).x)
  const S = standing(actor, dir)
  const size = spec.size ?? Math.min(18, box.height * 0.5)
  const left = box.x + Math.min(10, box.height * 0.3)
  const y = P.middleOf(box).y
  const caret = (i: number): Point => ({ x: left + (i === 0 ? 0 : Picture.words(text.slice(0, i), { size, weight: 500 }).width) + 2, y })
  const keys = [...text]
  const tb = 0.34 * tempo.time
  // A typist's rhythm: steady, with a hitch now and then, the same each time.
  const gapOf = (i: number): number => 0.105 * tempo.time * (0.75 + 0.5 * ((((i + (actor.seed ?? 0)) * 7919) % 13) / 13))
  const times = keys.reduce<Array<number>>((out, _, i) => [...out, (out[i - 1] ?? tb + 0.16) + (i === 0 ? 0 : gapOf(i))], [])
  const last = times[times.length - 1] ?? tb + 0.16
  const length = last + 0.7 * tempo.time
  const indexAt = (t: number): number => times.filter((at) => at <= t).length
  const tapKeys: Array<P.Key> = times.flatMap((at, i): ReadonlyArray<P.Key> => [
    { ...Time.arriving(at, 0.001), model: determined(squashed(body(S, { tip: -dir * 0.03 * (i % 2 === 0 ? 1 : -1) }), 0.95)) },
    { t: at + 0.04, model: determined(S), dur: 0.05 }
  ])
  return P.build({
    name: "typing",
    verb: "type",
    length,
    contact: last,
    contacts: times.map((at, i): P.Contact => ({ t: at, by: "beam", target: field.id, at: caret(i + 1), kind: "type", key: keys[i] })),
    keys: [{ t: 0, model: S }, { t: 0.1, model: curious(body(S, { rack: dir * 0.08 })), dur: 0.14 }, ...tapKeys, { t: last + 0.2, model: glad(S), dur: 0.14 }],
    spots: [{ t: 0, at: from }],
    adjust: (_, model) => P.put(model, { "beam.spread": 0.04 }),
    pin: (t) => (t >= tb && t < last + 0.35 ? { by: "beam", at: caret(indexAt(t)), weight: t < last ? span(t, tb, tb + 0.12) : 1 - span(t, last + 0.2, last + 0.35) } : undefined),
    scale: actor.scale,
    look: (t) => (t < last + 0.2 ? caret(indexAt(t)) : undefined),
    floor: () => from.y,
    targets: (t) => [P.rest(field.id, t, P.middleOf(box))],
    sparks: times.map((at, i): P.Spark => ({ kind: "ink", t: at, life: (times[i + 1] ?? length + 1) - at, at: { x: left, y }, size, text: text.slice(0, i + 1) })),
    marks: [{ kind: "ink", at: { x: left, y }, age: 1, life: 1, size, text }],
    settles: [{ t: last + 0.2, first: 0.03, toward: dir }],
    seed: actor.seed,
    from: actor.model,
    then: actor.then
  })
}

// ---------------------------------------------------------------------------------------------- reach high: the climb

/**
 * A reach to a ledge above by the tape: the tape fired up to the ledge's near end and stuck there, the box reeled up
 * hanging and swinging under it, then hopping over the edge onto the top with the tape as the hinge and zipping back,
 * landing squashed and rocking to rest on the ledge.
 *
 * @stability unstable
 * @category moves
 * @since 0.1.0
 */
export const climb = (actor: P.Actor, spec: Readonly<{ from: Point; edge: P.Edge }>): P.Move => {
  const { from, edge } = spec
  const U = P.unitOf(actor)
  const tempo = P.tempoOf(actor)
  const { w } = half(actor)
  const dir = from.x <= (edge.x0 + edge.x1) / 2 ? 1 : -1
  const A = { x: dir > 0 ? edge.x0 + 6 : edge.x1 - 6, y: edge.y }
  const L = { x: A.x + dir * (w + 0.4 * U), y: edge.y }
  const tall = heightOf(actor)
  const H = { x: A.x - dir * (w + 0.1 * U), y: edge.y + tall * 0.95 }
  const S = standing(actor, dir)
  const tf = 0.1 + 0.36 * tempo.time
  const tc = tf + 0.1 + Math.hypot(A.x - from.x, A.y - from.y) / (16 * U)
  const tu = tc + 0.18
  const tr = tu + (0.45 + Math.max(0, from.y - H.y) / (8 * U)) * tempo.time
  const air = 0.38 * Math.sqrt(tempo.time)
  const tl = tr + air
  const length = tl + 0.75 * tempo.time
  const swing = (t: number): number => (t > tu && t < tr ? dir * 0.12 * Math.sin((2 * Math.PI * (t - tu)) / 0.55) * Math.exp(-(t - tu) * 2) : 0)
  return P.build({
    name: "climb",
    verb: "reach",
    length,
    contact: tl,
    contacts: [
      { t: tc, by: "tape", target: "edge", at: A, kind: "grab" },
      { t: tl, by: "bottom", target: "edge", at: L, kind: "land" }
    ],
    keys: [
      { t: 0, model: S },
      { t: 0.1, model: curious(body(S, { rack: -dir * 0.08 })), dur: 0.14 },
      { t: tf - 0.12 * tempo.time, model: determined(squashed(S, 0.9)), dur: 0.1 },
      { t: tf, model: yell(stretched(S, 1.08)), dur: 0.05 },
      { ...Time.arriving(tc, 0.001), model: determined(S) },
      { t: tu, model: strain(stretched(body(S, { rack: -dir * 0.06 }), 1.1)), dur: 0.2 },
      { t: tr - 0.14 * tempo.time, model: determined(squashed(body(S, { rack: -dir * 0.1 }), 0.9)), dur: 0.12 },
      { t: tr, model: yell(flaps(body(stretched(S, 1.14), { rack: dir * 0.25 }), 1.2)), dur: 0.06 },
      { t: tr + air * 0.45, model: glad(flaps(body(S, { tip: -dir * 0.3, spin: dir * 0.3 }), 0.6)), dur: air * 0.3 },
      { ...Time.arriving(tl, 0.001), model: flaps(squashed(S, 0.74), 0.2) },
      { t: tl + 0.12 * tempo.time, model: stretched(S, 1.08), dur: 0.1 },
      { t: tl + 0.26 * tempo.time, model: glad(S), dur: 0.12 }
    ],
    spots: [{ t: 0, at: from }, { t: tu, at: H, dur: tr - tu, ease: smooth }, { t: tr, at: L, dur: air, arc: 0.7 * U, ease: (p) => p }],
    adjust: (t, model) => P.put(model, { "tape.slack": t < tc ? 0.25 : t < tu ? 0.6 : 0, "body.tip": model.body.tip + swing(t) }),
    pin: (t) => (t >= tf && t < tl ? { by: "tape", at: A, weight: t < tc ? 1 - (1 - span(t, tf, tc)) ** 2 : 1 - span(t, tr + air * 0.2, tl - 0.05) } : undefined),
    scale: actor.scale,
    look: (t) => (t < tr ? A : undefined),
    floor: (t) => (t < tu ? from.y : t >= tl ? edge.y : undefined),
    sparks: [
      { kind: "word", t: tf, life: 0.4, at: { x: from.x - dir * 0.6 * U, y: from.y - tall - 0.3 * U }, size: 0.38 * U, text: "thwip" },
      { kind: "burst", t: tc, life: 0.18, at: A, size: 0.4 * U },
      { kind: "speed", t: tu + 0.1, life: tr - tu - 0.1, at: { x: lerp(from.x, H.x, 0.5), y: lerp(from.y, H.y, 0.5) + 0.3 * U }, size: U, angle: Math.PI / 2 },
      peanuts(tl, L, 0.7 * U)
    ],
    freezes: [{ t: tc, hold: 0.067, shake: 1 }],
    settles: [{ t: tl + 0.3 * tempo.time, first: 0.07, toward: dir }],
    trail: [[tr, tl]],
    seed: actor.seed,
    from: actor.model,
    then: actor.then
  })
}

// ---------------------------------------------------------------------------------------------- wait

/**
 * Waiting, as a box waits on a window's top edge: looking about, rocking on its edges, a flap flicked, teetering where
 * the edge ends near it, a yawn; and past `nap` seconds asleep, breathing slow and deep, with its Zs. The same seed
 * waits the same way.
 *
 * @stability unstable
 * @category moves
 * @since 0.1.0
 */
export const perch = (actor: P.Actor, spec: Readonly<{ at: Point; length: number; edge?: P.Edge | undefined; nap?: number | undefined; dir?: number | undefined }>): P.Move => {
  const { at, length } = spec
  const U = P.unitOf(actor)
  const tempo = P.tempoOf(actor)
  const { w } = half(actor)
  const dir = spec.dir ?? 1
  const S = standing(actor, dir)
  const nap = spec.nap ?? 4
  const beat = 0.95 * tempo.time
  const near = spec.edge === undefined ? 0 : at.x - spec.edge.x0 < 1.6 * w ? -1 : spec.edge.x1 - at.x < 1.6 * w ? 1 : 0
  const program = ["look", "flick", "rock", near === 0 ? "look" : "teeter", "yawn", "rock", "flick", "look"] as const
  const seed = actor.seed ?? 0
  const beats = Math.max(0, Math.floor((Math.min(length, nap) - 0.4) / beat))
  const keys: Array<P.Key> = [{ t: 0, model: S }]
  const settles: Array<P.Settle> = []
  const looks: Array<readonly [number, Point]> = []
  for (let i = 0; i < beats; i++) {
    const t = 0.4 + i * beat
    const side = (i + seed) % 2 === 0 ? 1 : -1
    switch (program[(i + seed) % program.length]) {
      case "look":
        keys.push({ t, model: curious(S), dur: 0.12 }, { t: t + beat * 0.7, model: S, dur: 0.15 })
        looks.push([t, { x: at.x + side * 3 * U, y: at.y - (1 + (i % 3)) * U }])
        break
      case "flick":
        keys.push({ t, model: side > 0 ? P.put(S, { "flaps.right.open": 0.9 }) : P.put(S, { "flaps.left.open": 0.9 }), dur: 0.08 }, { t: t + 0.16, model: S, dur: 0.12 })
        break
      case "rock":
        settles.push({ t, first: 0.07, toward: side })
        break
      case "teeter":
        keys.push({ t, model: alarmed(body(S, { tip: -near * 0.18, rack: near * 0.12 })), dur: 0.14 }, { t: t + 0.3, model: alarmed(body(S, { tip: near * 0.05 })), dur: 0.12 }, { t: t + 0.55, model: S, dur: 0.15 })
        break
      case "yawn":
        keys.push({ t, model: P.put(Poses.apply(S, "eyes-shut"), { "mouth.open": 0.9, "mouth.round": 0.8, "mouth.wide": 0.3 }), dur: 0.3, ease: smooth }, { t: t + 0.65, model: bored(S), dur: 0.2 })
        break
      default:
        break
    }
  }
  const sleeping = length > nap
  if (sleeping) keys.push({ t: nap, model: asleep(flaps(squashed(S, 0.97), 0.3)), dur: 0.6, ease: smooth })
  const zs = sleeping ? Array.from({ length: Math.max(0, Math.floor((length - nap - 0.4) / 1.8)) }, (_, i) => ({ kind: "zzz" as const, t: nap + 0.4 + i * 1.8, dur: 1.7 })) : []
  return P.build({
    name: "perch",
    verb: "wait",
    length,
    contact: 0,
    contacts: [],
    keys: [{ t: 0, model: S }, ...keys.slice(1).sort((a, b) => a.t - b.t)],
    spots: [{ t: 0, at }],
    adjust: (t, model) => (sleeping && t > nap ? body(model, { squash: model.body.squash * (1 + 0.03 * Math.sin((2 * Math.PI * (t - nap)) / 2.2) * span(t, nap, nap + 0.8)) }) : model),
    scale: actor.scale,
    look: (t) => {
      const last = looks.filter(([from]) => from <= t).pop()
      return last !== undefined && t < last[0] + beat * 0.7 ? last[1] : undefined
    },
    floor: () => at.y,
    emotes: zs,
    settles,
    breath: sleeping ? 0.5 : 0.35,
    seed: actor.seed,
    from: actor.model,
    then: actor.then
  })
}

// ---------------------------------------------------------------------------------------------- react

/**
 * A cheer for success: a crouch, a hop straight up with the flaps thrown open, a landing, the flaps waving in turn, a
 * tick inked over it.
 *
 * @stability unstable
 * @category moves
 * @since 0.1.0
 */
export const cheer = (actor: P.Actor, spec: Readonly<{ at: Point; dir?: number | undefined }>): P.Move => {
  const { at } = spec
  const U = P.unitOf(actor)
  const tempo = P.tempoOf(actor)
  const S = standing(actor, spec.dir ?? 1)
  const tu = 0.24 * tempo.time
  const air = 0.36 * Math.sqrt(tempo.time)
  const tl = tu + air
  const wave = 0.16 * tempo.time
  const length = tl + 6 * wave + 0.4 * tempo.time
  const waves: Array<P.Key> = Array.from({ length: 6 }, (_, i): P.Key => ({ t: tl + 0.1 + i * wave, model: laughing(P.put(S, { "flaps.left.open": i % 2 === 0 ? 2.3 : 1.3, "flaps.right.open": i % 2 === 0 ? 1.3 : 2.3 })), dur: wave * 0.6 }))
  return P.build({
    name: "cheer",
    verb: "react",
    length,
    contact: tl,
    contacts: [{ t: tl, by: "bottom", target: "floor", at, kind: "land" }],
    keys: [
      { t: 0, model: S },
      { t: 0.04, model: determined(flaps(squashed(S, 0.84), 0)), dur: tu - 0.04, ease: smooth },
      { t: tu, model: laughing(flaps(stretched(S, 1.14), 2.4)), dur: 0.05 },
      { t: tu + air * 0.5, model: laughing(flaps(stretched(S, 1.04), 2.0)), dur: air * 0.3 },
      { ...Time.arriving(tl, 0.001), model: glad(flaps(squashed(S, 0.82), 1.8)) },
      ...waves,
      { t: tl + 0.1 + 6 * wave, model: glad(S), dur: 0.16 }
    ],
    spots: [{ t: 0, at }],
    shift: (t) => ({ x: 0, y: -0.55 * U * P.tempoOf(actor).lift * 4 * span(t, tu, tl) * (1 - span(t, tu, tl)) }),
    scale: actor.scale,
    floor: (t) => (t > tu && t < tl ? undefined : at.y),
    sparks: [{ kind: "ink", t: tu + 0.08, life: length - tu - 0.08, at: { x: at.x - (spec.dir ?? 1) * 1.7 * U, y: at.y - heightOf(actor) * 0.7 }, size: 0.7 * U, text: "check" }, peanuts(tl, at, 0.6 * U)],
    emotes: [{ kind: "sparkle", t: tl + 0.05, dur: 0.9 }],
    settles: [{ t: tl + 0.1 + 6 * wave, first: 0.04, toward: 1 }],
    flapLag: 0.034,
    seed: actor.seed,
    from: actor.model,
    then: actor.then
  })
}

/**
 * A shrug: both flaps lifting slow and dropping, the box tipping one way and the other, and a sigh.
 *
 * @stability unstable
 * @category moves
 * @since 0.1.0
 */
export const shrug = (actor: P.Actor, spec: Readonly<{ at: Point; dir?: number | undefined }>): P.Move => {
  const { at } = spec
  const tempo = P.tempoOf(actor)
  const S = standing(actor, spec.dir ?? 1)
  const hmm = P.put(curious(S), { "brows.left.raise": 0.8, "brows.right.raise": -0.2 })
  const length = 1.6 * tempo.time
  return P.build({
    name: "shrug",
    verb: "react",
    length,
    contact: 0.45 * tempo.time,
    contacts: [],
    keys: [
      { t: 0, model: S },
      { t: 0.1, model: flaps(body(hmm, { tip: -0.06 }), 1.1, 0.9), dur: 0.3 * tempo.time, ease: smooth },
      { t: 0.45 * tempo.time, model: flaps(body(hmm, { tip: 0.06 }), 1.2, 1.3), dur: 0.2 * tempo.time, ease: smooth },
      { t: 0.8 * tempo.time, model: bored(flaps(squashed(S, 0.95), 0)), dur: 0.12, ease: P.fall },
      { t: 1.15 * tempo.time, model: S, dur: 0.2 }
    ],
    spots: [{ t: 0, at }],
    scale: actor.scale,
    floor: () => at.y,
    emotes: [{ kind: "question", t: 0.3 * tempo.time, dur: 0.9 * tempo.time }],
    settles: [{ t: 0.8 * tempo.time + 0.12, first: 0.04, toward: 1 }],
    seed: actor.seed,
    from: actor.model,
    then: actor.then
  })
}

/** The tip of a dizzy wobble over a time: its phase quickening from two turns a second to eight as its swing dies away. */
const wobbleOf = (length: number) => (t: number): number => {
  if (t <= 0) return 0
  const u = span(t, 0, length - 0.2)
  const phase = 2 * Math.PI * (2 * t + (3 * t * t) / length)
  return 0.13 * (1 - u) ** 1.5 * Math.sin(phase)
}

/**
 * The wobble of the dizzy, as Euler's disk winds down: a rock whose swing shrinks while it quickens, the eyes crossed,
 * stars over it.
 *
 * @stability unstable
 * @category moves
 * @since 0.1.0
 */
export const dizzy = (actor: P.Actor, spec: Readonly<{ at: Point; length?: number | undefined; dir?: number | undefined }>): P.Move => {
  const { at } = spec
  const length = spec.length ?? 1.6
  const S = standing(actor, spec.dir ?? 1)
  const wobble = wobbleOf(length)
  return P.build({
    name: "dizzy",
    verb: "react",
    length,
    contact: 0,
    contacts: [],
    keys: [{ t: 0, model: dazed(S) }, { t: length - 0.25, model: S, dur: 0.2 }],
    spots: [{ t: 0, at }],
    adjust: (t, model) => body(model, { tip: model.body.tip + wobble(t), rack: model.body.rack + wobble(t - 0.05) * 0.5 }),
    scale: actor.scale,
    floor: () => at.y,
    emotes: [{ kind: "dizzy", t: 0, dur: length - 0.1 }],
    seed: actor.seed,
    from: actor.model,
    then: actor.then
  })
}

/**
 * A bump for failure: a charge at the target, the face meeting it with a bonk held three frames and shaken, the box
 * thrown back tumbling, landing on its edge and dropping onto its bottom, then dizzy.
 *
 * @stability unstable
 * @category moves
 * @since 0.1.0
 */
export const bounce = (actor: P.Actor, spec: Readonly<{ from: Point; target: P.Target; floor?: number | undefined }>): P.Move => {
  const { from, target } = spec
  const ground = spec.floor ?? from.y
  const U = P.unitOf(actor)
  const tempo = P.tempoOf(actor)
  const box = target.box
  const dir = dirOf(from.x, P.middleOf(box).x)
  const near = { x: dir > 0 ? box.x : box.x + box.width, y: P.middleOf(box).y }
  const toward = towardHeight(actor, dir, ground, near.y)
  const S = standing(actor, dir)
  const K = spotFor(actor, S, "face", toward, near, ground)
  const B = { x: K.x - dir * 1.5 * U, y: ground }
  const t0 = 0.3 * tempo.time
  const run = clamp(Math.abs(K.x - from.x) / (6 * U), 0.2, 0.5)
  const tc = t0 + run
  const air = 0.42
  const tb = tc + 0.03
  const tl = tb + air
  const td = tl + 0.2
  const dizzyFor = 1.4
  const length = td + dizzyFor + 0.2
  const knocked = (t: number): P.TargetPose => ({ ...P.rest(target.id, t, { x: dir > 0 ? box.x + box.width : box.x, y: near.y }), dx: dir * 0.04 * U * P.knock(t - tc), sx: 1 - 0.06 * P.press(t - tc, 0.06) })
  const wobble = wobbleOf(dizzyFor)
  return measured({
    name: "bounce",
    verb: "react",
    length,
    contact: tc,
    contacts: [{ t: tc, by: "face", target: target.id, at: near, kind: "bump", toward }],
    keys: [
      { t: 0, model: S },
      { t: 0.05, model: determined(body(squashed(S, 0.9), { rack: -dir * 0.15 })), dur: t0 - 0.05, ease: smooth },
      { t: t0, model: yell(body(stretched(S, 1.06), { rack: dir * 0.2 })), dur: 0.06 },
      { ...Time.arriving(tc, 0.001), model: scrunch(body(squashed(S, 0.88), { rack: -dir * 0.1 })) },
      { t: tb + air * 0.5, model: dazed(flaps(body(S, { tip: dir * 1.1, spin: -dir * 0.6 }), 1.2)), dur: air * 0.35 },
      { ...Time.arriving(tl, 0.001), model: dazed(flaps(squashed(body(S, { tip: dir * 0.45 }), 0.9), 0.6)) },
      { ...Time.arriving(td, 0.001), model: dazed(flaps(squashed(S, 0.8), 0)) },
      { t: td + 0.12, model: dazed(S), dur: 0.1 }
    ],
    spots: [{ t: 0, at: from }, { t: t0, at: K, dur: run, ease: P.fall }, { t: tb, at: B, dur: air, arc: 0.9 * U, ease: (p) => p }],
    adjust: (t, model) => (t > td + 0.2 ? body(model, { tip: model.body.tip + wobble(t - td - 0.2) }) : t > tl && t < td ? body(model, { tip: lerp(dir * 0.45, 0, P.fall(span(t, tl, td))) }) : model),
    pin: (t) => (t >= tc - 0.04 && t < tb ? { by: "face", at: P.posed(knocked(t), near), toward, axis: "x" } : undefined),
    scale: actor.scale,
    look: (t) => (t < tc ? near : undefined),
    floor: (t) => (t > tb && t < tl ? undefined : ground),
    targets: (t) => [knocked(t)],
    sparks: [
      { kind: "speed", t: t0, life: run, at: { x: lerp(from.x, K.x, 0.4), y: ground - heightOf(actor) * 0.5 }, size: 1.2 * U, angle: dir > 0 ? Math.PI : 0 },
      { kind: "burst", t: tc, life: 0.25, at: near, size: 0.9 * U },
      { kind: "word", t: tc, life: 0.6, at: { x: near.x - dir * 0.4 * U, y: near.y - 1.5 * U }, size: 0.55 * U, text: "BONK" },
      peanuts(tl, B, 0.8 * U),
      peanuts(td, B, 0.5 * U)
    ],
    emotes: [{ kind: "dizzy", t: td + 0.1, dur: dizzyFor }],
    freezes: [{ t: tc, hold: 0.1, shake: 2, kick: { x: -dir * 0.05 * U, y: 0 } }],
    seed: actor.seed,
    from: actor.model,
    then: actor.then
  })
}

/**
 * A reaction to what a page said: a cheer when it went through; when it did not, a bump into what refused it, or a
 * shrug when nothing did.
 *
 * @stability unstable
 * @category moves
 * @since 0.1.0
 */
export const react = (actor: P.Actor, spec: Readonly<{ at: Point; ok: boolean; target?: P.Target | undefined; dir?: number | undefined }>): P.Move =>
  spec.ok ? cheer(actor, spec) : spec.target === undefined ? shrug(actor, spec) : bounce(actor, { from: spec.at, target: spec.target })

// ---------------------------------------------------------------------------------------------- leave and arrive

/**
 * Leaving, shipped: a look up, a postmark thumped onto the box, held two frames, a grin, then a lean back and a slide
 * away along its floor gathering speed, the top lagging, the flaps fluttering, speed lines behind.
 *
 * @stability unstable
 * @category moves
 * @since 0.1.0
 */
export const ship = (actor: P.Actor, spec: Readonly<{ from: Point; to: Point }>): P.Move => {
  const { from, to } = spec
  const U = P.unitOf(actor)
  const tempo = P.tempoOf(actor)
  const dir = dirOf(from.x, to.x)
  const S = standing(actor, dir)
  const tc = 0.45 * tempo.time
  const ts = tc + 0.55 * tempo.time
  const go = 0.3 + Math.abs(to.x - from.x) / (22 * U)
  const length = ts + 0.12 + go
  const middle = P.toScene({ x: from.x, y: from.y, scale: actor.scale }, S, Layout.middleAt(S))
  const flutter = (t: number): number => (t > ts ? 0.35 + 0.3 * Math.sin(t * 40) : 0)
  return P.build({
    name: "ship",
    verb: "leave",
    length,
    contact: tc,
    contacts: [],
    keys: [
      { t: 0, model: S },
      { t: 0.08, model: curious(stretched(S, 1.03)), dur: 0.12 },
      { ...Time.arriving(tc, 0.001), model: scrunch(squashed(S, 0.84)) },
      { t: tc + 0.14, model: laughing(stretched(S, 1.05)), dur: 0.1 },
      { t: ts - 0.14, model: glad(body(squashed(S, 0.94), { rack: dir * 0.1 })), dur: 0.12 },
      { t: ts + 0.1, model: laughing(body(stretched(S, 1.03), { rack: -dir * 0.28 })), dur: 0.14 }
    ],
    spots: [{ t: 0, at: from }, { t: ts + 0.12, at: to, dur: go, ease: P.fall }],
    adjust: (t, model) => P.put(model, { "flaps.left.open": model.flaps.left.open + flutter(t), "flaps.right.open": model.flaps.right.open + flutter(t + 0.05) }),
    scale: actor.scale,
    floor: () => from.y,
    sparks: [
      { kind: "postmark", t: tc, life: ts - tc + 0.1, at: middle, size: 0.9 * U },
      { kind: "burst", t: tc, life: 0.16, at: { x: middle.x, y: middle.y - heightOf(actor) * 0.5 }, size: 0.7 * U },
      ...[0.25, 0.5, 0.75].map((k): P.Spark => ({ kind: "speed", t: ts + 0.12 + go * k * 0.8, life: 0.3, at: { x: lerp(from.x, to.x, P.fall(k * 0.8)) - dir * U, y: from.y - heightOf(actor) * 0.5 }, size: 1.3 * U, angle: dir > 0 ? Math.PI : 0 }))
    ],
    freezes: [{ t: tc, hold: 0.067, shake: 2 }],
    trail: [[ts + 0.12, length]],
    seed: actor.seed,
    from: actor.model,
    then: actor.then
  })
}

/**
 * Arriving, dropped in: from above the frame, falling faster, landing on its face flat, on an edge, or on a corner and
 * falling from it onto its bottom in a fifth of a second with a small skid; then rocking to rest.
 *
 * @stability unstable
 * @category moves
 * @since 0.1.0
 */
export const arrive = (actor: P.Actor, spec: Readonly<{ at: Point; land?: "face" | "edge" | "corner" | undefined; drop?: number | undefined; dir?: number | undefined }>): P.Move => {
  const { at } = spec
  const U = P.unitOf(actor)
  const dir = spec.dir ?? 1
  const land = spec.land ?? "corner"
  const S = standing(actor, dir)
  const drop = spec.drop ?? 3 * heightOf(actor)
  const fall = 0.42 * Math.sqrt(drop / (3 * heightOf(actor)))
  const tc = 0.05 + fall
  const lean = land === "corner" ? 0.55 : land === "edge" ? 0.22 : 0
  const td = tc + (land === "face" ? 0 : land === "corner" ? 0.2 : 0.13)
  const skid = land === "corner" ? 0.18 * U : 0
  const length = td + 0.9
  return P.build({
    name: "arrive",
    verb: "arrive",
    length,
    contact: tc,
    contacts: [{ t: tc, by: "bottom", target: "floor", at, kind: "land" }],
    keys: [
      { t: 0, model: alarmed(flaps(stretched(body(S, { tip: -dir * lean * 0.6 }), 1.1), 1.2)) },
      { t: 0.05, model: alarmed(flaps(stretched(body(S, { tip: -dir * lean }), 1.12), 1.6)), dur: fall * 0.8 },
      { ...Time.arriving(tc, 0.001), model: scrunch(flaps(squashed(body(S, { tip: -dir * lean }), land === "face" ? 0.7 : 0.88), 1.2)) },
      ...(land === "face" ? [] : [{ ...Time.arriving(td, 0.001), model: scrunch(flaps(squashed(S, 0.8), 0.6)) }]),
      { t: td + 0.12, model: glad(stretched(S, 1.06)), dur: 0.1 },
      { t: td + 0.3, model: glad(S), dur: 0.14 }
    ],
    spots: [{ t: 0, at: { x: at.x, y: at.y - drop } }, { t: 0.05, at, dur: fall, ease: P.fall }],
    adjust: (t, model) => (t > tc && t < td ? body(model, { tip: lerp(-dir * lean, 0, P.fall(span(t, tc, td))) }) : model),
    shift: (t) => ({ x: dir * skid * smooth(span(t, td, td + 0.15)), y: 0 }),
    scale: actor.scale,
    floor: (t) => (t < tc ? undefined : at.y),
    sparks: [
      { kind: "speed", t: 0.05, life: fall, at: { x: at.x, y: at.y - heightOf(actor) - 0.4 * U }, size: 1.2 * U, angle: -Math.PI / 2 },
      peanuts(tc, at, 0.8 * U),
      { kind: "word", t: tc, life: 0.55, at: { x: besideX(actor, actor.model, at.x, dir, 0.45 * U, "plop"), y: at.y - heightOf(actor) - 0.2 * U }, size: 0.45 * U, text: "plop" }
    ],
    freezes: [{ t: tc, hold: 0.067, shake: 2 }],
    settles: [{ t: td + 0.3, first: 0.07, toward: dir }],
    seed: actor.seed,
    from: actor.model,
    then: actor.then
  })
}

// ---------------------------------------------------------------------------------------------- props from inside

/**
 * A prop brought out of the box: a crouch, the flaps thrown open with a puff of packing peanuts, the prop rising out
 * of the opening past its top with a little overshoot, held up with a wobble, and lowered back in as the flaps shut.
 *
 * @stability unstable
 * @category moves
 * @since 0.1.0
 */
export const unbox = (actor: P.Actor, spec: Readonly<{ at: Point; prop: Props.Prop; hold?: number | undefined; dir?: number | undefined }>): P.Move => {
  const { at, prop } = spec
  const U = P.unitOf(actor)
  const tempo = P.tempoOf(actor)
  const S = standing(actor, spec.dir ?? 1)
  const to = 0.16 * tempo.time
  const open = to + 0.2 * tempo.time
  const up = open + 0.3 * tempo.time
  const down = up + (spec.hold ?? 0.9)
  const shut = down + 0.3 * tempo.time
  const length = shut + 0.4 * tempo.time
  const out = (t: number): number => Motion.backOut(span(t, open, up), 0.25) * (1 - smooth(span(t, down, shut - 0.06)))
  const top = P.toScene({ x: at.x, y: at.y, scale: actor.scale }, S, Layout.crownOf(S).top)
  return P.build({
    name: "unbox",
    verb: "show",
    length,
    contact: up,
    contacts: [],
    keys: [
      { t: 0, model: S },
      { t: 0.03, model: determined(flaps(squashed(S, 0.9), 0.3)), dur: to - 0.03, ease: smooth },
      { ...Time.arriving(open, 0.001), model: yell(flaps(stretched(S, 1.06), 2.3)) },
      { t: open + 0.12, model: glad(flaps(S, 2.1)), dur: 0.12 },
      { t: up, model: laughing(flaps(S, 2.2)), dur: 0.1 },
      { t: down, model: glad(flaps(S, 2.1)), dur: 0.12 },
      { ...Time.arriving(shut, 0.001), model: glad(flaps(squashed(S, 0.95), 0)) },
      { t: shut + 0.14, model: glad(S), dur: 0.12 }
    ],
    spots: [{ t: 0, at }],
    scale: actor.scale,
    floor: () => at.y,
    held: (t) => (t < open || t >= shut ? [] : [{ prop, out: out(t), scale: 1.35, angle: 0.12 * Math.sin(2 * Math.PI * 1.6 * (t - up)) * span(t, up, up + 0.2) }]),
    sparks: [peanuts(open, top, 0.8 * U), { kind: "burst", t: open, life: 0.2, at: top, size: 0.7 * U }],
    emotes: [{ kind: "sparkle", t: up, dur: 0.8 }],
    settles: [{ t: shut + 0.14, first: 0.04, toward: 1 }],
    seed: actor.seed,
    from: actor.model,
    then: actor.then
  })
}
