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
import * as M from "@effect-diagram/core/kit/Model"
import * as Part from "@effect-diagram/doc/Part"
import * as Schema from "effect/Schema"
import { steps as stepChecks } from "./check.ts"
import { blockKinds } from "./kinds.ts"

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
export { blockKinds }

const In = /*#__PURE__*/ (() => M.optRef("steps", true))()
const Party = /*#__PURE__*/ Schema.Literals(["sender", "receiver", "both"])

export const Participant = /*#__PURE__*/ (() =>
  M.struct({
    id: Part.Id,
    label: M.str,
    /** A plain participant when left out. */
    kind: M.optLit(kinds),
    box: M.optRef("boxes", true),
    /** Named addresses (a dashboard, a runbook): kept and described, never drawn. */
    links: M.opt(M.StringMap),
    properties: M.opt(M.StringMap),
    wrap: M.bool
  }, ["Participant", "Someone or something that takes part: a column with a lifeline"]))()

export const Box =
  /*#__PURE__*/ (() =>
    M.struct({ id: Part.Id, label: M.str, /** A CSS colour, as the text gave it. */ color: M.str, wrap: M.bool }, [
      "Box",
      "Participants grouped under a label"
    ]))()

export const Message = /*#__PURE__*/ (() =>
  M.struct({
    type: Schema.Literal("message"),
    id: M.idOpt,
    ...M.ends("participants"),
    text: M.str,
    /** Solid when left out; dotted is a reply. */
    line: M.optLit(["solid", "dotted"]),
    /** An arrow when left out; cross is a lost message, async an open head, half and stick half a head. */
    head: M.optLit(["arrow", "none", "cross", "async", "half", "stick"]),
    /** Which half a half or stick head draws, seen along the line. */
    side: M.optLit(["top", "bottom"]),
    /** Where the head is: the receiver when left out. */
    ends: M.optLit(["receiver", "sender", "both"]),
    /** Starts an activation of the receiver (`+`). */
    activate: M.bool,
    /** Ends an activation of the sender (`-`). */
    deactivate: M.bool,
    /** A circle where the line meets the outside (`()`). */
    connect: M.opt(Party),
    /** Brings the receiver into being: its column starts here. */
    create: M.bool,
    /** Ends the life of the sender, the receiver or both: a cross, and the lifeline stops. */
    destroy: M.opt(Party),
    wrap: M.bool,
    in: In
  }, "Message"))()

export const Note = /*#__PURE__*/ (() =>
  M.struct({
    type: Schema.Literal("note"),
    id: M.idOpt,
    side: Schema.Literals(["left", "right", "over"]),
    at: Part.ref("participants"),
    /** A second participant, for a note over both. */
    and: M.optRef("participants"),
    text: Schema.String,
    wrap: M.bool,
    in: In
  }, "Note"))()

export const Block = /*#__PURE__*/ (() =>
  M.struct({
    type: Schema.Literals(blockKinds),
    id: Part.Id,
    /** The condition or name, after the kind. */
    label: M.str,
    /** A rect's colour. */
    color: M.str,
    /** A par whose parts run over each other (`par_over`). */
    over: M.bool,
    in: In
  }, ["Block", "Steps in a loop, a choice, an option, in parallel, critical, a break, or shaded"]))()
export type Block = typeof Block.Type

export const Branch = /*#__PURE__*/ (() =>
  M.struct({
    type: Schema.Literals(["else", "and", "option"]),
    id: M.idOpt,
    label: M.str,
    in: Part.ref("steps", { parent: true })
  }, ["Branch", "Starts the next part of an alt (else), a par (and) or a critical (option)"]))()

export const Activation = /*#__PURE__*/ (() =>
  M.struct({
    type: Schema.Literals(["activate", "deactivate"]),
    participant: Part.ref("participants"),
    in: In
  }, "Activation"))()

export const Numbering = /*#__PURE__*/ (() =>
  M.struct({
    type: Schema.Literal("autonumber"),
    start: M.opt(Schema.Finite),
    step: M.opt(Schema.Finite),
    off: M.bool,
    in: In
  }, ["Numbering", "Numbers the messages after it, or stops numbering"]))()

export const Step = /*#__PURE__*/ (() => Schema.Union([Message, Note, Block, Branch, Activation, Numbering]))()

export const Options = /*#__PURE__*/ (() =>
  M.struct({
    /** Participants again at the foot of the lifelines. */
    mirror: M.bool,
    /** Where a message's words sit along it: left when left out. */
    align: M.optLit(["left", "center", "right"]),
    /** Number every message, as if the steps began with autonumber. */
    numbered: M.bool,
    /** Leave out participants no step names. */
    hideUnused: M.bool
  }, "SequenceOptions"))()

const _Model = /*#__PURE__*/ (() =>
  M.model({
    participants: Part.collection(Participant, { role: "node", label: "label", order: true }),
    boxes: M.opt(Part.collection(Box, { role: "group", label: "label" })),
    steps: Part.collection(Step, { role: "edge", label: "text", order: true }),
    options: M.opt(Options)
  }, { identifier: "Sequence", title: "Sequence" }).check(Part.acyclic("steps", "in"), stepChecks))()

export interface Sequence extends M.Of<typeof _Model> {}
export type Participant = typeof Participant.Type
export type Box = typeof Box.Type
export type Message = typeof Message.Type
export type Note = typeof Note.Type
export type Branch = typeof Branch.Type
export type Activation = typeof Activation.Type
export type Numbering = typeof Numbering.Type
export type Options = typeof Options.Type
export type Step = Sequence["steps"][number]
export const Model: Schema.Codec<Sequence, unknown> = _Model
