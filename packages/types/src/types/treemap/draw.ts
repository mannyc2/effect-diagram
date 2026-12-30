/**
 * Treemap. Each node a box whose area is its share of its section; a section headed by its name and value, its nodes
 * inside; a leaf with its name and value centred, wrapped to its box, shrunk to the caption size and then cut. Each
 * top-level branch takes a categorical colour as a wash the look's text keeps 4.5:1 on. A node with no area (a value
 * of 0, an empty section, a box under a pixel) and a name with no room are said `omitted`, a name cut short
 * `overflow`. The chart fills its width, never wider than its room, and its height. Its cells tile the room by value,
 * so it honours no layout rule.
 *
 * Two layouts: `squarified` (Bruls, Huizing and van Wijk), largest first, whose boxes are nearest to square, and
 * `ordered`, asked for by name: slice and dice in the model's order, each section one strip of its nodes along its
 * longer side. Ordered boxes keep their places when a node comes or goes (the rest only slide along their strip),
 * which a story stepping through edits wants.
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/treemap/format.ts), Copyright (c) 2026 kepano, MIT License; the
 * licence's text is in test/corpus/LICENSE-pele.
 */
import type * as Diagram from "@effect-diagram/core/Diagram"
import * as D from "@effect-diagram/core/kit/Draw"
import * as S from "@effect-diagram/core/kit/Sheet"
import { kidsOf } from "@effect-diagram/core/kit/Tree"
import type * as Part from "@effect-diagram/doc/Part"
import type * as Look from "@effect-diagram/scene/Look"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Order from "effect/Order"
import * as String from "effect/String"
import { HEIGHT, SHOW_VALUES, type Treemap, VALUE_FORMAT, WIDTH } from "./model.ts"

type Node = Treemap["nodes"][number]
/** A node with its nodes, its branch, how deep it is, and its size: a section's is its nodes', a leaf's its value. */
interface Tree {
  readonly n: Node
  readonly kids: ReadonlyArray<Tree>
  readonly branch: number
  readonly depth: number
  readonly value: number
}
/** A node's box, and how tall its header is: 0 for a leaf, or a section with no room for one. */
interface Cell extends Tree {
  readonly box: S.Box
  readonly head: number
}

const collections: ReadonlyArray<Part.Keying> = [{ key: "nodes", id: "id" }]

// A section's header, tall and short.
const HEADER = 28
const SHORT = 18
const SPEC = /^(?:.?[<>=^])?([-+( ])?(\$)?0?\d*(,)?(?:\.(\d+))?(~)?([a-zA-Z%])?$/

/** Numbers as d3's format writes them, the parts Mermaid's treemap takes: `$`, `,`, a precision, `f % d e`. */
const formatter = (spec: string) => {
  const [, sign, cur = "", comma, digits, trim, kind = ""] = SPEC.exec(spec === "$0,0" ? "$," : spec) ??
    SPEC.exec(VALUE_FORMAT) ?? []
  const p = digits === undefined ? undefined : Math.min(globalThis.Number(digits), 20)
  return (value: number): string => {
    const a = Math.abs(value)
    let body = kind === "f"
      ? a.toFixed(p ?? 6)
      : kind === "%"
      ? (a * 100).toFixed(p ?? 6)
      : kind === "d"
      ? Math.round(a).toFixed(0)
      : kind === "e"
      ? a.toExponential(p ?? 6)
      : globalThis.String(globalThis.Number(a.toPrecision(Math.max(1, p ?? 12))))
    if (trim !== undefined && String.includes(body, ".") && !String.includes(body, "e")) {
      body = String.replace(body, /\.?0+$/, "")
    }
    if (comma !== undefined && !String.includes(body, "e")) {
      // pattern-exception: PAT-04 — the whole part's thousands marked, for every value (no Effect form: String.replace takes no replacer function; bench: treemap draw 1.020 with the inner replace through effect/String, 0.997 native)
      // oxlint-disable-next-line effecttsgo/prefer-effect-string
      body = body.replace(/^\d+/, (d) => d.replace(/\B(?=(\d{3})+$)/g, ","))
    }
    return `${value < 0 ? "-" : sign === "+" ? "+" : ""}${cur}${body}${kind === "%" ? "%" : ""}`
  }
}

/** How long each box of a strip is, `side` in all, the last one's what is left. */
const shares = (list: ReadonlyArray<Tree>, side: number, total: number) => {
  let offset = 0
  return Array.map(list, ({ value }, i) => {
    const start = offset
    const length = i === list.length - 1 ? side - offset : (value / total) * side
    offset += length
    return [start, length] as const
  })
}

/** Slice and dice: one strip along the longer side. */
const slice = (list: ReadonlyArray<Tree>, total: number, [x, y, w, h]: S.Box): Array<S.Box> =>
  Array.map(
    shares(list, Math.max(w, h), total),
    ([at, length]) => (w >= h ? [x + at, y, length, h] : [x, y + at, w, length])
  )

/** Bruls' strips along the shorter side, largest first: a strip takes boxes while they make its worst one squarer. */
const squarify = (list: ReadonlyArray<Tree>, total: number, [x, y, w, h]: S.Box): Array<S.Box> => {
  const out: Array<S.Box> = []
  let rest = total
  while (out.length < list.length) {
    const from = out.length
    const scale = (w * h) / rest
    const side = Math.min(w, h)
    const big = (list[from]?.value ?? 0) * scale
    let sum = big
    let to = from + 1
    let worst = Math.max((side * side) / big, big / (side * side))
    for (; to < list.length; to++) {
      const small = (list[to]?.value ?? 0) * scale
      const ratio = Math.max((side * side * big) / (sum + small) ** 2, (sum + small) ** 2 / (side * side * small))
      if (ratio > worst) break
      worst = ratio
      sum += small
    }
    const thick = sum / side
    for (const [at, length] of shares(list.slice(from, to), side, sum / scale)) {
      out.push(w >= h ? [x, y + at, thick, length] : [x + at, y, length, thick])
    }
    if (w >= h) {
      x += thick
      w -= thick
    } else {
      y += thick
      h -= thick
    }
    rest -= sum / scale
  }
  return out
}

/** A span with half the gap off each end, unless that would erase it, in whole pixels within its section's. */
const inset = (start: number, length: number, gap: number, [from, room]: S.At): S.At => {
  const half = Math.round(start + length - gap / 2) > Math.round(start + gap / 2) ? gap / 2 : 0
  const at = D.clamp(Math.round(start + half), from, from + room)
  return [at, D.clamp(Math.round(start + length - half), at, from + room) - at]
}

/** Each node with a size in its box: the roots tile the chart, then each section's nodes its box, under its header. */
const place = (roots: ReadonlyArray<Tree>, chart: S.Box, [gap, side]: S.At, ordered: boolean) => {
  const cells: Array<Cell> = []
  const tile = (list: ReadonlyArray<Tree>, [x, y, w, h]: S.Box) => {
    const kept = Array.filter(list, (b) => b.value > 0)
    const shown = ordered ? kept : Array.sortWith(kept, (b) => -b.value, Order.Number)
    const total = Number.sumAll(Array.map(shown, (b) => b.value))
    const room: S.Box = [x - gap / 2, y - gap / 2, w + gap, h + gap]
    const fits = w > 0 && h > 0 && globalThis.Number.isFinite(total)
    const boxes = fits ? (ordered ? slice : squarify)(shown, total, room) : Array.map(shown, (): S.Box => [x, y, 0, 0])
    for (const [b, [bx, by, bw, bh]] of Array.zip(shown, boxes)) {
      const [x0, wide] = inset(bx, bw, gap, [x, w])
      const [y0, tall] = inset(by, bh, gap, [y, h])
      const header = tall - HEADER - side >= 12 ? HEADER : SHORT
      const headed = b.kids.length > 0 && wide > Math.max(24, 2 * side) && tall - header - side >= 8
      cells.push({ ...b, box: [x0, y0, wide, tall], head: headed ? header : 0 })
    }
  }
  tile(roots, chart)
  // A section's nodes are added behind it, and reached in their turn.
  for (const { box, head, kids } of cells) {
    const [x, y, w, h] = box
    if (kids.length > 0) tile(kids, head > 0 ? [x + side, y + head, w - 2 * side, h - head - side] : box)
  }
  return cells
}

/** The roots, each with its nodes, and how many leaves have a size. */
const grow = (model: Treemap) => {
  const kids = kidsOf(model.nodes)
  let leaves = 0
  const tree = (n: Node, branch: number, depth: number): Tree => {
    // pattern-exception: PAT-04 — each node's boxes, for every node of the drawing and of its alt text (bench: treemap draw 1.018 with Effect's map and reduce here, 1.011 native)
    // oxlint-disable-next-line effecttsgo/prefer-effect-array
    const list = (kids.get(n.id) ?? []).map((c) => tree(c, branch, depth + 1))
    const own = n.value !== undefined && n.value > 0 && globalThis.Number.isFinite(n.value) ? n.value : 0
    if (list.length === 0 && own > 0) leaves++
    const value = list.length === 0 ? own : Number.sumAll(Array.map(list, (b) => b.value))
    return { n, kids: list, branch, depth, value }
  }
  return { roots: Array.map(kids.get(undefined) ?? [], (n, i) => tree(n, i, 0)), leaves }
}

/** Alt text: the leaves and the total, then the tree as an indented list, each node with its value and share. */
const describe = (model: Treemap): string => {
  const { roots, leaves } = grow(model)
  const total = Number.sumAll(Array.map(roots, (b) => b.value))
  const fmt = formatter(model.valueFormat ?? VALUE_FORMAT)
  const lines: Array<string> = []
  const visit = ({ depth, kids, n, value }: Tree): void => {
    const share = total > 0 ? ((value / total) * 100).toFixed(value / total < 0.1 ? 1 : 0) : "0"
    lines.push(`${String.repeat("  ", depth)}- ${n.name ?? n.id}: ${fmt(value)} (${share}%)`)
    Array.forEach(kids, visit)
  }
  Array.forEach(roots, visit)
  return D.says({
    title: model.title,
    kind: "treemap",
    counts: [[leaves, "leaf", "leaves"]],
    detail: `, ${fmt(total)} in all`,
    lines
  })
}

/** How a cell's words are set: the font's weight, and the ink they take on its fill. */
interface Setting {
  readonly weight?: number | undefined
  readonly fill: string
}

/**
 * A name in its room, or, too wide for it even broken or cut to one line, as much of it as fits before an ellipsis, as
 * CSS's `text-overflow` cuts; none where that keeps fewer than three of its characters.
 */
const held = (s: S.Sheet, name: string, step: D.Step, set: Setting, width: number, rows: number) => {
  const whole = s.words(name, step, { ...set, width, rows })
  const { lines, truncated } = whole.box
  if (whole.width <= width + 0.01 && (!truncated || lines.length > 1)) return { words: whole, short: truncated }
  for (let k = name.length - 1; k >= 3; k--) {
    const words = s.words(`${String.replace(String.slice(name, 0, k), /[\s.-]+$/, "")}…`, step, set)
    if (words.width <= width + 0.01) return { words, short: true }
  }
  return undefined
}

/**
 * How a leaf's name is set in its box, with `under` of it kept for the value: in whole words at the body size, else the
 * caption size, with the value where both fit, else alone; failing that, broken inside a word at a natural boundary
 * (`network` over `.ts`) the same way; failing that, broken by characters the same way; failing that, cut.
 */
const fitted = (s: S.Sheet, name: string, set: Setting, [width, height]: S.At, under: number) => {
  const rows = (step: D.Step, under: number) => Math.floor((height - 4 - under) / s.m.type[step].line)
  // pattern-exception: PAT-04 — a leaf's name in single spaces, and each fit tried without any, for every leaf (bench: treemap draw 1.011 with these regex replaces through effect/String, 0.997 native)
  /* oxlint-disable effecttsgo/prefer-effect-string */
  const words = String.trim(name).replace(/\s+/g, " ")
  const bare = (text: string) => text.replace(/\s/g, "")
  /* oxlint-enable effecttsgo/prefer-effect-string */
  /** How a fit breaks the name: not at all but between words (0), within one at a boundary (1), by characters (2). */
  const broken = (lines: ReadonlyArray<string>) =>
    Array.join(lines, " ") === words ? 0 : bare(Array.join(lines, "")) === bare(words) ? 1 : 2
  let best: { readonly room: number; readonly step: D.Step; readonly breaks: number } | undefined
  for (const [room, step] of [[under, "body"], [under, "caption"], [0, "body"], [0, "caption"]] as const) {
    const { box } = s.words(name, step, { ...set, width, rows: rows(step, room) })
    if (box.truncated || box.width > width + 0.01) continue
    const breaks = broken(box.lines)
    if (best === undefined || breaks < best.breaks) best = { room, step, breaks }
    if (breaks === 0) break
  }
  const { room, step } = best ?? { room: 0, step: "caption" }
  const label = held(s, name, step, set, width, rows(step, room))
  return label && { ...label, valued: room > 0 }
}

/** What the cells are drawn with: `fmt` writes a value, and `side` is what a section keeps free at its sides. */
interface Chart {
  readonly s: S.Sheet
  readonly model: Treemap
  readonly attempt: Diagram.DrawAttempt
  readonly fmt: (value: number) => string
  readonly side: number
}

/** A cell's box: a leaf in its branch's wash, a section in the greys, by its depth, bare when it has no header. */
const boxed = ({ attempt, s }: Chart, { box, branch, depth, head, kids, n }: Cell, own: Look.Style) => {
  const [x, y, w, h] = box
  const part = `nodes/${n.id}`
  const { accent, categorical } = attempt.look.light
  const wash = categorical[branch % categorical.length] ?? accent
  const fill = kids.length === 0
    ? s.tint(wash, "subtle", "")
    : head === 0
    ? "none"
    : depth % 2 === 0
    ? "subtle"
    : "muted"
  const paint = { fill, stroke: own.stroke ?? (head > 0 ? "border" : "none"), strokeWidth: s.m.stroke.border }
  const role = kids.length > 0 ? "group" : "node"
  s.put(part, [x + w / 2, y + h / 2])
  // A leaf is its branch's category, which its wash no longer says: for a look's finish to paint.
  const made = kids.length === 0 && own.fill === undefined
    ? { of: `categorical.${branch % Math.max(1, categorical.length)}` }
    : undefined
  s.rect(part, "", box, paint, { role, radius: Math.min(4, Math.min(w, h) / 4), ...(made && { made }) })
}

/** A cell's words in its box, in this colour unless its own: its name, cut short or not, and its value or none. */
const worded = (chart: Chart, { box: [, , w, h], head, kids, n, value }: Cell, own: Look.Style) => {
  const { fmt, model, s, side } = chart
  // On an author's fill, `ink`: the paint picks the look's text that reads there, in each scheme.
  const ink = own.color ?? (own.fill === undefined ? undefined : "ink")
  const amount = s.words(model.showValues ?? SHOW_VALUES ? fmt(value) : undefined, "caption", {
    fill: ink ?? "text2"
  })
  const set = { weight: own.weight, fill: ink ?? "text" }
  const name = n.name ?? n.id
  if (kids.length === 0) {
    const label = fitted(s, name, set, [w - 8, h], amount.given && amount.width <= w - 8 ? amount.height : h)
    return label && { ...label, amount }
  }
  // A section's name at the start of its header, its value at the end where the name keeps three captions.
  const across = w - 2 * side - 4
  const left = across - amount.width - 12
  const valued = amount.given && head === HEADER && left >= 3 * amount.font.size
  const label = held(s, name, "caption", { ...set, weight: own.weight ?? 600 }, valued ? left : across, 1)
  return label && { ...label, valued, amount }
}
type Label = NonNullable<ReturnType<typeof worded>>

/** A section's words along its header, its value at the end; a leaf's in its middle, its value under its name. */
const written = ({ s, side }: Chart, { box: [x, y, w, h], head, kids, n }: Cell, label: Label) => {
  const { amount, valued, words } = label
  const part = `nodes/${n.id}`
  if (kids.length > 0) {
    const middle = y + head / 2
    s.text(part, "label", words, [x + side + 2, middle - words.height / 2])
    if (valued) s.text(part, "value", amount, [x + w - side - 2, middle - amount.height / 2], { anchor: "end" })
  } else {
    const top = y + (h - words.height - (valued ? amount.height : 0)) / 2
    s.text(part, "label", words, [x + w / 2, top], { anchor: "middle" })
    if (valued) s.text(part, "value", amount, [x + w / 2, top + words.height], { anchor: "middle" })
  }
}

const say = (s: S.Sheet, code: "omitted" | "overflow", n: Node, what: string) =>
  s.say(code, `/nodes/${n.id}`, `${n.name ?? n.id}${what}`)

/** Draws a cell, and says what of it there is no room for. */
const drawCell = (chart: Chart, cell: Cell) => {
  const { attempt, s } = chart
  const { box: [, , w, h], head, kids, n } = cell
  if (w < 1 || h < 1) return say(s, "omitted", n, " has no room to be drawn")
  const section = kids.length > 0
  const own = attempt.style(`nodes/${n.id}`, section ? "group" : "node")
  boxed(chart, cell, own)
  const bare = section ? head === 0 : h - 4 < s.m.type.caption.line
  const label = bare ? undefined : worded(chart, cell, own)
  if (label === undefined) return say(s, "omitted", n, "'s name is not drawn: its box is too small")
  written(chart, cell, label)
  if (label.amount.given && !label.valued) say(s, "omitted", n, "'s value is not drawn: its box is too small")
  if (label.short) say(s, "overflow", n, "'s name is cut short")
}

const drawing: Diagram.Drawing<Treemap> = (model, attempt) => {
  const ordered = attempt.settings.engine === "ordered"
  const s = S.sheet("treemap", model, attempt, {
    compact: true,
    honors: "its cells tile the room by value",
    engines: ordered ? ["ordered", "squarified"] : ["squarified", "ordered"],
    collections
  })
  const { height = HEIGHT, valueFormat = VALUE_FORMAT } = model
  const width = Number.clamp(s.room, { minimum: 200, maximum: model.width ?? WIDTH })
  const { leaves, roots } = grow(model)
  const crowd = Number.clamp(Math.log10((width * height) / Math.max(1, leaves) / 800), { minimum: 0, maximum: 1 })
  const side = Math.round(3 + 3 * crowd)
  const cells = place(roots, [0, 0, width, height], [Math.round(2 + 2 * crowd), side], ordered)
  const chart: Chart = { s, model, attempt, fmt: formatter(valueFormat), side }
  Array.forEach(cells, (cell) => drawCell(chart, cell))
  const sized = new Set(Array.map(cells, (c) => c.n))
  for (const n of model.nodes) if (!sized.has(n)) say(s, "omitted", n, " has no area")
  return s.done({ plot: [0, 0, width, height] })
}

export const drawable: Diagram.Drawable<Treemap> = {
  name: "treemap",
  describe,
  drawing,
  // The first always fits, so the second is drawn only when it is asked for.
  forms: [
    { name: "squarified", settings: () => ({}), tight: false },
    { name: "ordered", settings: () => ({ engine: "ordered" }), tight: false }
  ],
  engines: [],
  draws: ["weight"]
}
