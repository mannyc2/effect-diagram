/**
 * Sequence, part 1 of 4: the model Schema. Who takes part, and what passes between them, in order.
 *
 * - `participants`, in column order: a label, a kind (a box, a person, a database, ...), the box they stand in.
 * - `boxes`: participants grouped under a label and a colour.
 * - `steps`, one flat list in time order: messages, notes, activations, numbering, blocks (`loop`, `alt`, `opt`,
 *   `par`, `critical`, `break`, `rect`) and branches (`else`, `and`, `option`). A step inside a block names it in
 *   `in`; a block holds the steps right after it that name it, and a branch splits it into parts. Flat, so the
 *   catalog's generic checks, renames, id-pointers and the graph view work on steps as on any parts.
 *
 * Mermaid's `rightAngles` is `layout.routes: "orthogonal"` (a message to itself turns square); the rest of its
 * config is `options`. Feet (participants again at the foot) are off unless `options.mirror` is true.
 *
 * @since 1.0.0
 */
import * as Schema from "effect/Schema"
import * as Diagram from "../../Diagram.ts"
import * as Part from "../../Part.ts"
import { steps as stepChecks } from "./check.ts"

export const kinds = [
  "participant",
  "actor",
  "boundary",
  "control",
  "entity",
  "database",
  "collections",
  "queue"
] as const
export const blockKinds = ["loop", "alt", "opt", "par", "critical", "break", "rect"] as const

const opt = Schema.optionalKey
const In = /*#__PURE__*/ (() => opt(Part.ref("steps", { parent: true })))()

export const Participant = /*#__PURE__*/ (() =>
  Schema.Struct({
    id: Part.Id,
    label: opt(Schema.String),
    /** A plain participant when left out. */
    kind: opt(Schema.Literals(kinds)),
    box: opt(Part.ref("boxes", { parent: true })),
    /** Named addresses (a dashboard, a runbook): kept and described, never drawn. */
    links: opt(Schema.Record(Schema.String, Schema.String)),
    properties: opt(Schema.Record(Schema.String, Schema.String)),
    wrap: opt(Schema.Boolean)
  }).annotate({
    identifier: "Participant",
    description: "Someone or something that takes part: a column with a lifeline"
  }))()

export const Box = /*#__PURE__*/ (() =>
  Schema.Struct({
    id: Part.Id,
    label: opt(Schema.String),
    /** A CSS colour, as the text gave it. */
    color: opt(Schema.String),
    wrap: opt(Schema.Boolean)
  }).annotate({ identifier: "Box", description: "Participants grouped under a label" }))()

export const Message = /*#__PURE__*/ (() =>
  Schema.Struct({
    type: Schema.Literal("message"),
    id: opt(Part.Id),
    from: Part.ref("participants", { end: "from" }),
    to: Part.ref("participants", { end: "to" }),
    text: opt(Schema.String),
    /** Solid when left out; dotted is a reply. */
    line: opt(Schema.Literals(["solid", "dotted"])),
    /** An arrow when left out; cross is a lost message, async an open head, half and stick half a head. */
    head: opt(Schema.Literals(["arrow", "none", "cross", "async", "half", "stick"])),
    /** Which half a half or stick head draws, seen along the line. */
    side: opt(Schema.Literals(["top", "bottom"])),
    /** Where the head is: the receiver when left out. */
    ends: opt(Schema.Literals(["receiver", "sender", "both"])),
    /** Starts an activation of the receiver (`+`). */
    activate: opt(Schema.Boolean),
    /** Ends an activation of the sender (`-`). */
    deactivate: opt(Schema.Boolean),
    /** A circle where the line meets the outside (`()`). */
    connect: opt(Schema.Literals(["sender", "receiver", "both"])),
    /** Brings the receiver into being: its column starts here. */
    create: opt(Schema.Boolean),
    /** Ends the life of the sender, the receiver or both: a cross, and the lifeline stops. */
    destroy: opt(Schema.Literals(["sender", "receiver", "both"])),
    wrap: opt(Schema.Boolean),
    in: In
  }).annotate({ identifier: "Message" }))()

export const Note = /*#__PURE__*/ (() =>
  Schema.Struct({
    type: Schema.Literal("note"),
    id: opt(Part.Id),
    side: Schema.Literals(["left", "right", "over"]),
    at: Part.ref("participants"),
    /** A second participant, for a note over both. */
    and: opt(Part.ref("participants")),
    text: Schema.String,
    wrap: opt(Schema.Boolean),
    in: In
  }).annotate({ identifier: "Note" }))()

export const Block = /*#__PURE__*/ (() =>
  Schema.Struct({
    type: Schema.Literals(blockKinds),
    id: Part.Id,
    /** The condition or name, after the kind. */
    label: opt(Schema.String),
    /** A rect's colour. */
    color: opt(Schema.String),
    /** A par whose parts run over each other (`par_over`). */
    over: opt(Schema.Boolean),
    in: In
  }).annotate({
    identifier: "Block",
    description: "Steps in a loop, a choice, an option, in parallel, critical, a break, or shaded"
  }))()

export const Branch = /*#__PURE__*/ (() =>
  Schema.Struct({
    type: Schema.Literals(["else", "and", "option"]),
    id: opt(Part.Id),
    label: opt(Schema.String),
    in: Part.ref("steps", { parent: true })
  }).annotate({
    identifier: "Branch",
    description: "Starts the next part of an alt (else), a par (and) or a critical (option)"
  }))()

export const Activation = /*#__PURE__*/ (() =>
  Schema.Struct({
    type: Schema.Literals(["activate", "deactivate"]),
    participant: Part.ref("participants"),
    in: In
  }).annotate({ identifier: "Activation" }))()

export const Numbering = /*#__PURE__*/ (() =>
  Schema.Struct({
    type: Schema.Literal("autonumber"),
    start: opt(Schema.Finite),
    step: opt(Schema.Finite),
    off: opt(Schema.Boolean),
    in: In
  }).annotate({ identifier: "Numbering", description: "Numbers the messages after it, or stops numbering" }))()

export const Step = /*#__PURE__*/ (() => Schema.Union([Message, Note, Block, Branch, Activation, Numbering]))()

export const Options = /*#__PURE__*/ (() =>
  Schema.Struct({
    /** Participants again at the foot of the lifelines. */
    mirror: opt(Schema.Boolean),
    /** Where a message's words sit along it: left when left out (r11). */
    align: opt(Schema.Literals(["left", "center", "right"])),
    /** Number every message, as if the steps began with autonumber. */
    numbered: opt(Schema.Boolean),
    /** Leave out participants no step names. */
    hideUnused: opt(Schema.Boolean)
  }).annotate({ identifier: "SequenceOptions" }))()

export const Model = /*#__PURE__*/ (() =>
  Schema.Struct({
    ...Diagram.fields,
    participants: Part.collection(Participant, { role: "node", label: "label" }),
    boxes: opt(Part.collection(Box, { role: "group", label: "label" })),
    steps: Part.collection(Step, { role: "edge", label: "text", order: true }),
    options: opt(Options)
  }).check(Part.acyclic("steps", "in"), stepChecks).annotate({ identifier: "Sequence", title: "Sequence" }))()

export type Sequence = typeof Model.Type
export type Step = Sequence["steps"][number]
