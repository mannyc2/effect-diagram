/**
 * Time as a remap, for a motion that is a pure function of its own time: freezes that hold the whole picture still
 * on a hit and then go on, the shake and the kick each dies away over, times that snap to the points they are a hair
 * from, keys that arrive on their time, and beats planned back from the moments they touch. A time here is any unit
 * the caller keeps, an act's seconds or a score's milliseconds, so long as all of one call's are the same.
 *
 * @since 0.1.0
 */
import { Schema } from "effect"
import { Point as PointSchema } from "../../internal/score/Schemas.ts"
import type { Point } from "../../model/Mark.ts"
import * as Problem from "../../model/Problem.ts"

/**
 * A freeze: from `t` of the motion's own time, the whole picture held still for `hold`, shaken `shake` pixels and the
 * moving part kicked by `kick`, both dying away over the hold, as Sakurai's hit-stop and Vlambeer's screenshake do.
 *
 * @stability unstable
 * @category schemas
 * @since 0.1.0
 */
export const Freeze = Schema.Struct({
  t: Schema.Finite.annotate({ description: "When it holds, in the motion's own time" }),
  hold: Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0)).annotate({ description: "How long it holds" }),
  shake: Schema.optional(Schema.Finite.annotate({ description: "How far the picture shakes, in pixels; 2 where none is given" })),
  kick: Schema.optional(PointSchema.annotate({ description: "How far the moving part is kicked back off what it hit, in pixels" }))
}).annotate({ title: "Freeze", description: "The whole picture held still on a hit, shaken, and the moving part kicked back" })

/**
 * A freeze.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Freeze = typeof Freeze.Type

/**
 * Freezes as a remap of time: the motion's own time at a time of the scene (`own`), still through each hold; a time of
 * its own in the scene's, later by every hold that starts before it (`scene`); and the shake and the kick at a time of
 * the scene, each zero outside a hold.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Remap = Readonly<{
  own: (scene: number) => number
  scene: (own: number) => number
  shaken: (scene: number) => Readonly<{ shake: Point; kick: Point }>
}>

const ZERO: Point = { x: 0, y: 0 }

/**
 * The remap freezes make. A freeze's own time is its first frame of the scene: the frame of a hit is the first of its
 * hold, and the shake is a drop and a recover then a little to the side, never random, so a time gives one frame.
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const frozen = (freezes: ReadonlyArray<Freeze>): Remap => {
  const sorted = [...freezes].sort((a, b) => a.t - b.t)
  /** Each freeze with when it starts in the scene: its own time and every hold before it. */
  const starts = sorted.reduce<ReadonlyArray<readonly [Freeze, number]>>((out, freeze) => {
    const last = out[out.length - 1]
    return [...out, [freeze, freeze.t + (last === undefined ? 0 : last[1] - last[0].t + last[0].hold)]]
  }, [])
  const inHold = (scene: number): readonly [Freeze, number] | undefined => starts.find(([freeze, start]) => scene >= start && scene < start + freeze.hold)
  return {
    own: (scene) => {
      const held = inHold(scene)
      if (held !== undefined) return held[0].t
      const before = starts.filter(([freeze, start]) => scene >= start + freeze.hold)
      return scene - before.reduce((sum, [freeze]) => sum + freeze.hold, 0)
    },
    // A hair before a freeze is before it: a sum of times lands a contact a hair off, and its frame is the hold's first.
    scene: (own) => own + sorted.filter((freeze) => freeze.t < own - 1e-9).reduce((sum, freeze) => sum + freeze.hold, 0),
    shaken: (scene) => {
      const held = inHold(scene)
      if (held === undefined) return { shake: ZERO, kick: ZERO }
      const [freeze, start] = held
      const u = (scene - start) / freeze.hold
      const k = 1 - u
      const amount = freeze.shake ?? 2
      const lift = Math.sin(Math.PI * Math.min(1, u * 1.4))
      const kick = freeze.kick ?? ZERO
      return {
        shake: { x: amount * 0.5 * Math.sin(u * 3 * Math.PI) * k, y: amount * Math.sin(u * 2 * Math.PI) * k },
        kick: { x: kick.x * lift, y: kick.y * lift }
      }
    }
  }
}

/**
 * How near a time is to a point to be on it, in the caller's unit: a sum of times lands a hair from where it was
 * meant to.
 *
 * @stability unstable
 * @category constants
 * @since 0.1.0
 */
export const NEAR = 1e-9

/**
 * A time snapped to the first point it is within `near` of, or as it is: so a frame meant for a contact, reached by a
 * sum of times, is the contact's.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const snap = (t: number, points: ReadonlyArray<number>, near: number = NEAR): number => points.find((point) => Math.abs(point - t) < near) ?? t

/**
 * A key that arrives on its time rather than starts at it: it starts `length` before `t` and ends on it, so the frame
 * of a contact is the pose the key brings, and a freeze on it holds that pose, not the one before.
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const arriving = (t: number, length: number): Readonly<{ t: number; dur: number }> => ({ t: t - length, dur: length })

/** A time to a thousandth, as a problem says it. */
const round = (value: number): number => Math.round(value * 1000) / 1000

/**
 * A beat of a plan: its name, how long it is, and when its main touch comes, from its start.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Beat = Readonly<{ name: string; length: number; contact: number }>

/**
 * Beats planned back from the moments they touch: each starts so its main touch lands on its time, `at`, and none
 * before `from`. A beat that would start before the one before it ends, or before `from`, is a problem at its place in
 * the list, its fix the time its touch can land at; the starts go on as planned, so a caller sees every problem at
 * once.
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const plan = (beats: ReadonlyArray<Beat & Readonly<{ at: number }>>, from: number = 0): Readonly<{ starts: ReadonlyArray<number>; problems: ReadonlyArray<Problem.Problem> }> => {
  const starts = beats.map((beat) => beat.at - beat.contact)
  const problems = beats.flatMap((beat, index): ReadonlyArray<Problem.Problem> => {
    const start = starts[index] ?? 0
    const before = index === 0 ? undefined : beats[index - 1]
    const free = before === undefined ? from : (starts[index - 1] ?? 0) + before.length
    if (start >= free - NEAR) return []
    const earliest = free + beat.contact
    return [
      Problem.make({
        code: "beat-too-soon",
        path: `/${index}/at`,
        what: before === undefined ? `${beat.name} would start ${round(free - start)} before the plan does.` : `${beat.name} would start ${round(free - start)} before ${before.name} ends.`,
        why: `Its touch comes ${round(beat.contact)} after it starts, so it lands no sooner than ${round(earliest)}.`,
        fix: `Land it at ${round(earliest)} or later, or give ${before === undefined ? "the plan" : before.name} less time.`,
        change: { op: "replace", path: `/${index}/at`, value: round(earliest) }
      })
    ]
  })
  return { starts, problems }
}

