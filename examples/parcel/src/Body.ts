/**
 * Parcel's numbers, as the kit's rig has them (Rig.ts): its build, the numbers a preset of the cast sets, and its
 * numbers, the ones a pose sets. The build's are held to the ranges the kit's rows give them. A pose's are any finite
 * numbers: a spring rings past where the kit's sliders stopped, and a blend that left its Schema would be stepped, so
 * each says the kit's range in its description and checks none (the drawing draws each as far as it has a picture).
 * Angles are in degrees, as the library's are (`Camera.Placement`, `Mix.angle`), where the kit's were in radians; a
 * range is the kit's, turned into degrees. A number a pose adds to rather than replaces is annotated `Pose.additive`,
 * and an angle `Mix.angle`, so it blends the short way round. The two codecs read the kit's own form, the flat records
 * of dotted keys in radians that the hero-v3 track holds (`figure.build`, and each frame's `pose`).
 *
 * @since 0.1.0
 */
import * as Mix from "effect-diagram/Mix"
import * as Pose from "effect-diagram/Pose"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import * as Schema from "effect/Schema"
import * as SchemaAST from "effect/SchemaAST"
import * as SchemaGetter from "effect/SchemaGetter"
import * as SchemaParser from "effect/SchemaParser"
import * as String from "effect/String"

/** Degrees from radians. */
export const degrees = (radians: number): number => (radians * 180) / Math.PI

/** Radians from degrees. */
export const radians = (degrees: number): number => (degrees * Math.PI) / 180

/** A description, and the range the kit kept a number in after it. */
const kept = (description: string | undefined, minimum: number, maximum: number, unit = ""): string => {
  const range = `The kit kept it from ${minimum}${unit} to ${maximum}${unit}.`
  return description === undefined ? range : `${description} ${range}`
}

/** A number of the build, held to the kit's range, with its label. */
const measure = (minimum: number, maximum: number, title: string, description?: string) =>
  Schema.Finite.check(Schema.isBetween({ minimum, maximum })).annotate({
    title,
    ...(description === undefined ? {} : { description })
  })

/** An angle of the build in degrees, held to the kit's range in radians. */
const measureAngle = (minimum: number, maximum: number, title: string, description?: string) =>
  measure(degrees(minimum), degrees(maximum), title, description).annotate(Mix.angle)

/** The annotation that holds a pose number's range, the kit's, in the state's units: what a drag of it keeps within. */
export const KEPT = "parcel/Body/kept"

/** A range of a number, both ends in. */
export interface Range {
  readonly minimum: number
  readonly maximum: number
}

/** A number a pose sets: any finite number, the kit's range said in its description and held beside it, unchecked. */
const number = (minimum: number, maximum: number, title: string, description?: string) =>
  Schema.Finite.annotate({ title, description: kept(description, minimum, maximum), [KEPT]: { minimum, maximum } })

/** A pose's angle in degrees, the kit's range in radians said in degrees, to a tenth. */
const turn = (minimum: number, maximum: number, title: string, description?: string) =>
  Schema.Finite.annotate({
    title,
    description: kept(description, Number.round(degrees(minimum), 1), Number.round(degrees(maximum), 1), "°"),
    [KEPT]: { minimum: degrees(minimum), maximum: degrees(maximum) }
  })

/** A pose's angle that blends the short way round. */
const angle = (minimum: number, maximum: number, title: string, description?: string) =>
  turn(minimum, maximum, title, description).annotate(Mix.angle)

/** A number a pose adds to the rest's, as the kit's idle sways it. */
const adds = <S extends Schema.Top>(schema: S) => schema.annotate(Pose.additive)

const builds = () => {
  const body = Schema.Struct({
    w: measure(0.3, 1.3, "Width", "Half the box's width, in units of its size."),
    h: measure(0.4, 1.3, "Height", "Half its height."),
    d: measure(0.01, 1, "Depth", "Half its depth: a card near 0, a cube near its width."),
    round: measure(0, 0.5, "Corners", "How round its corners are, as a share of its shorter side."),
    puff: measure(0, 1, "Puff", "How far its sides bow out, as a padded mailer's do."),
    size: measure(0.5, 1.3, "Size", "The whole character's scale."),
    yaw: measureAngle(-0.9, 0.9, "Turn at rest", "How far it stands turned from square-on, in degrees."),
    pitch: measureAngle(-0.2, 0.6, "View from above", "How far the eye looks down on it, in degrees.")
  })
  const eyes = Schema.Struct({
    size: measure(0.05, 0.25, "Eye size", "Each eye's half-width."),
    tall: measure(0.6, 1.8, "Eye shape", "An eye's height over its width: 1 is round."),
    apart: measure(0.1, 0.6, "Apart", "How far each eye sits from the middle."),
    height: measure(-0.3, 0.7, "Eye line", "Where the eyes sit: 0 is the middle of the face, 1 its top."),
    pupil: measure(0.2, 0.95, "Pupil", "The pupil's size, as a share of the eye's width.")
  })
  const brows = Schema.Struct({
    length: measure(0.04, 0.4, "Brow length", "Each brow's length."),
    weight: measure(0.01, 0.09, "Brow weight", "How thick a brow is."),
    gap: measure(0, 0.3, "Brow gap", "How high the brows float over the eyes.")
  })
  const mouth = Schema.Struct({
    width: measure(0.05, 0.6, "Mouth width", "The mouth's width, shut."),
    height: measure(-0.8, 0.2, "Mouth line", "Where the mouth sits: 0 is the middle of the face, -1 its foot.")
  })
  const hands = Schema.Struct({
    size: measure(0.1, 0.35, "Hand size", "Each mitten's radius."),
    spread: measure(0, 0.6, "Spread", "How far from its sides the hands float.")
  })
  const postage = Schema.Struct({
    kind: Schema.Literals(["label", "stamp"]).annotate({
      title: "Postage",
      description: "A shipping label on its side, or a stamp on its front."
    }),
    tape: measure(0, 1, "Tape", "Packing tape across its top: 0 is none.")
  })
  return Schema.Struct({ body, eyes, brows, mouth, hands, postage }).annotate({
    title: "Build",
    description: "What Parcel is: the numbers a preset of the cast sets, in units of its size (80 px at size 1)."
  })
}

/**
 * What Parcel is: its box's proportions, depth, corners and size, how it stands turned and is seen from above, and
 * its face's, its mittens' and its postage's design. The cast's presets set these; a pose never does.
 *
 * @category schemas
 * @since 0.1.0
 */
export const Build = /*#__PURE__*/ builds()

/**
 * What Parcel is.
 *
 * @category models
 * @since 0.1.0
 */
export type Build = typeof Build.Type

const hand = () =>
  Schema.Struct({
    x: adds(number(-1.6, 1, "Out", "How far past its spread the hand floats out, in units of its size.")),
    y: adds(number(-0.8, 2, "Up", "How high it floats over the box's middle: up to twice its size, over its head.")),
    turn: adds(angle(-3.2, 3.2, "Turn", "How far the mitten is turned, in degrees, fingers up at 0.")),
    curl: number(0, 1, "Curl"),
    point: number(0, 1, "Point", "The first finger out straight, as a poke's."),
    thumb: number(0, 1, "Thumb"),
    front: number(0, 1, "In front", "How far the hand has come round from beside the box onto its face."),
    scale: number(0, 1.4, "Size", "The hand's own size, as a share of the design's: at 0 or under it is gone.")
  })

const numberStructs = () => {
  const body = Schema.Struct({
    lean: adds(angle(-0.5, 0.5, "Lean")),
    turn: angle(-1, 1, "Turn", "How far it turns from its turn at rest, in degrees."),
    nod: adds(angle(-0.4, 0.5, "Nod", "How far it tips toward the eye, in degrees.")),
    squash: number(
      0.7,
      1.3,
      "Squash",
      "Under 1 squashed, over 1 stretched, its volume kept; drawn no flatter than 0.01."
    ),
    hop: number(0, 0.6, "Hop", "How high it is off its foot, in units of its size."),
    // In degrees, but straight across: a tip from one edge to the other passes upright, where the short way round
    // from -97° to 97° would pass upside down.
    tip: turn(-1.7, 1.7, "Tip", "The whole box tipped over the edge of its foot, in degrees."),
    rack: number(-0.6, 0.6, "Rack", "Its top slid over its base, a share of its half-width to the right."),
    bulge: number(0, 1, "Bulge", "Its side panels bowed out, as a box's do under a load."),
    sag: number(-0.6, 1, "Sag", "Its top edge sagged in the middle, or bowed up."),
    spin: angle(-3.2, 3.2, "Face turn", "The face turned on the front, in degrees.")
  })
  const dents = Schema.Struct({
    left: number(0, 1, "Left dent", "A crease at the front's bottom left corner, where a corner hit."),
    right: number(0, 1, "Right dent", "A crease at the front's bottom right corner.")
  })
  const flap = (side: string) =>
    Schema.Struct({
      open: angle(
        0,
        2.8,
        `${side} flap`,
        "How far the flap swings open on its hinge, in degrees: 90 stands it up, 0 or under lies shut."
      )
    })
  const tape = Schema.Struct({
    reach: number(
      0,
      1,
      "Tape out",
      "Packing tape peeled off the front and run out toward its point: 0 or under is in."
    ),
    x: number(-9, 9, "Tape across", "Its point, in units of its size from the box's middle."),
    y: number(-9, 9, "Tape up"),
    slack: number(0, 1, "Tape slack", "How slack the strip hangs, in waves.")
  })
  const beam = Schema.Struct({
    on: number(0, 1, "Beam", "A scanner's beam from the label: how bright."),
    x: number(-9, 9, "Beam across", "Where its line falls, in units of its size from the box's middle."),
    y: number(-9, 9, "Beam up"),
    spread: number(0, 4, "Beam width", "The line's half-length.")
  })
  const eye = (side: string) =>
    Schema.Struct({ open: number(0, 1.2, `${side} eye open`, "How open the eye is: 0 or under is shut.") })
  const eyes = Schema.Struct({
    left: eye("Left"),
    right: eye("Right"),
    lid: number(
      0,
      1,
      "Blink",
      "The lids, shared: a blink closes both eyes from however open the pose has them, shut at 1 or over."
    ),
    gazeX: number(-1, 1, "Look across"),
    gazeY: number(-1, 1, "Look up")
  })
  const brow = (side: string) => Schema.Struct({ raise: number(-1, 1, `${side} brow up`) })
  const brows = Schema.Struct({
    left: brow("Left"),
    right: brow("Right"),
    angle: number(-1, 1, "Brows worried", "Worried lifts the inner ends, cross drops them.")
  })
  const mouth = Schema.Struct({
    open: number(0, 1, "Open", "How far the lower lip drops: 0 or under is shut."),
    smile: number(-1, 1, "Smile"),
    round: number(0, 1, "Round"),
    wide: number(-1, 1, "Wide", "The corners pulled apart, as an E is said, or drawn in, as an O is."),
    teeth: number(0, 1, "Teeth", "The upper teeth, showing under the lip as an F or an E shows them.")
  })
  return {
    body,
    dents,
    flaps: Schema.Struct({ left: flap("Left"), right: flap("Right") }),
    tape,
    beam,
    eyes,
    brows,
    mouth
  }
}

const numbers = () => {
  const parts = numberStructs()
  return Schema.Struct({ ...parts, hands: Schema.Struct({ left: hand(), right: hand() }) }).annotate({
    title: "Numbers",
    description: "What Parcel is doing: every number a pose sets, nested as the kit's dotted keys say."
  })
}

/**
 * What Parcel is doing: its body's lean, turn, nod, squash, hop, tip, rack, bulge, sag and face turn; its dents, its
 * top flaps, its packing tape and its scanner beam; its eyes, brows and mouth; and where each hand floats and how it
 * is shaped. A pose sets these.
 *
 * @category schemas
 * @since 0.1.0
 */
export const Numbers = /*#__PURE__*/ numbers()

/**
 * What Parcel is doing.
 *
 * @category models
 * @since 0.1.0
 */
export type Numbers = typeof Numbers.Type

/** Each number's range beneath a node of the numbers' Schema, by dotted key. */
const rangesOf = (ast: SchemaAST.AST, key: string): ReadonlyArray<readonly [string, Range]> => {
  if (SchemaAST.isObjects(ast)) {
    return Array.flatMap(
      ast.propertySignatures,
      (p) => typeof p.name === "string" ? rangesOf(p.type, key === "" ? p.name : `${key}.${p.name}`) : []
    )
  }
  const range = SchemaAST.resolveAt<Range>(KEPT)(ast)
  return range === undefined ? [] : [[key, range]]
}
const ranges = (): Readonly<Record<string, Range>> => Record.fromEntries(rangesOf(Numbers.ast, ""))

/**
 * Each number's range, the kit's, by dotted key (`body.squash`), in the state's units: degrees where it is an angle.
 * What its description says, and what a drag that varies it keeps it within (DESIGN-3 §10); the Schema checks none.
 *
 * @category constants
 * @since 0.1.0
 */
export const RANGES = /*#__PURE__*/ ranges()

/**
 * One hand's numbers: where it floats beside the box, how far it has come round to the face, and its mitten's shape.
 *
 * @category models
 * @since 0.1.0
 */
export type Hand = Numbers["hands"]["left"]

/**
 * Parcel's build, as the cast's parcel preset sets it: a deep box nearly as wide as it is tall, taped across the
 * top, its label on its side.
 *
 * @category constants
 * @since 0.1.0
 */
export const build: Build = {
  body: {
    w: 0.85,
    h: 0.95,
    d: 0.72,
    round: 0.1,
    puff: 0,
    size: 1,
    yaw: /*#__PURE__*/ degrees(0.42),
    pitch: /*#__PURE__*/ degrees(0.3)
  },
  eyes: { size: 0.13, tall: 1.3, apart: 0.3, height: 0.28, pupil: 0.5 },
  brows: { length: 0.17, weight: 0.04, gap: 0.09 },
  mouth: { width: 0.24, height: -0.2 },
  hands: { size: 0.21, spread: 0.22 },
  postage: { kind: "label", tape: 1 }
}

const restHand: Hand = {
  x: 0,
  y: -0.25,
  turn: /*#__PURE__*/ degrees(0.1),
  curl: 0.3,
  point: 0,
  thumb: 0.3,
  front: 0,
  scale: 1
}

/**
 * The numbers Parcel rests at: standing square on its foot, eyes open, a small smile, the hands low at its sides.
 *
 * @category constants
 * @since 0.1.0
 */
export const rest: Numbers = {
  body: { lean: 0, turn: 0, nod: 0, squash: 1, hop: 0, tip: 0, rack: 0, bulge: 0, sag: 0, spin: 0 },
  dents: { left: 0, right: 0 },
  flaps: { left: { open: 0 }, right: { open: 0 } },
  tape: { reach: 0, x: 0, y: 0, slack: 0 },
  beam: { on: 0, x: 0, y: 0, spread: 0.6 },
  eyes: { left: { open: 1 }, right: { open: 1 }, lid: 0, gazeX: 0, gazeY: 0 },
  brows: { left: { raise: 0 }, right: { raise: 0 }, angle: 0 },
  mouth: { open: 0, smile: 0.25, round: 0, wide: 0, teeth: 0 },
  hands: { left: restHand, right: restHand }
}

// ------------------------------------------------------------------------------------------ the kit's flat form

/** The kit's keys whose numbers are angles: radians there, degrees here. */
const ANGLES: ReadonlySet<string> = /*#__PURE__*/ new Set([
  "body.yaw",
  "body.pitch",
  "body.lean",
  "body.turn",
  "body.nod",
  "body.tip",
  "body.spin",
  "flaps.left.open",
  "flaps.right.open",
  "hands.left.turn",
  "hands.right.turn"
])

/** A value at a dotted key, in degrees where the kit's key is an angle. */
const fromKit = (key: string, value: unknown): unknown =>
  ANGLES.has(key) && typeof value === "number" ? degrees(value) : value

const toKit = (key: string, value: number): number => (ANGLES.has(key) ? radians(value) : value)

/** A record with a value set at a path, the records on the way made as needed. */
const put = (
  at: Readonly<Record<string, unknown>>,
  path: ReadonlyArray<string>,
  value: unknown
): Readonly<Record<string, unknown>> => {
  const [head, ...rest] = path
  if (head === undefined) return at
  if (rest.length === 0) return { ...at, [head]: value }
  const inner = at[head]
  return { ...at, [head]: put(Predicate.isObject(inner) ? inner : {}, rest, value) }
}

/** A flat record of dotted keys nested, `body.lean` as `body: { lean }`, its angles in degrees. */
const nest = (flat: Readonly<Record<string, unknown>>): Readonly<Record<string, unknown>> =>
  Array.reduce(
    Record.toEntries(flat),
    Record.empty<string, unknown>(),
    (out, [key, value]) => put(out, String.split(key, "."), fromKit(key, value))
  )

/** A nested record's leaves as dotted keys, its angles in radians. */
const flatten = (value: unknown, key: string): ReadonlyArray<readonly [string, number | string]> => {
  if (Predicate.isObject(value)) {
    return Array.flatMap(Record.toEntries(value), ([k, v]) => flatten(v, key === "" ? k : `${key}.${k}`))
  }
  if (typeof value === "number") return [[key, toKit(key, value)]]
  return typeof value === "string" ? [[key, value]] : []
}

const Flat = /*#__PURE__*/ Schema.Record(Schema.String, Schema.Finite)
const FlatBuild = /*#__PURE__*/ Schema.Record(Schema.String, /*#__PURE__*/ Schema.Union([Schema.Finite, Schema.String]))
const decodeNumbers = /*#__PURE__*/ SchemaParser.decodeUnknownEffect(Numbers)
const decodeBuild = /*#__PURE__*/ SchemaParser.decodeUnknownEffect(Build)

const kitNumbers = () =>
  Flat.pipe(Schema.decodeTo(Numbers, {
    decode: SchemaGetter.transformEffect((flat) => decodeNumbers(nest(flat))),
    encode: SchemaGetter.transform((numbers) =>
      Record.fromEntries(
        Array.flatMap(flatten(numbers, ""), ([key, value]) => (typeof value === "number" ? [[key, value]] : []))
      )
    )
  }))

const kitBuild = () =>
  FlatBuild.pipe(Schema.decodeTo(Build, {
    decode: SchemaGetter.transformEffect((flat) => decodeBuild(nest(flat))),
    encode: SchemaGetter.transform((build) => Record.fromEntries(flatten(build, "")))
  }))

/**
 * The numbers from the kit's form: a flat record of its dotted keys, its angles in radians, as each frame of the
 * hero-v3 track has them (`pose`, plus `breath` for what was drawn).
 *
 * @category codecs
 * @since 0.1.0
 */
export const KitNumbers = /*#__PURE__*/ kitNumbers()

/**
 * The build from the kit's form: a flat record of its dotted keys, its angles in radians, as the hero-v3 track's
 * `figure.build` has it.
 *
 * @category codecs
 * @since 0.1.0
 */
export const KitBuild = /*#__PURE__*/ kitBuild()
