/**
 * The character's state and the facts it takes (DESIGN-3 §4, §5). The state is where it is and how its body and face
 * are, a Schema whose numbers blend (`Mix`): its body's shape, its face (the mood's, on a layer of its own), the
 * words it says, a line it runs along, a shape it becomes, the pieces it splits into, the fact it last took, which
 * its manner reads, and the poses it knows by name beyond its moods (DESIGN-3 §10: a drop saves one, a script takes
 * it by name). A pose's body is held as its face holds a mood: every move comes back to it. The facts are the
 * library's shared ones it understands (an arrival, a pose, a hover, a press, a grip and a drop) and its own (a trace,
 * a morph, a split and a merge, words, a wait, a reaction, a drawing built, an edit).
 */
import * as Mix from "effect-diagram/Mix"
import * as Script from "effect-diagram/Script"
import * as Stage from "effect-diagram/Stage"
import * as Schema from "effect/Schema"
import { BodyPose, Face, faceOf, type Mood, moods, NEUTRAL, UPRIGHT } from "./Rig.ts"
import { home, R } from "./Stage.ts"

const id = Schema.optionalKey(Schema.String)
const Part = Stage.Part
export const MoodName = Schema.Literals(moods)

export const Traced = Schema.TaggedStruct("Traced", { part: Part, id })
export const Became = Schema.TaggedStruct("Became", { part: Part, id })
export const Split = Schema.TaggedStruct("Split", {
  parts: Schema.Array(Part).check(Schema.isMinLength(1), Schema.isMaxLength(8)),
  id
})
export const Merged = Schema.TaggedStruct("Merged", { on: Schema.optionalKey(Part), id })
export const Said = Schema.TaggedStruct("Said", { text: Schema.String, mood: Schema.optionalKey(MoodName), id })
export const Waited = Schema.TaggedStruct("Waited", {
  ms: Schema.Finite.check(Schema.isBetween({ minimum: 0, maximum: 10_000 })),
  id
})
export const Reacted = Schema.TaggedStruct("Reacted", { kind: Schema.Literals(["cheer", "shrug", "nod", "bonk"]), id })
/** A drawn block built part by part, its parts in reading order, within `budget` ms. */
export const Drew = Schema.TaggedStruct("Drew", {
  block: Part,
  parts: Schema.Array(Part),
  budget: Schema.Finite.check(Schema.isBetween({ minimum: 1000, maximum: 8000 })),
  id
})
export const Edited = Schema.TaggedStruct("Edited", { edit: Schema.String, id })

export const Fact = Schema.Union([
  Script.Arrived,
  Script.Posed,
  Script.Hovered,
  Script.Pressed,
  Script.Held,
  Script.Dropped,
  Traced,
  Became,
  Split,
  Merged,
  Said,
  Waited,
  Reacted,
  Drew,
  Edited
]).pipe(Schema.toTaggedUnion("_tag"))
export type Fact = typeof Fact.Type

const Point = Stage.Point
const n = Schema.Finite

/**
 * The body's shape (its axis in degrees, blended the short way round; how far it leans over its feet, in degrees, +
 * to the right) and what moves on it: eyes, lids, mouth.
 */
export const Body = Schema.Struct({
  radius: n,
  squash: n,
  axis: n.annotate(Mix.angle),
  lean: n,
  length: n,
  thinning: n,
  arrow: n,
  look: Point,
  spin: n,
  opacity: n,
  blink: n,
  talk: n,
  jaw: n
})
export type Body = typeof Body.Type

/** A pose saved by name (a drop on a board saves one): a face, a body pose, or both, laid over the state taking it. */
export const Saved = Schema.Struct({ face: Schema.optionalKey(Face), body: Schema.optionalKey(BodyPose) })
export type Saved = typeof Saved.Type

/** The pose a drop on the character's board saves, which a tour takes by name: before any drop, it lays nothing. */
export const YOURS = "yours"

export const State = Schema.Struct({
  /** The head's centre, in document px. */
  at: Point,
  body: Body,
  face: Face,
  mood: MoodName,
  /** What it is saying: the bubble's words. */
  words: Schema.String,
  /** A line it runs along (flat cubic points), the shares of it its head and tail are at, and its trail's opacity. */
  path: Schema.Array(n),
  head: n,
  tail: n,
  trail: n,
  /** A part's outline as the body's own points, and how far the body has become it. */
  shape: Schema.Array(n),
  morph: n,
  /** Where each piece goes, and how far apart the body is. */
  pieces: Schema.Array(Point),
  apart: n,
  act: Schema.optionalKey(Fact),
  /** The poses it knows by name beyond its moods: data, as a drop saves them and a script takes them. */
  poses: Schema.Record(Schema.String, Saved),
  /** The body's shape it holds, a pose's it took (absent, upright): where its body comes back to at rest. */
  stance: Schema.optionalKey(BodyPose)
})
export type State = typeof State.Type

/** The body at rest: 36 px across, round, its squash upright, still. */
const STILL = { squash: 0, lean: 0, length: 0, arrow: 0, spin: 0, blink: 0, talk: 0, jaw: 0 }
export const BODY: Body = { ...STILL, radius: R, axis: 90, thinning: 0.35, look: { x: 0, y: 0 }, opacity: 1 }

/** What a state lets go of when it rests: its words, a line it ran along, a shape it became. */
const LET_GO = { words: "", path: [], head: 0, tail: 0, trail: 0, shape: [], morph: 0 }

const rad = (deg: number): number => (deg * Math.PI) / 180

/** Where a body stretched into a line stands: its tail, a body's length back from its head. */
export const standOf = (s: State): Stage.Point => ({
  x: s.at.x - Math.cos(rad(s.body.axis)) * Math.max(0, s.body.length),
  y: s.at.y - Math.sin(rad(s.body.axis)) * Math.max(0, s.body.length)
})

/**
 * A state with what it did last let go: its body at rest where it stands, in the shape it holds; no words, line or
 * shape.
 */
export const rest = (s: State): State => ({
  ...s,
  ...LET_GO,
  at: standOf(s),
  body: s.stance === undefined ? BODY : { ...BODY, ...s.stance }
})

/** A state with its body upright, for a move that reshapes it (a point, a trace, a morph): the shape it holds let be. */
export const upright = (s: State): State => ({ ...s, body: { ...s.body, ...UPRIGHT } })

/** A state with a mood's face. */
export const withMood = (s: State, mood: Mood): State => ({ ...s, mood, face: faceOf(mood) })

/** Where the character starts: at home, still, neutral. */
export const start = (view: Stage.Box): State => ({
  ...LET_GO,
  at: home(view),
  body: BODY,
  face: NEUTRAL,
  mood: "neutral",
  pieces: [],
  apart: 0,
  poses: { [YOURS]: {} }
})

/** A state with a saved pose laid over it: its face, and its body's squash, axis and lean, which it then holds. */
export const laid = (s: State, pose: Saved): State => ({
  ...s,
  face: pose.face ?? s.face,
  ...(pose.body === undefined ? {} : { body: { ...s.body, ...pose.body }, stance: pose.body })
})
