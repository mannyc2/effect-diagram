/**
 * The sequence diagram: who takes part, and what passes between them, in order. A model of what the diagram says,
 * with no geometry in it and no syntax:
 *
 * - participants, each with a kind (a box, a person, a database...), in the order their columns stand;
 * - boxes, which group participants under a label;
 * - items in time order: messages, notes, activations, numbering, and blocks that hold more items (loop, alt, opt,
 *   par, critical, break) or shade them (a highlight).
 *
 * A participant's id is its name in the model. In the drawing a message is named by who sends it, who it reaches and
 * what it says, a note by its words and a block by its kind and its label, so a part keeps its name when others move
 * around it, and two parts that say the same are numbered in the order of the text (SequenceDraw.ts lists them).
 *
 * @since 0.1.0
 */
import { Option, Schema } from "effect"
import * as Draggable from "../model/Draggable.ts"
import * as Part from "../internal/model/PartAnnotation.ts"
import * as Label from "../text/Label.ts"
import * as Prose from "../internal/text/Prose.ts"
import * as Problem from "../model/Problem.ts"
import * as Type from "../draw/Type.ts"
import { draw, forms } from "../internal/types/SequenceDraw.ts"

export { Sized as Layout } from "../internal/types/Layout.ts"

// ---------------------------------------------------------------------------------------------- the model

/**
 * What a participant is drawn as: a box, a figure (a person, a boundary, a control, an entity, a database), a stack or a queue.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Kind = "participant" | "actor" | "boundary" | "control" | "entity" | "database" | "collections" | "queue"

/**
 * Every kind of participant, as Mermaid names them.
 *
 * @stability stable
 * @category constants
 * @since 0.1.0
 */
export const KINDS: ReadonlyArray<Kind> = ["participant", "actor", "boundary", "control", "entity", "database", "collections", "queue"]

/**
 * Someone or something that takes part, drawn as a column with a lifeline down it: its id, its label and its kind.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Participant<Id extends string = string> = Readonly<{
  id: Id
  /** What the column shows. The id when left out. */
  label?: string | undefined
  /** A plain participant when left out. */
  kind?: Kind | undefined
  /** The label wraps to a column's width. */
  wrap?: boolean | undefined
  /** Named addresses, such as a dashboard or a runbook. Read and said in words, never drawn. */
  links?: Readonly<Record<string, string>> | undefined
  /** Other facts the text gave, such as a class. */
  properties?: Readonly<Record<string, string>> | undefined
}>

/**
 * Participants grouped under a label, drawn in a box behind their columns.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Box<Id extends string = string> = Readonly<{
  label?: string | undefined
  /** A CSS colour, as the text gave it. */
  color?: string | undefined
  wrap?: boolean | undefined
  members: ReadonlyArray<Id>
}>

/**
 * How a message's line is drawn: solid or dotted.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Line = "solid" | "dotted"

/**
 * What an arrow ends in. arrow is the usual head, none a bare line, cross a lost message, async an open head,
 * and half and stick the upper or lower half of a head, filled or a stroke.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Head = "arrow" | "none" | "cross" | "async" | "half" | "stick"

/**
 * Where the head or heads sit: at the receiver, at the sender, or at both ends.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Ends = "receiver" | "sender" | "both"

/**
 * How a message's line looks: its line, its head, which half of a half head, and which ends the head is at.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Arrow = Readonly<{
  line?: Line | undefined
  head?: Head | undefined
  /** Which half of the head half and stick draw, seen from the line's direction of travel. */
  side?: "top" | "bottom" | undefined
  ends?: Ends | undefined
}>

/**
 * A message from one participant to another, with its words, how its line looks, and whether it activates, creates or
 * destroys.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Message<Id extends string = string> = Readonly<{
  type: "message"
  from: Id
  to: Id
  text?: string | undefined
  wrap?: boolean | undefined
  /** A solid line with an arrow head when left out. */
  arrow?: Arrow | undefined
  /** The message starts an activation of its receiver. */
  activates?: boolean | undefined
  /** The message ends an activation of its sender. */
  deactivates?: boolean | undefined
  /** A circle where the line meets its sender, its receiver, or both: a message from or to the outside. */
  connect?: "sender" | "receiver" | "both" | undefined
  /** The message brings its receiver into being; the receiver's column starts at this message. */
  creates?: boolean | undefined
  /** The message ends the life of its sender, its receiver or both; that column stops here, with a cross. */
  destroys?: "sender" | "receiver" | "both" | undefined
}>

/**
 * A note to the left or right of a participant, or over one or two.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Note<Id extends string = string> = Readonly<{
  type: "note"
  side: "left" | "right" | "over"
  /** One participant, or two for a note across both of them, which only over takes. */
  at: ReadonlyArray<Id>
  text: string
  wrap?: boolean | undefined
}>

/**
 * What a block is: a loop, an alt's choice, an option, parallel branches, a critical section or a break.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type BlockKind = "loop" | "alt" | "opt" | "par" | "critical" | "break"

/**
 * The part of an alt after else, of a par after and, of a critical after option.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Branch<Id extends string = string> = Readonly<{
  label?: string | undefined
  items: ReadonlyArray<Item<Id>>
}>

/**
 * Items that happen in a loop, a choice, an option, in parallel, as a critical section or as a break, with its label
 * and its branches.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Block<Id extends string = string> = Readonly<{
  type: "block"
  kind: BlockKind
  /** The condition or the name, shown in brackets after the block's kind. */
  label?: string | undefined
  /** A par whose branches run over each other, written par_over. */
  over?: boolean | undefined
  items: ReadonlyArray<Item<Id>>
  /** More parts: an alt's elses, a par's ands, a critical's options. Other blocks have none. */
  branches?: ReadonlyArray<Branch<Id>> | undefined
}>

/**
 * Items drawn over a colour, to set them apart.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Highlight<Id extends string = string> = Readonly<{
  type: "highlight"
  /** A CSS colour, such as rgb(200, 255, 200). */
  color: string
  items: ReadonlyArray<Item<Id>>
}>

/**
 * Starts an activation bar on a participant's lifeline.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Activate<Id extends string = string> = Readonly<{ type: "activate"; participant: Id }>

/**
 * Ends the latest activation bar on a participant's lifeline.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Deactivate<Id extends string = string> = Readonly<{ type: "deactivate"; participant: Id }>

/**
 * Numbers the messages after it, from `start` by `step`, or stops numbering.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Numbering = Readonly<{
  type: "numbering"
  start?: number | undefined
  step?: number | undefined
  off?: boolean | undefined
}>

/**
 * One thing in the sequence's order: a message, a note, a block, a highlight, an activation or its end, or a change
 * to the numbering.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Item<Id extends string = string> =
  | Message<Id>
  | Note<Id>
  | Block<Id>
  | Highlight<Id>
  | Activate<Id>
  | Deactivate<Id>
  | Numbering

/**
 * How the diagram is drawn: the participants again at the foot, square corners on a message to itself, where a
 * message's words sit, every message numbered, and unused participants left out.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Options = Readonly<{
  /** Repeat the participants at the foot of the lifelines. On when left out. */
  mirror?: boolean | undefined
  /** Square corners on a message to itself. */
  rightAngles?: boolean | undefined
  /** Where a message's words sit along its line. Centred when left out. */
  align?: "left" | "center" | "right" | undefined
  /** Number every message, as if the text began with autonumber. */
  numbered?: boolean | undefined
  /** Leave out participants no message or note names. */
  hideUnused?: boolean | undefined
}>

/**
 * A sequence diagram: its title and the words a screen reader gives, its participants and boxes, what happens in
 * order, and how it's drawn.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Sequence<Id extends string = string> = Readonly<{
  title?: string | undefined
  /** The short name a screen reader gives the drawing, when it differs from the title. */
  accTitle?: string | undefined
  /** The longer description a screen reader gives. */
  accDescription?: string | undefined
  participants: ReadonlyArray<Participant<Id>>
  boxes?: ReadonlyArray<Box<Id>> | undefined
  items: ReadonlyArray<Item<Id>>
  options?: Options | undefined
}>

/**
 * The model as data: what a value must hold to be one, and what each part means.
 *
 * @stability stable
 * @category schemas
 * @since 0.1.0
 */
export const Model = /* @__PURE__ */ (() => {
  const Id = Schema.String.annotate({ description: "A participant's id, as the messages and notes name it" })
  const Named = Id.annotate({ [Draggable.names]: ["participants"] })
  const Text = (description: string) => Schema.String.annotate({ description })
  const KindSchema = Schema.Literals(["participant", "actor", "boundary", "control", "entity", "database", "collections", "queue"]).annotate({
    description: "What a participant is drawn as: a box, a person, a boundary, a control, an entity, a database, a stack of boxes or a queue"
  })
  const ParticipantSchema = Schema.Struct({
    id: Id,
    label: Schema.optional(Text("What the column shows. The id when left out")),
    kind: Schema.optional(KindSchema),
    wrap: Schema.optional(Schema.Boolean.annotate({ description: "The label wraps to a column's width" })),
    links: Schema.optional(Schema.Record(Schema.String, Schema.String).annotate({ description: "Named addresses, such as a dashboard or a runbook" })),
    properties: Schema.optional(Schema.Record(Schema.String, Schema.String).annotate({ description: "Other facts the text gave, such as a class" }))
  }).annotate({ ...Part.named("participant"), title: "Participant", description: "Someone or something that takes part: a column with a lifeline down it" })
  const BoxSchema = Schema.Struct({
    label: Schema.optional(Text("The box's title")),
    color: Schema.optional(Text("A CSS colour for the box")),
    wrap: Schema.optional(Schema.Boolean),
    members: Schema.Array(Id).annotate({ description: "The participants inside the box" })
  }).annotate({ ...Part.named("box"), title: "Box", description: "Participants grouped under a title, drawn in a box behind their columns" })
  const ArrowSchema = Schema.Struct({
    line: Schema.optional(Schema.Literals(["solid", "dotted"]).annotate({ description: "solid when left out" })),
    head: Schema.optional(
      Schema.Literals(["arrow", "none", "cross", "async", "half", "stick"]).annotate({
        description: "What the line ends in: arrow (when left out), none, cross for a lost message, async for an open head, half or stick for half a head"
      })
    ),
    side: Schema.optional(Schema.Literals(["top", "bottom"]).annotate({ description: "Which half of the head half and stick draw. top when left out" })),
    ends: Schema.optional(
      Schema.Literals(["receiver", "sender", "both"]).annotate({ description: "Where the head or heads sit. The receiver when left out" })
    )
  }).annotate({ title: "Arrow", description: "How a message's line looks: its line, its head and where the head is" })
  const MessageSchema = Schema.Struct({
    type: Schema.Literal("message"),
    from: Named,
    to: Named,
    text: Schema.optional(Text("What the message says")),
    wrap: Schema.optional(Schema.Boolean),
    arrow: Schema.optional(ArrowSchema),
    activates: Schema.optional(Schema.Boolean.annotate({ description: "Starts an activation of the receiver" })),
    deactivates: Schema.optional(Schema.Boolean.annotate({ description: "Ends an activation of the sender" })),
    connect: Schema.optional(
      Schema.Literals(["sender", "receiver", "both"]).annotate({ description: "A circle where the line meets its sender, its receiver or both: a message from or to the outside" })
    ),
    creates: Schema.optional(Schema.Boolean.annotate({ description: "The message brings its receiver into being" })),
    destroys: Schema.optional(Schema.Literals(["sender", "receiver", "both"]).annotate({ description: "The message ends the life of its sender, its receiver or both" }))
  }).annotate({ ...Part.named("message", { steps: true }), title: "Message", description: "A message from one participant to another" })
  const NoteSchema = Schema.Struct({
    type: Schema.Literal("note"),
    side: Schema.Literals(["left", "right", "over"]),
    at: Schema.Array(Id).annotate({ description: "One participant, or two for a note across both, which only over takes" }),
    text: Schema.String,
    wrap: Schema.optional(Schema.Boolean)
  }).annotate({ ...Part.named("note"), title: "Note", description: "A note beside or across the lifelines" })
  const ActivateSchema = Schema.Struct({ type: Schema.Literal("activate"), participant: Named }).annotate({
    ...Part.named("activate"),
    title: "Activate",
    description: "Starts an activation bar on a participant's lifeline"
  })
  const DeactivateSchema = Schema.Struct({ type: Schema.Literal("deactivate"), participant: Named }).annotate({
    ...Part.named("deactivate"),
    title: "Deactivate",
    description: "Ends the latest activation bar on a participant's lifeline"
  })
  const NumberingSchema = Schema.Struct({
    type: Schema.Literal("numbering"),
    start: Schema.optional(Schema.Finite),
    step: Schema.optional(Schema.Finite),
    off: Schema.optional(Schema.Boolean.annotate({ description: "Stops numbering" }))
  }).annotate({ ...Part.named("numbering"), title: "Numbering", description: "Numbers the messages after it, from start by step, or stops numbering" })
  const BlockKindSchema = Schema.Literals(["loop", "alt", "opt", "par", "critical", "break"])
  const ItemSchema: Schema.Codec<Item> = Schema.suspend((): Schema.Codec<Item> =>
    Schema.Union([MessageSchema, NoteSchema, ActivateSchema, DeactivateSchema, NumberingSchema, BlockSchema, HighlightSchema])
  )
  const BranchSchema: Schema.Codec<Branch> = Schema.Struct({
    label: Schema.optional(Schema.String),
    items: Schema.Array(ItemSchema)
  }).annotate({ ...Part.named("branch"), title: "Branch", description: "The part of an alt after else, of a par after and, of a critical after option" })
  const BlockSchema: Schema.Codec<Block> = Schema.Struct({
    type: Schema.Literal("block"),
    kind: BlockKindSchema.annotate({ description: "loop, alt, opt, par, critical or break" }),
    label: Schema.optional(Schema.String.annotate({ description: "The condition or name, shown in brackets after the kind" })),
    over: Schema.optional(Schema.Boolean.annotate({ description: "A par whose branches run over each other" })),
    items: Schema.Array(ItemSchema),
    branches: Schema.optional(Schema.Array(BranchSchema))
  }).annotate({ ...Part.named("block"), title: "Block", description: "Items that happen in a loop, a choice, an option, in parallel, as a critical section or as a break" })
  const HighlightSchema: Schema.Codec<Highlight> = Schema.Struct({
    type: Schema.Literal("highlight"),
    color: Schema.String.annotate({ description: "A CSS colour, such as rgb(200, 255, 200)" }),
    items: Schema.Array(ItemSchema)
  }).annotate({ ...Part.named("highlight"), title: "Highlight", description: "Items drawn over a colour, to set them apart" })
  const OptionsSchema = Schema.Struct({
    mirror: Schema.optional(Schema.Boolean.annotate({ description: "Repeat the participants at the foot. On when left out" })),
    rightAngles: Schema.optional(Schema.Boolean),
    align: Schema.optional(Schema.Literals(["left", "center", "right"])),
    numbered: Schema.optional(Schema.Boolean.annotate({ description: "Number every message" })),
    hideUnused: Schema.optional(Schema.Boolean.annotate({ description: "Leave out participants nothing names" }))
  }).annotate({ title: "Options", description: "How the diagram is drawn" })
  return Schema.Struct({
    title: Schema.optional(Schema.String),
    accTitle: Schema.optional(Schema.String),
    accDescription: Schema.optional(Schema.String),
    participants: Schema.Array(ParticipantSchema),
    boxes: Schema.optional(Schema.Array(BoxSchema)),
    items: Schema.Array(ItemSchema),
    options: Schema.optional(OptionsSchema)
  }).annotate({
    title: "Sequence",
    description: "A sequence diagram: who takes part, and what passes between them, in order"
  })
})()
/** Any sequence, whatever its ids. */
export type Model = Sequence

// ---------------------------------------------------------------------------------------------- make

/**
 * A participant as `make` takes it, under its id.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type ParticipantSpec = Omit<Participant, "id">

/**
 * A box as `make` takes it, its members by the ids of the participants.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type BoxSpec<Id extends string> = Box<Id>

/**
 * What `make` takes: the participants by id, in the order their columns stand, and the boxes and items, which name
 * them.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Spec<Id extends string> = Readonly<{
  title?: string | undefined
  accTitle?: string | undefined
  accDescription?: string | undefined
  /** The participants by id, in the order their columns stand. */
  participants: Readonly<Record<Id, ParticipantSpec>>
  boxes?: ReadonlyArray<BoxSpec<NoInfer<Id>>> | undefined
  items: ReadonlyArray<Item<NoInfer<Id>>>
  options?: Options | undefined
}>

const entries = <K extends string, V>(record: Readonly<Record<K, V>>): ReadonlyArray<readonly [K, V]> => {
  const out: Array<readonly [K, V]> = []
  for (const key in record) if (Object.prototype.hasOwnProperty.call(record, key)) out.push([key, record[key]])
  return out
}

/**
 * A sequence from its parts, with each participant named once, by its id. A message, note, block or box that
 * names an id the participants don't hold doesn't compile.
 *
 * @stability stable
 * @category constructors
 * @since 0.1.0
 */
export const make = <const Id extends string>(spec: Spec<Id>): Sequence<Id> => ({
  ...(spec.title === undefined ? {} : { title: spec.title }),
  ...(spec.accTitle === undefined ? {} : { accTitle: spec.accTitle }),
  ...(spec.accDescription === undefined ? {} : { accDescription: spec.accDescription }),
  participants: entries(spec.participants).map(([id, participant]) => ({ id, ...participant })),
  ...(spec.boxes === undefined ? {} : { boxes: spec.boxes }),
  items: spec.items,
  ...(spec.options === undefined ? {} : { options: spec.options })
})

// ---------------------------------------------------------------------------------------------- walking

/**
 * Every item in time order, blocks before the items they hold, with the path to it.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const walk = <Id extends string>(
  items: ReadonlyArray<Item<Id>>,
  visit: (item: Item<Id>, path: ReadonlyArray<string | number>) => void,
  path: ReadonlyArray<string | number> = ["items"]
): void => {
  items.forEach((item, index) => {
    const here = [...path, index]
    visit(item, here)
    if (item.type === "highlight") walk(item.items, visit, [...here, "items"])
    else if (item.type === "block") {
      walk(item.items, visit, [...here, "items"])
      item.branches?.forEach((branch, at) => walk(branch.items, visit, [...here, "branches", at, "items"]))
    }
  })
}

// ---------------------------------------------------------------------------------------------- check

const BRANCHING: Readonly<Record<BlockKind, string | undefined>> = {
  loop: undefined,
  alt: "else",
  opt: undefined,
  par: "and",
  critical: "option",
  break: undefined
}

const unknown = (id: string, ids: ReadonlyArray<string>, path: string, what: string): Problem.Problem => {
  const near = Problem.closest(id, ids)
  return Problem.make({
    code: "unknown-participant",
    path,
    what: `${what} names "${id}", which is not a participant`,
    why: "There is no column to draw it in",
    fix: Option.isSome(near) ? `Name an existing participant, perhaps "${near.value}", or add "${id}" to the participants` : `Name one of ${Problem.quoted(ids)}, or add "${id}" to the participants`,
    ...(Option.isSome(near) ? { change: Problem.set(path, near.value) } : {})
  })
}

/**
 * Everything wrong with a sequence, each problem with its fix.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const check = (model: Sequence): ReadonlyArray<Problem.Problem> => {
  const found: Array<Problem.Problem> = []
  const ids = model.participants.map((participant) => participant.id)
  const known = new Set(ids)
  const seen = new Set<string>()
  model.participants.forEach((participant, index) => {
    if (seen.has(participant.id)) {
      found.push(Problem.make({
        code: "duplicate-participant",
        path: `participants[${index}]`,
        what: `Two participants are called "${participant.id}"`,
        why: "A message or note can't say which one it means",
        fix: "Give each participant its own id, and the same label if two columns should read alike"
      }))
    }
    seen.add(participant.id)
    if (participant.id.trim() === "") {
      found.push(Problem.make({
        code: "empty-id",
        path: `participants[${index}].id`,
        what: "A participant has an empty id",
        why: "Nothing can name it",
        fix: "Give it an id, such as its label without spaces"
      }))
    }
  })
  const boxOf = new Map<string, number>()
  model.boxes?.forEach((box, index) => {
    box.members.forEach((member, at) => {
      if (!known.has(member)) {
        found.push(unknown(member, ids, `boxes[${index}].members[${at}]`, `Box ${index + 1}`))
        return
      }
      const before = boxOf.get(member)
      if (before !== undefined && before !== index) {
        found.push(Problem.make({
          code: "participant-in-two-boxes",
          path: `boxes[${index}].members[${at}]`,
          what: `"${member}" is in box ${before + 1} and in box ${index + 1}`,
          why: "A column stands in one place, so it can be inside one box only",
          fix: `Take "${member}" out of one of the two boxes`
        }))
      }
      boxOf.set(member, index)
    })
  })

  const active = new Map<string, number>()
  const mentioned = new Set<string>()
  const created = new Set<string>()
  walk(model.items, (item, steps) => {
    const at = Problem.pathOf(steps)
    if (item.type === "message") {
      for (const [field, id] of [["from", item.from], ["to", item.to]] as const) {
        if (!known.has(id)) found.push(unknown(id, ids, `${at}.${field}`, `The message`))
      }
      if (item.creates === true) {
        if (mentioned.has(item.to) || created.has(item.to)) {
          found.push(Problem.make({
            code: "created-twice",
            path: `${at}.creates`,
            what: `"${item.to}" is created here, but it already took part before this message, or was created before`,
            why: "A participant that is created has no column before the message that creates it, and can be created once",
            fix: "Leave out creates here, or give the new participant an id of its own",
            change: Problem.set(`${at}.creates`, false)
          }))
        }
        created.add(item.to)
      }
      mentioned.add(item.from)
      mentioned.add(item.to)
      if (item.activates === true) active.set(item.to, (active.get(item.to) ?? 0) + 1)
      if (item.deactivates === true) {
        const count = active.get(item.from) ?? 0
        if (count < 1) {
          found.push(Problem.make({
            code: "inactive-participant",
            path: `${at}.deactivates`,
            what: `The message ends an activation of "${item.from}", which has none`,
            why: "There is no bar to end",
            fix: `Start one first, with activates on an earlier message to "${item.from}" or an activate item`
          }))
        } else active.set(item.from, count - 1)
      }
    } else if (item.type === "note") {
      item.at.forEach((id, index) => {
        if (!known.has(id)) found.push(unknown(id, ids, `${at}.at[${index}]`, "The note"))
        mentioned.add(id)
      })
      const wanted = item.side === "over" ? "one or two participants" : "one participant"
      if (item.at.length === 0 || item.at.length > 2 || (item.side !== "over" && item.at.length !== 1)) {
        found.push(Problem.make({
          code: "note-participants",
          path: `${at}.at`,
          what: `A note ${item.side === "over" ? "over" : `to the ${item.side} of`} ${item.at.length} participants`,
          why: `A note ${item.side === "over" ? "over" : `to the ${item.side} of`} takes ${wanted}`,
          fix: `Name ${wanted}`
        }))
      }
    } else if (item.type === "activate" || item.type === "deactivate") {
      if (!known.has(item.participant)) found.push(unknown(item.participant, ids, `${at}.participant`, `The ${item.type} item`))
      if (item.type === "activate") active.set(item.participant, (active.get(item.participant) ?? 0) + 1)
      else {
        const count = active.get(item.participant) ?? 0
        if (count < 1) {
          found.push(Problem.make({
            code: "inactive-participant",
            path: `${at}.participant`,
            what: `"${item.participant}" is deactivated, and it has no activation to end`,
            why: "There is no bar to end",
            fix: `Activate "${item.participant}" before this, or leave this item out`
          }))
        } else active.set(item.participant, count - 1)
      }
    } else if (item.type === "block") {
      if (item.branches !== undefined && item.branches.length > 0 && BRANCHING[item.kind] === undefined) {
        found.push(Problem.make({
          code: "block-branches",
          path: `${at}.branches`,
          what: `A ${item.kind} block has more than one part`,
          why: "Only alt (with else), par (with and) and critical (with option) divide into parts",
          fix: `Put the parts in blocks of their own, or use ${item.kind === "opt" ? "alt" : "alt, par or critical"}`
        }))
      }
      if (item.over === true && item.kind !== "par") {
        found.push(Problem.make({
          code: "over-without-par",
          severity: "warning",
          path: `${at}.over`,
          what: `A ${item.kind} block is marked over`,
          why: "Only par has an over form, and the mark is ignored here",
          fix: "Leave out over"
        }))
      }
    }
    if (item.type === "message" && item.destroys !== undefined && item.from === item.to) {
      found.push(Problem.make({
        code: "destroyed-by-itself",
        severity: "warning",
        path: `${at}.destroys`,
        what: `"${item.from}" ends its own life in a message to itself`,
        why: "The cross is drawn below a line that loops back, which reads oddly",
        fix: "Send the message that ends it from another participant"
      }))
    }
  })
  if (model.participants.length === 0) {
    found.push(Problem.make({
      code: "no-participants",
      severity: "warning",
      path: "participants",
      what: "The diagram has no participants",
      why: "There is nothing to draw",
      fix: "Add the participants the messages are between"
    }))
  }
  return found
}


// ---------------------------------------------------------------------------------------------- describe

const HEADS: Readonly<Record<Head, string>> = {
  arrow: "an arrow head",
  none: "no head",
  cross: "a cross, for a message that is lost",
  async: "an open head, for an asynchronous message",
  half: "half an arrow head",
  stick: "a half head drawn as a stroke"
}

const KIND_WORDS: Readonly<Record<Kind, string>> = {
  participant: "participant",
  actor: "person",
  boundary: "boundary",
  control: "control",
  entity: "entity",
  database: "database",
  collections: "collection",
  queue: "queue"
}

const quote = (text: string): string => `"${Label.decode(text).replace(/\s*\n\s*/g, " ").trim()}"`

const nameOf = (model: Sequence, id: string): string => {
  const participant = model.participants.find((candidate) => candidate.id === id)
  return participant?.label ?? id
}

const arrowWords = (arrow: Arrow | undefined): string => {
  const line = arrow?.line ?? "solid"
  const head = arrow?.head ?? "arrow"
  const ends = arrow?.ends ?? "receiver"
  if (line === "solid" && head === "arrow" && ends === "receiver") return ""
  const where = ends === "both" ? ", at both ends" : ends === "sender" ? ", at the sender's end" : ""
  return ` (${line} line, ${HEADS[head]}${where})`
}

const titleOf = (model: Sequence): string => Prose.titleOf("Sequence diagram", model.title)

/**
 * The sequence in words, as Markdown: its participants, then what happens, in order.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const describe = (model: Sequence): string => {
  const out: Array<string> = []
  out.push(Prose.heading(titleOf(model)), "")
  if (model.accDescription !== undefined) out.push(Label.decode(model.accDescription), "")
  const label = (id: string): string => Label.decode(nameOf(model, id))
  if (model.participants.length > 0) {
    out.push("## Participants", "")
    for (const participant of model.participants) {
      const links = participant.links === undefined ? "" : ` Links: ${Object.entries(participant.links).map(([name, href]) => `${name} (${href})`).join(", ")}.`
      out.push(`- ${label(participant.id)}, a ${KIND_WORDS[participant.kind ?? "participant"]}.${links}`)
    }
    out.push("")
  }
  model.boxes?.forEach((box) => {
    out.push(`- ${box.label === undefined ? "A box" : `The box ${quote(box.label)}`} holds ${box.members.map(label).join(", ")}.`)
  })
  if ((model.boxes?.length ?? 0) > 0) out.push("")
  out.push("## Steps", "")
  const lines = (items: ReadonlyArray<Item>, depth: number): void => {
    const pad = "   ".repeat(depth)
    let number = 0
    for (const item of items) {
      // A note of no words, such as one of an icon alone, is said nowhere: words say no icon, and with no drawing for one
      // the note is drawn nowhere either.
      if (item.type === "note" && Label.blank(item.text)) continue
      const mark = `${pad}${++number}. `
      switch (item.type) {
        case "message": {
          const parts = [`${label(item.from)} sends ${label(item.to)}${item.text === undefined || Label.blank(item.text) ? "" : ` ${quote(item.text)}`}${arrowWords(item.arrow)}`]
          if (item.creates === true) parts.push(`creating ${label(item.to)}`)
          if (item.activates === true) parts.push(`starting an activation of ${label(item.to)}`)
          if (item.deactivates === true) parts.push(`ending an activation of ${label(item.from)}`)
          if (item.destroys !== undefined) parts.push(`ending the life of ${item.destroys === "both" ? `${label(item.from)} and ${label(item.to)}` : label(item.destroys === "sender" ? item.from : item.to)}`)
          if (item.connect !== undefined) parts.push(`${item.connect === "both" ? "from and to the outside" : item.connect === "sender" ? "from the outside" : "to the outside"}`)
          out.push(`${mark}${parts.join(", ")}.`)
          break
        }
        case "note":
          out.push(`${mark}A note ${item.side === "over" ? "over" : `to the ${item.side} of`} ${item.at.map(label).join(" and ")}: ${quote(item.text)}.`)
          break
        case "activate":
          out.push(`${mark}${label(item.participant)} becomes active.`)
          break
        case "deactivate":
          out.push(`${mark}${label(item.participant)} stops being active.`)
          break
        case "numbering":
          out.push(`${mark}${item.off === true ? "Message numbers stop." : `Messages are numbered from ${item.start ?? "the next number"}${item.step === undefined || item.step === 1 ? "" : ` by ${item.step}`}.`}`)
          break
        case "highlight":
          out.push(`${mark}These steps are shaded ${item.color}:`)
          lines(item.items, depth + 1)
          break
        case "block": {
          out.push(`${mark}${item.kind}${item.over === true ? " over" : ""}${item.label === undefined || Label.blank(item.label) ? "" : ` ${quote(item.label)}`}:`)
          lines(item.items, depth + 1)
          item.branches?.forEach((branch) => {
            out.push(`${pad}   - ${BRANCHING[item.kind] ?? "then"}${branch.label === undefined || Label.blank(branch.label) ? "" : ` ${quote(branch.label)}`}:`)
            lines(branch.items, depth + 2)
          })
          break
        }
      }
    }
  }
  lines(model.items, 0)
  return out.join("\n").replace(/\n+$/, "\n")
}

// ---------------------------------------------------------------------------------------------- type

/** The messages among the items, inside blocks, their branches and highlights too. */
const messages = (items: ReadonlyArray<Item>): number =>
  items.reduce((sum, item) => {
    if (item.type === "message") return sum + 1
    if (item.type === "block") return sum + messages(item.items) + (item.branches ?? []).reduce((more, branch) => more + messages(branch.items), 0)
    if (item.type === "highlight") return sum + messages(item.items)
    return sum
  }, 0)

/**
 * The sequence diagram as a type: its name, the functions over its model that title, check, draw and describe it, and
 * its count of participants and messages.
 *
 * @stability stable
 * @category instances
 * @since 0.1.0
 */
export const type: Type.Type<Sequence> = Type.make({
  name: "sequence",
  title: titleOf,
  check,
  draw,
  forms,
  describe,
  count: (model) => ({ nodes: model.participants.length, edges: messages(model.items) })
})
