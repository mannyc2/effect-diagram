/**
 * Packet. Two forms:
 * - `grid`: rows of `bitsPerRow` bits, a bit `bitWidth` wide, narrowed to the room down to 14 px. A field is a box with
 *   its label inside, on two lines at most and never cut in a word; one that does not fit is written under its row
 *   (`moved-label`). Over a field are the numbers of its first and last bits; one that would touch the one before it
 *   goes up a line, so none is left out.
 * - `list` (direction TB): a field a line, its label and its bits, over a bar of its row with its place in it.
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/packet/render.ts), Copyright (c) 2026 kepano, MIT License; the
 * licence's text is in test/corpus/LICENSE-pele.
 */
import type * as Diagram from "@effect-diagram/core/Diagram"
import * as D from "@effect-diagram/core/kit/Draw"
import * as S from "@effect-diagram/core/kit/Sheet"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as Record from "effect/Record"
import { BIT_WIDTH, BITS_PER_ROW, type Packet, SHOW_BITS } from "./model.ts"

const GAP = 4
const ROW = 36
const LEAST = 14
const BAR = 12

/** A field's piece in one row: its bits, how many bits lie left of it there, and which piece it is, 1 for the first. */
interface Piece {
  readonly start: number
  readonly end: number
  readonly bits: number
  readonly left: number
  readonly nth: number
  readonly row: number
}

/** Each field with its bits, and its pieces cut at the ends of rows. */
const fieldsOf = ({ bitOrder, bitsPerRow: wide = BITS_PER_ROW, fields }: Packet) => {
  let next = 0
  return Array.map(fields, ({ bits, id, label }) => {
    const start = next
    next += bits
    const pieces: Array<Piece> = []
    for (let at = start; at < next;) {
      const row = Math.floor(at / wide)
      const stop = Math.min(next, (row + 1) * wide)
      const left = bitOrder === "descending" ? (row + 1) * wide - stop : at - row * wide
      pieces.push({ start: at, end: stop - 1, bits: stop - at, left, nth: pieces.length + 1, row })
      at = stop
    }
    return { part: `fields/${id}`, id, label, pieces, span: bits === 1 ? `${start}` : `${start}-${next - 1}` }
  })
}

export const describe = (model: Packet): string => {
  const fields = fieldsOf(model)
  return D.says({
    title: model.title,
    kind: "packet",
    counts: [
      [fields.length, "field", "fields"],
      [Number.sumAll(Array.map(model.fields, (f) => f.bits)), "bit", "bits"]
    ],
    detail: `, in rows of ${model.bitsPerRow ?? BITS_PER_ROW}`,
    lines: Array.map(fields, (f) => `- ${f.label}: bits ${f.span}`)
  })
}

const grid = (s: S.Sheet, model: Packet) => {
  const { bitOrder, bitsPerRow = BITS_PER_ROW, bitWidth: most = BIT_WIDTH, showBits = SHOW_BITS } = model
  const bit = Number.clamp((s.room + GAP) / bitsPerRow, { minimum: Math.min(LEAST, most), maximum: most })
  /** Words in `width` at the body's size, or the caption's; none where neither goes in two lines. */
  const inside = (label: string, width: number) =>
    Array.findFirst(
      Array.map(["body", "caption"] as const, (step) => () => s.words(label, step, { keep: "words", width })),
      (set) => Option.liftPredicate(set(), (w) => w.width <= width && w.box.lines.length <= 2)
    )
  const cells = Array.flatMap(fieldsOf(model), ({ id, label, part, pieces }) =>
    Array.map(pieces, (p) => {
      const w = p.bits * bit - GAP
      const [name, own] = p.nth === 1 ? ["", "label"] : [`${p.nth}`, `${p.nth}#label`]
      return { ...p, id, part, label, name, own, x: p.left * bit, w, words: inside(label, w - 8) }
    }))
  const moved: Array<string> = []
  let y = 0
  let right = 0
  for (const row of Record.values(Array.groupBy(cells, (c) => `${c.row}`))) {
    const above: Array<number> = []
    const numbers = Array.flatMap(showBits ? Array.sortWith(row, (c) => c.x, Order.Number) : [], (c) => {
      const [lo, hi] = bitOrder === "descending" ? [c.end, c.start] : [c.start, c.end]
      const ends: ReadonlyArray<readonly [bit: number, x: number, anchor: Scene.Text["anchor"], before: number]> =
        lo === hi ? [[lo, c.x + c.w / 2, "middle", 0.5]] : [[lo, c.x, "start", 0], [hi, c.x + c.w, "end", 1]]
      return Array.map(ends, ([n, x, anchor, before]) => {
        const words = s.words(`${n}`, "caption", { fill: "text2" })
        const left = x - before * words.width
        return { part: c.part, n, x, anchor, words, line: D.placeLane(above, left, left + words.width, 4) }
      })
    })
    for (const { anchor, line, n, part, words, x } of numbers) {
      s.text(part, `bit-${n}`, words, [x, y + (above.length - 1 - line) * 18], { role: "axis", anchor })
    }
    y += 18 * above.length
    const h = Math.max(
      ROW,
      ...Array.map(row, (c) => Option.match(c.words, { onNone: () => 0, onSome: (w) => w.height + 12 }))
    )
    const under: Array<number> = []
    for (const { id, label, name, nth, own, part, w, words, x } of row) {
      const paint = { fill: "surface", stroke: "border", strokeWidth: s.m.stroke.border }
      s.rect(part, name, [x, y, w, h], paint, { radius: 4 })
      right = Math.max(right, x + w)
      if (nth === 1) s.put(part, [x + w / 2, y + h / 2])
      if (Option.isSome(words)) {
        s.text(part, own, words.value, [x + w / 2, y + (h - words.value.height) / 2], { anchor: "middle" })
      } else {
        const below = s.words(label, "caption")
        const left = Math.max(0, x + w / 2 - below.width / 2)
        const line = D.placeLane(under, left, left + below.width, 8)
        right = Math.max(right, left + below.width)
        s.text(part, own, below, [left, y + h + 4 + line * (below.height + 2)])
        moved.push(id)
      }
    }
    y += h + (under.length === 0 ? 0 : 4 + under.length * 18) + GAP
  }
  if (moved.length > 0) s.say("moved-label", "/fields", `${Array.join(moved, ", ")}: labels under their rows`)
  // A bit's number may stand in the margin.
  return right
}

const list = (s: S.Sheet, model: Packet) => {
  const inner = Math.max(160, s.room < Infinity ? s.room : 328)
  const unit = inner / (model.bitsPerRow ?? BITS_PER_ROW)
  let y = 0
  for (const { label, part, pieces, span } of fieldsOf(model)) {
    const top = y
    const words = s.words(label, "body", { width: inner })
    const bits = s.words(span, "caption", { fill: "text2" })
    const beside = words.width + 8 + bits.width <= inner
    const [x, down] = beside
      ? [words.width + 8, words.height - words.box.ascent - bits.height + bits.box.ascent]
      : [0, words.height]
    s.text(part, "label", words, [0, y])
    s.text(part, "bits", bits, [x, y + down], { role: "axis" })
    y += words.height + (beside ? 0 : bits.height) + 4
    for (const { bits, left, nth } of pieces) {
      const tint = { fill: "accentTint", stroke: "accentLine", strokeWidth: s.m.stroke.border }
      s.rect(part, `row-${nth}`, [0, y, inner, BAR], { fill: "subtle" }, { role: "decoration", radius: 4 })
      s.rect(part, `bar-${nth}`, [left * unit, y, Math.max(2, bits * unit), BAR], tint, { radius: 4 })
      y += BAR + 2
    }
    s.press(part, [0, top - 2, inner, y - top + 2], "node", { fill: "none" })
    s.put(part, [inner / 2, (top + y) / 2])
    y += 10
  }
  return inner
}

export const drawing: Diagram.Drawing<Packet> = (model, attempt) => {
  const s = S.sheet("packet", model, attempt, {
    compact: true,
    honors: "its fields sit at their bits",
    collections: [{ key: "fields", id: "id" }]
  })
  const form = attempt.settings.direction === "TB" ? list : grid
  return s.done(describe(model), { least: form(s, model) })
}

export const drawable: Diagram.Drawable<Packet> = {
  name: "packet",
  describe,
  drawing,
  // The grid, then a field a line where the room is narrower than the grid at 14 px a bit.
  forms: [
    { name: "grid", settings: () => ({}), tight: false },
    { name: "list", settings: () => ({ direction: "TB" }), tight: false }
  ],
  engines: []
}
