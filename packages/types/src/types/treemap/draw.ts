/**
 * Treemap, part 2 of 4: the drawing, Schema-free. Squarified (Bruls, Huizing and van Wijk): each node a box whose
 * area is its share of its section, largest first; a section headed by its name and value, its nodes inside; a leaf
 * with its name and value centred, wrapped to its box, shrunk to the caption size and then cut. Each top-level
 * branch takes a categorical colour as a wash the look's text keeps 4.5:1 on; a class's own fill is drawn as given.
 * A node with no area (a value of 0, an empty section, a box under a pixel) and a name with no room are said
 * `omitted`, a name cut short `overflow`. The chart fills its width (the model's, `WIDTH` when absent, never wider
 * than its room) and its height (`HEIGHT` when absent). Its cells tile the room by value, so it honours no layout
 * rule, `Nudge` included, and says each is `unhonored`.
 *
 * Two layouts, as forms: `squarified` (the default) and `ordered`, asked for by name (`engine: "ordered"`, or
 * `forms: ["ordered"]`): slice and dice in the model's order, each section one strip of its nodes along its longer
 * side, each as long as its share. Squarified boxes are squarer; ordered ones keep their places when a node comes or
 * goes (the rest only slide along their strip), which a story stepping through edits wants.
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/treemap/format.ts), Copyright (c) 2026 kepano, MIT License; the
 * licence's text is in test/corpus/LICENSE-pele.
 *
 * @since 1.0.0
 */
import type * as Diagram from "@effect-diagram/core/Diagram"
import type * as Fit from "@effect-diagram/core/Fit"
import * as D from "@effect-diagram/core/kit/Draw"
import { kidsOf } from "@effect-diagram/core/kit/Tree"
import * as Kernel from "@effect-diagram/doc/Kernel"
import * as Problem from "@effect-diagram/doc/Problem"
import type * as Look from "@effect-diagram/scene/Look"
import type * as Scene from "@effect-diagram/scene/Scene"
import type * as Text from "@effect-diagram/text/Text"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as String from "effect/String"
import { HEIGHT, SHOW_VALUES, type Treemap, VALUE_FORMAT, WIDTH } from "./model.ts"

type Node = Treemap["nodes"][number]
type Anchor = Scene.Text["anchor"]
interface Box {
  readonly n: Node
  readonly kids: ReadonlyArray<Box>
  readonly series: number
  readonly depth: number
  readonly value: number
  x: number
  y: number
  w: number
  h: number
  head: number
}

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

/** Bruls' rows, largest first, in x, y, w, h; half the gap on each side of a box, unless it would erase the box. */
const squarify = (
  boxes: ReadonlyArray<Box>,
  total: number,
  x: number,
  y: number,
  w: number,
  h: number,
  gap: number
) => {
  let rest = total
  let from = 0
  while (from < boxes.length) {
    const scale = (w * h) / rest
    const side = Math.min(w, h)
    const big = (boxes[from]?.value ?? 0) * scale
    let sum = big
    let to = from + 1
    let worst = Math.max((side * side) / big, big / (side * side))
    for (; to < boxes.length; to++) {
      const small = (boxes[to]?.value ?? 0) * scale
      const ratio = Math.max((side * side * big) / (sum + small) ** 2, (sum + small) ** 2 / (side * side * small))
      if (ratio > worst) break
      worst = ratio
      sum += small
    }
    const thick = sum / side
    let offset = 0
    for (let i = from; i < to; i++) {
      const b = boxes[i]
      if (b === undefined) continue
      const length = i === to - 1 ? side - offset : (b.value * scale) / thick
      const [bx, by, bw, bh] = w >= h ? [x, y + offset, thick, length] : [x + offset, y, length, thick]
      const gx = Math.round(bx + bw - gap / 2) > Math.round(bx + gap / 2) ? gap / 2 : 0
      const gy = Math.round(by + bh - gap / 2) > Math.round(by + gap / 2) ? gap / 2 : 0
      const x0 = Math.round(bx + gx)
      const y0 = Math.round(by + gy)
      Object.assign(b, { x: x0, y: y0, w: Math.round(bx + bw - gx) - x0, h: Math.round(by + bh - gy) - y0 })
      offset += length
      rest -= b.value
    }
    ;[x, y, w, h] = w >= h ? [x + thick, y, w - thick, h] : [x, y + thick, w, h - thick]
    from = to
  }
}

/**
 * Slice and dice, in the model's order: one strip of boxes along the longer side of x, y, w, h, each as long as its
 * share of `total`; half the gap on each side of a box, unless it would erase the box.
 */
const slice = (
  boxes: ReadonlyArray<Box>,
  total: number,
  x: number,
  y: number,
  w: number,
  h: number,
  gap: number
) => {
  const across = w >= h
  const side = across ? w : h
  let offset = 0
  Array.forEach(boxes, (b, i) => {
    const length = i === boxes.length - 1 ? side - offset : (b.value / total) * side
    const [bx, by, bw, bh] = across ? [x + offset, y, length, h] : [x, y + offset, w, length]
    const gx = Math.round(bx + bw - gap / 2) > Math.round(bx + gap / 2) ? gap / 2 : 0
    const gy = Math.round(by + bh - gap / 2) > Math.round(by + gap / 2) ? gap / 2 : 0
    const x0 = Math.round(bx + gx)
    const y0 = Math.round(by + gy)
    Object.assign(b, { x: x0, y: y0, w: Math.round(bx + bw - gx) - x0, h: Math.round(by + bh - gy) - y0 })
    offset += length
  })
}

/** The two layouts a treemap's forms name. */
type Mode = "squarified" | "ordered"

/** Each node's box, its nodes in order, its branch, its size: a section's is its nodes', a leaf's its value. */
const grow = (model: Treemap) => {
  const kids = kidsOf(model.nodes)
  let leaves = 0
  const box = (n: Node, series: number, depth: number): Box => {
    // pattern-exception: PAT-04 — each node's boxes, for every node of the drawing and of its alt text (bench: treemap draw 1.018 with Effect's map and reduce here, 1.011 native)
    // oxlint-disable-next-line effecttsgo/prefer-effect-array
    const list = (kids.get(n.id) ?? []).map((c) => box(c, series, depth + 1))
    const own = n.value !== undefined && n.value > 0 && globalThis.Number.isFinite(n.value) ? n.value : 0
    if (list.length === 0 && own > 0) leaves++
    // pattern-exception: PAT-04 — a section's size, its nodes' sum (bench: treemap draw 1.018 with Effect's map and reduce here, 1.011 native)
    // oxlint-disable-next-line effecttsgo/prefer-effect-array
    const value = list.length === 0 ? own : Number.sumAll(Array.map(list, (b) => b.value))
    return { n, kids: list, series, depth, value, x: 0, y: 0, w: 0, h: 0, head: 0 }
  }
  return { roots: Array.map(kids.get(undefined) ?? [], (n, i) => box(n, i, 0)), leaves }
}

/** Alt text: the leaves and the total, then the tree as an indented list, each node with its value and share. */
export const describe = (model: Treemap): string => {
  const { roots, leaves } = grow(model)
  const total = Number.sumAll(Array.map(roots, (b) => b.value))
  const fmt = formatter(model.valueFormat ?? VALUE_FORMAT)
  const lines: Array<string> = []
  const visit = (b: Box, depth: number): void => {
    const share = total > 0 ? ((b.value / total) * 100).toFixed(b.value / total < 0.1 ? 1 : 0) : "0"
    lines.push(`${String.repeat("  ", depth)}- ${b.n.name ?? b.n.id}: ${fmt(b.value)} (${share}%)`)
    for (const k of b.kids) visit(k, depth + 1)
  }
  for (const b of roots) visit(b, 0)
  return D.says({
    title: model.title,
    kind: "treemap",
    counts: [[leaves, "leaf", "leaves"]],
    detail: `, ${fmt(total)} in all`,
    lines
  })
}

/**
 * The boxes placed: the roots squarified into the chart, then each section's nodes into its box, under a header where
 * the box has room for one (`head`, 0 where it has not).
 */
const placeAll = (
  roots: ReadonlyArray<Box>,
  W: number,
  H: number,
  gap: number,
  side: number,
  mode: Mode
): Array<Box> => {
  const placed: Array<Box> = []
  const place = (list: ReadonlyArray<Box>, x: number, y: number, w: number, h: number) => {
    const kept = Array.filter(list, (b) => b.value > 0)
    const shown = mode === "ordered" ? kept : kept.sort((a, b) => b.value - a.value)
    const total = Number.sumAll(Array.map(shown, (b) => b.value))
    if (w > 0 && h > 0 && globalThis.Number.isFinite(total)) {
      ;(mode === "ordered" ? slice : squarify)(shown, total, x - gap / 2, y - gap / 2, w + gap, h + gap, gap)
    }
    for (const b of shown) {
      const x0 = D.clamp(b.x, x, x + w)
      const y0 = D.clamp(b.y, y, y + h)
      Object.assign(b, { x: x0, y: y0, w: D.clamp(b.x + b.w, x0, x + w) - x0, h: D.clamp(b.y + b.h, y0, y + h) - y0 })
      placed.push(b)
    }
  }
  place(roots, 0, 0, W, H)
  for (let i = 0; i < placed.length; i++) {
    const b = placed[i]
    if (b === undefined || b.kids.length === 0) continue
    const tall = b.h - HEADER - side >= 12 ? HEADER : SHORT
    b.head = b.w > Math.max(24, 2 * side) && b.h - tall - side >= 8 ? tall : 0
    if (b.head > 0) place(b.kids, b.x + side, b.y + b.head, b.w - 2 * side, b.h - b.head - side)
    else place(b.kids, b.x, b.y, b.w, b.h)
  }
  return placed
}

/** What the boxes are drawn into (marks, problems, the nodes spoken of) and what they are drawn with. */
interface Out {
  readonly marks: Array<Scene.Mark>
  readonly problems: Array<Problem.Problem>
  readonly said: Set<string>
  readonly measure: Text.Measure
  readonly fonts: { readonly body: Text.Font; readonly small: Text.Font; readonly bold: Text.Font }
  /** A section's inset, round its nodes and before its header's words. */
  readonly side: number
}

/**
 * A box being labelled: its key and name, its value as written ("" when values are hidden), its two inks, the weight
 * its own style sets, and the width its words may take.
 */
interface Cell {
  readonly b: Box
  readonly key: string
  readonly name: string
  readonly value: string
  readonly ink: string
  readonly muted: string
  readonly weight: (f: Text.Font) => Text.Font
  readonly across: number
}

const say = (out: Out, code: "omitted" | "overflow", n: Node, what: string): void => {
  out.said.add(n.id)
  out.problems.push(Problem.make(code, `/nodes/${n.id}`, `${n.name ?? n.id}${what}`))
}

const text = (out: Out, id: string, box: Text.Box, f: Text.Font, x: number, y: number, anchor: Anchor, fill: string) =>
  void out.marks.push(D.text(id, String.split(id, "#")[0], "label", box, f, [x, y], fill, anchor))

/**
 * A box's paint: its own style's, else by its place: a leaf its branch's wash, a section with a header the subtle or
 * muted fill by depth, one without none. And the inks its words take on it: on an author's fill, a palette name or a
 * colour, `ink`, so the paint picks the look's text that reads, in each scheme.
 */
const paintOf = (b: Box, s: Look.Style, wash: (k: number) => string, border: number) => {
  const section = b.kids.length > 0
  const paint: Scene.Paint = {
    fill: s.fill ?? (!section ? wash(b.series) : b.head === 0 ? "none" : b.depth % 2 === 0 ? "subtle" : "muted"),
    stroke: s.stroke ?? (section && b.head > 0 ? "border" : "none"),
    strokeWidth: border
  }
  const ink = s.color ?? (s.fill === undefined ? "text" : "ink")
  return { paint, ink, muted: s.color === undefined && s.fill === undefined ? "text2" : ink }
}

/**
 * A name too wide for its room even broken, or cut to one line: as much of it as fits before an ellipsis, as CSS's
 * `text-overflow` cuts; none where that keeps fewer than three of its characters.
 */
const short = (out: Out, c: Cell, t: Text.Box, f: Text.Font, room: number): Text.Box | undefined => {
  if (t.width <= room + 0.01 && (!t.truncated || t.lines.length > 1)) return t
  for (let k = c.name.length - 1; k >= 3; k--) {
    const cut = out.measure({ text: `${String.replace(String.slice(c.name, 0, k), /[\s.-]+$/, "")}…`, font: f })
    if (cut.width <= room + 0.01) return { ...cut, truncated: true }
  }
  say(out, "omitted", c.b.n, `'s name is not drawn: its box is too small`)
}

/** A value with no room beside or under its name, said. */
const unvalued = (out: Out, c: Cell): void => {
  if (c.value !== "") say(out, "omitted", c.b.n, "'s value is not drawn: its box is too small")
}

/** A section's name at the start of its header, in bold; its value at the end, where the name keeps three captions. */
const sectionLabel = (out: Out, c: Cell): void => {
  const { b, key, name, value, weight, across } = c
  const { small, bold } = out.fonts
  const v = value !== "" && b.head === HEADER ? out.measure({ text: value, font: small }) : undefined
  const room = v !== undefined && across - v.width - 12 >= 3 * small.size ? across - v.width - 12 : across
  const label = short(
    out,
    c,
    out.measure({ text: name, font: weight(bold), maxWidth: room, maxLines: 1 }),
    weight(bold),
    room
  )
  if (label === undefined) return
  const mid = b.y + b.head / 2
  text(out, `${key}#label`, label, weight(bold), b.x + out.side + 2, mid - label.height / 2, "start", c.ink)
  if (v !== undefined && room < across) {
    text(out, `${key}#value`, v, small, b.x + b.w - out.side - 2, mid - v.height / 2, "end", c.muted)
  } else unvalued(out, c)
  if (label.truncated) say(out, "overflow", b.n, "'s name is cut short")
}

/**
 * A leaf's name, centred: in whole words at the body size, else the caption size, with its value under it where both
 * fit, else alone; failing that, broken inside a word at a natural boundary (`network` over `.ts`) the same way;
 * failing that, broken by characters the same way; failing that, cut at the caption size.
 */
const leafLabel = (out: Out, c: Cell): void => {
  const { b, key, name, value, weight, across } = c
  const { body, small } = out.fonts
  const { x, y, w, h } = b
  const v = value === "" ? undefined : out.measure({ text: value, font: small })
  const fit = (g: Text.Font, room: number, rows = Math.floor((h - 4 - room) / (g.size * (g.lineHeight ?? 1.25)))) =>
    out.measure({ text: name, font: weight(g), maxWidth: across, maxLines: rows })
  // pattern-exception: PAT-04 — a leaf's name in single spaces, for every leaf (bench: treemap draw 1.011 with this and bare's regex replaces through effect/String, 0.997 native)
  // oxlint-disable-next-line effecttsgo/prefer-effect-string
  const words = String.trim(name).replace(/\s+/g, " ")
  const under = v !== undefined && v.width <= across ? v.height : h
  // pattern-exception: PAT-04 — a text without its spaces, for every fit tried (bench: treemap draw 1.011 with this and words' regex replaces through effect/String, 0.997 native)
  // oxlint-disable-next-line effecttsgo/prefer-effect-string
  const bare = (s: string) => s.replace(/\s/g, "")
  const kept = (
    t: Text.Box
  ) => (Array.join(t.lines, " ") === words ? 2 : bare(Array.join(t.lines, "")) === bare(words) ? 1 : 0)
  const fits = (t: Text.Box, least: number) => !t.truncated && t.width <= across + 0.01 && kept(t) >= least
  const tries = Array.flatMap(
    [2, 1, 0],
    (k) => Array.flatMap([under, 0], (r) => [[body, r, k], [small, r, k]] as const)
  )
  const [g, room] = Option.getOrElse(
    Array.findFirst(tries, ([g, r, k]) => fits(fit(g, r), k)),
    () => [small, 0] as const
  )
  const f = weight(g)
  const label = short(out, c, fit(g, room), weight(g), across)
  const both = room > 0
  if (label === undefined) return
  const y0 = y + (h - label.height - (both && v !== undefined ? v.height : 0)) / 2
  text(out, `${key}#label`, label, f, x + w / 2, y0, "middle", c.ink)
  if (both && v !== undefined) text(out, `${key}#value`, v, small, x + w / 2, y0 + label.height, "middle", c.muted)
  else unvalued(out, c)
  if (label.truncated) say(out, "overflow", b.n, "'s name is cut short")
}

/** The nodes neither drawn nor spoken of: said to have no area. */
const unplaced = (out: Out, nodes: ReadonlyArray<Node>, placed: ReadonlyArray<Box>): void => {
  const drawn = new Set(Array.map(placed, (b) => b.n.id))
  for (const n of nodes) if (!drawn.has(n.id) && !out.said.has(n.id)) say(out, "omitted", n, " has no area")
}

export const drawing: Diagram.Drawing<Treemap> = (model, context) => {
  const { look, measure, width: room } = context
  const m = context.look.metrics
  const body = D.fontOf(m, "body")
  const small = D.fontOf(m, "caption")
  const bold = D.fontOf(m, "caption", { weight: 600 })
  const { roots, leaves } = grow(model)
  const margin = D.marginOf(m, room)
  const W = Math.min(model.width ?? WIDTH, room === undefined ? Infinity : Math.max(200, room - 2 * margin))
  const H = model.height ?? HEIGHT
  const crowd = Number.clamp(Math.log10((W * H) / Math.max(1, leaves) / 800), { minimum: 0, maximum: 1 })
  const gap = Math.round(2 + 2 * crowd)
  const side = Math.round(3 + 3 * crowd)
  const placed = placeAll(roots, W, H, gap, side, context.settings.engine === "ordered" ? "ordered" : "squarified")
  const fmt = formatter(model.valueFormat ?? VALUE_FORMAT)
  const shows = model.showValues ?? SHOW_VALUES
  const tints = D.tinter(look)
  const out: Out = { marks: [], problems: [], said: new Set(), measure, fonts: { body, small, bold }, side }
  const points: Record<string, Scene.Point> = {}
  const wash = (k: number) =>
    tints.of(look.light.categorical[k % look.light.categorical.length] ?? look.light.accent, "subtle", "")
  for (const b of placed) {
    const { n, x, y, w, h } = b
    const key = `nodes/${n.id}`
    const section = b.kids.length > 0
    const name = n.name ?? n.id
    if (w < 1 || h < 1) {
      say(out, "omitted", n, " has no room to be drawn")
      continue
    }
    const role = section ? "group" : "node"
    const s = context.style(key, role)
    const { paint, ink, muted } = paintOf(b, s, wash, m.stroke.border)
    out.marks.push(D.rect(key, role, key, [x, y, w, h], paint, Math.min(4, Math.min(w, h) / 4)))
    points[key] = { x: x + w / 2, y: y + h / 2 }
    if (section ? b.head === 0 : h - 4 < small.size * (small.lineHeight ?? 1.25)) {
      say(out, "omitted", n, `'s name is not drawn: its box is too small`)
      continue
    }
    const value = shows ? fmt(b.value) : ""
    const weight = (f: Text.Font) => ({ ...f, weight: s.weight ?? f.weight })
    const cell: Cell = { b, key, name, value, ink, muted, weight, across: section ? w - 2 * side - 4 : w - 8 }
    if (section) sectionLabel(out, cell)
    else leafLabel(out, cell)
  }
  unplaced(out, model.nodes, placed)
  return Kernel.done(D.frameScene("treemap", m, measure, room, margin, { x: 0, y: 0, width: W, height: H }, out.marks, {
    title: model.title,
    description: model.description ?? describe(model),
    titleMaxWidth: W,
    points,
    palette: tints.palette,
    layout: D.honorsNone("treemap", context.settings.rules, "its cells tile the room by value"),
    fitProblems: out.problems
  }))
}

/**
 * Two forms, each filling the width and height, laid out once: `squarified`, which always fits and so is drawn unless
 * the author asks for `ordered` (slice and dice in the model's order) by its name or its engine's.
 */
export const forms: ReadonlyArray<Fit.Form<Treemap>> = [
  { name: "squarified", settings: () => ({}), tight: false },
  { name: "ordered", settings: () => ({ engine: "ordered" }), tight: false }
]

export const drawable: Diagram.Drawable<Treemap> = {
  name: "treemap",
  describe,
  drawing,
  forms,
  engines: [],
  draws: ["weight"]
}
