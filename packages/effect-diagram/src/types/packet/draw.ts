/**
 * Packet, part 2 of 4: the drawing, Schema-free. Two forms:
 * - `grid`: rows of `bitsPerRow` bits, a bit `bitWidth` wide (32 when absent), narrowed to the room down to 14 px. A
 *   field is a box with its label inside, wrapped to two lines at most and never in a word; a label that does not fit
 *   is written under its row (`moved-label`). The numbers of the bits a field starts and ends at are above it; one
 *   that would touch the one before it goes up a line, so none is left out.
 * - `list` (direction TB): a field a line, its label and its bits, over a bar of its row with its place in it.
 *
 * A field sits at its bits, so a packet honours no layout rule, `Nudge` included, and says each is `unhonored`.
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/packet/render.ts), Copyright (c) 2026 kepano, MIT License; the
 * licence's text is in test/corpus/LICENSE-pele.
 *
 * @since 1.0.0
 */
import type * as Diagram from "../../Diagram.ts"
import type * as Fit from "../../Fit.ts"
import { counted } from "../../internal/keys.ts"
import { styled } from "../../internal/order.ts"
import * as Run from "../../internal/run.ts"
import * as Scenes from "../../internal/scene.ts"
import { honorsNone } from "../../internal/unhonored.ts"
import type * as Look from "../../Look.ts"
import type * as Problem from "../../Problem.ts"
import type * as Scene from "../../Scene.ts"
import type * as Text from "../../Text.ts"
import type { Packet } from "./model.ts"

/** A field's piece in one row: its bits there, and which of the field's pieces it is, 0 for the first. */
type Anchor = Scene.Text["anchor"]

interface Piece {
  readonly field: number
  readonly id: string
  readonly start: number
  readonly end: number
  readonly part: number
}

const [GAP, ROW, LEAST, BAR] = [4, 36, 14, 12]

/** The fields cut at the ends of rows: each row's pieces in bit order. */
export const rows = (model: Packet): ReadonlyArray<ReadonlyArray<Piece>> => {
  const wide = model.bitsPerRow ?? 32
  const out: Array<Array<Piece>> = []
  let next = 0
  model.fields.forEach((f, field) => {
    const [start, end] = [next, next + f.bits - 1]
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
  const fields = model.fields.map((f) => {
    const [start, end] = [at, at + f.bits - 1]
    at = end + 1
    return `- ${f.label}: bits ${span({ start, end })}`
  })
  const head = `${model.title ?? "A packet"}: ${counted(model.fields.length, "field", "fields")} over ${
    counted(at, "bit", "bits")
  }`
  return [`${head}, in rows of ${model.bitsPerRow ?? 32}.`, ...fields].join("\n")
}

/** What both forms draw with: fonts, the margin, marks and their words. */
const canvas = (model: Packet, context: Diagram.Context) => {
  const [m, room, measure] = [context.look.metrics, context.width, context.measure]
  const font = (step: keyof Look.Metrics["type"]): Text.Font => {
    const t = m.type[step]
    return { ...m.font, size: t.size, lineHeight: t.line / t.size, weight: t.weight }
  }
  const margin = room !== undefined && room < 480 ? m.space.margin.narrow : m.space.margin.wide / 2
  const marks: Array<Scene.Mark> = []
  const problems: Array<Problem.Problem> = honorsNone("packet", context.settings.rules, "its fields sit at their bits")
  const points: Record<string, Scene.Point> = {}
  const partOf = (id: string) => (id === "title" ? undefined : id.includes("#") ? id.slice(0, id.indexOf("#")) : id)
  /** Words whose box's top is at `t`; a bit number (role axis) muted. */
  const text = (id: string, role: Scene.Role, b: Text.Box, font: Text.Font, x: number, t: number, anchor: Anchor) => {
    const [{ lines, widths }, paint, part] = [b, { fill: role === "axis" ? "text2" : "text" }, partOf(id)]
    marks.push({ _tag: "Text", id, role, part, x, y: t + b.ascent, lines, widths, font, anchor, paint })
  }
  const rect = (
    id: string,
    role: Scene.Role,
    x: number,
    y: number,
    width: number,
    height: number,
    paint: Scene.Paint
  ) => void marks.push({ _tag: "Rect", id, role, part: partOf(id), x, y, width, height, radius: 4, paint })
  const say = (code: Problem.Problem["code"], message: string) =>
    void problems.push({ code, severity: "info", at: "/fields", message })
  const fonts = { body: font("body"), cap: font("caption"), head: font("title") }
  const most = room === undefined ? undefined : room - 2 * margin
  const title = model.title ? measure({ text: model.title, font: fonts.head, maxWidth: most }) : undefined
  if (title !== undefined) text("title", "title", title, fonts.head, 0, 0, "start")
  /** Words in `w`, at the body size or the caption size, on two lines at most and never cut in a word. */
  const fit = (s: string, w: number) => {
    // The caption size is measured only when the body size does not fit.
    for (const f of [fonts.body, fonts.cap]) {
      const b = measure({ text: s, font: f, maxWidth: w })
      if (
        b.lines.length <= 2 && b.width <= w && s.split(/\s+/).every((x) => measure({ text: x, font: f }).width <= w)
      ) {
        return { f, b }
      }
    }
    return undefined
  }
  const top = title === undefined ? 0 : title.height + 12
  return { m, look: context.look, room, margin, marks, problems, points, text, rect, say, fonts, top, fit, measure }
}
type Canvas = ReturnType<typeof canvas>

/**
 * The scene, the look's rules on each field's marks: its box (`shapes` says which marks those are in the form) takes
 * fill, stroke, strokeWidth, dash and opacity, its words and bit numbers `color`; `hidden` leaves the field out but
 * keeps its place; what else a rule sets is said `unhonored`.
 */
const finish = (model: Packet, c: Canvas, shapes: RegExp) => {
  const b = Scenes.bounds(c.marks)
  const keyed = model.fields.map((f) => ["fields", f.id, f, `fields/${f.id}`] as const)
  const look = styled(c.look, "packet", () => keyed, model.look?.rules, shapes)
  c.problems.push(...look.problems)
  const empty = Scenes.empty(Math.max(0, b.x + b.width) + 2 * c.margin, Math.max(0, b.y + b.height) + 2 * c.margin)
  const base = Scenes.translate({ ...empty, marks: look.paint(c.marks), points: c.points }, {
    x: c.margin,
    y: c.margin
  })
  const description = model.description ?? describe(model)
  return Run.done({
    ...base,
    type: "packet",
    title: model.title ?? "",
    description,
    fit: { ...base.fit, problems: c.problems }
  })
}

const grid = (model: Packet, c: Canvas) => {
  const { fonts, fit, measure, rect, text } = c
  const [wide, most, shows] = [model.bitsPerRow ?? 32, model.bitWidth ?? 32, model.showBits !== false]
  const room = c.room === undefined ? most : (c.room - 2 * c.margin + GAP) / wide
  const bit = Math.max(Math.min(LEAST, most), Math.min(most, room))
  const down = model.bitOrder === "descending"
  const xOf = (p: Piece) => (down ? wide - (p.start % wide) - (p.end - p.start + 1) : p.start % wide) * bit
  const moved: Array<string> = []
  let y = c.top
  for (const row of rows(model)) {
    const cells = row.map((p) => {
      const w = (p.end - p.start + 1) * bit - GAP
      return { p, x: xOf(p), w, inside: fit(label(model, p), w - 8) }
    })
    // The bits each field starts and ends at, on the lowest line where a number does not touch the one before it.
    const [rights, bits] = [new Array<number>(), new Array<readonly [string, Text.Box, number, Anchor, number]>()]
    for (const { p, w, x } of shows ? cells.toSorted((a, b) => a.x - b.x) : []) {
      const [lo, hi] = down ? [p.end, p.start] : [p.start, p.end]
      const one: Array<[number, number, Anchor]> = [[lo, x + w / 2, "middle"]]
      for (const [n, at, anchor] of p.start === p.end ? one : [[lo, x, "start"], [hi, x + w, "end"]] as const) {
        const b = measure({ text: `${n}`, font: fonts.cap })
        const left = at - (anchor === "start" ? 0 : anchor === "end" ? b.width : b.width / 2)
        let line = 0
        while (left < (rights[line] ?? -Infinity) + 4) line++
        rights[line] = left + b.width
        bits.push([`fields/${p.id}#bit-${n}`, b, at, anchor, line])
      }
    }
    for (const [id, b, at, anchor, line] of bits) {
      text(id, "axis", b, fonts.cap, at, y + (rights.length - 1 - line) * 18, anchor)
    }
    y += 18 * rights.length
    const h = Math.max(ROW, ...cells.map((k) => (k.inside?.b.height ?? 0) + 12))
    const under: Array<number> = []
    for (const { p, x, w, inside } of cells) {
      const [part, id] = [`fields/${p.id}`, p.part === 0 ? `fields/${p.id}` : `fields/${p.id}#${p.part + 1}`]
      rect(id, "node", x, y, w, h, { fill: "surface", stroke: "border", strokeWidth: c.m.stroke.border })
      if (p.part === 0) c.points[part] = { x: x + w / 2, y: y + h / 2 }
      if (inside !== undefined) {
        text(`${id}#label`, "label", inside.b, inside.f, x + w / 2, y + (h - inside.b.height) / 2, "middle")
      } else if (label(model, p) !== "") {
        // Under the row, on the first line there with room.
        const b = measure({ text: label(model, p), font: fonts.cap })
        const left = Math.max(0, x + w / 2 - b.width / 2)
        let line = 0
        while (line < under.length && left < (under[line] ?? 0) + 8) line++
        under[line] = left + b.width
        text(`${id}#label`, "label", b, fonts.cap, left, y + h + 4 + line * (b.height + 2), "start")
        moved.push(p.id)
      }
    }
    y += h + (under.length === 0 ? 0 : 4 + under.length * 18) + GAP
  }
  if (moved.length > 0) c.say("moved-label", `${moved.join(", ")}: labels under their rows`)
  return finish(model, c, /^(#\d+)?$/)
}

const label = (model: Packet, p: Piece) => model.fields[p.field]?.label ?? ""

const list = (model: Packet, c: Canvas) => {
  const { fonts, measure, rect, text } = c
  const wide = model.bitsPerRow ?? 32
  const inner = Math.max(160, (c.room ?? 360) - 2 * c.margin)
  const [unit, all] = [inner / wide, rows(model).flat()]
  const tint = { fill: "accentTint", stroke: "accentLine", strokeWidth: c.m.stroke.border }
  let y = c.top
  model.fields.forEach((f, i) => {
    const [mine, part, start] = [all.filter((p) => p.field === i), `fields/${f.id}`, y]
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
      rect(`${part}#bar-${p.part + 1}`, "decoration", at * unit, y, Math.max(2, count * unit), BAR, tint)
      y += BAR + 2
    }
    rect(part, "node", 0, start - 2, inner, y - start + 2, { fill: "none" })
    c.points[part] = { x: inner / 2, y: (start + y) / 2 }
    y += 10
  })
  return finish(model, c, /^#bar-\d+$/)
}

export const drawing: Diagram.Drawing<Packet> = (model, context) =>
  context.settings.direction === "TB" ? list(model, canvas(model, context)) : grid(model, canvas(model, context))

/** The grid, then a field a line where the room is narrower than the grid at 14 px a bit. */
export const forms: ReadonlyArray<Fit.Form<Packet>> = [
  { name: "grid", settings: () => ({}), tight: false },
  { name: "list", settings: () => ({ direction: "TB" }), tight: false }
]

/** The Schema-free members: `Diagram.draw(drawable)` draws with them; `index.ts` builds the type from them. */
export const drawable: Diagram.Drawable<Packet> = { name: "packet", drawing, forms, engines: [] }
