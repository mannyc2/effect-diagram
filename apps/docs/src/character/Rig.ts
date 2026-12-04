/**
 * The character's rig as data (r10 §2, R-CHAR-44): its shape as numbers with ranges and rest values. A pose is a
 * partial rig. Position and velocity on the page belong to the performer, not the rig. One rig drives both looks,
 * and tests, tours and the performer all read the same values.
 *
 * Poses come in three layers, blended by weight so a frown can sit on a hop: the body (the verb's pose over time),
 * the face (a mood, blinks, where it looks) and the mouth (speech). Moods are named face poses.
 */
import * as Schema from "effect/Schema"

const Unit = Schema.Finite.check(Schema.isBetween({ minimum: -1, maximum: 1 }))
const Share = Schema.Finite.check(Schema.isBetween({ minimum: 0, maximum: 1 }))
const Px = Schema.Finite.check(Schema.isBetween({ minimum: 0, maximum: 4000 }))

export const Piece = Schema.Struct({ id: Schema.String, x: Schema.Finite, y: Schema.Finite, radius: Px })
export type Piece = typeof Piece.Type

export const Rig = Schema.Struct({
  /** Body radius at rest, in px. */
  radius: Px,
  /** + stretches along `axis`, - squashes. */
  squash: Unit,
  /** Radians. */
  axis: Schema.Finite,
  /** 1: the cross axis scales by the inverse, so the drawn area stays the same. */
  keepArea: Share,
  /** 0 a dot; more, a capsule from tail to head; past `LINE` it is drawn as a line of varying width. */
  length: Px,
  /** How much the tail thins as the body stretches. */
  thinning: Share,
  /** 0 a round head, 1 an arrowhead. */
  arrow: Share,
  look: Schema.Struct({ x: Unit, y: Unit }),
  /** 0 open, 1 shut. */
  lid: Share,
  brows: Schema.Struct({ lift: Unit, tilt: Unit }),
  mouth: Schema.Struct({ open: Share, curve: Unit, width: Share }),
  pieces: Schema.Array(Piece).check(Schema.isMaxLength(12))
})
export type Rig = typeof Rig.Type

/** At rest: 36 px across, round, eyes open, a small smile. */
export const REST: Rig = {
  radius: 18,
  squash: 0,
  axis: 0,
  keepArea: 1,
  length: 0,
  thinning: 0.35,
  arrow: 0,
  look: { x: 0, y: 0 },
  lid: 0,
  brows: { lift: 0, tilt: 0 },
  mouth: { open: 0, curve: 0.2, width: 0.5 },
  pieces: []
}

/** Past this length (in radii) the body is drawn as a stroke whose width varies along its path (R-CHAR-13). */
export const LINE = 3

export const moods = ["neutral", "happy", "curious", "unsure", "oops"] as const
export type Mood = (typeof moods)[number]

/** The face fields a mood sets. */
export interface Face {
  readonly lid: number
  readonly brows: { readonly lift: number; readonly tilt: number }
  readonly mouth: { readonly open: number; readonly curve: number; readonly width: number }
}

/** Moods as named face poses. */
export const faces: Readonly<Record<Mood, Face>> = {
  neutral: { lid: 0, brows: { lift: 0, tilt: 0 }, mouth: { open: 0, curve: 0.2, width: 0.5 } },
  happy: { lid: 0.15, brows: { lift: 0.35, tilt: 0 }, mouth: { open: 0.25, curve: 0.9, width: 0.7 } },
  curious: { lid: 0, brows: { lift: 0.6, tilt: 0.45 }, mouth: { open: 0.15, curve: 0, width: 0.3 } },
  unsure: { lid: 0.25, brows: { lift: 0.2, tilt: -0.5 }, mouth: { open: 0, curve: -0.3, width: 0.45 } },
  oops: { lid: 0, brows: { lift: 0.9, tilt: 0.2 }, mouth: { open: 0.7, curve: -0.2, width: 0.35 } }
}

/** A partial rig a layer sets: any number field, and the nested face fields. */
export interface Pose {
  readonly radius?: number
  readonly squash?: number
  readonly axis?: number
  readonly keepArea?: number
  readonly length?: number
  readonly thinning?: number
  readonly arrow?: number
  readonly look?: { readonly x: number; readonly y: number }
  readonly lid?: number
  readonly brows?: { readonly lift: number; readonly tilt: number }
  readonly mouth?: { readonly open: number; readonly curve: number; readonly width: number }
  readonly pieces?: ReadonlyArray<Piece>
}

/** One layer of a frame: a pose and how much of it shows, 0 to 1. */
export interface Layer {
  readonly pose: Pose
  readonly weight: number
}

const mix = (
  base: number,
  to: number | undefined,
  w: number
): number => (to === undefined ? base : base + (to - base) * w)
const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v)

/**
 * Layers over a base, in order (body, then face, then mouth): each number moves from what the layers below left
 * toward the layer's value by its weight. Pieces come from the last layer that names them. Ranges are clamped, so
 * a blend is always a rig the Schema accepts.
 */
export const blend = (base: Rig, layers: ReadonlyArray<Layer>): Rig => {
  let r = base
  for (const { pose: p, weight } of layers) {
    const w = clamp(weight, 0, 1)
    if (w === 0) continue
    r = {
      radius: mix(r.radius, p.radius, w),
      squash: mix(r.squash, p.squash, w),
      axis: p.axis === undefined ? r.axis : p.axis,
      keepArea: mix(r.keepArea, p.keepArea, w),
      length: mix(r.length, p.length, w),
      thinning: mix(r.thinning, p.thinning, w),
      arrow: mix(r.arrow, p.arrow, w),
      look: { x: mix(r.look.x, p.look?.x, w), y: mix(r.look.y, p.look?.y, w) },
      lid: mix(r.lid, p.lid, w),
      brows: { lift: mix(r.brows.lift, p.brows?.lift, w), tilt: mix(r.brows.tilt, p.brows?.tilt, w) },
      mouth: {
        open: mix(r.mouth.open, p.mouth?.open, w),
        curve: mix(r.mouth.curve, p.mouth?.curve, w),
        width: mix(r.mouth.width, p.mouth?.width, w)
      },
      pieces: p.pieces ?? r.pieces
    }
  }
  return {
    ...r,
    radius: clamp(r.radius, 0, 4000),
    squash: clamp(r.squash, -1, 1),
    keepArea: clamp(r.keepArea, 0, 1),
    length: clamp(r.length, 0, 4000),
    thinning: clamp(r.thinning, 0, 1),
    arrow: clamp(r.arrow, 0, 1),
    look: { x: clamp(r.look.x, -1, 1), y: clamp(r.look.y, -1, 1) },
    lid: clamp(r.lid, 0, 1),
    brows: { lift: clamp(r.brows.lift, -1, 1), tilt: clamp(r.brows.tilt, -1, 1) },
    mouth: { open: clamp(r.mouth.open, 0, 1), curve: clamp(r.mouth.curve, -1, 1), width: clamp(r.mouth.width, 0, 1) }
  }
}

/** A mood as a face layer. */
export const moodLayer = (mood: Mood, weight = 1): Layer => ({ pose: faces[mood], weight })

/**
 * A blink as a face layer at time `t` ms of a hold: shut for 120 ms every `every` ms, phase-shifted by `seed`, so
 * the same hold blinks the same way every time (no clock, no randomness).
 */
export const blinkLayer = (t: number, every = 3200, seed = 0): Layer => {
  const at = (t + seed * 977) % every
  const w = at < 60 ? at / 60 : at < 120 ? (120 - at) / 60 : 0
  return { pose: { lid: 1 }, weight: w }
}

/** Speech as a mouth layer: the mouth opens and closes about five times a second while `t` runs. */
export const talkLayer = (t: number, until: number): Layer => {
  if (t < 0 || t >= until) return { pose: {}, weight: 0 }
  const open = 0.25 + 0.35 * Math.abs(Math.sin((t / 1000) * Math.PI * 5))
  return { pose: { mouth: { open, curve: 0.3, width: 0.55 } }, weight: Math.min(1, t / 80, (until - t) / 80) }
}

const decode = Schema.decodeUnknownExit(Rig)

/** Whether a value is a rig the Schema accepts (tests check every blended frame). */
export const isRig = (u: unknown): boolean => decode(u)._tag === "Success"
