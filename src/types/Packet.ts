/**
 * A packet: a header's fields in order, each a label and a width in bits, drawn in rows of equal width with
 * its bit numbers above. A field wider than the rest of its row goes on into the next, as the headers in
 * RFCs are drawn.
 *
 * A field's marks are named by its label (`field:<label>`, numbered `#2` and on where two fields share one), never by
 * its place, and the pieces a field takes in later rows by their count in it, `field:<label>:2` and on.
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/packet/model.ts, src/diagrams/packet/render.ts), Copyright (c)
 * 2026 kepano, MIT License; the licence's text is in test/corpus/LICENSE-pele.
 *
 * @since 0.1.0
 */
import { Schema } from "effect"
import * as Part from "../internal/model/PartAnnotation.ts"
import * as Common from "../internal/types/CommonSchema.ts"
import type { Mark, Picture } from "../model/Mark.ts"
import { r } from "../model/Mark.ts"
import * as Label from "../text/Label.ts"
import * as Prose from "../internal/text/Prose.ts"
import * as Parts from "../internal/picture/Parts.ts"
import * as Frame from "../internal/kit/Frame.ts"
import * as Text from "../internal/kit/Text.ts"
import * as Problem from "../model/Problem.ts"
import * as Type from "../draw/Type.ts"

export { Sized as Layout } from "../internal/types/Layout.ts"

/**
 * The model as data: what a value must hold to be one, and what each part means.
 *
 * @stability stable
 * @category schemas
 * @since 0.1.0
 */
export const Model = /* @__PURE__ */ (() => {
  const Field = Schema.Struct({
    label: Schema.String.annotate({ description: "What the field holds, such as Source Port" }),
    bits: Common.PositiveInt.annotate({
      description: "How many bits the field takes. Its place is wherever the fields before it end"
    })
  }).annotate({ ...Part.named("field", { steps: true }), title: "Field", description: "One field of the header, in order from bit 0" })
  return Schema.Struct({
    title: Schema.String.annotate({ description: "The packet's name, such as TCP Packet. Empty for none" }),
    unit: Schema.optionalKey(
      Schema.Struct({
        one: Schema.String.annotate({ description: "One of what a width counts, such as digit" }),
        many: Schema.String.annotate({ description: "More than one, such as digits" })
      }).annotate({ description: "What the widths count, for the words: bits when left out, or digits for a number's fields" })
    ),
    bitsPerRow: Common.PositiveInt.annotate({
      description: "How many bits a row holds, such as 32. A field that runs past the end of a row goes on in the next"
    }),
    bitWidth: Schema.optionalKey(
      Schema.Finite.check(Schema.isGreaterThanOrEqualTo(1)).annotate({
        description: "The most a bit is drawn wide, in pixels: 32 when left out. A narrower room draws it narrower"
      })
    ),
    showBits: Schema.Boolean.annotate({ description: "Whether the bit numbers are written above each field" }),
    bitOrder: Schema.Literals(["ascending", "descending"]).annotate({
      description: "Whether the first bit of a row is at its left (ascending) or at its right (descending)"
    }),
    fields: Schema.Array(Field).annotate({ description: "The fields in order, from bit 0 up with no gaps" })
  }).annotate({
    title: "Packet",
    description: "A network or file header as its fields in order, each a label and a width in bits, drawn in rows"
  })
})()
export type Model = typeof Model.Type

/**
 * One field of the header, in order from bit 0: what it holds and its width in bits.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Field = Model["fields"][number]

/**
 * What a field's width counts, in the singular and the plural: bits when left out, or digits for a number's fields.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Unit = NonNullable<Model["unit"]>

const BITS: Unit = { one: "bit", many: "bits" }

/**
 * A packet from what it says, with the width of a row and the bit numbers as Mermaid has them.
 *
 * @stability stable
 * @category constructors
 * @since 0.1.0
 */
export const make = (spec: Readonly<{
  title?: string | undefined
  bitsPerRow?: number | undefined
  bitWidth?: number | undefined
  showBits?: boolean | undefined
  bitOrder?: "ascending" | "descending" | undefined
  unit?: Unit | undefined
  fields: ReadonlyArray<Field>
}>): Model => ({
  title: spec.title ?? "",
  ...(spec.unit === undefined ? {} : { unit: spec.unit }),
  bitsPerRow: spec.bitsPerRow ?? 32,
  ...(spec.bitWidth === undefined ? {} : { bitWidth: spec.bitWidth }),
  showBits: spec.showBits ?? true,
  bitOrder: spec.bitOrder ?? "ascending",
  fields: spec.fields
})

const MAX_ROWS = 10_000

/**
 * A piece of a field in one row: the bits it takes there, whether the field goes on past either end, and which of the
 * field's pieces it is, 0 for the first.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Piece = Readonly<{ field: number; label: string; start: number; end: number; row: number; from: boolean; on: boolean; part: number }>

/**
 * The fields cut at the ends of rows: each row's pieces, left to right in bit order.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const rows = (model: Model): ReadonlyArray<ReadonlyArray<Piece>> => {
  const out: Array<Array<Piece>> = []
  const width = Math.max(1, Math.floor(model.bitsPerRow))
  let next = 0
  model.fields.forEach((field, index) => {
    const start = next
    const end = start + Math.max(1, Math.floor(field.bits)) - 1
    next = end + 1
    for (let at = start, part = 0; at <= end && out.length <= MAX_ROWS; part++) {
      const row = Math.floor(at / width)
      const stop = Math.min(end, (row + 1) * width - 1)
      const target = out[row] ?? (out[row] = [])
      target.push({ field: index, label: field.label, start: at, end: stop, row, from: at > start, on: stop < end, part })
      at = stop + 1
    }
  })
  return out.map((row) => row ?? [])
}

/** Each piece's name in its marks' ids: its field's label, with the piece's count in the field after the first. */
const namer = (model: Model): ((piece: Piece) => string) => {
  const names = Parts.named(model.fields.map((field) => field.label))
  return (piece) => `${names[piece.field] ?? piece.field}${piece.part === 0 ? "" : `:${piece.part + 1}`}`
}

/**
 * The bits the fields take in all.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const total = (model: Model): number => model.fields.reduce((sum, field) => sum + Math.max(1, Math.floor(field.bits)), 0)

const check = (model: Model): ReadonlyArray<Problem.Problem> => {
  const found: Array<Problem.Problem> = []
  if (!Number.isInteger(model.bitsPerRow) || model.bitsPerRow < 1) {
    found.push(Problem.make({
      code: "packet-row-width",
      path: "bitsPerRow",
      what: `A row is ${model.bitsPerRow} bits wide`,
      why: "A row has to hold at least one bit, and a whole number of them",
      fix: "Set bitsPerRow to a whole number from 1 up, such as 32",
      change: Problem.set("bitsPerRow", 32)
    }))
  }
  model.fields.forEach((field, index) => {
    if (!Number.isInteger(field.bits) || field.bits < 1) {
      found.push(Problem.make({
        code: "packet-field-width",
        path: `fields[${index}].bits`,
        what: `The field "${field.label}" takes ${field.bits} bits`,
        why: "A field takes at least one bit, and a whole number of them",
        fix: "Give it a width of 1 bit or more",
        change: Problem.set(`fields[${index}].bits`, 1)
      }))
    }
    if (field.label.trim() === "") {
      found.push(Problem.make({
        code: "packet-field-label",
        severity: "warning",
        path: `fields[${index}].label`,
        what: `The field at bit ${total({ ...model, fields: model.fields.slice(0, index) })} has no label`,
        why: "A reader sees an empty box and can't tell what the bits are for",
        fix: "Say what the field holds, such as Source Port"
      }))
    }
  })
  if (model.fields.length === 0) {
    found.push(Problem.make({
      code: "packet-empty",
      severity: "warning",
      path: "fields",
      what: "The packet has no fields",
      why: "There is nothing to draw",
      fix: "Add the fields of the header, each with its label and its width in bits"
    }))
  }
  if (model.bitsPerRow >= 1 && Math.ceil(total(model) / model.bitsPerRow) > MAX_ROWS) {
    found.push(Problem.make({
      code: "packet-too-long",
      path: "fields",
      what: `The packet takes more than ${MAX_ROWS} rows`,
      why: "A drawing that long can't be shown",
      fix: "Make rows wider, or split the packet in two"
    }))
  }
  return found
}

const ROW = 32
const BIT = 32
const GAP = 5
const SIZE = 14
/** The least size a field's label is set at inside its field. */
const LEAST = 8

/** The least size a field's label is read at: a narrow room that can't hold one at it lists the fields. */
const HELD = 12

const titleOf = (model: Model): string => Prose.titleOf("Packet", model.title)

/**
 * The packet for a room too narrow to hold its fields' labels: one field to a line, its label and its bits over
 * a bar drawn to scale along the row, so where each field sits in the row still reads, as in the wide drawing,
 * with every word at its size. A field that goes on into the next row is a line for each row it takes.
 */
const listed = (model: Model, options: Type.Drawing, room: number): Picture => {
  const wide = Math.max(1, Math.floor(model.bitsPerRow))
  const size = (options.size ?? SIZE) - 1
  const inner = Math.max(80, room - Frame.PAD * 2)
  const unit = inner / wide
  const bar = 16
  const marks: Array<Mark> = []
  const nameOf = namer(model)
  let y = Frame.PAD
  for (const piece of rows(model).flat()) {
    const count = piece.end - piece.start + 1
    const first = piece.start % wide
    const x = Frame.PAD + (model.bitOrder === "descending" ? wide - first - count : first) * unit
    const width = Math.max(2, count * unit - 2)
    const words = Label.layout(piece.label, { size, align: "start", maxWidth: inner, measure: options.measure })
    const bits = Label.layout(span(piece.start, piece.end), { size: HELD, align: "start", measure: options.measure })
    const together = words.width + 6 + bits.width <= inner
    const lead = together ? words.width + 6 + bits.width : words.width
    const left = Math.min(Math.max(Frame.PAD, x), Frame.PAD + inner - lead)
    const id = `field:${nameOf(piece)}`
    const of = ["fields", piece.field]
    marks.push(Text.mark(`${id}:label`, "field-label", of, words, { x: left, top: y }))
    const bitsAt = together ? { x: left + words.width + 6, y: y + words.height - words.lineHeight + (words.lineHeight - bits.lineHeight) / 2 } : { x: Math.min(Math.max(Frame.PAD, x), Frame.PAD + inner - bits.width), y: y + words.height }
    marks.push(Text.mark(`bit:${nameOf(piece)}:span`, "bit-number", of, bits, { x: bitsAt.x, top: bitsAt.y, ink: "muted" }))
    y += words.height + (together ? 0 : bits.height) + 4
    marks.push({ id: `${id}:track`, role: "field-track", of, shape: { type: "box", x: Frame.PAD, y: r(y), width: r(inner), height: bar, radius: 3 }, fill: "frame-bg" })
    marks.push({
      id,
      role: "field",
      of,
      kind: piece.from || piece.on ? "split" : undefined,
      shape: { type: "box", x: r(x + 1), y: r(y), width: r(width), height: bar, radius: 3 },
      fill: "raised",
      stroke: "line",
      title: `${Label.decode(piece.label)}, ${(model.unit ?? BITS).many} ${piece.start} to ${piece.end}`
    })
    y += bar + 12
  }
  const title = model.title === "" ? undefined : Label.layout(model.title, { size: options.size ?? SIZE, weight: 600, measure: options.measure, maxWidth: inner })
  if (title !== undefined) {
    marks.push({ id: "title", role: "title", of: ["title"], shape: { type: "text", x: r(Frame.PAD + (inner - title.width) / 2), y: r(y), width: r(title.width), height: title.height }, words: title })
    y += title.height + 12
  }
  return { title: titleOf(model), width: Math.ceil(inner + Frame.PAD * 2), height: Math.ceil(y - 12 + Frame.PAD), marks, description: describe(model) }
}

const draw = (model: Model, options: Type.Drawing = {}): Picture => {
  const wide = Math.max(1, Math.floor(model.bitsPerRow))
  const size = options.size ?? SIZE
  const bitSize = Math.max(8, Math.round(size * 0.72))
  const numbers = model.showBits ? bitSize + 6 : 0
  const most = Math.max(1, model.bitWidth ?? BIT)
  const bitWidth = options.room === undefined ? most : Math.max(Math.min(14, most), Math.min(most, (options.room - Frame.PAD * 2 + GAP) / wide))
  const gap = Math.min(GAP, bitWidth - 1)
  const laid = rows(model)
  const nameOf = namer(model)
  // A room that draws the bits narrower than their own width keeps every label at 12 pixels or more: a field
  // that can't hold its label's words at 12 on two lines has them under its row, and where those would need a
  // second line under a row, the fields are listed instead.
  const squeezed = options.room !== undefined && bitWidth < most
  const least = squeezed ? HELD : LEAST
  const held = (piece: Piece): boolean => {
    const room = (piece.end - piece.start + 1) * bitWidth - gap - 4
    const words = Label.layout(piece.label, { size: HELD, maxWidth: room, measure: options.measure })
    return words.lines.length <= 2 && piece.label.split(/\s+/).every((word) => Label.layout(word, { size: HELD, measure: options.measure }).width <= room)
  }
  const width = laid.length === 0 ? 0 : wide * bitWidth - gap
  const title = model.title === "" ? undefined : Label.layout(model.title, { size, weight: 600, measure: options.measure, maxWidth: Math.max(width, 160) })
  const marks: Array<Mark> = []
  const xOf = (piece: Piece): number => {
    const count = piece.end - piece.start + 1
    const first = piece.start % wide
    return (model.bitOrder === "descending" ? wide - first - count : first) * bitWidth
  }
  // A field too narrow for a word of its label even at the least size has its label written under its row, on
  // the first line there that's free, so no word is broken.
  const tooNarrow = (piece: Piece): boolean => {
    if (squeezed) return piece.label.trim() !== "" && !held(piece)
    const room = (piece.end - piece.start + 1) * bitWidth - gap - 4
    return piece.label.split(/\s+/).some((word) => word !== "" && Label.layout(word, { size: LEAST, measure: options.measure }).width > room)
  }
  const cells = laid.map((row, index) => {
    const height = row.reduce((most, piece) => {
      if (tooNarrow(piece)) return most
      const room = (piece.end - piece.start + 1) * bitWidth - gap - 4
      const words = Text.words(piece.label, { size: size - 1, measure: options.measure, width: room, fit: "shrink-wrap", least })
      return Math.max(most, words.height + 14)
    }, ROW)
    const ends: Array<number> = []
    const under = row.filter(tooNarrow).map((piece) => {
      const words = Label.layout(piece.label, { size: size - 1, measure: options.measure })
      const middle = xOf(piece) + ((piece.end - piece.start + 1) * bitWidth - gap) / 2
      const x = Math.min(Math.max(0, middle - words.width / 2), Math.max(0, width - words.width))
      let line = 0
      while (line < ends.length && x < (ends[line] ?? 0) + 8) line++
      ends[line] = x + words.width
      return { piece, words, x, line }
    })
    const lineHeight = under.reduce((most, each) => Math.max(most, each.words.height), 0) + 4
    return { row, index, height, under, lineHeight, below: ends.length * lineHeight }
  })
  if (squeezed && options.room !== undefined && cells.some((cell) => cell.below > cell.lineHeight)) return listed(model, options, options.room)
  const tops: Array<number> = []
  let at = 0
  for (const cell of cells) {
    tops.push(at)
    at += numbers + cell.height + cell.below + GAP
  }
  const rowsHeight = Math.max(0, at - GAP)
  const titleHeight = title === undefined ? 0 : title.height + (rowsHeight > 0 ? 12 : 0)
  const innerWidth = Math.max(width, title?.width ?? 0)
  const left = Frame.PAD + Math.max(0, (innerWidth - width) / 2)
  cells.forEach(({ row, index, height, under, lineHeight }) => {
    const y = Frame.PAD + (tops[index] ?? 0) + numbers
    for (const each of under) {
      marks.push(Text.mark(`field:${nameOf(each.piece)}:label`, "field-label", ["fields", each.piece.field], each.words, { x: left + each.x, align: "start", top: y + height + 4 + each.line * lineHeight }))
    }
    for (const piece of row) {
      const count = piece.end - piece.start + 1
      const first = piece.start % wide
      const x = left + (model.bitOrder === "descending" ? wide - first - count : first) * bitWidth
      const w = count * bitWidth - gap
      const words = piece.label.trim() === "" || tooNarrow(piece) ? undefined : Text.words(piece.label, { size: size - 1, measure: options.measure, width: w - 4, fit: "shrink-wrap", least })
      marks.push({
        id: `field:${nameOf(piece)}`,
        role: "field",
        of: ["fields", piece.field],
        kind: piece.from || piece.on ? "split" : undefined,
        shape: { type: "box", x: r(x), y: r(y), width: r(w), height, radius: 4 },
        fill: "raised",
        stroke: "line",
        ...(words === undefined ? {} : { words }),
        title: `${Label.decode(piece.label)}, ${(model.unit ?? BITS).many} ${piece.start} to ${piece.end}`
      })
      if (!model.showBits) continue
      const lead = model.bitOrder === "descending" ? piece.end : piece.start
      const trail = model.bitOrder === "descending" ? piece.start : piece.end
      const number = (text: string, from: number, align: "start" | "middle" | "end", name: string): Mark => {
        const words = Label.layout(text, { size: bitSize, align, measure: options.measure })
        const box = align === "middle" ? { x: from - 20, width: 40 } : align === "start" ? { x: from, width: 40 } : { x: from - 40, width: 40 }
        return {
          id: `bit:${nameOf(piece)}:${name}`,
          role: "bit-number",
          of: ["fields", piece.field],
          shape: { type: "text", x: r(box.x), y: r(y - numbers + 1), width: box.width, height: numbers - 3 },
          words,
          ink: "muted"
        }
      }
      if (count === 1) marks.push(number(String(lead), x + w / 2, "middle", "only"))
      else {
        marks.push(number(String(lead), x, "start", "lead"))
        marks.push(number(String(trail), x + w, "end", "trail"))
      }
    }
  })
  if (title !== undefined) {
    const y = Frame.PAD + rowsHeight + (rowsHeight > 0 ? 12 : 0)
    marks.push({
      id: "title",
      role: "title",
      of: ["title"],
      shape: { type: "text", x: r(Frame.PAD + (innerWidth - title.width) / 2), y: r(y), width: r(title.width), height: title.height },
      words: title
    })
  }
  const picture: Picture = {
    title: titleOf(model),
    width: Math.ceil(innerWidth + Frame.PAD * 2),
    height: Math.ceil(rowsHeight + titleHeight + Frame.PAD * 2),
    marks
  }
  return { ...picture, description: describe(model) }
}

const span = (start: number, end: number): string => (start === end ? String(start) : `${start} to ${end}`)

const describe = (model: Model): string => {
  const heading = Prose.heading(titleOf(model))
  if (model.fields.length === 0) return `${heading}\n\nA packet with no fields.\n`
  const bits = total(model)
  const unit = model.unit ?? BITS
  const Unit = `${unit.many.charAt(0).toUpperCase()}${unit.many.slice(1)}`
  const lines = [
    heading,
    "",
    `A packet of ${bits} ${unit.many} in ${model.fields.length} fields, drawn ${model.bitsPerRow} ${unit.many} to a row.`,
    "",
    `| ${Unit} | Field | Width |`,
    "| --- | --- | --- |"
  ]
  let start = 0
  for (const field of model.fields) {
    const end = start + Math.max(1, Math.floor(field.bits)) - 1
    lines.push(`| ${span(start, end)} | ${Label.decode(field.label).replace(/\|/g, "\\|")} | ${end - start + 1} ${end === start ? unit.one : unit.many} |`)
    start = end + 1
  }
  return `${lines.join("\n")}\n`
}

/**
 * The packet as a type: its name, and the functions over its model that title, check, draw and describe it.
 *
 * @stability stable
 * @category instances
 * @since 0.1.0
 */
export const type: Type.Type<Model> = Type.make({
  name: "packet",
  title: titleOf,
  check,
  draw,
  describe
})
