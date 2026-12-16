/**
 * Parcel's poses (DESIGN-3 §4, §10): named partial rigs on its layers, the kit's four (body, eyes, mouth, hands) and a
 * layer for each top flap, and its attitudes, one pose of each of the kit's layers and perhaps a number of their own.
 * A layer's pose puts that layer's numbers back at rest and sets its own; an attitude sets the kit's four and leaves
 * the flaps as they are. A state's numbers are the rest with each layer's pose laid over it, by the library's `Pose`,
 * over a flat view of Parcel's numbers (a field a dotted key). The names and numbers are the deleted kit's table, which
 * the spike drew hero-v3 with, its angles turned into degrees, and the flaps' few; the library has no list of poses.
 * The poses a person makes by hand are data beside them (`Saved`): each a name, its layer and its numbers, kept in
 * the state, so a script takes one by name as it takes the kit's.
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

/** The layers, the kit's four and a flap's each, and which numbers each holds, by the start of their keys. */
export const LAYERS = ["body", "eyes", "mouth", "hands", "leftFlap", "rightFlap"] as const
export type Layer = (typeof LAYERS)[number]
const OWNS: Readonly<Record<Layer, ReadonlyArray<string>>> = {
  body: ["body.", "dents.", "tape.", "beam."],
  eyes: ["eyes.", "brows."],
  mouth: ["mouth."],
  hands: ["hands."],
  leftFlap: ["flaps.left."],
  rightFlap: ["flaps.right."]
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

/** A flap's poses, which the kit never had: lying shut, ajar, stood up on its hinge, and folded back over it. */
const flapPoses = (side: "left" | "right"): Readonly<Record<string, Flat>> => ({
  [`${side}-flap-shut`]: {},
  [`${side}-flap-ajar`]: { [`flaps.${side}.open`]: 0.5 },
  [`${side}-flap-up`]: { [`flaps.${side}.open`]: Math.PI / 2 },
  [`${side}-flap-back`]: { [`flaps.${side}.open`]: 2.6 }
})

/** The kit's poses of each layer, and the flaps', in radians where a number is an angle. */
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
  },
  leftFlap: flapPoses("left"),
  rightFlap: flapPoses("right")
})
const KIT = /*#__PURE__*/ kit()

/** Which pose each layer holds, and the attitude they make (its name, or the empty string). */
export const Held = /*#__PURE__*/ Schema.Struct({
  name: Schema.String,
  body: Schema.String,
  eyes: Schema.String,
  mouth: Schema.String,
  hands: Schema.String,
  leftFlap: Schema.String,
  rightFlap: Schema.String
})
export type Held = typeof Held.Type

/** What an attitude holds: its name and a pose of each of the kit's four layers. */
type Kit = Pick<Held, "name" | "body" | "eyes" | "mouth" | "hands">

/** An attitude: a pose of each of the kit's layers, and numbers of its own over them (radians where angles). */
interface Attitude {
  readonly held: Kit
  readonly own: Flat
}
const attitude = (name: string, layers: readonly [string, string, string, string], own: Flat = {}): Attitude => ({
  held: { name, body: layers[0], eyes: layers[1], mouth: layers[2], hands: layers[3] },
  own
})

const attitudes = (): Readonly<Record<string, Attitude>> =>
  Record.fromEntries(Array.map(
    [
      attitude("at-ease", ["neutral", "eyes-rest", "mouth-rest", "hands-rest"]),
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

/** Every layer at rest, its flaps shut. */
export const AT_EASE: Held = {
  name: "at-ease",
  body: "neutral",
  eyes: "eyes-rest",
  mouth: "mouth-rest",
  hands: "hands-rest",
  leftFlap: "left-flap-shut",
  rightFlap: "right-flap-shut"
}

const named = (): ReadonlyArray<string> => [
  ...Record.keys(ATTITUDES),
  ...Array.flatMap(LAYERS, (layer) => Record.keys(KIT[layer]))
]

/** Every name a `Posed` may give Parcel from its table: its attitudes, then each layer's poses. */
export const names = /*#__PURE__*/ named()

/**
 * A pose made by hand (DESIGN-3 §10): the layer it is on, and the numbers it sets there by dotted key, in the state's
 * units (degrees where they are angles). A number off its layer, or not one of Parcel's, sets nothing.
 */
export const Made = /*#__PURE__*/ Schema.Struct({
  layer: /*#__PURE__*/ Schema.Literals(LAYERS),
  numbers: /*#__PURE__*/ Schema.Record(Schema.String, Schema.Finite)
})
export type Made = typeof Made.Type

/** The poses made by hand, by name: data beside the table, kept in the state, so a script takes one by name. */
export const Saved = /*#__PURE__*/ Schema.Record(Schema.String, Made)
export type Saved = typeof Saved.Type

/** No poses made by hand. */
export const NONE: Saved = {}

/** Whether a name is the table's own: an attitude or a layer's pose. A pose made by hand never takes one. */
export const isKit = (name: string): boolean =>
  Record.has(ATTITUDES, name) || Array.some(LAYERS, (layer) => Record.has(KIT[layer], name))

/** A layer's poses, by name: the table's, then those made by hand on it. */
export const posesOn = (layer: Layer, saved: Saved = NONE): ReadonlyArray<string> => [
  ...Record.keys(KIT[layer]),
  ...Record.keys(Record.filter(saved, (made, name) => made.layer === layer && !isKit(name)))
]

/** The attitudes' faces, each its eyes' pose and its mouth's, once each, in the attitudes' order. */
export const faces = (): ReadonlyArray<readonly [eyes: string, mouth: string]> =>
  Array.dedupeWith(
    Array.map(Record.values(ATTITUDES), (a) => [a.held.eyes, a.held.mouth] as const),
    (a, b) => a[0] === b[0] && a[1] === b[1]
  )

/** The layer a layer's pose is on, the table's or one made by hand; none for an attitude or an unknown name. */
export const layerOf = (name: string, saved: Saved = NONE): Option.Option<Layer> =>
  Option.orElse(
    Array.findFirst(LAYERS, (l) => Record.has(KIT[l], name)),
    () => Option.map(Record.get(saved, name), (made) => made.layer)
  )

/** Whether an attitude holds a layer: the kit's four do, the flaps don't. */
const ofAttitudes = (layer: Layer): boolean => layer !== "leftFlap" && layer !== "rightFlap"

/**
 * `held` with a layer's pose changed, by its name on the layer: a pose of one of the kit's four ends the attitude (its
 * own numbers with it); a flap's leaves it.
 */
export const holding = (held: Held, layer: Layer, name: string): Held => ({
  ...held,
  name: ofAttitudes(layer) ? "" : held.name,
  [layer]: name
})

/**
 * What a `Posed` with this name holds: an attitude's four layers, its flaps as they were, or `held` with one layer's
 * pose changed, the table's or one made by hand (`holding`). An attitude's name comes first: `hmm` is an attitude
 * before it is a mouth. None if unknown.
 */
export const heldBy = (held: Held, name: string, saved: Saved = NONE): Option.Option<Held> => {
  const whole = ATTITUDES[name]
  if (whole !== undefined) return Option.some({ ...held, ...whole.held })
  return Option.map(layerOf(name, saved), (layer) => holding(held, layer, name))
}

/** A layer pose's own numbers: the table's, in degrees, or a pose made by hand's, on its layer. */
const ownOf = (layer: Layer, name: string, saved: Saved): Flat => {
  const table = KIT[layer][name]
  if (table !== undefined) return inDegrees(table)
  const made = saved[name]
  return made === undefined || made.layer !== layer
    ? {}
    : Record.filter(made.numbers, (_, key) => onLayer(layer)(key) && Record.has(REST, key))
}

/** A layer's pose as a pose of the flat numbers: its layer's rest, and its own numbers. */
const layerPose = (layer: Layer, name: string, saved: Saved = NONE): Pose.Pose<Flat> =>
  Pose.make(REST, { ...Record.filter(REST, (_, key) => onLayer(layer)(key)), ...ownOf(layer, name, saved) })

/**
 * Parcel's numbers in a pose: the rest with each layer's pose laid over it, the table's or one made by hand, then its
 * attitude's own numbers.
 */
export const numbersOf = (held: Held, saved: Saved = NONE): Body.Numbers =>
  unflatten(
    Body.rest,
    Pose.resolve(reducer, REST, [
      ...Array.map(LAYERS, (layer) => layerPose(layer, held[layer], saved)),
      Pose.make(REST, inDegrees(ATTITUDES[held.name]?.own ?? {}))
    ])
  )

/** A layer's numbers, by dotted key. */
export const onLayerOf = (numbers: Body.Numbers, layer: Layer): Flat =>
  Record.filter(flatten(numbers), (_, key) => onLayer(layer)(key))

/** A layer's numbers that differ from the rest: what a pose of the layer as it stands sets. */
export const madeOn = (numbers: Body.Numbers, layer: Layer): Flat =>
  Record.filter(onLayerOf(numbers, layer), (value, key) => value !== REST[key])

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

/**
 * Numbers moved from holding one set of poses to another, each as far as the poses move it: what the numbers have
 * over their poses (a turn toward where Parcel walks, a gaze) stays, and a number the poses leave is as it was. A
 * number with nothing over its pose, or one `exact` names, is the new poses' own, as a `Posed` lays it.
 */
export const moved = (
  numbers: Body.Numbers,
  from: Held,
  to: Held,
  saved: Saved = NONE,
  exact: (key: string) => boolean = () => false
): Body.Numbers => {
  const at = flatten(numbers)
  const was = flatten(numbersOf(from, saved))
  const now = flatten(numbersOf(to, saved))
  return setting(
    numbers,
    Record.map(now, (n, key) => {
      const a = at[key] ?? n
      const w = was[key] ?? n
      return n === w ? a : exact(key) || a === w ? n : a - w + n
    })
  )
}
