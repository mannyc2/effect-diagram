/**
 * A film as an agent writes it, and the motion tools' requests and answers, as Schemas: the page a host read, the
 * cast (each line a type served, its first state and its script), the page's scroll and the camera, and what `cast`,
 * `film_plan` and `film_sheet` answer. `Agent` re-exports them; the CLI's `film` command reads a film file with them.
 */
import * as Problem from "@effect-diagram/doc/Problem"
import * as Page from "@effect-diagram/motion/Page"
import * as Position from "@effect-diagram/motion/Position"
import * as Script from "@effect-diagram/motion/Script"
import * as View from "@effect-diagram/motion/View"
import * as Look from "@effect-diagram/scene/Look"
import * as Schema from "effect/Schema"
import { GuideSchema } from "./agentTypes.ts"

const opt = Schema.optional
const about = <S extends Schema.Top>(schema: S, description: string): S["Rebuild"] => schema.annotate({ description })
const field = <S extends Schema.Top>(schema: S, description: string) => about(opt(schema), description)

const positive = /*#__PURE__*/ Schema.Finite.check(/*#__PURE__*/ Schema.isGreaterThan(0))
const ms = /*#__PURE__*/ Schema.Finite.check(/*#__PURE__*/ Schema.isGreaterThanOrEqualTo(0))
const problems = /*#__PURE__*/ Schema.Array(Problem.Problem)

/** One entry of a script: a fact on a time, on a narrated word, or (with neither) after the fact before it. */
export const FilmEntry = /*#__PURE__*/ Schema.Struct({
  at: /*#__PURE__*/ field(Schema.Finite, "When the fact's moment lands, in ms from the film's start"),
  word: /*#__PURE__*/ field(
    Position.CueSchema,
    "A word of the narration: the fact's moment lands when it is said. Of a word said more than once, which use: its " +
      "line, its nth use there (1 the first), or both"
  ),
  fact: /*#__PURE__*/ about(
    Schema.Unknown,
    "One of the facts the line's actor understands, by _tag: cast gives each type's, as its script's JSON Schema"
  )
})
export type FilmEntry = typeof FilmEntry.Type

/** A script as JSON: its entries, in order. */
export const FilmScript = /*#__PURE__*/ Schema.Struct({
  entries: /*#__PURE__*/ about(
    /*#__PURE__*/ Schema.Array(FilmEntry),
    "Facts in order: each on a time (at), on a word (word), or after the one before"
  )
})
export type FilmScript = typeof FilmScript.Type

/** The page a film plays on, as a host read it: its parts by id, what can be stood on, and its view. */
export const FilmPage = /*#__PURE__*/ Schema.Struct({
  parts: /*#__PURE__*/ about(
    /*#__PURE__*/ Schema.Union([
      /*#__PURE__*/ Schema.Record(Page.Part, /*#__PURE__*/ Schema.Union([Page.Box, Page.Shape])),
      /*#__PURE__*/ Schema.Array(/*#__PURE__*/ Schema.Tuple([Page.Part, Page.Shape]))
    ]),
    "The page's parts by id, in document px: each a box {x, y, width, height} or a shape {box, words, outline," +
      " label}; or a Page.Snapshot's [id, shape] pairs"
  ),
  surfaces: /*#__PURE__*/ field(
    /*#__PURE__*/ Schema.Array(Page.Surface),
    "What can be stood on: each part's top edge unless given"
  ),
  view: /*#__PURE__*/ about(Page.Box, "The part of the page on screen when it was read, in document px")
})
export type FilmPage = typeof FilmPage.Type

/** One line of the cast: an actor of a type served, from its first state, by its script. */
export const FilmMember = /*#__PURE__*/ Schema.Struct({
  type: /*#__PURE__*/ about(Schema.String, "A type served, by name (cast lists them): every one is an actor"),
  name: /*#__PURE__*/ field(
    Schema.String,
    "Its name in the film, which the camera watches and follows it by: its type's unless given"
  ),
  first: /*#__PURE__*/ field(
    Schema.Unknown,
    "Its first state: a model of its type in the JSON form; the type's example unless given"
  ),
  script: /*#__PURE__*/ field(FilmScript, "Its script; none keeps it as it is"),
  at: /*#__PURE__*/ field(Page.Point, "Where its drawing's origin is on the page, in document px; 0, 0 unless given"),
  width: /*#__PURE__*/ field(positive, "The room it is drawn in, in px: a diagram re-forms to fit it"),
  fixed: /*#__PURE__*/ field(Schema.Boolean, "Drawn in the frame's own space, not riding the page's scroll")
})
export type FilmMember = typeof FilmMember.Type

/** The page's scroll: `Scrolled` facts, and how a part comes into view. */
export const FilmScroll = /*#__PURE__*/ Schema.Struct({
  script: /*#__PURE__*/ about(FilmScript, "Scrolled facts: the part the page shows, on its time"),
  align: /*#__PURE__*/ field(
    /*#__PURE__*/ Schema.Literals(["start", "center", "end", "nearest"]),
    "Where the part comes to rest in the frame: its top at the top (start, the default), its middle in the middle," +
      " its bottom at the bottom, or by the least scroll that shows it"
  ),
  margin: /*#__PURE__*/ field(Schema.Finite, "Room kept between the part and the frame's edge, in px"),
  most: /*#__PURE__*/ field(Schema.Finite, "The most the page scrolls: its height less the frame's"),
  pace: /*#__PURE__*/ field(
    /*#__PURE__*/ Schema.Struct({
      base: /*#__PURE__*/ field(ms, "The least a scroll takes, in ms"),
      speed: /*#__PURE__*/ field(positive, "How fast it goes, in px a second"),
      curve: /*#__PURE__*/ field(Look.CurveSpecSchema, "The curve it moves along")
    }),
    "How long a scroll takes"
  )
})
export type FilmScroll = typeof FilmScroll.Type

const Pace = /*#__PURE__*/ Schema.Struct({
  base: /*#__PURE__*/ field(ms, "The least a move takes, in ms"),
  pan: /*#__PURE__*/ field(positive, "How fast it pans, in frame widths a second"),
  zoom: /*#__PURE__*/ field(positive, "How fast it zooms, in doublings a second"),
  curve: /*#__PURE__*/ field(Look.CurveSpecSchema, "The curve it moves along")
})

const Shake = /*#__PURE__*/ Schema.Struct({
  threshold: /*#__PURE__*/ about(Schema.Finite, "The least force that shakes it: a contact's speed, in px a second"),
  amount: /*#__PURE__*/ about(Schema.Finite, "How far it shakes, in the frame's px, for each px a second of force"),
  most: /*#__PURE__*/ field(Schema.Finite, "The most it shakes, in the frame's px"),
  length: /*#__PURE__*/ about(ms, "How long it takes to die away, in ms"),
  frequency: /*#__PURE__*/ about(positive, "How fast it shakes, in Hz")
})

/** The camera: its shots (`View` facts) and how it frames and moves. */
export const FilmCamera = /*#__PURE__*/ Schema.Struct({
  shots: /*#__PURE__*/ about(
    FilmScript,
    "What the camera looks at, on times: LookedAt (the action, the page, parts or a box) and Followed facts"
  ),
  watching: /*#__PURE__*/ field(
    /*#__PURE__*/ Schema.Array(Schema.String),
    "The lines it watches, by name: the action is theirs; the whole cast unless given"
  ),
  opening: /*#__PURE__*/ field(
    /*#__PURE__*/ Schema.Union([/*#__PURE__*/ Schema.NonEmptyArray(Schema.String), View.View]),
    "What the film opens on: some of the page's parts, or a view; the whole page unless given"
  ),
  zoom: /*#__PURE__*/ field(
    /*#__PURE__*/ Schema.Struct({ min: /*#__PURE__*/ opt(positive), max: /*#__PURE__*/ opt(positive) }),
    "How far it may zoom: 1 to 1 (a camera that only pans) unless given"
  ),
  padding: /*#__PURE__*/ field(Schema.Finite, "Room kept round what it frames, in the page's px"),
  focus: /*#__PURE__*/ field(Page.Box, "The part of the frame what it frames is fitted into, in the frame's px"),
  pace: /*#__PURE__*/ field(Pace, "How long a move of the camera takes"),
  lag: /*#__PURE__*/ field(ms, "How long after an actor lands the camera's move to the action settles, in ms"),
  smooth: /*#__PURE__*/ field(ms, "How far back a followed actor's path is smoothed over, in ms"),
  shake: /*#__PURE__*/ field(Shake, "How it answers a press with force")
})
export type FilmCamera = typeof FilmCamera.Type

/** A picture under every frame: the page as it looked. */
export const FilmPlate = /*#__PURE__*/ Schema.Struct({
  href: /*#__PURE__*/ about(
    Schema.String,
    "Where the picture comes from, as a node's: an https or http address, a safe relative path, `asset:<id>`, or a " +
      "raster data URL; all but a data URL load through the host's assets"
  ),
  box: /*#__PURE__*/ field(Page.Box, "Where it is drawn, in document px: the page's view unless given"),
  fixed: /*#__PURE__*/ field(Schema.Boolean, "Drawn in the frame's own space, not riding the page's scroll")
})
export type FilmPlate = typeof FilmPlate.Type

/** A frame rate: frames a second as a number, or exactly as a ratio in text (`30000/1001`). */
export const FilmRate = /*#__PURE__*/ Schema.Union([positive, Schema.RationalFromString])
export type FilmRate = typeof FilmRate.Type

/**
 * A film in a request: its cast drawn over its page, the page's scroll and the camera, at a size and a rate.
 * @stability unstable
 */
export const FilmInput = /*#__PURE__*/ Schema.Struct({
  cast: /*#__PURE__*/ about(
    /*#__PURE__*/ Schema.Array(FilmMember),
    "The lines, each an actor of a type served, drawn in order: the first underneath"
  ),
  page: /*#__PURE__*/ field(
    FilmPage,
    "The page the film plays on, as a host read it; an empty page the frame's size unless given"
  ),
  scroll: /*#__PURE__*/ field(FilmScroll, "The page's scroll: none unless given"),
  camera: /*#__PURE__*/ field(FilmCamera, "The camera: the whole frame, still, unless given"),
  plate: /*#__PURE__*/ field(FilmPlate, "A picture of the page under every frame"),
  width: /*#__PURE__*/ field(
    positive,
    "The frame's width in px: the page's view's unless given, else the widest first drawing's"
  ),
  height: /*#__PURE__*/ field(
    positive,
    "The frame's height in px: the page's view's unless given, else the tallest first drawing's"
  ),
  rate: /*#__PURE__*/ field(FilmRate, "Frames a second: a number, or a ratio as text (30000/1001); 60 unless given"),
  narration: /*#__PURE__*/ field(
    /*#__PURE__*/ Schema.Array(
      /*#__PURE__*/ Schema.Struct({
        line: /*#__PURE__*/ Schema.optional(Schema.String),
        word: Schema.String,
        time: Schema.Finite
      })
    ),
    "The narration's words on their times, in ms, each with the name of its line if it has one: what an entry's word " +
      "lands on"
  )
})
export type FilmInput = typeof FilmInput.Type

/** @stability unstable */
export const CastParams = /*#__PURE__*/ Schema.Struct({
  type: /*#__PURE__*/ field(
    Schema.String,
    "A type's name: its state's and script's JSON Schemas, its facts, its poses and an example first state"
  )
})
export type CastParams = typeof CastParams.Type

const character = {
  type: Schema.String,
  use: Schema.String,
  moving: /*#__PURE__*/ about(
    Schema.Boolean,
    "Whether it moves by a manner of its own; a type that doesn't takes patches to its model, blended"
  ),
  facts: /*#__PURE__*/ about(/*#__PURE__*/ Schema.Array(Schema.String), "The facts it understands, by _tag"),
  poses: /*#__PURE__*/ about(/*#__PURE__*/ Schema.Array(Schema.String), "Its pose names, where its facts name them")
}

/** A character as `cast` lists it. */
export const Character = /*#__PURE__*/ Schema.Struct(character)
export type Character = typeof Character.Type

/** @stability unstable */
export const CastResult = /*#__PURE__*/ Schema.Union([
  /*#__PURE__*/ Schema.TaggedStruct("Cast", { cast: /*#__PURE__*/ Schema.Array(Character), advice: Schema.String }),
  /*#__PURE__*/ Schema.TaggedStruct("Character", character).pipe(
    /*#__PURE__*/ Schema.fieldsAssign({
      state: GuideSchema,
      script: GuideSchema,
      first: Schema.Unknown,
      advice: Schema.String
    })
  ),
  /*#__PURE__*/ Schema.TaggedStruct("Refused", { problems, advice: Schema.String })
])
export type CastResult = typeof CastResult.Type

/** @stability unstable */
export const FilmPlanParams = /*#__PURE__*/ Schema.Struct({ film: FilmInput })
export type FilmPlanParams = typeof FilmPlanParams.Type

/** A line as planned: its moments, contacts and spans on their frames, their `fact` the entry each came from. */
export const PlannedLine = /*#__PURE__*/ Schema.Struct({
  name: Schema.String,
  type: /*#__PURE__*/ about(Schema.String, "Its type's name, or scroll or camera"),
  at: /*#__PURE__*/ about(Schema.String, "Where it is in the film: /cast/0, /scroll, /camera"),
  duration: /*#__PURE__*/ about(Schema.DurationFromMillis, "Where its last move ends, in ms"),
  moments: /*#__PURE__*/ Schema.Array(Script.Moment),
  contacts: /*#__PURE__*/ Schema.Array(Script.Contact),
  spans: /*#__PURE__*/ Schema.Array(Script.Span)
})
export type PlannedLine = typeof PlannedLine.Type

/** The film as a whole: its size, rate, length and frames. */
export const FilmShape = /*#__PURE__*/ Schema.Struct({
  width: Schema.Finite,
  height: Schema.Finite,
  rate: /*#__PURE__*/ about(Schema.String, "Frames a second, exact: 60, 30000/1001"),
  duration: /*#__PURE__*/ about(Schema.DurationFromMillis, "Where its last line ends, in ms"),
  frames: Schema.Int
})
export type FilmShape = typeof FilmShape.Type

/** @stability unstable */
export const FilmPlanResult = /*#__PURE__*/ Schema.Struct({
  problems,
  summary: Schema.String,
  film: /*#__PURE__*/ opt(FilmShape),
  lines: /*#__PURE__*/ Schema.Array(PlannedLine)
})
export type FilmPlanResult = typeof FilmPlanResult.Type

/** @stability unstable */
export const FilmSheetParams = /*#__PURE__*/ Schema.Struct({
  film: FilmInput,
  line: /*#__PURE__*/ field(Schema.String, "The line to draw, by name: the cast's first unless given"),
  as: /*#__PURE__*/ field(/*#__PURE__*/ Schema.Literals(["png", "svg"]), "A png to look at (the default), or svg"),
  columns: /*#__PURE__*/ field(
    /*#__PURE__*/ Schema.Int.check(/*#__PURE__*/ Schema.isBetween({ minimum: 1, maximum: 12 })),
    "Stills in a row: about as many rows as columns unless given"
  ),
  scheme: /*#__PURE__*/ field(/*#__PURE__*/ Schema.Literals(["light", "dark"]), "light or dark")
})
export type FilmSheetParams = typeof FilmSheetParams.Type

/**
 * One still of a contact sheet: the key's time and frame, its moment's name, and the entry whose fact made it; the
 * first still, where the line starts, has neither.
 */
export const Still = /*#__PURE__*/ Schema.Struct({
  time: Schema.DurationFromMillis,
  frame: Script.Frame,
  name: /*#__PURE__*/ opt(Schema.String),
  fact: /*#__PURE__*/ opt(Schema.Int)
})
export type Still = typeof Still.Type

const sheetVariant = <const T extends string, F extends Schema.Struct.Fields>(tag: T, extra: F) =>
  Schema.TaggedStruct(tag, { problems, line: Schema.String, stills: Schema.Array(Still), ...extra })

/** @stability unstable */
export const FilmSheetResult = /*#__PURE__*/ Schema.Union([
  /*#__PURE__*/ sheetVariant("Png", { png: Schema.Uint8Array }),
  /*#__PURE__*/ sheetVariant("Svg", { svg: Schema.String }),
  /*#__PURE__*/ Schema.TaggedStruct("Refused", { problems, words: Schema.String })
])
export type FilmSheetResult = typeof FilmSheetResult.Type
