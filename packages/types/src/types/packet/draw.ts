/**
 * Packet, part 2 of 4: the drawing, Schema-free. Two forms:
 * - `grid`: rows of `bitsPerRow` bits, a bit `bitWidth` wide (`BIT_WIDTH` when absent), narrowed to the room down to
 *   14 px. A field is a box with its label inside, wrapped to two lines at most and never in a word; a label that does
 *   not fit is written under its row (`moved-label`). The numbers of the bits a field starts and ends at are above it;
 *   one that would touch the one before it goes up a line, so none is left out.
 * - `list` (direction TB): a field a line, its label and its bits, over a bar of its row with its place in it.
 *
 * A field sits at its bits, so a packet honours no layout rule, `Nudge` included, and says each is `unhonored`.
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/packet/render.ts), Copyright (c) 2026 kepano, MIT License; the
 * licence's text is in test/corpus/LICENSE-pele.
 *
 * @since 1.0.0
 */
import type * as Diagram from "@effect-diagram/core/Diagram"
import type * as Fit from "@effect-diagram/core/Fit"
import * as D from "@effect-diagram/core/kit/Draw"
import * as Kernel from "@effect-diagram/doc/Kernel"
import * as Problem from "@effect-diagram/doc/Problem"
import * as Scene from "@effect-diagram/scene/Scene"
import type * as Text from "@effect-diagram/text/Text"
import * as Array from "effect/Array"
import * as Order from "effect/Order"
import * as String from "effect/String"
import { BIT_WIDTH, BITS_PER_ROW, type Packet, SHOW_BITS } from "./model.ts"

/** A field's piece in one row: its bits there, and which of the field's pieces it is, 0 for the first. */
type Anchor = Scene.Text["anchor"]
const BY_X: Order.Order<{ readonly x: number }> = /*#__PURE__*/ Order.mapInput(Order.Number, (c) => c.x)

interface Piece {
  readonly field: number
  readonly id: string
  readonly start: number
  readonly end: number
  readonly part: number
}

const GAP = 4
const ROW = 36
const LEAST = 14
const BAR = 12

/** How many bits a row of `model` holds. */
const perRow = (model: Packet): number => model.bitsPerRow ?? BITS_PER_ROW

/** The fields cut at the ends of rows: each row's pieces in bit order. */
export const rows = (model: Packet): ReadonlyArray<ReadonlyArray<Piece>> => {
  const wide = perRow(model)
  const out: Array<Array<Piece>> = []
  let next = 0
  Array.forEach(model.fields, (f, field) => {
    const start = next
    const end = next + f.bits - 1
    next = end + 1
    for (let at = start, part = 0; at <= end; part++) {
      const row = Math.floor(at / wide)
      const stop = Math.min(end, (row + 1) * wide - 1)
      for (let r = out.length; r <= row; r++) out.push([])
      out[row]?.push({ field, id: f.id, start: at, end: stop, part })
      at = stop + 1
    }
  })
  return out
}

const span = (p: { start: number; end: number }) => (p.start === p.end ? `${p.start}` : `${p.start}-${p.end}`)

/** Alt text: the title, the count and each field with its bits. */
export const describe = (model: Packet): string => {
  let at = 0
  const fields = Array.map(model.fields, (f) => {
    const start = at
    at = start + f.bits
    return `- ${f.label}: bits ${span({ start, end: at - 1 })}`
  })
  return D.says({
    title: model.title,
    kind: "packet",
    counts: [[model.fields.length, "field", "fields"], [at, "bit", "bits"]],
    detail: `, in rows of ${perRow(model)}`,
    lines: fields
  })
}

/** What both forms draw with: fonts, the margin, marks and their words. */
const canvas = (context: Diagram.DrawEnv) => {
  const m = context.look.metrics
  const room = context.width
  const measure = context.measure
  const margin = D.marginOf(m, room)
  const marks: Array<Scene.Mark> = []
  const problems: Array<Problem.Problem> = D.honorsNone(
    "packet",
    context.settings.rules,
    "its fields sit at their bits"
  )
  const points: Record<string, Scene.Point> = {}
  // pattern-exception: PAT-04 — the part a text mark belongs to, for every mark (bench: packet draw 1.045 with String.indexOf's Option, 1.018 native)
  // oxlint-disable-next-line effecttsgo/prefer-effect-string
  const partOf = (id: string) => (String.includes(id, "#") ? String.slice(id, 0, id.indexOf("#")) : id)
  const text = (id: string, role: Scene.Role, b: Text.Box, font: Text.Font, x: number, t: number, anchor: Anchor) =>
    void marks.push(D.text(id, partOf(id), role, b, font, [x, t], role === "axis" ? "text2" : "text", anchor))
  const rect = (id: string, role: Scene.Role, x: number, y: number, w: number, h: number, paint: Scene.Paint) =>
    void marks.push(D.rect(id, role, partOf(id), [x, y, w, h], paint, 4))
  const say = (code: Problem.Problem["code"], message: string) =>
    void problems.push(Problem.make(code, "/fields", message))
  const fonts = { body: D.fontOf(m, "body"), cap: D.fontOf(m, "caption") }
  /** Words in `w`, at the body size or the caption size, on two lines at most and never cut in a word. */
  const fit = (s: string, w: number) => {
    for (const f of [fonts.body, fonts.cap]) {
      const b = measure({ text: s, font: f, maxWidth: w })
      if (
        b.lines.length <= 2 && b.width <= w &&
        Array.every(String.split(s, /\s+/), (x) => measure({ text: x, font: f }).width <= w)
      ) {
        return { f, b }
      }
    }
    return undefined
  }
  return { m, look: context.look, room, margin, marks, problems, points, text, rect, say, fonts, fit, measure }
}
type Canvas = ReturnType<typeof canvas>

const finish = (model: Packet, c: Canvas) => {
  const b = Scene.bounds(c.marks)
  const box = { x: 0, y: 0, width: Math.max(0, b.x + b.width), height: Math.max(0, b.y + b.height) }
  return Kernel.done(D.frameScene("packet", c.m, c.measure, c.room, c.margin, box, c.marks, {
    title: model.title,
    description: model.description ?? describe(model),
    points: c.points,
    fitProblems: c.problems
  }))
}

const grid = (model: Packet, c: Canvas) => {
  const { fonts, fit, measure, rect, text } = c
  const wide = perRow(model)
  const most = model.bitWidth ?? BIT_WIDTH
  const shows = model.showBits ?? SHOW_BITS
  const room = c.room === undefined ? most : (c.room - 2 * c.margin + GAP) / wide
  const bit = Math.max(Math.min(LEAST, most), Math.min(most, room))
  const down = model.bitOrder === "descending"
  const xOf = (p: Piece) => (down ? wide - (p.start % wide) - (p.end - p.start + 1) : p.start % wide) * bit
  const moved: Array<string> = []
  const fitCache = new Map<string, ReturnType<typeof fit>>()
  const capCache = new Map<number, Text.Box>()
  const fitCached = (p: Piece, w: number) => {
    const key = `${p.field}\u0000${w}`
    if (fitCache.has(key)) return fitCache.get(key)
    const out = fit(label(model, p), w - 8)
    fitCache.set(key, out)
    return out
  }
  const capCached = (p: Piece) => {
    const hit = capCache.get(p.field)
    if (hit !== undefined) return hit
    const out = measure({ text: label(model, p), font: fonts.cap })
    capCache.set(p.field, out)
    return out
  }
  let y = 0
  for (const row of rows(model)) {
    const cells = Array.map(row, (p) => {
      const w = (p.end - p.start + 1) * bit - GAP
      return { p, x: xOf(p), w, inside: fitCached(p, w) }
    })
    const rights = new globalThis.Array<number>()
    const bits = new globalThis.Array<readonly [string, Text.Box, number, Anchor, number]>()
    for (const { p, w, x } of shows ? Array.sort(cells, BY_X) : []) {
      const [lo, hi] = down ? [p.end, p.start] : [p.start, p.end]
      const one: Array<[number, number, Anchor]> = [[lo, x + w / 2, "middle"]]
      for (const [n, at, anchor] of p.start === p.end ? one : [[lo, x, "start"], [hi, x + w, "end"]] as const) {
        const b = measure({ text: `${n}`, font: fonts.cap })
        const left = at - (anchor === "start" ? 0 : anchor === "end" ? b.width : b.width / 2)
        bits.push([`fields/${p.id}#bit-${n}`, b, at, anchor, D.placeLane(rights, left, left + b.width, 4)])
      }
    }
    for (const [id, b, at, anchor, line] of bits) {
      text(id, "axis", b, fonts.cap, at, y + (rights.length - 1 - line) * 18, anchor)
    }
    y += 18 * rights.length
    const h = Math.max(ROW, ...Array.map(cells, (k) => (k.inside?.b.height ?? 0) + 12))
    const under: Array<number> = []
    for (const { p, x, w, inside } of cells) {
      const part = `fields/${p.id}`
      const id = p.part === 0 ? `fields/${p.id}` : `fields/${p.id}#${p.part + 1}`
      rect(id, "node", x, y, w, h, { fill: "surface", stroke: "border", strokeWidth: c.m.stroke.border })
      if (p.part === 0) c.points[part] = { x: x + w / 2, y: y + h / 2 }
      if (inside !== undefined) {
        text(`${id}#label`, "label", inside.b, inside.f, x + w / 2, y + (h - inside.b.height) / 2, "middle")
      } else if (label(model, p) !== "") {
        const b = capCached(p)
        const left = Math.max(0, x + w / 2 - b.width / 2)
        const line = D.placeLane(under, left, left + b.width, 8)
        text(`${id}#label`, "label", b, fonts.cap, left, y + h + 4 + line * (b.height + 2), "start")
        moved.push(p.id)
      }
    }
    y += h + (under.length === 0 ? 0 : 4 + under.length * 18) + GAP
  }
  if (moved.length > 0) c.say("moved-label", `${Array.join(moved, ", ")}: labels under their rows`)
  return finish(model, c)
}

const label = (model: Packet, p: Piece) => model.fields[p.field]?.label ?? ""

const list = (model: Packet, c: Canvas) => {
  const { fonts, measure, rect, text } = c
  const wide = perRow(model)
  const inner = Math.max(160, (c.room ?? 360) - 2 * c.margin)
  const unit = inner / wide
  const byField: Array<Array<Piece>> = model.fields.length > 0
    ? Array.makeBy(model.fields.length, (): Array<Piece> => [])
    : []
  for (const row of rows(model)) {
    for (const p of row) byField[p.field]?.push(p)
  }
  const tint = { fill: "accentTint", stroke: "accentLine", strokeWidth: c.m.stroke.border }
  let y = 0
  Array.forEach(model.fields, (f, i) => {
    const mine = byField[i] ?? []
    const part = `fields/${f.id}`
    const start = y
    const words = measure({ text: f.label, font: fonts.body, maxWidth: inner })
    const bits = measure({ text: span({ start: mine[0]?.start ?? 0, end: mine.at(-1)?.end ?? 0 }), font: fonts.cap })
    const together = words.width + 8 + bits.width <= inner
    const [bx, by] = together
      ? [words.width + 8, y + words.height - words.ascent - bits.height + bits.ascent]
      : [0, y + words.height]
    text(`${part}#label`, "label", words, fonts.body, 0, y, "start")
    text(`${part}#bits`, "axis", bits, fonts.cap, bx, by, "start")
    y += words.height + (together ? 0 : bits.height) + 4
    for (const p of mine) {
      const count = p.end - p.start + 1
      const at = model.bitOrder === "descending" ? wide - (p.start % wide) - count : p.start % wide
      rect(`${part}#row-${p.part + 1}`, "decoration", 0, y, inner, BAR, { fill: "subtle" })
      rect(`${part}#bar-${p.part + 1}`, "node", at * unit, y, Math.max(2, count * unit), BAR, tint)
      y += BAR + 2
    }
    rect(part, "node", 0, start - 2, inner, y - start + 2, { fill: "none" })
    c.points[part] = { x: inner / 2, y: (start + y) / 2 }
    y += 10
  })
  return finish(model, c)
}

export const drawing: Diagram.Drawing<Packet> = (model, context) =>
  context.settings.direction === "TB" ? list(model, canvas(context)) : grid(model, canvas(context))

/** The grid, then a field a line where the room is narrower than the grid at 14 px a bit. */
export const forms: ReadonlyArray<Fit.Form<Packet>> = [
  { name: "grid", settings: () => ({}), tight: false },
  { name: "list", settings: () => ({ direction: "TB" }), tight: false }
]

/** The Schema-free members: `Diagram.draw(drawable)` draws with them; `index.ts` builds the type from them. */
export const drawable: Diagram.Drawable<Packet> = { name: "packet", describe, drawing, forms, engines: [] }
