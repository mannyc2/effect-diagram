/**
 * An event model: frames in time order, each an entity of one of five kinds (a screen, a processor, a command, a
 * read model or an event) laid in a lane by its kind, with the arrows that feed one frame from another, example
 * data, notes on frames and given/when/then specifications. Time runs left to right, and a diagram too wide for
 * its room is drawn as a column of cards with a rail for each arrow that skips one.
 *
 * A frame's marks are named by its own id (`frame:03`, `frame:03:name`), an arrow's by its two frames
 * (`edge:02>03`), a lane's by its group and namespace (`lane:stream:Cart`) and a note's or a specification's by its
 * frame (`note:02`), never by its place, each numbered `#2` and on where two would share a name.
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/eventmodeling/model.ts, render.ts), Copyright (c) 2026 kepano,
 * MIT License; the licence's text is in test/corpus/LICENSE-pele.
 *
 * @since 0.1.0
 */
import { Option, Schema } from "effect"
import * as Draggable from "../model/Draggable.ts"
import * as Part from "../internal/model/PartAnnotation.ts"
import * as Entities from "../internal/text/Entities.ts"
import * as Label from "../text/Label.ts"
import * as Prose from "../internal/text/Prose.ts"
import * as Measure from "../internal/text/Measure.ts"
import * as Geometry from "../internal/model/Geometry.ts"
import type { Mark, Of, Picture, Segment, Words } from "../model/Mark.ts"
import { Path, r } from "../model/Mark.ts"
import * as Paint from "../picture/Paint.ts"
import * as Parts from "../internal/picture/Parts.ts"
import * as FrameKit from "../internal/kit/Frame.ts"
import * as Text from "../internal/kit/Text.ts"
import * as Problem from "../model/Problem.ts"
import * as Type from "../draw/Type.ts"
import * as Forming from "../internal/draw/Forming.ts"

export { Sized as Layout } from "../internal/types/Layout.ts"

/**
 * The model as data: what a value must hold to be one, and what each part means.
 *
 * @stability stable
 * @category schemas
 * @since 0.1.0
 */
export const Model = /* @__PURE__ */ (() => {
  const Kind = Schema.Literals(["ui", "processor", "command", "readmodel", "event"]).annotate({ description: "ui (a screen), processor (an automation), command, readmodel or event" })
  const DataType = Schema.String.annotate({ description: "What kind of data it is: json, jsobj, figma, salt, uri, md, html or text" })
  const Frame = Schema.Struct({
    id: Schema.String.annotate({ description: "The frame's number as written, such as 01. Each is used once" }),
    reset: Schema.Boolean.annotate({ description: "A reset frame starts a new thread of time and is fed by no frame before it unless it says so" }),
    kind: Kind,
    entity: Schema.String.annotate({ description: "The entity's name, with a namespace before a dot when it has one: Cart.ItemAdded" }),
    sources: Schema.Array(Schema.String).annotate({ description: "The ids of the frames that feed this one. None means the nearest earlier frame in another lane does" }),
    ref: Schema.optionalKey(Schema.String.annotate({ description: "The name of a data block whose example data this frame shows" })),
    dataType: Schema.optionalKey(DataType),
    data: Schema.optionalKey(Schema.String.annotate({ description: "Example data written on the frame, on one line" }))
  }).annotate({ ...Part.named("frame", { steps: true }), title: "Frame", description: "One moment of the model: an entity at a point in time" })
  const Data = Schema.Struct({
    name: Schema.String.annotate({ description: "What frames call the block" }),
    dataType: Schema.optionalKey(DataType),
    value: Schema.String.annotate({ description: "The example data, over as many lines as it needs" })
  }).annotate({ title: "Data", description: "A named block of example data a frame can show" })
  const Note = Schema.Struct({
    frame: Schema.String.annotate({ description: "The id of the frame the note is on", [Draggable.names]: ["frames"] }),
    dataType: Schema.optionalKey(DataType),
    text: Schema.String.annotate({ description: "The note" })
  }).annotate({ title: "Note", description: "A note on a frame" })
  const Statement = Schema.Struct({ kind: Kind, name: Schema.String.annotate({ description: "The entity's name" }) }).annotate({ title: "Statement", description: "An entity in a specification" })
  const Specification = Schema.Struct({
    frame: Schema.String.annotate({ description: "The id of the frame it specifies", [Draggable.names]: ["frames"] }),
    given: Schema.Array(Statement).annotate({ description: "What has happened" }),
    when: Schema.Array(Statement).annotate({ description: "What is asked. May be empty" }),
    then: Schema.Array(Statement).annotate({ description: "What follows" })
  }).annotate({ title: "Specification", description: "A given, when and then for a frame" })
  return Schema.Struct({
    title: Schema.String.annotate({ description: "The model's name. Empty for none" }),
    entities: Schema.Array(Schema.String).annotate({ description: "Names declared with `entity`. They are not drawn" }),
    frames: Schema.Array(Frame).annotate({ description: "The frames in time order" }),
    data: Schema.Array(Data).annotate({ description: "Blocks of example data" }),
    notes: Schema.Array(Note).annotate({ description: "Notes on frames" }),
    specifications: Schema.Array(Specification).annotate({ description: "Given/when/then specifications of frames" })
  }).annotate({ title: "EventModeling", description: "An event model: frames in time order, in lanes by kind of entity" })
})()
export type Model = typeof Model.Type

/**
 * What a frame's entity is: ui a screen, processor an automation, command, readmodel or event.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Kind = Frame["kind"]

/**
 * One moment of the model: an entity of a kind at a point in time, with its data and the frames it follows from.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Frame = Model["frames"][number]

/**
 * A named block of example data a frame can show.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Data = Model["data"][number]

/**
 * A note on a frame.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Note = Model["notes"][number]

/**
 * An entity in a specification.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Statement = Specification["given"][number]

/**
 * A given, when and then for a frame.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Specification = Model["specifications"][number]

type FrameSpec = Readonly<Omit<Frame, "reset" | "sources"> & { reset?: boolean; sources?: ReadonlyArray<string> }>

/**
 * A model from its frames, numbered 01, 02 and so on unless they carry an id.
 *
 * @stability stable
 * @category constructors
 * @since 0.1.0
 */
export const make = (spec: Readonly<{ title?: string | undefined; entities?: ReadonlyArray<string> | undefined; frames: ReadonlyArray<Omit<FrameSpec, "id"> & { id?: string }>; data?: ReadonlyArray<Data> | undefined; notes?: ReadonlyArray<Note> | undefined; specifications?: ReadonlyArray<Specification> | undefined }>): Model => ({
  title: spec.title ?? "",
  entities: spec.entities ?? [],
  frames: spec.frames.map((frame, index) => ({ ...frame, id: frame.id ?? String(index + 1).padStart(2, "0"), reset: frame.reset ?? false, sources: frame.sources ?? [] })),
  data: spec.data ?? [],
  notes: spec.notes ?? [],
  specifications: spec.specifications ?? []
})

// ------------------------------------------------------------------------------------------------ resolve

/**
 * A row the boxes sit in, by the group of kinds it holds and its namespace, at Mermaid's place for it.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Lane = Readonly<{
  /** Mermaid's order: 0 for screens and processors, 100 for commands and read models, 200 for events, then one more for each namespace. */
  index: number
  label: string
  group: "trigger" | "state" | "stream"
  namespace?: string
}>

/**
 * A frame as it's drawn: its kind, its entity's name and namespace, its lane and the data it shows.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Box = Readonly<{
  /** The index of the frame. */
  frame: number
  id: string
  kind: Kind
  entity: string
  name: string
  namespace?: string
  reset: boolean
  lane: Lane
  data?: string
}>

/**
 * The model as `resolve` lays it out: a box for each frame, the lanes from top to bottom, the lines between boxes,
 * and the first frame whose id was used before.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Resolved = Readonly<{
  boxes: ReadonlyArray<Box>
  /** From top to bottom. */
  lanes: ReadonlyArray<Lane>
  relations: ReadonlyArray<Readonly<{ source: number; target: number }>>
  /** The second use of a frame's id, as the index of its frame. */
  duplicate?: number
}>

const GROUPS = {
  trigger: [0, "UI/Automation", "UI/A: "],
  state: [100, "Command/Read Model", "C/RM: "],
  stream: [200, "Events", "Stream: "]
} as const

const groupOf = (kind: Kind): Lane["group"] => (kind === "ui" || kind === "processor" ? "trigger" : kind === "event" ? "stream" : "state")

/**
 * The data a frame shows: the block it names where there is one, else what it carries.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const dataOf = (model: Model, frame: Frame): string | undefined => {
  if (frame.ref !== undefined) {
    const block = model.data.find((item) => item.name === frame.ref)
    if (block !== undefined) return block.value
  }
  return frame.data
}

/**
 * Each frame put in its lane by its kind and namespace, and joined to the frames it names as its sources, or else to
 * the last frame in another lane before it, unless it resets.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const resolve = (model: Model): Resolved => {
  const seen = new Set<string>()
  let duplicate: number | undefined
  model.frames.forEach((frame, index) => {
    if (seen.has(frame.id) && duplicate === undefined) duplicate = index
    seen.add(frame.id)
  })
  const laneOf = new Map<string, Lane>()
  const next = new Map<Lane["group"], number>()
  const lane = (kind: Kind, namespace: string | undefined): Lane => {
    const group = groupOf(kind)
    const key = namespace === undefined ? group : `${group} ${namespace}`
    let found = laneOf.get(key)
    if (found === undefined) {
      const [first, label, prefix] = GROUPS[group]
      let index: number = first
      if (namespace !== undefined) {
        index = next.get(group) ?? first + 1
        next.set(group, index + 1)
      }
      found = { index, label: namespace === undefined ? label : prefix + namespace, group, ...(namespace === undefined ? {} : { namespace }) }
      laneOf.set(key, found)
    }
    return found
  }
  const boxes: Array<Box> = []
  const relations: Array<{ source: number; target: number }> = []
  model.frames.forEach((frame, index) => {
    const parts = frame.entity.split(".")
    const namespace = parts.length === 2 ? parts[0] : undefined
    const text = dataOf(model, frame)
    const box: Box = {
      frame: index,
      id: frame.id,
      kind: frame.kind,
      entity: frame.entity,
      name: parts.length === 2 ? (parts[1] ?? "") : frame.entity,
      ...(namespace === undefined ? {} : { namespace }),
      reset: frame.reset,
      lane: lane(frame.kind, namespace),
      ...(text === undefined ? {} : { data: text })
    }
    boxes.push(box)
    if (frame.sources.length > 0) {
      const wanted = new Set(frame.sources)
      boxes.forEach((source, at) => {
        if (wanted.has(source.id)) relations.push({ source: at, target: index })
      })
    } else if (index > 0 && !box.reset) {
      for (let i = index - 1; i >= 0; i--) {
        if (boxes[i]?.lane !== box.lane) {
          relations.push({ source: i, target: index })
          break
        }
      }
    }
  })
  return { boxes, lanes: [...laneOf.values()].sort((a, b) => a.index - b.index), relations, ...(duplicate === undefined ? {} : { duplicate }) }
}

// ------------------------------------------------------------------------------------------------ check

const check = (model: Model): ReadonlyArray<Problem.Problem> => {
  const found: Array<Problem.Problem> = []
  const resolved = resolve(model)
  const ids = new Set(model.frames.map((frame) => frame.id))
  if (resolved.duplicate !== undefined) {
    const frame = model.frames[resolved.duplicate]
    found.push(Problem.make({
      code: "eventmodeling-duplicate-frame",
      path: `frames[${resolved.duplicate}].id`,
      what: `The frame number "${frame?.id ?? ""}" is used by two frames`,
      why: "Arrows, notes and specifications name a frame by its number, so each number is one frame",
      fix: "Give the later frame a number of its own"
    }))
  }
  if (model.frames.length === 0) {
    found.push(Problem.make({
      code: "eventmodeling-empty",
      severity: "warning",
      path: "frames",
      what: "The model has no frames",
      why: "There is nothing to draw",
      fix: "Add frames, such as `tf 01 ui CartUI`"
    }))
  }
  // The fix and the change for a name that names nothing: the nearest of `choices`, where one is near.
  const renamed = (path: string, name: string, choices: ReadonlyArray<string>, otherwise: string): Readonly<{ fix: string; change?: Problem.Edit }> =>
    Option.match(Problem.closest(name, choices), {
      onNone: () => ({ fix: otherwise }),
      onSome: (value) => ({ fix: `Change it to \`"${value}"\``, change: Problem.set(path, value) })
    })
  const frames = model.frames.map((frame) => frame.id)
  model.frames.forEach((frame, index) => {
    frame.sources.forEach((source, k) => {
      if (!ids.has(source)) {
        // Only a frame before it draws an arrow to it, so a source is changed to one of those.
        const path = `frames[${index}].sources[${k}]`
        found.push(Problem.make({
          code: "eventmodeling-source",
          severity: "warning",
          path,
          what: `The frame ${frame.id} is fed by ${source}, which isn't a frame`,
          why: "No arrow is drawn for it",
          ...renamed(path, source, frames.slice(0, index), "Name a frame that exists, or take the source out")
        }))
      } else if (model.frames.findIndex((other) => other.id === source) > index) {
        found.push(Problem.make({
          code: "eventmodeling-source-later",
          severity: "warning",
          path: `frames[${index}].sources[${k}]`,
          what: `The frame ${frame.id} is fed by ${source}, which comes after it`,
          why: "An arrow is drawn only from a frame that already stands, so none is drawn for it",
          fix: "Move the source frame before this one, or take the source out"
        }))
      }
    })
    if (frame.ref !== undefined && !model.data.some((item) => item.name === frame.ref)) {
      found.push(Problem.make({
        code: "eventmodeling-data",
        severity: "warning",
        path: `frames[${index}].ref`,
        what: `The frame ${frame.id} shows the data "${frame.ref}", which no data block has`,
        why: "It shows what it carries itself, or nothing",
        ...renamed(`frames[${index}].ref`, frame.ref, model.data.map((item) => item.name), `Add \`data ${frame.ref} { ... }\`, or use another name`)
      }))
    }
  })
  model.notes.forEach((note, index) => {
    if (!ids.has(note.frame)) {
      found.push(Problem.make({
        code: "eventmodeling-note",
        severity: "warning",
        path: `notes[${index}].frame`,
        what: `A note is on the frame ${note.frame}, which isn't a frame`,
        why: "It is drawn without a frame's name",
        ...renamed(`notes[${index}].frame`, note.frame, frames, "Name a frame that exists")
      }))
    }
  })
  model.specifications.forEach((spec, index) => {
    if (!ids.has(spec.frame)) {
      found.push(Problem.make({
        code: "eventmodeling-specification",
        severity: "warning",
        path: `specifications[${index}].frame`,
        what: `A specification is on the frame ${spec.frame}, which isn't a frame`,
        why: "It is drawn without a frame's name",
        ...renamed(`specifications[${index}].frame`, spec.frame, frames, "Name a frame that exists")
      }))
    }
  })
  return found
}

// ------------------------------------------------------------------------------------------------ draw

const SERIES: Partial<Record<Kind, number>> = { command: 0, event: 1, readmodel: 2, processor: 6 }

const BOX_PAD_X = 12
const BOX_PAD_Y = 10
const BOX_MIN_WIDTH = 96
const BOX_GAP = 16
const STAGGER = 80
const LANE_PAD = 12
const LANE_GAP = 8
const DATA_COLUMNS = 48
const NOTE_COLUMNS = 80
const CARD_GAP = 8
const ARROW = 8

type Measurer = Type.Drawing["measure"]

const hardWrap = (text: string, columns: number): ReadonlyArray<string> =>
  text.split("\n").flatMap((line) => {
    const chars = Array.from(line)
    if (chars.length <= columns) return [line]
    const out: Array<string> = []
    for (let i = 0; i < chars.length; i += columns) out.push(chars.slice(i, i + columns).join(""))
    return out
  })

/** Rows of text kept as written, indentation too, at a size, in the mono face when asked. */
const rowsOf = (rows: ReadonlyArray<string>, size: number, measure: Measurer, mono: boolean): Words => {
  const measured = measure ?? Measure.DEFAULT
  const lineHeight = Math.round(size * (mono ? 1.4 : 1.5))
  const lines = rows.map((row, index) => ({
    runs: row === "" ? [] : [{ text: row, ...(mono ? { code: true } : {}) }],
    width: row === "" ? 0 : measured(row, { size, weight: undefined, italic: false, mono }),
    baseline: index * lineHeight + (lineHeight + size * 0.7) / 2
  }))
  return { size, lineHeight, align: "start", lines, width: lines.reduce((most, line) => Math.max(most, line.width), 0), height: lines.length * lineHeight, ...(mono ? { mono: true } : {}) }
}

const plain = (text: string, size: number, measure: Measurer, maxWidth = 4000, weight?: number, align: "start" | "middle" = "middle"): Words =>
  Label.layout(Parts.plain(text), { size, measure, maxWidth, align, ...(weight === undefined ? {} : { weight }) })

type Placed = { box: Box; of: Of; name: Words; data: Words | undefined; x: number; y: number; w: number; h: number }

type Laid = Readonly<{ marks: ReadonlyArray<Mark>; width: number; height: number }>

const arrowhead = (x: number, y: number, dx: number, dy: number): Array<Segment> => [
  ...Path.polygon(Geometry.arrowhead({ x, y }, dx, dy, ARROW, 4).map((p) => ({ x: r(p.x), y: r(p.y) }))).segments
]

const tintOf = (kind: Kind): string | undefined => {
  const slot = SERIES[kind]
  return slot === undefined ? undefined : Paint.series(slot)
}

const cardHeading = (model: Model, heading: string, frame: string): string => {
  const found = model.frames.find((item) => item.id === frame)
  if (found === undefined) return `${heading} · ${frame}`
  const parts = found.entity.split(".")
  return `${heading} · ${frame} ${parts.length === 2 ? parts[1] : found.entity}`
}

const specRows = (spec: Specification): ReadonlyArray<string> => {
  const rows = [`Given  ${spec.given.map((s) => s.name).join(", ")}`]
  if (spec.when.length > 0) rows.push(`When  ${spec.when.map((s) => s.name).join(", ")}`)
  rows.push(`Then  ${spec.then.map((s) => s.name).join(", ")}`)
  return rows
}

/** The names in the marks' ids, by what each part is: a frame's own id, an arrow's two frames and a card's frame. */
const namesOf = (model: Model, resolved: Resolved) => {
  const frames = Parts.named(model.frames.map((frame) => frame.id))
  return {
    frames,
    edges: Parts.numbered(resolved.relations.map(({ source, target }) => `${frames[source]}>${frames[target]}`)),
    notes: Parts.named(model.notes.map((note) => note.frame)),
    specifications: Parts.named(model.specifications.map((spec) => spec.frame))
  }
}

/** A lane's name in its marks' ids: its group, then its namespace where it has one. */
const laneName = (lane: Lane): string => (lane.namespace === undefined ? lane.group : `${lane.group}:${Parts.escaped(lane.namespace)}`)

/** An arrow its target names is of the target's sources; one from the frame before it in another lane, of their order. */
const edgeOf = (model: Model, target: number): Of => ((model.frames[target]?.sources.length ?? 0) > 0 ? ["frames", target, "sources"] : ["frames"])

const layWide = (model: Model, resolved: Resolved, size: number, measure: Measurer): Laid => {
  const nameSize = Math.max(10, Math.round(size * 0.9))
  const small = Math.max(10, Math.round(size * 0.85))
  const mono = Math.max(9, Math.round(size * 0.8))
  const marks: Array<Mark> = []
  const names = namesOf(model, resolved)
  const bands = new Map<Lane, { lane: Lane; label: Words; right: number; y: number; h: number }>()
  let labelColumn = 0
  for (const lane of resolved.lanes) {
    const label = plain(lane.label, small, measure, 4000, 600)
    labelColumn = Math.max(labelColumn, label.width)
    bands.set(lane, { lane, label, right: -Infinity, y: 0, h: 0 })
  }
  labelColumn += 2 * LANE_PAD
  const placed: Array<Placed> = []
  let previous: Placed | undefined
  for (const box of resolved.boxes) {
    const band = bands.get(box.lane)
    if (band === undefined) continue
    const name = plain(box.name, nameSize, measure, 4000, 600)
    const data = box.data === undefined || box.data === "" ? undefined : rowsOf(hardWrap(box.data, DATA_COLUMNS), mono, measure, true)
    const w = Math.max(BOX_MIN_WIDTH, Math.max(name.width, data?.width ?? 0) + 2 * BOX_PAD_X)
    const h = 2 * BOX_PAD_Y + name.height + (data === undefined ? 0 : 6 + data.height)
    let x = 0
    if (previous !== undefined) {
      const stagger = previous.x + Math.max(previous.w / 2, previous.w - STAGGER)
      x = previous.box.lane === box.lane ? band.right + BOX_GAP : Math.max(stagger, band.right + BOX_GAP)
    }
    const item: Placed = { box, of: ["frames", box.frame], name, data, x, y: 0, w, h }
    band.right = x + w
    band.h = Math.max(band.h, h)
    placed.push(item)
    previous = item
  }
  const contentRight = placed.reduce((most, item) => Math.max(most, item.x + item.w), 0)
  const laneWidth = labelColumn + contentRight + LANE_PAD
  const title = FrameKit.title(model.title, { size, measure, width: 4000, plain: true })
  const titleH = title?.height ?? 0
  const left = FrameKit.PAD
  const top = FrameKit.PAD + titleH
  let y = top
  for (const band of bands.values()) {
    band.y = y
    band.h += 2 * LANE_PAD
    // A lane is there for the frames in it, the first of which is their order's, so it is of the frames.
    const id = `lane:${laneName(band.lane)}`
    marks.push({ id, role: "lane", of: ["frames"], shape: { type: "box", x: r(left), y: r(y), width: r(laneWidth), height: r(band.h), radius: 6 }, fill: "raised", stroke: "none" })
    marks.push(Text.mark(`${id}:label`, "lane-label", ["frames"], band.label, { x: left + LANE_PAD + band.label.width / 2, top: y + (band.h - band.label.height) / 2, ink: "muted" }))
    y += band.h + LANE_GAP
  }
  let bottom = bands.size > 0 ? y - LANE_GAP : top
  for (const item of placed) {
    const band = bands.get(item.box.lane)
    if (band === undefined) continue
    item.x += left + labelColumn
    item.y = band.y + (band.h - item.h) / 2
  }
  const edges: Array<Mark> = []
  resolved.relations.forEach(({ source, target }, k) => {
    const s = placed[source]
    const t = placed[target]
    if (s === undefined || t === undefined || s === t) return
    let segments: Array<Segment>
    let head: Array<Segment>
    if (s.box.lane === t.box.lane) {
      const forward = t.x >= s.x
      const sx = forward ? s.x + s.w : s.x
      const tx = forward ? t.x : t.x + t.w
      const sy = s.y + s.h / 2
      const ty = t.y + t.h / 2
      const dir = tx >= sx ? 1 : -1
      segments = [["M", r(sx), r(sy)], ["L", r(tx - dir * (ARROW - 1)), r(ty)]]
      head = arrowhead(tx, ty, dir, 0)
    } else {
      const down = t.y > s.y
      const from = Math.max(s.x, t.x)
      const to = Math.min(s.x + s.w, t.x + t.w)
      const inset = (w: number): number => Math.min(24, w / 4)
      const sx = to - from >= 16 ? (from + to) / 2 : t.x > s.x ? s.x + s.w - inset(s.w) : s.x + inset(s.w)
      const tx = to - from >= 16 ? sx : t.x > s.x ? t.x + inset(t.w) : t.x + t.w - inset(t.w)
      const sy = down ? s.y + s.h : s.y
      const ty = down ? t.y : t.y + t.h
      const dir = down ? 1 : -1
      const end = ty - dir * (ARROW - 1)
      const mid = (sy + end) / 2
      segments = sx === tx ? [["M", r(sx), r(sy)], ["L", r(sx), r(end)]] : [["M", r(sx), r(sy)], ["C", r(sx), r(mid), r(tx), r(mid), r(tx), r(end)]]
      head = arrowhead(tx, ty, 0, dir)
    }
    const of = edgeOf(model, t.box.frame)
    const id = `edge:${names.edges[k]}`
    edges.push({ id, role: "edge", of, shape: { type: "path", segments }, stroke: "line", strokeWidth: 1.5 })
    edges.push({ id: `${id}:arrow`, role: "arrow", of, shape: { type: "path", segments: head }, fill: "line" })
  })
  marks.push(...edges)
  for (const item of placed) {
    const tint = tintOf(item.box.kind)
    const box: Mark["shape"] = { type: "box", x: r(item.x), y: r(item.y), width: r(item.w), height: r(item.h), radius: 6 }
    const id = `frame:${names.frames[item.box.frame]}`
    marks.push({ id, role: item.box.kind, of: item.of, kind: item.box.reset ? "reset" : item.box.kind, shape: box, fill: "bg", stroke: tint ?? "divider" })
    if (tint !== undefined) marks.push({ id: `${id}:tint`, role: "tint", of: item.of, shape: box, fill: tint, opacity: 0.22 })
    marks.push(Text.mark(`${id}:name`, "name", [...item.of, "entity"], item.name, { x: item.x + item.w / 2, top: item.y + BOX_PAD_Y }))
    if (item.data !== undefined) marks.push(Text.mark(`${id}:data`, "data", [...item.of, "data"], item.data, { x: item.x + BOX_PAD_X, top: item.y + BOX_PAD_Y + item.name.height + 6, ink: "muted" }))
  }
  let cardsRight = 0
  let cardCount = 0
  const card = (kind: string, name: string | undefined, heading: string, frame: string, rows: ReadonlyArray<string>, of: Of): void => {
    const head = plain(cardHeading(model, heading, frame), small, measure, 4000, 600, "start")
    const body = rowsOf(rows, small, measure, false)
    const w = Math.max(head.width, body.width) + 2 * BOX_PAD_X
    const h = 2 * BOX_PAD_Y + head.height + body.height
    const cy = bottom + (cardCount++ === 0 && bands.size === 0 ? 0 : CARD_GAP)
    const id = `${kind}:${name}`
    marks.push({ id, role: kind, of, shape: { type: "box", x: r(left), y: r(cy), width: r(w), height: r(h), radius: 6 }, fill: "bg", stroke: "divider" })
    marks.push(Text.mark(`${id}:head`, `${kind}-heading`, of, head, { x: left + BOX_PAD_X, top: cy + BOX_PAD_Y }))
    if (rows.length > 0) marks.push(Text.mark(`${id}:body`, `${kind}-text`, of, body, { x: left + BOX_PAD_X, top: cy + BOX_PAD_Y + head.height }))
    bottom = cy + h
    cardsRight = Math.max(cardsRight, w)
  }
  model.notes.forEach((note, i) => card("note", names.notes[i], "Note", note.frame, hardWrap(note.text, NOTE_COLUMNS), ["notes", i]))
  model.specifications.forEach((spec, i) => card("specification", names.specifications[i], "Given / When / Then", spec.frame, specRows(spec).flatMap((row) => hardWrap(row, NOTE_COLUMNS)), ["specifications", i]))
  const width = Math.max(bands.size > 0 ? laneWidth : 0, cardsRight, title?.words.width ?? 0)
  const total = Math.ceil(width + 2 * FrameKit.PAD)
  marks.unshift(...FrameKit.marks(title, total))
  return { marks, width: total, height: Math.ceil(bottom + FrameKit.PAD) }
}

const RAIL_GAP = 8
const CARD_MIN = 120
const ARROW_ROOM = 20

const layTall = (model: Model, resolved: Resolved, size: number, measure: Measurer, room: number | undefined): Laid => {
  const small = Math.max(10, Math.round(size * 0.9))
  const mono = Math.max(9, Math.round(size * 0.8))
  const space = Math.max(160, (room ?? 320) - 2 * FrameKit.PAD)
  const { boxes, relations } = resolved
  const runs = new Map<number, [number, number]>()
  const passed = new Set<number>()
  for (const { source: s, target: t } of relations) {
    if (s === t) continue
    if (Math.abs(s - t) < 2) {
      passed.add(Math.max(s, t))
      continue
    }
    const run = runs.get(t)
    if (run !== undefined) {
      run[0] = Math.min(run[0], s)
      run[1] = Math.max(run[1], s)
    } else runs.set(t, [Math.min(s, t), Math.max(s, t)])
  }
  const railOf = new Map<number, number>()
  const railEnds: Array<number> = []
  for (const [target, [from, to]] of [...runs].sort((a, b) => a[1][0] - b[1][0])) {
    let rail = railEnds.findIndex((end) => end < from)
    if (rail < 0) rail = railEnds.length
    railEnds[rail] = to
    railOf.set(target, rail)
  }
  const gutter = 24 + RAIL_GAP * Math.max(0, railEnds.length - 1)
  const cardWidth = Math.max(CARD_MIN, space - gutter)
  const textRoom = cardWidth - 2 * BOX_PAD_X
  const title = FrameKit.title(model.title, { size, measure, width: space, plain: true })
  let y = FrameKit.PAD + (title?.height ?? 0)
  let bottom = FrameKit.PAD + (title?.words.height ?? 0)
  let width = Math.max(title?.words.width ?? 0, cardWidth + gutter)
  const marks: Array<Mark> = []
  const edges: Array<Mark> = []
  const names = namesOf(model, resolved)
  const wrapped = (raw: string, at: number, mono: boolean, maxWidth: number): Words => {
    const rows = hardWrap(raw, Math.max(8, Math.floor(maxWidth / (at * (mono ? 0.6 : 0.5)))))
    return rowsOf(rows, at, measure, mono)
  }
  const placed: Array<{ y: number; h: number; w: number; index: number; lane: number }> = []
  boxes.forEach((box, index) => {
    const laneRoom = passed.has(index) ? textRoom - ARROW_ROOM : textRoom
    const lane = plain(box.lane.label, small, measure, laneRoom, 600, "start")
    const name = plain(box.name, small, measure, textRoom - 36, 600, "start")
    const data = box.data === undefined || box.data === "" ? undefined : wrapped(box.data, mono, true, textRoom)
    const w = Math.max(cardWidth, lane.width + 2 * BOX_PAD_X, name.width + 2 * BOX_PAD_X + 36, (data?.width ?? 0) + 2 * BOX_PAD_X)
    const headH = lane.height + 12
    const h = 2 * BOX_PAD_Y + name.height + (data === undefined ? 0 : data.height + 6)
    const tint = tintOf(box.kind)
    const cy = y + headH
    const of: Of = ["frames", box.frame]
    const shape: Mark["shape"] = { type: "box", x: FrameKit.PAD, y: r(cy), width: r(w), height: r(h), radius: 6 }
    const id = `frame:${names.frames[index]}`
    marks.push(Text.mark(`${id}:lane`, "lane-label", of, lane, { x: FrameKit.PAD + BOX_PAD_X, top: y, ink: "muted" }))
    marks.push({ id, role: box.kind, of, kind: box.reset ? "reset" : box.kind, shape, fill: "bg", stroke: tint ?? "divider" })
    if (tint !== undefined) marks.push({ id: `${id}:tint`, role: "tint", of, shape, fill: tint, opacity: 0.22 })
    marks.push(Text.mark(`${id}:name`, "name", [...of, "entity"], name, { x: FrameKit.PAD + BOX_PAD_X, top: cy + BOX_PAD_Y }))
    const number = plain(box.id, mono, measure, 100, undefined, "middle")
    marks.push(Text.mark(`${id}:number`, "number", [...of, "id"], number, { x: FrameKit.PAD + w - BOX_PAD_X - number.width / 2, top: cy + BOX_PAD_Y, ink: "muted" }))
    if (data !== undefined) marks.push(Text.mark(`${id}:data`, "data", [...of, "data"], data, { x: FrameKit.PAD + BOX_PAD_X, top: cy + BOX_PAD_Y + name.height + 6, ink: "muted" }))
    placed.push({ y: cy, h, w, index, lane: lane.width })
    width = Math.max(width, w + gutter)
    bottom = cy + h
    y = bottom + 28
  })
  relations.forEach(({ source, target }, k) => {
    const s = placed[source]
    const t = placed[target]
    if (s === undefined || t === undefined || s === t) return
    const down = t.y > s.y
    const dir = down ? 1 : -1
    const sy = down ? s.y + s.h : s.y
    const ty = down ? t.y : t.y + t.h
    let segments: Array<Segment>
    let head: Array<Segment>
    if (Math.abs(s.index - t.index) === 1) {
      const cx = FrameKit.PAD + Math.max(Math.min(s.w, t.w) / 2, BOX_PAD_X + (down ? t : s).lane + 16)
      segments = [["M", r(cx), r(sy)], ["L", r(cx), r(ty - dir * (ARROW - 1))]]
      head = arrowhead(cx, ty, 0, dir)
    } else {
      const rail = FrameKit.PAD + width - gutter + 12 + RAIL_GAP * (railOf.get(target) ?? 0)
      const from = s.y + s.h / 2 - 5
      const to = t.y + t.h / 2 + 5
      segments = [["M", r(FrameKit.PAD + s.w), r(from)], ["L", r(rail), r(from)], ["L", r(rail), r(to)], ["L", r(FrameKit.PAD + t.w + ARROW - 1), r(to)]]
      head = arrowhead(FrameKit.PAD + t.w, to, -1, 0)
    }
    const of = edgeOf(model, target)
    const id = `edge:${names.edges[k]}`
    edges.push({ id, role: "edge", of, shape: { type: "path", segments }, stroke: "line", strokeWidth: 1.5 })
    edges.push({ id: `${id}:arrow`, role: "arrow", of, shape: { type: "path", segments: head }, fill: "line" })
  })
  const card = (kind: string, name: string | undefined, heading: string, frame: string, rows: ReadonlyArray<string>, of: Of): void => {
    const head = plain(cardHeading(model, heading, frame), small, measure, textRoom, 600, "start")
    const body = rowsOf(rows.flatMap((row) => hardWrap(row, Math.max(8, Math.floor(textRoom / (small * 0.5))))), small, measure, false)
    const w = Math.max(cardWidth, head.width + 2 * BOX_PAD_X, body.width + 2 * BOX_PAD_X)
    const h = 2 * BOX_PAD_Y + head.height + body.height
    const id = `${kind}:${name}`
    marks.push({ id, role: kind, of, shape: { type: "box", x: FrameKit.PAD, y: r(y), width: r(w), height: r(h), radius: 6 }, fill: "bg", stroke: "divider" })
    marks.push(Text.mark(`${id}:head`, `${kind}-heading`, of, head, { x: FrameKit.PAD + BOX_PAD_X, top: y + BOX_PAD_Y }))
    if (rows.length > 0) marks.push(Text.mark(`${id}:body`, `${kind}-text`, of, body, { x: FrameKit.PAD + BOX_PAD_X, top: y + BOX_PAD_Y + head.height }))
    bottom = y + h
    y = bottom + CARD_GAP
    width = Math.max(width, w)
  }
  model.notes.forEach((note, i) => card("note", names.notes[i], "Note", note.frame, note.text.split("\n"), ["notes", i]))
  model.specifications.forEach((spec, i) => card("specification", names.specifications[i], "Given / When / Then", spec.frame, specRows(spec), ["specifications", i]))
  const total = Math.ceil(width + 2 * FrameKit.PAD)
  const all = [...edges, ...marks]
  all.unshift(...FrameKit.marks(title, total))
  return { marks: all, width: total, height: Math.ceil(bottom + FrameKit.PAD) }
}

/** The event model's forms by room: wide, its time running left to right, and tall, a column of cards. */
const FORMS: ReadonlyArray<Forming.Form> = [{ name: "wide", set: {} }, { name: "tall", set: {} }]

const draw = (model: Model, options: Type.Drawing = {}): Picture => {
  const size = options.size ?? 14
  const resolved = resolve(model)
  const chosen = options.form === "tall" ? layTall(model, resolved, size, options.measure, options.room) : layWide(model, resolved, size, options.measure)
  const picture: Picture = { title: titleOf(model), width: chosen.width, height: chosen.height, marks: chosen.marks }
  return { ...picture, description: describe(model) }
}

// ------------------------------------------------------------------------------------------------ describe

const KIND_WORD: Record<Kind, string> = { ui: "screen", processor: "processor", command: "command", readmodel: "read model", event: "event" }

/** The model's title as words say it, or "Event model" where it has none or only spaces. */
const titleOf = (model: Model): string => (model.title.trim() === "" ? "Event model" : Entities.decode(model.title))

const describe = (model: Model): string => {
  const lines = [Prose.heading(titleOf(model)), ""]
  if (model.frames.length === 0) return `${lines.join("\n")}A model with no frames.\n`
  const resolved = resolve(model)
  lines.push(`An event model of ${model.frames.length} ${model.frames.length === 1 ? "frame" : "frames"} in ${resolved.lanes.length} ${resolved.lanes.length === 1 ? "lane" : "lanes"}, in time order.`, "")
  for (const box of resolved.boxes) {
    const fed = resolved.relations.filter((relation) => relation.target === box.frame).map((relation) => resolved.boxes[relation.source]?.id)
    lines.push(`- ${Entities.decode(box.id)}: ${KIND_WORD[box.kind]} ${Entities.decode(box.entity)}${fed.length === 0 ? "" : `, fed by ${Entities.decode(fed.join(", "))}`}${box.data === undefined ? "" : `, with ${box.data.split("\n").join(" ")}`}`)
  }
  for (const note of model.notes) lines.push("", `Note on ${note.frame}: ${note.text.split("\n").join(" ")}`)
  for (const spec of model.specifications) {
    lines.push("", `Specification of ${spec.frame}: given ${spec.given.map((s) => s.name).join(", ")}${spec.when.length > 0 ? `, when ${spec.when.map((s) => s.name).join(", ")}` : ""}, then ${spec.then.map((s) => s.name).join(", ")}.`)
  }
  return `${lines.join("\n")}\n`
}

/**
 * The event model as a type: its name, and the functions over its model that title, check, draw and describe it.
 *
 * @stability stable
 * @category instances
 * @since 0.1.0
 */
export const type: Type.Type<Model> = Type.make({
  name: "eventmodeling",
  title: titleOf,
  check,
  draw,
  forms: () => FORMS,
  describe
})
