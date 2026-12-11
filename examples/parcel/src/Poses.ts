/**
 * Parcel's poses (DESIGN-3 §4): named partial rigs on its four layers, the kit's (body, eyes, mouth, hands), and its
 * attitudes, one pose of each layer and perhaps a number of their own. A layer's pose puts that layer's numbers back
 * at rest and sets its own; an attitude sets all four. A state's numbers are the rest with each layer's pose laid over
 * it, by the library's `Pose`, over a flat view of Parcel's numbers (a field a dotted key). The names and numbers are
 * the deleted kit's table, which the spike drew hero-v3 with, its angles turned into degrees; the library has no
 * list of poses.
 *
 * @since 0.1.0
 */
import * as Pose from "effect-diagram/Pose"
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import * as Body from "./Body.ts"

/** Parcel's numbers as dotted keys. */
export type Flat = Readonly<Record<string, number>>

/** The numbers as dotted keys: `body.lean` for `body: { lean }`. */
export const flatten = (numbers: unknown, key = ""): Flat =>
  Predicate.isObject(numbers)
    ? Object.assign({}, ...Array.map(Record.toEntries(numbers), ([k, v]) => flatten(v, key === "" ? k : `${key}.${k}`)))
    : typeof numbers === "number"
    ? { [key]: numbers }
    : {}

/** A tree with the leaf at `path` replaced. */
const putAt = (at: unknown, path: ReadonlyArray<string>, value: number): unknown => {
  const [head, ...rest] = path
  if (head === undefined) return value
  if (!Predicate.isObject(at)) return at
  return { ...at, [head]: putAt(Option.getOrUndefined(Record.get(at, head)), rest, value) }
}

/** The numbers with the dotted keys' values put in place. */
export const unflatten = (numbers: Body.Numbers, flat: Flat): Body.Numbers =>
  // oxlint-disable-next-line typescript/consistent-type-assertions -- the numbers' own tree with leaves replaced at keys read off it
  Array.reduce(Record.toEntries(flat), numbers as unknown, (out, [key, value]) =>
    putAt(out, String.split(key, "."), value)) as Body.Numbers

/** The rest, flat. */
const REST: Flat = /*#__PURE__*/ flatten(Body.rest)

/** The flat numbers' Schema, whose reducer lays a pose: a set number replaces the one under it. */
const reducing = () => Pose.reducer(Schema.Struct(Record.map(REST, () => Schema.Finite)))
const reducer = /*#__PURE__*/ reducing()

/** The kit's layers, and which numbers each holds, by the start of their keys. */
export const LAYERS = ["body", "eyes", "mouth", "hands"] as const
export type Layer = (typeof LAYERS)[number]
const OWNS: Readonly<Record<Layer, ReadonlyArray<string>>> = {
  body: ["body.", "dents.", "flaps.", "tape.", "beam."],
  eyes: ["eyes.", "brows."],
  mouth: ["mouth."],
  hands: ["hands."]
}
const onLayer = (layer: Layer) => (key: string): boolean =>
  Array.some(OWNS[layer], (prefix) => String.startsWith(prefix)(key))

/** The kit's angles, radians there: a pose's value at one of these keys is turned into degrees. */
const ANGLES = /^(body\.(lean|turn|nod|tip|spin)|hands\.(left|right)\.turn|flaps\.(left|right)\.open)$/
const inDegrees = (values: Flat): Flat => Record.map(values, (v, key) => (ANGLES.test(key) ? Body.degrees(v) : v))

const both = (key: string, value: number): Flat => ({
  [String.replace("*", "left")(key)]: value,
  [String.replace("*", "right")(key)]: value
})
const hands = (sides: { readonly left?: Flat; readonly right?: Flat }): Flat =>
  Object.assign(
    {},
    ...Array.flatMap(["left", "right"] as const, (side) =>
      Array.map(Record.toEntries(sides[side] ?? {}), ([k, v]) => ({ [`hands.${side}.${k}`]: v })))
  )

/** The kit's poses of each layer, in radians where a number is an angle. */
const kit = (): Readonly<Record<Layer, Readonly<Record<string, Flat>>>> => ({
  body: {
    neutral: {},
    "lean-in": { "body.nod": 0.18, "body.squash": 0.97 },
    "lean-back": { "body.nod": -0.12, "body.squash": 1.04 },
    "chest-out": { "body.squash": 1.07, "body.nod": -0.1 },
    tilt: { "body.lean": 0.13 },
    hop: { "body.hop": 0.28, "body.squash": 1.06 }
  },
  eyes: {
    "eyes-rest": {},
    "eyes-wide": { ...both("eyes.*.open", 1.15), ...both("brows.*.raise", 0.65) },
    "eyes-wink": { "eyes.right.open": 0.04, "brows.right.raise": -0.3, "brows.left.raise": 0.25 },
    "eyes-shut": both("eyes.*.open", 0.04),
    "eyes-up": { "eyes.gazeY": 0.9, "eyes.gazeX": 0.45, ...both("brows.*.raise", 0.3), "brows.left.raise": 0.45 },
    "eyes-cross": { "brows.angle": -0.85, ...both("brows.*.raise", -0.3), ...both("eyes.*.open", 0.8) }
  },
  mouth: {
    "mouth-rest": {},
    smile: { "mouth.smile": 0.8 },
    grin: { "mouth.smile": 1, "mouth.open": 0.35 },
    gasp: { "mouth.open": 0.9, "mouth.round": 0.9, "mouth.smile": 0 },
    oh: { "mouth.open": 0.45, "mouth.round": 1, "mouth.smile": 0 },
    laugh: { "mouth.open": 0.75, "mouth.smile": 1 },
    hmm: { "mouth.smile": -0.25, "mouth.round": 0.35 }
  },
  hands: {
    "hands-rest": {},
    wave: hands({ right: { x: 0.1, y: 0.95, turn: -0.25, curl: 0, thumb: 0.45 } }),
    point: hands({ right: { x: 0.45, y: 0.3, turn: -1.5, curl: 1, point: 1, thumb: 0.2 } }),
    shrug: hands({
      left: { x: 0.15, y: 0.35, turn: -1.1, curl: 0, thumb: 0.6 },
      right: { x: 0.15, y: 0.35, turn: -1.1, curl: 0, thumb: 0.6 }
    }),
    chin: hands({ right: { x: 0.3, y: -0.32, turn: 0.6, curl: 0.8, thumb: 0.5, front: 1 } }),
    hips: hands({
      left: { x: -0.28, y: -0.3, turn: 1.7, curl: 1, thumb: 0 },
      right: { x: -0.28, y: -0.3, turn: 1.7, curl: 1, thumb: 0 }
    }),
    "thumbs-up": hands({ right: { x: 0.15, y: 0.25, turn: 0, curl: 1, thumb: 1 } }),
    hooray: hands({
      left: { x: 0.1, y: 1.05, turn: -0.15, curl: 0 },
      right: { x: 0.1, y: 1.05, turn: -0.15, curl: 0 }
    })
  }
})
const KIT = /*#__PURE__*/ kit()

/** Which pose each layer holds, and the attitude they make (its name, or the empty string). */
export const Held = /*#__PURE__*/ Schema.Struct({
  name: Schema.String,
  body: Schema.String,
  eyes: Schema.String,
  mouth: Schema.String,
  hands: Schema.String
})
export type Held = typeof Held.Type

/** An attitude: a pose of each layer, and numbers of its own over them (in radians where they are angles). */
interface Attitude {
  readonly held: Held
  readonly own: Flat
}
const attitude = (name: string, layers: readonly [string, string, string, string], own: Flat = {}): Attitude => ({
  held: { name, body: layers[0], eyes: layers[1], mouth: layers[2], hands: layers[3] },
  own
})

/** Every layer at rest. */
export const AT_EASE: Held = {
  name: "at-ease",
  body: "neutral",
  eyes: "eyes-rest",
  mouth: "mouth-rest",
  hands: "hands-rest"
}

const attitudes = (): Readonly<Record<string, Attitude>> =>
  Record.fromEntries(Array.map(
    [
      { held: AT_EASE, own: {} },
      attitude("hello", ["tilt", "eyes-rest", "smile", "wave"]),
      attitude("notice", ["neutral", "eyes-wide", "mouth-rest", "hands-rest"], { "body.lean": -0.06 }),
      attitude("approved", ["chest-out", "eyes-wink", "grin", "thumbs-up"]),
      attitude("thumbs-up", ["chest-out", "eyes-wink", "grin", "thumbs-up"]),
      attitude("thinking", ["tilt", "eyes-up", "hmm", "chin"]),
      // Delight bounces on its feet, so its body's own hop is none; delighted floats a little off them.
      attitude("delight", ["hop", "eyes-wide", "laugh", "hooray"], { "body.hop": 0 }),
      attitude("delighted", ["hop", "eyes-wide", "laugh", "hooray"]),
      attitude("hmm", ["lean-in", "eyes-rest", "hmm", "chin"], { "body.nod": 0.2 }),
      attitude("reading", ["lean-in", "eyes-rest", "hmm", "chin"], { "body.nod": 0.2 }),
      attitude("proud", ["chest-out", "eyes-rest", "smile", "hips"]),
      attitude("alarmed", ["lean-back", "eyes-wide", "gasp", "shrug"])
    ],
    (a) => [a.held.name, a] as const
  ))

/** Parcel's attitudes: what a script's `Posed` names, and what each holds. */
export const ATTITUDES = /*#__PURE__*/ attitudes()

const named = (): ReadonlyArray<string> => [
  ...Record.keys(ATTITUDES),
  ...Array.flatMap(LAYERS, (layer) => Record.keys(KIT[layer]))
]

/** Every name a `Posed` may give Parcel: its attitudes, then each layer's poses. */
export const names = /*#__PURE__*/ named()

/** The layer a layer's pose is on; none for an attitude or an unknown name. */
export const layerOf = (name: string): Option.Option<Layer> => Array.findFirst(LAYERS, (l) => Record.has(KIT[l], name))

/** What a `Posed` with this name holds: an attitude's layers, or `held` with one layer's pose changed; none if unknown. */
export const heldBy = (held: Held, name: string): Option.Option<Held> => {
  const whole = ATTITUDES[name]
  if (whole !== undefined) return Option.some(whole.held)
  return Option.map(layerOf(name), (layer) => ({ ...held, name: "", [layer]: name }))
}

/** A layer's pose as a pose of the flat numbers: its layer's rest, and its own numbers. */
const layerPose = (layer: Layer, name: string): Pose.Pose<Flat> =>
  Pose.make(REST, { ...Record.filter(REST, (_, key) => onLayer(layer)(key)), ...inDegrees(KIT[layer][name] ?? {}) })

/** Parcel's numbers in a pose: the rest with each layer's pose laid over it, then its attitude's own numbers. */
export const numbersOf = (held: Held): Body.Numbers =>
  unflatten(
    Body.rest,
    Pose.resolve(reducer, REST, [
      ...Array.map(LAYERS, (layer) => layerPose(layer, held[layer])),
      Pose.make(REST, inDegrees(ATTITUDES[held.name]?.own ?? {}))
    ])
  )

/**
 * Numbers with some layers put in one of the kit's poses, each such layer's other numbers back at rest: what a move
 * wears for a moment, as its arms go up in the air or its eyes shut on a hit.
 */
export const wearing = (numbers: Body.Numbers, worn: Partial<Readonly<Record<Layer, string>>>): Body.Numbers =>
  unflatten(
    numbers,
    Pose.resolve(
      reducer,
      flatten(numbers),
      Array.flatMap(LAYERS, (layer) => {
        const name = worn[layer]
        return name === undefined ? [] : [layerPose(layer, name)]
      })
    )
  )

/** Numbers with some of them set by dotted key, in degrees where they are angles. */
export const setting = (numbers: Body.Numbers, values: Flat): Body.Numbers => unflatten(numbers, values)
