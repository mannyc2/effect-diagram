/**
 * Poses in layers: the body, the eyes, the mouth, and the top flaps, which Parcel gestures with, as he has no hands.
 * A pose names the layer it works on and the numbers it sets there. Applied, it first puts every number of its layer
 * back at rest, so it replaces the pose before it on that layer and leaves the other layers alone. An attitude works
 * on every layer: it mixes one pose of each, as the engine's `feel(name, [move, eyes, mouth])` does.
 *
 * A flap pose may swing a flap as well as hold it, as a wave and a clap do: `Motion.swing`, and `Motion.idle` with it,
 * rock it at a time, so a page that holds the pose and idles sees the wave move.
 *
 * @since 0.1.0
 */
import { Drag } from "../../src/drag/index.ts"
import * as Rig from "./Rig.ts"

/**
 * A pose: its name, the layer it works on, and the numbers it sets, by key. An attitude, on every layer, gives the
 * poses it mixes instead.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Pose =
  | Readonly<{ name: string; layer: Rig.Layer; values: Readonly<Record<string, number>> }>
  | Readonly<{ name: string; layer: "all"; mix: ReadonlyArray<string> }>

/** One flap's numbers: how far open it is held, and how far it swings there. */
type FlapValues = Readonly<{ open?: number; swing?: number }>

/** The flaps' numbers by side, a side left out shut and still. */
const sides = (values: Readonly<{ left?: FlapValues; right?: FlapValues }>): Readonly<Record<string, number>> =>
  Object.fromEntries((["left", "right"] as const).flatMap((side) => Object.entries(values[side] ?? {}).map(([key, value]) => [`flaps.${side}.${key}`, value])))

const both = (key: string, value: number): Readonly<Record<string, number>> => ({ [key.replace("*", "left")]: value, [key.replace("*", "right")]: value })

const on = (layer: Rig.Layer) => (name: string, values: Readonly<Record<string, number>> = {}): Pose => ({ name, layer, values })

const body = on("body")
const eyes = on("eyes")
const mouth = on("mouth")
const flaps = on("flaps")
const feel = (name: string, mix: readonly [body: string, eyes: string, mouth: string, flaps: string]): Pose => ({ name, layer: "all", mix })

const LIST: ReadonlyArray<Pose> = [
  body("neutral"),
  body("lean-in", { "body.nod": 0.18, "body.squash": 0.97 }),
  body("lean-back", { "body.nod": -0.12, "body.squash": 1.04 }),
  body("slump", { "body.squash": 0.88, "body.nod": 0.22, "body.lean": 0.05 }),
  body("chest-out", { "body.squash": 1.07, "body.nod": -0.1 }),
  body("tilt", { "body.lean": 0.13 }),
  body("hop", { "body.hop": 0.28, "body.squash": 1.06 }),
  body("turn-away", { "body.turn": 0.4, "body.lean": -0.05 }),

  eyes("eyes-rest"),
  eyes("eyes-wide", { ...both("eyes.*.open", 1.15), ...both("brows.*.raise", 0.65) }),
  eyes("eyes-sleepy", { ...both("eyes.*.open", 0.32), ...both("brows.*.raise", -0.25), "eyes.gazeY": -0.3 }),
  eyes("eyes-suspicious", { "eyes.left.open": 0.42, "eyes.right.open": 0.85, "brows.angle": -0.45, "brows.right.raise": 0.35, "eyes.gazeX": 0.7 }),
  eyes("eyes-wink", { "eyes.right.open": 0.04, "brows.right.raise": -0.3, "brows.left.raise": 0.25 }),
  eyes("eyes-shut", both("eyes.*.open", 0.04)),
  eyes("eyes-up", { "eyes.gazeY": 0.9, "eyes.gazeX": 0.45, ...both("brows.*.raise", 0.3), "brows.left.raise": 0.45 }),
  eyes("eyes-sad", { "brows.angle": 0.75, ...both("eyes.*.open", 0.85), "eyes.gazeY": -0.55 }),
  eyes("eyes-cross", { "brows.angle": -0.85, ...both("brows.*.raise", -0.3), ...both("eyes.*.open", 0.8) }),
  eyes("eyes-aside", { "eyes.gazeX": -0.95, "brows.left.raise": 0.2 }),

  mouth("mouth-rest"),
  mouth("smile", { "mouth.smile": 0.8 }),
  mouth("grin", { "mouth.smile": 1, "mouth.open": 0.35 }),
  mouth("gasp", { "mouth.open": 0.9, "mouth.round": 0.9, "mouth.smile": 0 }),
  mouth("frown", { "mouth.smile": -0.75 }),
  mouth("flat", { "mouth.smile": 0 }),
  mouth("oh", { "mouth.open": 0.45, "mouth.round": 1, "mouth.smile": 0 }),
  mouth("laugh", { "mouth.open": 0.75, "mouth.smile": 1 }),
  mouth("hmm", { "mouth.smile": -0.25, "mouth.round": 0.35 }),

  // The flaps, each an angle on its hinge, 0 shut, a quarter turn straight up and toward flat out past it, and a swing
  // either side of it. The right flap is on the side Parcel turns to the eye, so a one-flap gesture uses it.
  flaps("flaps-shut"),
  // One flap up past straight and rocking, as a hand waves over a head.
  flaps("wave", sides({ right: { open: 1.95, swing: 0.35 } })),
  // One flap lifted halfway and held, the lid raised on a thought, as a hand goes to a chin.
  flaps("ponder", sides({ right: { open: 0.95 } })),
  // Both flaps up in a V, pumping a little: arms up.
  flaps("hooray", { ...both("flaps.*.open", 1.8), ...both("flaps.*.swing", 0.15) }),
  // Both flaps sprung straight up and stiff, as a fright stands hair on end.
  flaps("startle", both("flaps.*.open", 1.4)),
  // Both flaps flopped out flat to the sides: palms up, who knows.
  flaps("shrug", both("flaps.*.open", 2.6)),
  // One flap held out level toward the way it means.
  flaps("point", sides({ right: { open: 2.45 } })),
  // One flap straight up and still, the thumbs-up a box can give.
  flaps("flap-up", sides({ right: { open: 1.57 } })),
  // One flap cracked open, the box watching from under its lid.
  flaps("peek", sides({ right: { open: 0.3 } })),
  // Both flaps sagging ajar, as heavy lids do.
  flaps("slack", both("flaps.*.open", 0.3)),
  // Both flaps thrown back wide, as elbows go out on the hips.
  flaps("akimbo", both("flaps.*.open", 2.2)),
  // Both flaps slapping shut on the top and up again, as hands clap.
  flaps("clap", { ...both("flaps.*.open", 0.55), ...both("flaps.*.swing", 0.6) }),

  feel("at-ease", ["neutral", "eyes-rest", "mouth-rest", "flaps-shut"]),
  feel("hello", ["tilt", "eyes-rest", "smile", "wave"]),
  feel("thinking", ["tilt", "eyes-up", "hmm", "ponder"]),
  feel("delighted", ["hop", "eyes-wide", "laugh", "hooray"]),
  feel("alarmed", ["lean-back", "eyes-wide", "gasp", "startle"]),
  feel("dunno", ["tilt", "eyes-aside", "flat", "shrug"]),
  feel("you", ["lean-in", "eyes-rest", "smile", "point"]),
  feel("approved", ["chest-out", "eyes-wink", "grin", "flap-up"]),
  feel("sulking", ["slump", "eyes-sad", "frown", "flaps-shut"]),
  feel("suspicious", ["turn-away", "eyes-suspicious", "hmm", "peek"]),
  feel("sleepy", ["slump", "eyes-sleepy", "oh", "slack"]),
  feel("proud", ["chest-out", "eyes-rest", "smile", "akimbo"])
]

/**
 * Every pose by its name.
 *
 * @stability unstable
 * @category constants
 * @since 0.1.0
 */
export const POSES: Readonly<Record<string, Pose>> = Object.fromEntries(LIST.map((pose) => [pose.name, pose]))

/**
 * The poses' names on each layer, and the attitudes, in the order the Poses tab shows them.
 *
 * @stability unstable
 * @category constants
 * @since 0.1.0
 */
export const GROUPS: Readonly<Record<Rig.Layer | "all", ReadonlyArray<string>>> = {
  all: LIST.filter((pose) => pose.layer === "all").map((pose) => pose.name),
  body: LIST.filter((pose) => pose.layer === "body").map((pose) => pose.name),
  eyes: LIST.filter((pose) => pose.layer === "eyes").map((pose) => pose.name),
  mouth: LIST.filter((pose) => pose.layer === "mouth").map((pose) => pose.name),
  flaps: LIST.filter((pose) => pose.layer === "flaps").map((pose) => pose.name)
}

const restOn = (model: Rig.Model, keep: (row: Rig.Posed) => boolean): Rig.Model =>
  Rig.POSE.filter(keep).reduce((out, row) => Drag.setAt(out, Rig.pathOf(row.key), row.rest), model)

const written = (model: Rig.Model, values: Readonly<Record<string, number>>, keep: (key: string) => boolean = () => true): Rig.Model =>
  Object.entries(values).reduce((out, [key, value]) => (keep(key) ? Drag.setAt(out, Rig.pathOf(key), value) : out), model)

/**
 * The model in a pose: its layer put back at rest, then the pose's numbers written. An attitude applies each pose it
 * mixes in turn. A name no pose has leaves the model as it is.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const apply = (model: Rig.Model, name: string): Rig.Model => {
  const pose = POSES[name]
  if (pose === undefined) return model
  if (pose.layer === "all") return pose.mix.reduce(apply, model)
  return written(restOn(model, (row) => row.layer === pose.layer), pose.values)
}

const SWAPS: ReadonlyArray<readonly [string, string]> = [
  ["flaps.left.", "flaps.right."],
  ["hands.left.", "hands.right."],
  ["eyes.left.", "eyes.right."],
  ["brows.left.", "brows.right."]
]

const NEGATED = new Set(["body.lean", "body.turn", "body.tip", "eyes.gazeX"])

/**
 * A pose's numbers mirrored left to right, as the engine's `swapLR` does: each side's keys swapped, and a lean, a
 * turn and a look across turned the other way.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const mirror = (values: Readonly<Record<string, number>>): Readonly<Record<string, number>> =>
  Object.fromEntries(
    Object.entries(values).map(([key, value]) => {
      const swap = SWAPS.find(([left, right]) => key.startsWith(left) || key.startsWith(right))
      const mirrored = swap === undefined ? key : key.startsWith(swap[0]) ? swap[1] + key.slice(swap[0].length) : swap[0] + key.slice(swap[1].length)
      return [mirrored, NEGATED.has(key) ? -value : value]
    })
  )

/**
 * One flap put in a flaps pose, the other left as it is. A pose that moves only the other flap is mirrored first, so
 * either flap can wave; one that moves both gives this flap its own side's numbers.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const flapTo = (model: Rig.Model, side: "left" | "right", name: string): Rig.Model => {
  const pose = POSES[name]
  if (pose === undefined || pose.layer !== "flaps") return model
  const prefix = `flaps.${side}.`
  const own = Object.keys(pose.values).some((key) => key.startsWith(prefix)) ? pose.values : mirror(pose.values)
  return written(restOn(model, (row) => row.key.startsWith(prefix)), own, (key) => key.startsWith(prefix))
}
