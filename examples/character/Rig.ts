/**
 * The character's rig: one table of the numbers that say what a character is, its design, and one of the numbers
 * that say what it is doing, its pose. Each row is a key, a group, a label, a line of help and a range, and a pose's
 * row adds the value it rests at. The model's Schema is made from the tables, and so is the studio's panel, as the
 * Design tab of David Hill's character engine is made from its `DESIGN` table (docs/character-engine).
 *
 * A key is the path to its number in the model, so `body.w` is `model.body.w`, a cue's edit names the same path, and
 * a drag varies it.
 *
 * @since 0.1.0
 */
import { Schema } from "effect"
import { Part } from "../../src/index.ts"

/**
 * A design row whose value is a number in a range.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Range = Readonly<{ kind: "range"; key: string; group: Group; label: string; help: string; min: number; max: number }>

/**
 * A design row whose value is one of a few words.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Choice = Readonly<{ kind: "choice"; key: string; group: Group; label: string; help: string; options: ReadonlyArray<string> }>

/**
 * A row of the design table.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Row = Range | Choice

/**
 * The design table's groups, each with the one line the panel shows over it.
 *
 * @stability unstable
 * @category constants
 * @since 0.1.0
 */
export const GROUPS = {
  body: "The box itself: its proportion, its depth and its corners.",
  face: "Most of the acting. Small and high reads older and drier.",
  hands: "Mittens a page can grow and fly, as a pointer: Parcel has no hands, so they rest hidden.",
  postage: "What the mail service reads on it."
} as const

/**
 * A group of the design table.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Group = keyof typeof GROUPS

const range = (key: string, group: Group, label: string, help: string, min: number, max: number): Range => ({ kind: "range", key, group, label, help, min, max })

/**
 * What a character is: each number its cast member sets, and the studio's Design tab shows.
 *
 * @stability unstable
 * @category constants
 * @since 0.1.0
 */
export const DESIGN: ReadonlyArray<Row> = [
  range("body.w", "body", "Width", "Half the box's width, in units of its size.", 0.3, 1.3),
  range("body.h", "body", "Height", "Half its height.", 0.4, 1.3),
  range("body.d", "body", "Depth", "Half its depth: a card near 0, a cube near its width.", 0.01, 1),
  range("body.round", "body", "Corners", "How round its corners are, as a share of its shorter side.", 0, 0.5),
  range("body.puff", "body", "Puff", "How far its sides bow out, as a padded mailer's do.", 0, 1),
  range("body.size", "body", "Size", "The whole character's scale.", 0.5, 1.3),
  range("body.yaw", "body", "Turn at rest", "How far it stands turned from square-on, in radians.", -0.9, 0.9),
  range("body.pitch", "body", "View from above", "How far the eye looks down on it, in radians.", -0.2, 0.6),
  range("eyes.size", "face", "Eye size", "Each eye's half-width.", 0.05, 0.25),
  range("eyes.tall", "face", "Eye shape", "An eye's height over its width: 1 is round.", 0.6, 1.8),
  range("eyes.apart", "face", "Apart", "How far each eye sits from the middle.", 0.1, 0.6),
  range("eyes.height", "face", "Eye line", "Where the eyes sit: 0 is the middle of the face, 1 its top.", -0.3, 0.7),
  range("eyes.pupil", "face", "Pupil", "The pupil's size, as a share of the eye's width.", 0.2, 0.95),
  range("brows.length", "face", "Brow length", "Each brow's length.", 0.04, 0.4),
  range("brows.weight", "face", "Brow weight", "How thick a brow is.", 0.01, 0.09),
  range("brows.gap", "face", "Brow gap", "How high the brows float over the eyes.", 0, 0.3),
  range("mouth.width", "face", "Mouth width", "The mouth's width, shut.", 0.05, 0.6),
  range("mouth.height", "face", "Mouth line", "Where the mouth sits: 0 is the middle of the face, -1 its foot.", -0.8, 0.2),
  range("hands.size", "hands", "Hand size", "Each mitten's radius.", 0.1, 0.35),
  range("hands.spread", "hands", "Spread", "How far from its sides the hands float.", 0, 0.6),
  { kind: "choice", key: "postage.kind", group: "postage", label: "Postage", help: "A shipping label on its side, or a stamp on its front.", options: ["label", "stamp"] },
  range("postage.tape", "postage", "Tape", "Packing tape across its top: 0 is none.", 0, 1)
]

/**
 * The layers a pose works on: the body, the eyes, the mouth, and the top flaps, which a box with no hands gestures
 * with. A pose on one layer sets that layer's numbers and leaves the others alone.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Layer = "body" | "eyes" | "mouth" | "flaps"

/**
 * A pose row: a number a pose sets, the layer it is on and the value it rests at, so that one pose on a layer
 * replaces another cleanly. The mittens' rows are on `hands`, which no pose works on: they rest hidden, and a page
 * that wants a hand grows one and flies it, with `Motion.reach` or `Layers.freeHand`.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Posed = Readonly<{ key: string; layer: Layer | "hands"; label: string; rest: number; min: number; max: number }>

const posed = (key: string, layer: Layer | "hands", label: string, rest: number, min: number, max: number): Posed => ({ key, layer, label, rest, min, max })

const flapRows = (side: "left" | "right"): ReadonlyArray<Posed> => {
  const name = side === "left" ? "Left flap" : "Right flap"
  return [
    // A top flap, hinged on its side of the top: 0 shut, a quarter turn straight up, and on toward lying out flat.
    posed(`flaps.${side}.open`, "flaps", name, 0, 0, 2.8),
    // How far it rocks either side of where its pose holds it, in radians, as a wave or a clap does: `Motion.swing`
    // rocks it at a time, so a held pose keeps moving.
    posed(`flaps.${side}.swing`, "flaps", `${name} swing`, 0, 0, 1)
  ]
}

const handRows = (side: "left" | "right"): ReadonlyArray<Posed> => [
  posed(`hands.${side}.x`, "hands", "Out", 0, -1.6, 1),
  // Up to twice the character's size over its middle, so a hand reaches a point well over its head.
  posed(`hands.${side}.y`, "hands", "Up", -0.25, -0.8, 2),
  posed(`hands.${side}.turn`, "hands", "Turn", 0.1, -3.2, 3.2),
  posed(`hands.${side}.curl`, "hands", "Curl", 0.3, 0, 1),
  posed(`hands.${side}.point`, "hands", "Point", 0, 0, 1),
  posed(`hands.${side}.thumb`, "hands", "Thumb", 0.3, 0, 1),
  posed(`hands.${side}.front`, "hands", "In front", 0, 0, 1),
  // One hand's own size, as a share of the design's: 0 is gone, so a hand can pop out on its own. It rests at 0, as
  // Parcel has no hands.
  posed(`hands.${side}.scale`, "hands", "Size", 0, 0, 1.4)
]

/**
 * What a character is doing: each number a pose sets, by layer, with the value it rests at.
 *
 * @stability unstable
 * @category constants
 * @since 0.1.0
 */
export const POSE: ReadonlyArray<Posed> = [
  posed("body.lean", "body", "Lean", 0, -0.5, 0.5),
  posed("body.turn", "body", "Turn", 0, -1, 1),
  posed("body.nod", "body", "Nod", 0, -0.4, 0.5),
  posed("body.squash", "body", "Squash", 1, 0.7, 1.3),
  posed("body.hop", "body", "Hop", 0, 0, 0.6),
  // The whole box tipped over the edge of its foot it leans toward, which stays where it stands: up to a little past a
  // quarter turn, so a box can flop over onto its side.
  posed("body.tip", "body", "Tip", 0, -1.7, 1.7),
  // A box leans as a box does: its top slid over its base, a share of its half-width to the right, the base put.
  posed("body.rack", "body", "Rack", 0, -0.6, 0.6),
  // Its side panels bowed out, as a box's do under a load, and its top edge sagged in the middle, or bowed up.
  posed("body.bulge", "body", "Bulge", 0, 0, 1),
  posed("body.sag", "body", "Sag", 0, -0.6, 1),
  // The face turned on the front, eyes, brows and mouth together: against a tip, it stays upright as the box rolls.
  posed("body.spin", "body", "Face turn", 0, -3.2, 3.2),
  // A crease at each bottom corner of the front, where a corner hit: from none to a deep one.
  posed("dents.left", "body", "Left dent", 0, 0, 1),
  posed("dents.right", "body", "Right dent", 0, 0, 1),
  // Packing tape peeled off the front and run out to a point: how far out, the point in units of its size from its
  // middle, and how slack the strip hangs, in waves. It runs as far as 24 units, across a page from one side to the
  // other, so a grapple fired from where the box stands sticks to whatever it aims at.
  posed("tape.reach", "body", "Tape out", 0, 0, 1),
  posed("tape.x", "body", "Tape across", 0, -24, 24),
  posed("tape.y", "body", "Tape up", 0, -24, 24),
  posed("tape.slack", "body", "Tape slack", 0, 0, 1),
  // A scanner's beam from the label: how bright, where its line falls in units of its size from its middle, and the
  // line's half-length.
  posed("beam.on", "body", "Beam", 0, 0, 1),
  posed("beam.x", "body", "Beam across", 0, -9, 9),
  posed("beam.y", "body", "Beam up", 0, -9, 9),
  posed("beam.spread", "body", "Beam width", 0.6, 0, 4),
  posed("eyes.left.open", "eyes", "Left eye open", 1, 0, 1.2),
  posed("eyes.right.open", "eyes", "Right eye open", 1, 0, 1.2),
  // The lids, shared: a blink closes both eyes from however open the pose has them, so a wink stays a wink.
  posed("eyes.lid", "eyes", "Blink", 0, 0, 1),
  posed("eyes.gazeX", "eyes", "Look across", 0, -1, 1),
  posed("eyes.gazeY", "eyes", "Look up", 0, -1, 1),
  posed("brows.left.raise", "eyes", "Left brow up", 0, -1, 1),
  posed("brows.right.raise", "eyes", "Right brow up", 0, -1, 1),
  posed("brows.angle", "eyes", "Brows worried", 0, -1, 1),
  posed("mouth.open", "mouth", "Open", 0, 0, 1),
  posed("mouth.smile", "mouth", "Smile", 0.25, -1, 1),
  posed("mouth.round", "mouth", "Round", 0, 0, 1),
  // The corners pulled apart, as an E is said, or drawn in, as an O is: a share of the mouth's width.
  posed("mouth.wide", "mouth", "Wide", 0, -1, 1),
  // The upper teeth, showing under the lip as an F or an E shows them, and as much of the opening as they fill.
  posed("mouth.teeth", "mouth", "Teeth", 0, 0, 1),
  ...flapRows("left"),
  ...flapRows("right"),
  ...handRows("left"),
  ...handRows("right")
]

const rows: ReadonlyMap<string, Row | Posed> = new Map([...DESIGN, ...POSE].map((row) => [row.key, row]))

/**
 * The row of a key, in either table.
 *
 * @stability unstable
 * @category getters
 * @since 0.1.0
 */
export const rowOf = (key: string): Row | Posed | undefined => rows.get(key)

/**
 * A key as the path to its number in the model.
 *
 * @stability unstable
 * @category getters
 * @since 0.1.0
 */
export const pathOf = (key: string): ReadonlyArray<string> => key.split(".")

/** The Schema of a key's number: finite, in its row's range, with its label and help. */
const number = (key: string) => {
  const row = rows.get(key)
  const [min, max] = row === undefined || ("kind" in row && row.kind === "choice") ? [-Infinity, Infinity] : [row.min, row.max]
  const help = row !== undefined && "help" in row ? row.help : undefined
  return Schema.Finite.check(Schema.isBetween({ minimum: min, maximum: max })).annotate({ title: row?.label ?? key, ...(help === undefined ? {} : { description: help }) })
}

const Side = Schema.Literals(["left", "right"])

/**
 * One eye, its openness its own and the rest shared with the other.
 *
 * @stability unstable
 * @category schemas
 * @since 0.1.0
 */
export const Eye = Schema.Struct({ side: Side, open: number("eyes.left.open") }).annotate({ ...Part.named("eye", { key: "side" }), title: "Eye" })

/**
 * One brow, how high it is raised its own.
 *
 * @stability unstable
 * @category schemas
 * @since 0.1.0
 */
export const Brow = Schema.Struct({ side: Side, raise: number("brows.left.raise") }).annotate({ ...Part.named("brow", { key: "side" }), title: "Brow" })

/**
 * One hand: where it floats beside the box, how it is turned, and its fingers' shape.
 *
 * @stability unstable
 * @category schemas
 * @since 0.1.0
 */
export const Hand = Schema.Struct({
  side: Side,
  x: number("hands.left.x"),
  y: number("hands.left.y"),
  turn: number("hands.left.turn"),
  curl: number("hands.left.curl"),
  point: number("hands.left.point"),
  thumb: number("hands.left.thumb"),
  front: number("hands.left.front"),
  scale: number("hands.left.scale")
}).annotate({ ...Part.named("hand", { key: "side" }), title: "Hand" })

/**
 * One top flap: how far open it swings on its hinge, and how far it rocks there.
 *
 * @stability unstable
 * @category schemas
 * @since 0.1.0
 */
export const Flap = Schema.Struct({ side: Side, open: number("flaps.left.open"), swing: number("flaps.left.swing") }).annotate({ ...Part.named("flap", { key: "side" }), title: "Flap" })

/**
 * A character: its name, the cast member it was made from, and its body, postage, flaps, tape, eyes, brows, mouth,
 * hands and beam, each a part a rule can pick. The parts are drawn in this order, so the flaps open over the box, a
 * hand a page grows floats over it, and the beam shines over all.
 *
 * @stability unstable
 * @category schemas
 * @since 0.1.0
 */
export const Model = Schema.Struct({
  name: Schema.String,
  cast: Schema.String,
  body: Schema.Struct({
    w: number("body.w"),
    h: number("body.h"),
    d: number("body.d"),
    round: number("body.round"),
    puff: number("body.puff"),
    size: number("body.size"),
    yaw: number("body.yaw"),
    pitch: number("body.pitch"),
    lean: number("body.lean"),
    turn: number("body.turn"),
    nod: number("body.nod"),
    squash: number("body.squash"),
    hop: number("body.hop"),
    tip: number("body.tip"),
    rack: number("body.rack"),
    bulge: number("body.bulge"),
    sag: number("body.sag"),
    spin: number("body.spin")
  }).annotate({ ...Part.named("body"), title: "Body" }),
  dents: Schema.Struct({ left: number("dents.left"), right: number("dents.right") }),
  postage: Schema.Struct({ kind: Schema.Literals(["label", "stamp"]), tape: number("postage.tape") }).annotate({ ...Part.named("postage"), title: "Postage" }),
  flaps: Schema.Struct({ left: Flap, right: Flap }),
  tape: Schema.Struct({ reach: number("tape.reach"), x: number("tape.x"), y: number("tape.y"), slack: number("tape.slack") }).annotate({ ...Part.named("tape"), title: "Tape" }),
  eyes: Schema.Struct({
    size: number("eyes.size"),
    tall: number("eyes.tall"),
    apart: number("eyes.apart"),
    height: number("eyes.height"),
    pupil: number("eyes.pupil"),
    lid: number("eyes.lid"),
    gazeX: number("eyes.gazeX"),
    gazeY: number("eyes.gazeY"),
    left: Eye,
    right: Eye
  }),
  brows: Schema.Struct({ length: number("brows.length"), weight: number("brows.weight"), gap: number("brows.gap"), angle: number("brows.angle"), left: Brow, right: Brow }),
  mouth: Schema.Struct({
    width: number("mouth.width"),
    height: number("mouth.height"),
    open: number("mouth.open"),
    smile: number("mouth.smile"),
    round: number("mouth.round"),
    wide: number("mouth.wide"),
    teeth: number("mouth.teeth")
  }).annotate({
    ...Part.named("mouth"),
    title: "Mouth"
  }),
  hands: Schema.Struct({ size: number("hands.size"), spread: number("hands.spread"), left: Hand, right: Hand }),
  beam: Schema.Struct({ on: number("beam.on"), x: number("beam.x"), y: number("beam.y"), spread: number("beam.spread") }).annotate({ ...Part.named("beam"), title: "Beam" })
}).annotate({ title: "Character", description: "A mailpiece with a face, top flaps and packing tape, and no hands, drawn as a box in perspective" })

/**
 * A character.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Model = typeof Model.Type
