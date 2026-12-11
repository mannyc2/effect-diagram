/**
 * The character's rig (r10 §2, R-CHAR-44): the numbers its body is drawn from, and its face's. Its moods are poses
 * of the face (DESIGN-3 §4), named by it: each sets some of the face's fields, laid over the neutral face by the
 * Schema's own reducer (`Pose.resolve`). The state says which mood the face holds, and the face's layer blends to it.
 */
import * as Pose from "effect-diagram/Pose"
import * as Schema from "effect/Schema"

/** The face's numbers: lids shut 0 to 1, brows lifted and tilted, the mouth's opening, curve and width. */
export const Face = Schema.Struct({
  lid: Schema.Finite,
  brows: Schema.Struct({ lift: Schema.Finite, tilt: Schema.Finite }),
  mouth: Schema.Struct({ open: Schema.Finite, curve: Schema.Finite, width: Schema.Finite })
})
export type Face = typeof Face.Type

export const moods = ["neutral", "happy", "curious", "unsure", "oops"] as const
export type Mood = (typeof moods)[number]

/** The neutral face: eyes open, a small smile. */
export const NEUTRAL: Face = { lid: 0, brows: { lift: 0, tilt: 0 }, mouth: { open: 0, curve: 0.2, width: 0.5 } }

const pose = (fields: Partial<Face>): Pose.Pose<Face> => Pose.make(NEUTRAL, fields)

/** Each mood as a pose of the face: what it sets over the neutral one. */
export const poses: Readonly<Record<Mood, Pose.Pose<Face>>> = {
  neutral: Pose.empty(NEUTRAL),
  happy: pose({ lid: 0.15, brows: { lift: 0.35, tilt: 0 }, mouth: { open: 0.25, curve: 0.9, width: 0.7 } }),
  curious: pose({ brows: { lift: 0.6, tilt: 0.45 }, mouth: { open: 0.15, curve: 0, width: 0.3 } }),
  unsure: pose({ lid: 0.25, brows: { lift: 0.2, tilt: -0.5 }, mouth: { open: 0, curve: -0.3, width: 0.45 } }),
  oops: pose({ brows: { lift: 0.9, tilt: 0.2 }, mouth: { open: 0.7, curve: -0.2, width: 0.35 } })
}

const reducer = Pose.reducer(Face)

/** The face a mood gives: its pose laid over the neutral face. */
export const faceOf = (mood: Mood): Face => Pose.resolve(reducer, NEUTRAL, [poses[mood]])

/** A piece the body has split into: a dot. */
export interface Piece {
  readonly id: string
  readonly x: number
  readonly y: number
  readonly radius: number
}

/** What the body is drawn from: its shape's numbers (axis in radians) and its face's. */
export interface Rig extends Face {
  readonly radius: number
  readonly squash: number
  readonly axis: number
  /** 1: the cross axis scales by the inverse, so the drawn area stays the same. */
  readonly keepArea: number
  /** 0 a dot; more, a capsule from tail to head; past `LINE` radii, a line of varying width. */
  readonly length: number
  readonly thinning: number
  /** 0 a round head, 1 an arrowhead. */
  readonly arrow: number
  readonly look: { readonly x: number; readonly y: number }
  readonly pieces: ReadonlyArray<Piece>
}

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
  ...NEUTRAL,
  pieces: []
}

/** Past this length (in radii) the body is drawn as a stroke whose width varies along its path (R-CHAR-13). */
export const LINE = 3
