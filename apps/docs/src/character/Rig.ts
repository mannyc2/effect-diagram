/**
 * The character's rig (r10 §2, R-CHAR-44): the numbers its body is drawn from, and its face's. Its moods are poses
 * of the face (DESIGN-3 §4), named by it: each sets some of the face's fields, laid over the neutral face by the
 * Schema's own reducer (`Pose.resolve`). The state says which mood the face holds, and the face's layer blends to it.
 * Its body's poses, which a board poses it in (DESIGN-3 §10), are poses of the body's shape the same way, laid over
 * the body upright.
 */
import * as Mix from "effect-diagram/Mix"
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

/** The body's shape a pose sets: its squash along its axis (in degrees, blended the short way round) and its lean. */
export const BodyPose = Schema.Struct({
  squash: Schema.Finite,
  axis: Schema.Finite.annotate(Mix.angle),
  lean: Schema.Finite
})
export type BodyPose = typeof BodyPose.Type

export const bodyNames = ["rest", "tall", "squat", "leanLeft", "leanRight"] as const
export type BodyName = (typeof bodyNames)[number]

/** Upright: its squash along the vertical, none, and no lean. */
export const UPRIGHT: BodyPose = { squash: 0, axis: 90, lean: 0 }

/** How far a lean takes it over its feet, in degrees. */
const LEAN = 20

const bodyPose = (fields: Partial<BodyPose>): Pose.Pose<BodyPose> => Pose.make(UPRIGHT, fields)

/** Each of the body's poses: what it sets over the body upright. */
export const bodyPoses: Readonly<Record<BodyName, Pose.Pose<BodyPose>>> = {
  rest: Pose.empty(UPRIGHT),
  tall: bodyPose({ squash: 0.35 }),
  squat: bodyPose({ squash: -0.3 }),
  leanLeft: bodyPose({ lean: -LEAN }),
  leanRight: bodyPose({ lean: LEAN })
}

const bodyReducer = Pose.reducer(BodyPose)

/** The body's shape a pose gives: laid over the body upright. */
export const bodyOf = (name: BodyName): BodyPose => Pose.resolve(bodyReducer, UPRIGHT, [bodyPoses[name]])

/** A piece the body has split into: a dot. */
export interface Piece {
  readonly id: string
  readonly x: number
  readonly y: number
  readonly radius: number
}

/** What the body is drawn from: its shape's numbers (axis and lean in radians) and its face's. */
export interface Rig extends Face {
  readonly radius: number
  readonly squash: number
  readonly axis: number
  /** How far it leans over its feet: + takes its head to the right. */
  readonly lean: number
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
  lean: 0,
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
