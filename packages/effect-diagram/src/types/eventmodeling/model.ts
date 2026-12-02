/**
 * Event modeling, the model Schema: frames in time order, each an entity of one of five kinds, fed by the frames it
 * names (or, naming none, by the last frame before it in another lane), showing a data block or data of its own, with
 * notes and given/when/then specifications on frames. A frame is keyed by its number as written (`01`).
 *
 * @since 1.0.0
 */
import * as Schema from "effect/Schema"
import * as Diagram from "../../Diagram.ts"
import * as Part from "../../Part.ts"

const opt = Schema.optionalKey

/** ui (a screen), processor (an automation), command, readmodel or event. */
export const Kind = /*#__PURE__*/ Schema.Literals(["ui", "processor", "command", "readmodel", "event"])

export const Frame = /*#__PURE__*/ (() =>
  Schema.Struct({
    id: Part.Id,
    kind: Kind,
    /** Its name, after its namespace and a dot when it has one: `Cart.ItemAdded`. */
    entity: Schema.String,
    /** Starts a new thread of time: nothing feeds it unless it names a source. */
    reset: opt(Schema.Boolean),
    sources: opt(Schema.Array(Part.ref("frames"))),
    /** The data block it shows. */
    ref: opt(Part.ref("data")),
    dataType: opt(Schema.String),
    /** Data of its own, shown when it names no block. */
    data: opt(Schema.String)
  }).annotate({ identifier: "Frame" }))()

export const Data =
  /*#__PURE__*/ (() =>
    Schema.Struct({ id: Part.Id, dataType: opt(Schema.String), value: Schema.String }).annotate({
      identifier: "Data"
    }))()

export const Note =
  /*#__PURE__*/ (() =>
    Schema.Struct({ frame: Part.ref("frames"), dataType: opt(Schema.String), text: Schema.String }).annotate({
      identifier: "Note"
    }))()

const Statement = /*#__PURE__*/ Schema.Struct({ kind: Kind, name: Schema.String })

export const Specification = /*#__PURE__*/ (() =>
  Schema.Struct({
    frame: Part.ref("frames"),
    given: Schema.Array(Statement),
    when: opt(Schema.Array(Statement)),
    then: Schema.Array(Statement)
  }).annotate({ identifier: "Specification" }))()

export const Model = /*#__PURE__*/ (() =>
  Schema.Struct({
    ...Diagram.fields,
    /** Names declared with `entity`; not drawn. */
    entities: opt(Schema.Array(Schema.String)),
    frames: Part.collection(Frame, { role: "node", label: "entity", order: true }),
    data: opt(Part.collection(Data, { role: "item" })),
    notes: opt(Part.collection(Note, { role: "note", label: "text" })),
    specifications: opt(Part.collection(Specification, { role: "note" }))
  }).annotate({ identifier: "EventModeling", title: "Event model" }))()

export type EventModeling = typeof Model.Type
export type Frame = typeof Frame.Type
export type Kind = typeof Kind.Type
export type Specification = typeof Specification.Type
