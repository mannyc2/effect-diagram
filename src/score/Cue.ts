/**
 * A score's cues as data: what changes, and when. A cue is anchored on a time, a word of a line the script says, or
 * the end of another cue, each with a delay, or on the latest of several; it lasts its `duration`, and where it
 * `lands` it ends on its anchor, so a part arrives on the word. Eleven kinds, one Schema: an Edit of the model, played
 * as a motion from one drawing to the next; a Vary, which walks every number between two models; a Pose, which puts
 * on one of the score's poses; a Restyle, which repaints the drawing in one of the score's looks; a Step and a Pin,
 * which light what a reader would; a Camera, which aims at parts; a Follow, which keeps a part in view; a Cut, which
 * cuts to one of the score's camera set-ups; a Drag, a reader's drag of a part to the choice it names by its
 * label; and a Contact, a moment a part touches a page, which changes nothing the score draws and is what a browser's
 * glue sends as input. An Edit's and a Vary's changes are JSON Patch operations, the Edit Schema a problem's fix is.
 *
 * @since 0.1.0
 */
import { Match, Schema } from "effect"
import * as Schemas from "../internal/score/Schemas.ts"
import * as Problem from "../model/Problem.ts"
import * as Selector from "../model/Selector.ts"

/**
 * When a cue starts, or where it lands: a time, in milliseconds from the score's start; a line of the script, at its
 * start or at a word of it, the `nth` time the line says the word; the end of the cue named in `after`; or the latest
 * of several. Each takes a `delay` in milliseconds after it, or before it where it is negative.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Anchor =
  | Readonly<{ ms: number; delay?: number | undefined }>
  | Readonly<{ line: string; word?: string | undefined; nth?: number | undefined; delay?: number | undefined }>
  | Readonly<{ after: string; delay?: number | undefined }>
  | Readonly<{ max: ReadonlyArray<Anchor>; delay?: number | undefined }>

const delay = Schema.optional(Schema.Finite.annotate({ description: "Milliseconds after the anchor, or before it where it is negative" }))

/**
 * When a cue starts, or where it lands.
 *
 * @stability unstable
 * @category schemas
 * @since 0.1.0
 */
export const Anchor: Schema.Codec<Anchor> = Schema.Union([
  Schema.Struct({ ms: Schema.Finite.annotate({ description: "Milliseconds from the score's start" }), delay }),
  Schema.Struct({
    line: Schema.String.annotate({ description: "The id of a line of the script, such as L05" }),
    word: Schema.optional(Schema.String.annotate({ description: "A word the line says, as it is written, case and marks aside; none is the line's start" })),
    nth: Schema.optional(Schema.Int.check(Schema.isGreaterThanOrEqualTo(1)).annotate({ description: "Which time the line says the word, from 1" })),
    delay
  }),
  Schema.Struct({ after: Schema.String.annotate({ description: "The id of the cue whose end this is" }), delay }),
  Schema.Struct({ max: Schema.Array(Schema.suspend((): Schema.Codec<Anchor> => Anchor)).annotate({ description: "Anchors, of which the latest is this" }), delay })
]).annotate({ title: "Anchor", description: "When a cue starts: a time, a word of a line, the end of a cue, or the latest of several" })

/**
 * The order parts of an Edit come in, one after another: as a reader reads them, top to bottom and left to right; as
 * they are drawn; as the type's steps walk them; as a list of the model has them, by its JSON pointer; or by their
 * ids.
 *
 * @stability unstable
 * @category schemas
 * @since 0.1.0
 */
export const Order = Schema.Union([
  Schema.Literals(["reading", "drawn", "steps"]),
  Schema.Struct({ list: Schema.String.annotate({ description: "A JSON pointer to a list of the model, such as /nodes" }) }),
  Schema.Array(Schema.String.annotate({ description: "A part's id, such as node:a" }))
])

/**
 * The order parts of an Edit come in.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Order = typeof Order.Type

/** What every cue has: its anchor, and its name, length and alignment where it has them. */
const Common = {
  id: Schema.optional(Schema.String.annotate({ description: "The cue's name, which another's `after` names" })),
  at: Anchor,
  duration: Schema.optional(Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0)).annotate({ description: "How long the change takes, in milliseconds" })),
  align: Schema.optional(Schema.Literals(["starts", "lands"]).annotate({ description: "starts begins the change at its anchor; lands ends it there" }))
}

const Patch = Schema.Array(Problem.Edit).annotate({ description: "The edits to the model, as JSON Patch operations" })

/**
 * One cue of a score, of eleven kinds by its `_tag`. An Edit changes the model by its patch, played as a motion, staged
 * by default, or with its parts one after another in an `order`, and its lines drawn on where it `trace`s them. A Vary
 * changes it by its patch and walks every number between, a list's items by their keys. A Pose puts on the score's
 * pose of the name it gives, on that pose's layer, putting back first what the pose before it on the layer changed,
 * and walks as a Vary does. A Restyle paints the drawing in the score's look of the name it gives, or in its own
 * paint for null, moving nothing, each mark's paint blended. A Step lights the step of the type's steps it names,
 * from 0, and a Pin the part it names by its mark's id, and null puts either out. A Camera aims at the parts its
 * selector picks, with `pad` pixels round them, or at the whole drawing for null. A Follow keeps the parts its
 * selector picks in view until its `until`. A Cut cuts to the score's set-up of the name it gives, at once where it
 * takes no time, as it does by default. A Drag drags a part, by its mark's id, to the choice of it whose label is
 * `to`. A Contact sends a page its `kind` of input on a point or a place of the page's layout by its id, `by` the part
 * that touches, and takes no time.
 *
 * @stability unstable
 * @category schemas
 * @since 0.1.0
 */
export const Cue = Schema.TaggedUnion({
  Edit: {
    ...Common,
    patch: Patch,
    order: Schema.optional(Order),
    overlap: Schema.optional(Schema.Finite.check(Schema.isBetween({ minimum: 0, maximum: 1 })).annotate({ description: "How much of each part's time overlaps the one before it, from 0 to 1" })),
    trace: Schema.optional(Schema.Boolean.annotate({ description: "true draws the lines that come on along their length, and those that go off" }))
  },
  Vary: { ...Common, patch: Patch },
  Pose: { ...Common, pose: Schema.String.annotate({ description: "The name of one of the score's poses" }) },
  Restyle: { ...Common, look: Schema.NullOr(Schema.String.annotate({ description: "The name of one of the score's looks" })) },
  Step: { ...Common, step: Schema.NullOr(Schema.Int.check(Schema.isGreaterThanOrEqualTo(0))) },
  Pin: { ...Common, part: Schema.NullOr(Schema.String.annotate({ description: "The id of the mark pinned" })) },
  Camera: { ...Common, on: Schema.NullOr(Selector.Selector), pad: Schema.optional(Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0))) },
  Follow: { ...Common, on: Selector.Selector, until: Anchor },
  Cut: { ...Common, setup: Schema.String.annotate({ description: "The name of one of the score's camera set-ups" }) },
  Drag: { ...Common, part: Schema.String.annotate({ description: "The id of the mark a reader grabs" }), to: Schema.String.annotate({ description: "The label of the choice it is dragged to" }) },
  Contact: {
    ...Common,
    kind: Schemas.ContactKind,
    on: Schemas.ContactOn,
    ...Schemas.ContactMeta
  }
}).annotate({ title: "Cue", description: "One change of a score, and when it comes" })

/**
 * One cue of a score.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Cue = typeof Cue.Type

/**
 * A cue's kind.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Kind = Cue["_tag"]

/**
 * How long a change of each kind takes where its cue gives no `duration`, in milliseconds. A Follow lasts until its
 * `until`, a Cut takes no time, so it cuts, and a Contact none, as a touch is a moment.
 *
 * @stability unstable
 * @category constants
 * @since 0.1.0
 */
export const LENGTH: Readonly<Record<Kind, number>> = { Edit: 600, Vary: 600, Pose: 600, Restyle: 600, Step: 300, Pin: 300, Camera: 1000, Follow: 0, Cut: 0, Drag: 1200, Contact: 0 }

/**
 * What a cue changes, of the three a frame is made of: the model, its light, or the camera; or the page beside it, which
 * a contact touches. Two changes of one at once are a problem; changes of two may overlap, as a camera aims while the
 * model changes, and a contact lands while a part moves.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Channel = "model" | "light" | "camera" | "contact"

/**
 * What a cue changes: an Edit, a Vary, a Pose, a Restyle and a Drag the model, a Step and a Pin its light, a Camera, a
 * Follow and a Cut the camera, and a Contact the page's. A Restyle is the model's, so a look changes while the model
 * holds still.
 *
 * @stability unstable
 * @category getters
 * @since 0.1.0
 */
export const channelOf = (cue: Cue): Channel =>
  Match.value(cue).pipe(
    Match.tag("Step", "Pin", () => "light" as const),
    Match.tag("Camera", "Follow", "Cut", () => "camera" as const),
    Match.tag("Contact", () => "contact" as const),
    Match.orElse(() => "model" as const)
  )

/**
 * The words of a script as said: each line by its id, its words in order, each with the milliseconds it starts and
 * ends at, from the score's start. A video's cue table, in milliseconds.
 *
 * @stability unstable
 * @category schemas
 * @since 0.1.0
 */
export const Words = Schema.Record(Schema.String, Schema.Array(Schema.Tuple([Schema.String, Schema.Finite, Schema.Finite]))).annotate({
  title: "Words",
  description: "Each line of the script by its id, its words in order, each with the milliseconds it starts and ends at"
})

/**
 * The words of a script as said.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Words = typeof Words.Type
