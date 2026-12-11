/**
 * The kit's model, as its layout reads it: the build and the numbers together, each part's numbers in one record, and
 * every angle in radians. The geometry (shapes.ts, box.ts, face.ts) is the kit's, line by line, over this.
 *
 * A pose's numbers are any finite numbers, so the model reads each as far as it has a picture: an angle as itself,
 * within a turn; an opening (an eye's, the mouth's, a flap's), the lids, the tape's reach and a hand's size as shut,
 * in or gone past the edge where they are; a squash no flatter than a hundredth; and every other number within a
 * thousand, past any stage and short of where the arithmetic overflows. Inside the kit's ranges each is itself.
 */
import * as Number from "effect/Number"
import * as Body from "../Body.ts"

/** How far any number is drawn, either way: a thousand units is 80,000 px at size 1. */
const FAR = 1000

/** A number within a thousand. */
export const held = (value: number): number => Number.clamp(value, { minimum: -FAR, maximum: FAR })

/** A number with no picture under `minimum`, held there. */
export const atLeast = (value: number, minimum: number): number => Number.clamp(value, { minimum, maximum: FAR })

/** An angle in degrees, in radians and within a turn: any finite angle is one. */
export const turnOf = (degrees: number): number => Body.radians(Number.remainder(degrees, 360))

/** One hand, its turn in radians. */
export interface Hand {
  readonly x: number
  readonly y: number
  readonly turn: number
  readonly curl: number
  readonly point: number
  readonly thumb: number
  readonly front: number
  readonly scale: number
}

/** Parcel as the kit's layout reads it. */
export interface Model {
  readonly body: {
    readonly w: number
    readonly h: number
    readonly d: number
    readonly round: number
    readonly puff: number
    readonly size: number
    readonly yaw: number
    readonly pitch: number
    readonly lean: number
    readonly turn: number
    readonly nod: number
    readonly squash: number
    readonly hop: number
    readonly tip: number
    readonly rack: number
    readonly bulge: number
    readonly sag: number
    readonly spin: number
  }
  readonly dents: { readonly left: number; readonly right: number }
  readonly postage: { readonly kind: "label" | "stamp"; readonly tape: number }
  /** Each flap's open, in radians. */
  readonly flaps: { readonly left: number; readonly right: number }
  readonly tape: { readonly reach: number; readonly x: number; readonly y: number; readonly slack: number }
  readonly eyes: {
    readonly size: number
    readonly tall: number
    readonly apart: number
    readonly height: number
    readonly pupil: number
    readonly lid: number
    readonly gazeX: number
    readonly gazeY: number
    /** Each eye's open. */
    readonly left: number
    readonly right: number
  }
  readonly brows: {
    readonly length: number
    readonly weight: number
    readonly gap: number
    readonly angle: number
    /** Each brow's raise. */
    readonly left: number
    readonly right: number
  }
  readonly mouth: {
    readonly width: number
    readonly height: number
    readonly open: number
    readonly smile: number
    readonly round: number
    readonly wide: number
    readonly teeth: number
  }
  readonly hands: { readonly size: number; readonly spread: number; readonly left: Hand; readonly right: Hand }
  readonly beam: { readonly on: number; readonly x: number; readonly y: number; readonly spread: number }
}

/** A hand as drawn: its turn in radians, gone at a size of 0 or under. */
export const handOf = (hand: Body.Hand): Hand => ({
  x: held(hand.x),
  y: held(hand.y),
  turn: turnOf(hand.turn),
  curl: held(hand.curl),
  point: held(hand.point),
  thumb: held(hand.thumb),
  front: held(hand.front),
  scale: atLeast(hand.scale, 0)
})

/** The build and the numbers as the kit's model, each number as far as it has a picture. */
export const modelOf = (build: Body.Build, numbers: Body.Numbers): Model => {
  const { beam, body, brows, dents, eyes, flaps, mouth, tape } = numbers
  return {
    body: {
      ...build.body,
      yaw: Body.radians(build.body.yaw),
      pitch: Body.radians(build.body.pitch),
      lean: turnOf(body.lean),
      turn: turnOf(body.turn),
      nod: turnOf(body.nod),
      squash: atLeast(body.squash, 0.01),
      hop: held(body.hop),
      tip: turnOf(body.tip),
      rack: held(body.rack),
      bulge: held(body.bulge),
      sag: held(body.sag),
      spin: turnOf(body.spin)
    },
    dents: { left: held(dents.left), right: held(dents.right) },
    postage: build.postage,
    flaps: { left: turnOf(atLeast(flaps.left.open, 0)), right: turnOf(atLeast(flaps.right.open, 0)) },
    tape: { reach: atLeast(tape.reach, 0), x: held(tape.x), y: held(tape.y), slack: held(tape.slack) },
    eyes: {
      ...build.eyes,
      lid: Number.clamp(eyes.lid, { minimum: 0, maximum: 1 }),
      gazeX: held(eyes.gazeX),
      gazeY: held(eyes.gazeY),
      left: atLeast(eyes.left.open, 0),
      right: atLeast(eyes.right.open, 0)
    },
    brows: { ...build.brows, angle: held(brows.angle), left: held(brows.left.raise), right: held(brows.right.raise) },
    mouth: {
      ...build.mouth,
      open: atLeast(mouth.open, 0),
      smile: held(mouth.smile),
      round: held(mouth.round),
      wide: held(mouth.wide),
      teeth: held(mouth.teeth)
    },
    hands: { ...build.hands, left: handOf(numbers.hands.left), right: handOf(numbers.hands.right) },
    beam: { on: held(beam.on), x: held(beam.x), y: held(beam.y), spread: held(beam.spread) }
  }
}
