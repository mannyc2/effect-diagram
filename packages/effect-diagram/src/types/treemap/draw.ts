/**
 * Treemap, part 2 of 4: the drawing, Schema-free. Squarified (Bruls, Huizing and van Wijk): each node a box whose
 * area is its share of its section, largest first; a section headed by its name and value, its nodes inside; a leaf
 * with its name and value centred, wrapped to its box, shrunk to the caption size and then cut. Each top-level
 * branch takes a categorical colour as a wash the look's text keeps 4.5:1 on; a class's own fill is drawn as given.
 * A node with no area (a value of 0, an empty section, a box under a pixel) and a name with no room are said
 * `omitted`, a name cut short `overflow`. One form: the chart fills its width (the model's, 640 when absent, never
 * wider than its room) and its height (400 when absent). Its cells tile the room by value, so it honours no layout
 * rule, `Nudge` included, and says each is `unhonored`.
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/treemap/format.ts), Copyright (c) 2026 kepano, MIT License; the
 * licence's text is in test/corpus/LICENSE-pele.
 *
 * @since 1.0.0
 */
import type * as Diagram from "../../Diagram.ts"
import type * as Fit from "../../Fit.ts"
import { hash } from "../../internal/hash.ts"
import { counted } from "../../internal/keys.ts"
import * as Looks from "../../internal/look.ts"
import * as Run from "../../internal/run.ts"
import * as Scenes from "../../internal/scene.ts"
import { honorsNone } from "../../internal/unhonored.ts"
import type * as Look from "../../Look.ts"
import type * as Problem from "../../Problem.ts"
import type * as Scene from "../../Scene.ts"
import type * as Text from "../../Text.ts"
import type { Treemap } from "./model.ts"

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
const [HEADER, SHORT] = [28, 18]
const SPEC = /^(?:.?[<>=^])?([-+( ])?(\$)?0?\d*(,)?(?:\.(\d+))?(~)?([a-zA-Z%])?$/

/** Numbers as d3's format writes them, the parts Mermaid's treemap takes: `$`, `,`, a precision, `f % d e`. */
const formatter = (spec: string) => {
  const [, sign, cur = "", comma, digits, trim, kind = ""] = SPEC.exec(spec === "$0,0" ? "$," : spec) ??
    SPEC.exec(",") ?? []
  const p = digits === undefined ? undefined : Math.min(Number(digits), 20)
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
      : String(Number(a.toPrecision(Math.max(1, p ?? 12))))
    if (trim !== undefined && body.includes(".") && !body.includes("e")) body = body.replace(/\.?0+$/, "")
    if (comma !== undefined && !body.includes("e")) {
      body = body.replace(/^\d+/, (d) => d.replace(/\B(?=(\d{3})+$)/g, ","))
    }
    return `${value < 0 ? "-" : sign === "+" ? "+" : ""}${cur}${body}${kind === "%" ? "%" : ""}`
  }
}

const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), Math.max(lo, hi))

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
  let [rest, from] = [total, 0]
  while (from < boxes.length) {
    const [scale, side] = [(w * h) / rest, Math.min(w, h)]
    const big = (boxes[from]?.value ?? 0) * scale
    let [sum, to, worst] = [big, from + 1, Math.max((side * side) / big, big / (side * side))]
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
      const [x0, y0] = [Math.round(bx + gx), Math.round(by + gy)]
      Object.assign(b, { x: x0, y: y0, w: Math.round(bx + bw - gx) - x0, h: Math.round(by + bh - gy) - y0 })
      offset += length
      rest -= b.value
    }
    ;[x, y, w, h] = w >= h ? [x + thick, y, w - thick, h] : [x, y + thick, w, h - thick]
    from = to
  }
}

/** Each node's box, its nodes in order, its branch, its size: a section's is its nodes', a leaf's its value. */
const grow = (model: Treemap) => {
  const ids = new Set(model.nodes.map((n) => n.id))
  const kids = new Map<string | undefined, Array<Node>>()
  for (const n of model.nodes) {
    const p = n.parent !== n.id && ids.has(n.parent ?? "") ? n.parent : undefined
    kids.set(p, [...(kids.get(p) ?? []), n])
  }
  let leaves = 0
  const box = (n: Node, series: number, depth: number): Box => {
    const list = (kids.get(n.id) ?? []).map((c) => box(c, series, depth + 1))
    const own = n.value !== undefined && n.value > 0 && Number.isFinite(n.value) ? n.value : 0
    if (list.length === 0 && own > 0) leaves++
    const value = list.length === 0 ? own : list.reduce((s, b) => s + b.value, 0)
    return { n, kids: list, series, depth, value, x: 0, y: 0, w: 0, h: 0, head: 0 }
  }
  return { roots: (kids.get(undefined) ?? []).map((n, i) => box(n, i, 0)), leaves }
}

/** Alt text: the leaves and the total, then the tree as an indented list, each node with its value and share. */
export const describe = (model: Treemap): string => {
  const { roots, leaves } = grow(model)
  const [total, fmt] = [roots.reduce((s, b) => s + b.value, 0), formatter(model.valueFormat ?? ",")]
  const out = [`${model.title ?? "A treemap"}: ${counted(leaves, "leaf", "leaves")}, ${fmt(total)} in all.`]
  const visit = (b: Box, depth: number): void => {
    const share = total > 0 ? ((b.value / total) * 100).toFixed(b.value / total < 0.1 ? 1 : 0) : "0"
    out.push(`${"  ".repeat(depth)}- ${b.n.name ?? b.n.id}: ${fmt(b.value)} (${share}%)`)
    for (const k of b.kids) visit(k, depth + 1)
  }
  for (const b of roots) visit(b, 0)
  return out.join("\n")
}

export const drawing: Diagram.Drawing<Treemap> = (model, context) => {
  const [look, measure] = [context.look, context.measure]
  const m = look.metrics
  const style = Looks.styler(look, "treemap")
  const font = (step: keyof Look.Metrics["type"], weight?: number): Text.Font => {
    const t = m.type[step]
    return { ...m.font, size: t.size, lineHeight: t.line / t.size, weight: weight ?? t.weight }
  }
  const [body, small, bold, heading] = [font("body"), font("caption"), font("caption", 600), font("title")]
  const { roots, leaves } = grow(model)
  const room = context.width
  const margin = room !== undefined && room < 480 ? m.space.margin.narrow : m.space.margin.wide / 2
  const W = Math.min(model.width ?? 640, room === undefined ? Infinity : Math.max(200, room - 2 * margin))
  const H = model.height ?? 400
  const crowd = Math.min(1, Math.max(0, Math.log10((W * H) / Math.max(1, leaves) / 800)))
  const [gap, side] = [Math.round(2 + 2 * crowd), Math.round(3 + 3 * crowd)]
  const title = model.title ? measure({ text: model.title, font: heading, maxWidth: W }) : undefined
  const top = margin + (title === undefined ? 0 : title.height + 12)
  const placed: Array<Box> = []
  const place = (list: ReadonlyArray<Box>, x: number, y: number, w: number, h: number) => {
    const shown = list.filter((b) => b.value > 0).sort((a, b) => b.value - a.value)
    const total = shown.reduce((s, b) => s + b.value, 0)
    if (w > 0 && h > 0 && Number.isFinite(total)) {
      squarify(shown, total, x - gap / 2, y - gap / 2, w + gap, h + gap, gap)
    }
    for (const b of shown) {
      const [x0, y0] = [clamp(b.x, x, x + w), clamp(b.y, y, y + h)]
      Object.assign(b, { x: x0, y: y0, w: clamp(b.x + b.w, x0, x + w) - x0, h: clamp(b.y + b.h, y0, y + h) - y0 })
      placed.push(b)
    }
  }
  place(roots, margin, top, W, H)
  for (let i = 0; i < placed.length; i++) {
    const b = placed[i]
    if (b === undefined || b.kids.length === 0) continue
    const tall = b.h - HEADER - side >= 12 ? HEADER : SHORT
    b.head = b.w > Math.max(24, 2 * side) && b.h - tall - side >= 8 ? tall : 0
    if (b.head > 0) place(b.kids, b.x + side, b.y + b.head, b.w - 2 * side, b.h - b.head - side)
    else place(b.kids, b.x, b.y, b.w, b.h)
  }
  const [fmt, shows] = [formatter(model.valueFormat ?? ","), model.showValues !== false]
  const marks: Array<Scene.Mark> = []
  const problems: Array<Problem.Problem> = []
  const palette: Record<string, Scene.Swatch> = {}
  const points: Record<string, Scene.Point> = {}
  const said = new Set<string>()
  const say = (code: "omitted" | "overflow", n: Node, what: string) => {
    said.add(n.id)
    const severity = code === "omitted" ? "info" as const : "warning" as const
    problems.push({ code, severity, at: `/nodes/${n.id}`, message: n.id + what })
  }
  const text = (id: string, box: Text.Box, f: Text.Font, x: number, y: number, anchor: Anchor, fill = "text") => {
    const [{ lines, widths }, part] = [box, id === "title" ? undefined : id.split("#")[0]]
    const role = id === "title" ? "title" as const : "label" as const
    marks.push({ _tag: "Text", id, role, part, x, y: y + box.ascent, lines, widths, font: f, anchor, paint: { fill } })
  }
  if (title !== undefined) text("title", title, heading, margin, margin, "start")
  // Each branch's colour as a wash, by a token the scene's palette carries.
  const wash = (k: number) => {
    const all = look.light.categorical
    const css = all[k % all.length] ?? look.light.accent
    const token = `tint-${hash(css)}`
    palette[token] ??= Looks.tint(look, css).swatch
    return token
  }
  for (const b of placed) {
    const { n, x, y, w, h } = b
    const [key, section, name] = [`nodes/${n.id}`, b.kids.length > 0, n.name ?? n.id]
    if (w < 1 || h < 1) {
      say("omitted", n, " has no room to be drawn")
      continue
    }
    const s = style("nodes", n.id, n, "node")
    const sw = s.strokeWidth
    const paint: Scene.Paint = {
      fill: s.fill ?? (!section ? wash(b.series) : b.head === 0 ? "none" : b.depth % 2 === 0 ? "subtle" : "muted"),
      stroke: s.stroke ?? (section && b.head > 0 ? "border" : "none"),
      strokeWidth: typeof sw === "number" ? sw : m.stroke[sw ?? "border"],
      ...(s.dash === undefined ? {} : { dash: s.dash }),
      ...(s.opacity === undefined ? {} : { opacity: s.opacity })
    }
    const shape = { x, y, width: w, height: h, radius: Math.min(4, Math.min(w, h) / 4) }
    marks.push({ _tag: "Rect", id: key, role: section ? "group" : "node", part: key, ...shape, paint })
    points[key] = { x: x + w / 2, y: y + h / 2 }
    // On an author's fill, a palette name or a colour, `ink`: the paint picks the look's text that reads, in each scheme.
    const ink = s.color ?? (s.fill === undefined ? "text" : "ink")
    const muted = s.color === undefined && s.fill === undefined ? "text2" : ink
    const [value, weight] = [shows ? fmt(b.value) : "", (f: Text.Font) => ({ ...f, weight: s.weight ?? f.weight })]
    const across = section ? w - 2 * side - 4 : w - 8
    // A name too wide for its room even broken, or cut to one line: as much of it as fits before an ellipsis, as CSS's
    // `text-overflow` cuts; none where that keeps fewer than three of its characters.
    const short = (t: Text.Box, f: Text.Font, room: number): Text.Box | undefined => {
      if (t.width <= room + 0.01 && (!t.truncated || t.lines.length > 1)) return t
      for (let k = name.length - 1; k >= 3; k--) {
        const cut = measure({ text: `${name.slice(0, k).replace(/[\s.-]+$/, "")}…`, font: f })
        if (cut.width <= room + 0.01) return { ...cut, truncated: true }
      }
      say("omitted", n, `'s name is not drawn: its box is too small`)
    }
    if (section ? b.head === 0 : h - 4 < small.size * (small.lineHeight ?? 1.25)) {
      say("omitted", n, `'s name is not drawn: its box is too small`)
      continue
    }
    const unvalued = () => value !== "" && say("omitted", n, "'s value is not drawn: its box is too small")
    if (section) {
      const v = value !== "" && b.head === HEADER ? measure({ text: value, font: small }) : undefined
      const room = v !== undefined && across - v.width - 12 >= 3 * small.size ? across - v.width - 12 : across
      const label = short(measure({ text: name, font: weight(bold), maxWidth: room, maxLines: 1 }), weight(bold), room)
      if (label === undefined) continue
      const mid = y + b.head / 2
      text(`${key}#label`, label, weight(bold), x + side + 2, mid - label.height / 2, "start", ink)
      if (v !== undefined && room < across) {
        text(`${key}#value`, v, small, x + w - side - 2, mid - v.height / 2, "end", muted)
      } else unvalued()
      if (label.truncated) say("overflow", n, "'s name is cut short")
      continue
    }
    // The name in whole words at the body size, else the caption size, with its value under it where both fit, else
    // alone; failing that, broken inside a word at a natural boundary (`network` over `.ts`) the same way; failing that,
    // broken by characters the same way; failing that, cut at the caption size.
    const v = value === "" ? undefined : measure({ text: value, font: small })
    const fit = (g: Text.Font, room: number, rows = Math.floor((h - 4 - room) / (g.size * (g.lineHeight ?? 1.25)))) =>
      measure({ text: name, font: weight(g), maxWidth: across, maxLines: rows })
    const [words, under] = [name.trim().replace(/\s+/g, " "), v !== undefined && v.width <= across ? v.height : h]
    const bare = (s: string) => s.replace(/\s/g, "")
    const kept = (t: Text.Box) => (t.lines.join(" ") === words ? 2 : bare(t.lines.join("")) === bare(words) ? 1 : 0)
    const fits = (t: Text.Box, least: number) => !t.truncated && t.width <= across + 0.01 && kept(t) >= least
    const tries = [2, 1, 0].flatMap((k) => [under, 0].flatMap((r) => [[body, r, k], [small, r, k]] as const))
    const [g, room] = tries.find(([g, r, k]) => fits(fit(g, r), k)) ?? [small, 0]
    const [f, label, both] = [weight(g), short(fit(g, room), weight(g), across), room > 0]
    if (label === undefined) continue
    const y0 = y + (h - label.height - (both && v !== undefined ? v.height : 0)) / 2
    text(`${key}#label`, label, f, x + w / 2, y0, "middle", ink)
    if (both && v !== undefined) text(`${key}#value`, v, small, x + w / 2, y0 + label.height, "middle", muted)
    else unvalued()
    if (label.truncated) say("overflow", n, "'s name is cut short")
  }
  const drawn = new Set(placed.map((b) => b.n.id))
  for (const n of model.nodes) if (!drawn.has(n.id) && !said.has(n.id)) say("omitted", n, " has no area")
  const base = Scenes.empty(W + 2 * margin, top + H + margin)
  return Run.done({
    ...base,
    type: "treemap",
    title: model.title ?? "",
    description: model.description ?? describe(model),
    marks,
    palette,
    points,
    layout: honorsNone("treemap", context.settings.rules, "its cells tile the room by value"),
    fit: { ...base.fit, problems }
  })
}

/** One form: the chart fills its width and height, laid out once. */
export const forms: ReadonlyArray<Fit.Form<Treemap>> = [{ name: "squarified", settings: () => ({}), tight: false }]

export const drawable: Diagram.Drawable<Treemap> = { name: "treemap", drawing, forms, engines: [] }
