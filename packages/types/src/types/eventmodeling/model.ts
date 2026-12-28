/**
 * Event modeling, the model Schema: frames in time order, each an entity of one of five kinds, fed by the frames it
 * names (or, naming none, by the last frame before it in another lane), showing a data block or data of its own, with
 * notes and given/when/then specifications on frames. A frame is keyed by its number as written (`01`).
 *
 * @since 1.0.0
 */
import * as M from "@effect-diagram/core/kit/Model"
import * as Part from "@effect-diagram/doc/Part"
import * as Schema from "effect/Schema"

/** ui (a screen), processor (an automation), command, readmodel or event. */
export const Kind = /*#__PURE__*/ Schema.Literals(["ui", "processor", "command", "readmodel", "event"])

export const Frame = /*#__PURE__*/ (() =>
  M.struct({
    id: Part.Id,
    kind: Kind,
    /** Its name, after its namespace and a dot when it has one: `Cart.ItemAdded`. */
    entity: Schema.String,
    /** Starts a new thread of time: nothing feeds it unless it names a source. */
    reset: M.bool,
    sources: M.opt(Schema.Array(Part.ref("frames"))),
    /** The data block it shows. */
    ref: M.optRef("data"),
    dataType: M.str,
    /** Data of its own, shown when it names no block. */
    data: M.str
  }, "Frame"))()

export const Data = /*#__PURE__*/ (() => M.struct({ id: Part.Id, dataType: M.str, value: Schema.String }, "Data"))()

export const Note =
  /*#__PURE__*/ (() => M.struct({ frame: Part.ref("frames"), dataType: M.str, text: Schema.String }, "Note"))()

const Statement = /*#__PURE__*/ (() => M.struct({ kind: Kind, name: Schema.String }, "EventStatement"))()

export const Specification = /*#__PURE__*/ (() =>
  M.struct({
    frame: Part.ref("frames"),
    given: Schema.Array(Statement),
    when: M.opt(Schema.Array(Statement)),
    then: Schema.Array(Statement)
  }, "Specification"))()

const _Model = /*#__PURE__*/ (() =>
  M.model({
    /** Names declared with `entity`; not drawn. */
    entities: M.strs,
    frames: Part.collection(Frame, { role: "node", label: "entity", order: true }),
    data: M.opt(Part.collection(Data, { role: "item" })),
    notes: M.opt(Part.collection(Note, { role: "note", label: "text" })),
    specifications: M.opt(Part.collection(Specification, { role: "note" }))
  }, { identifier: "EventModeling", title: "Event model" }))()

export interface EventModeling extends M.Of<typeof _Model> {}
export type Data = typeof Data.Type
export type Note = typeof Note.Type
export type Frame = typeof Frame.Type
export type Kind = typeof Kind.Type
export type Specification = typeof Specification.Type
export const Model: Schema.Codec<EventModeling, unknown> = _Model
