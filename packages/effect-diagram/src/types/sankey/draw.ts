/**
 * Sankey, part 2 of 4: the drawing and its form. Type-only imports of the model: no Schema here.
 *
 * Nodes in columns by their distance from a source (`alignment`), each a bar as tall as its flow, the columns settled
 * so the bands cross less (layout.ts); each link a band as thick as its flow, in its source's colour (`linkColor`:
 * the target's, or one colour), faint. A node's label (its name, and its flow unless `showValues` is false) sits
 * clear of every band and bar: the first and last columns' outside the chart, in a column of their own; another
 * beside its bar, anywhere along it, or above or below it, wherever none of that covers a band, a bar or a
 * label. One with no clear spot takes the one that covers least and the drawing says `overlap`. The chart is
 * `width` by `height` (600 by 400) and gives up width to its room; words keep their size and wrap between words
 * past half the chart, and no label is dropped.
 *
 * Rules: `Size` sizes the chart (targets `sankey`); `Nudge` moves a node's bar and label, or a band. One form.
 *
 * @since 1.0.0
 */
import * as JsonPointer from "effect/JsonPointer"
import type * as Diagram from "../../Diagram.ts"
import type * as Fit from "../../Fit.ts"
import * as Chart from "../../internal/kits/chart.ts"
import { cheapest, hits, type Rect as Box } from "../../internal/layout/dodge.ts"
import * as Outlines from "../../internal/scene/outline.ts"
import * as Kernel from "../../Kernel.ts"
import type * as Look from "../../Look.ts"
import * as Part from "../../Part.ts"
import type * as Problem from "../../Problem.ts"
import type * as Scene from "../../Scene.ts"
import type * as Text from "../../Text.ts"
import { layout } from "./layout.ts"
import type { Link, Sankey } from "./model.ts"

const LINKS = ["source", "target", "gradient"]
const LINK_COLL = { key: "links", id: "id", ends: ["source", "target"] as const }
type Spot = Box & { readonly box: Text.Box }
/** A band from `x0` to `x1`, its middle from `sy` to `ty`, `half` its thickness's half. */
type Band = {
  readonly x0: number
  readonly x1: number
  readonly sy: number
  readonly ty: number
  readonly half: number
}
/** Where a band's middle runs at `x`: its cubic's x is eased 1.5t - 1.5t² + t³ and its y 3t² - 2t³ (Newton on t). */
const middle = (b: Band, x: number) => {
  const u = Math.min(1, Math.max(0, (x - b.x0) / (b.x1 - b.x0)))
  let t = u
  for (let k = 0; k < 6; k++) t -= (t * t * t - 1.5 * t * t + 1.5 * t - u) / (3 * t * t - 3 * t + 1.5)
  return b.sy + (b.ty - b.sy) * t * t * (3 - 2 * t)
}
/** Whether a band covers any of a box: its middle is monotonic, so its ends over the box's span bound it. */
const covers = (b: Band, r: Box) => {
  const [a, c] = [Math.max(r.x, b.x0), Math.min(r.x + r.width, b.x1)]
  if (a >= c || Math.max(b.sy, b.ty) + b.half <= r.y || Math.min(b.sy, b.ty) - b.half >= r.y + r.height) return false
  const [ya, yc] = [middle(b, a), middle(b, c)]
  return Math.min(ya, yc) - b.half < r.y + r.height && Math.max(ya, yc) + b.half > r.y
}
const keysOf = (links: ReadonlyArray<Link>) => Part.keysOf(links, LINK_COLL)

/** A node on a loop of flows (a node into itself is said apart), or undefined. */
const loopOf = (model: Sankey): string | undefined => {
  const next = new Map<string, Array<string>>()
  for (const l of model.links) if (l.source !== l.target) next.set(l.source, [...(next.get(l.source) ?? []), l.target])
  const state = new Map<string, number>()
  const visit = (v: string): string | undefined => {
    if (state.get(v) !== undefined) return state.get(v) === 1 ? v : undefined
    state.set(v, 1)
    for (const w of next.get(v) ?? []) {
      const hit = visit(w)
      if (hit !== undefined) return hit
    }
    state.set(v, 2)
    return undefined
  }
  for (const n of model.nodes) {
    const hit = visit(n.name)
    if (hit !== undefined) return hit
  }
  return undefined
}

const valueOf = (model: Sankey, v: number) => `${model.prefix ?? ""}${Chart.formatNumber(v)}${model.suffix ?? ""}`

/** Alt text: the title, the kind, and each flow. */
export const describe = (model: Sankey): string => {
  const [n, k] = [model.nodes.length, model.links.length]
  const flows = model.links.map((l) => `${l.source} to ${l.target} ${valueOf(model, l.value)}`)
  return `${model.title === undefined ? "" : `${model.title}: `}a Sankey diagram of ${n} node${
    n === 1 ? "" : "s"
  } and ${k} flow${k === 1 ? "" : "s"}${k === 0 ? "" : `: ${flows.join("; ")}`}.`
}

export const lint: ReadonlyArray<Diagram.Lint<Sankey>> = [
  (model) =>
    model.links.length === 0
      ? Chart.warn("sankey/empty", "/links", "the diagram has no links to draw")
      : model.links.every((l) => l.value === 0)
      ? Chart.warn("sankey/zero", "/links", "every flow is 0, so no band has a thickness")
      : [],
  (model) => {
    const keys = keysOf(model.links)
    const self = model.links.flatMap((l, i) =>
      l.source === l.target
        ? Chart.warn(
          "sankey/self",
          `/links/${JsonPointer.escapeToken(keys[i] ?? "")}`,
          `${l.source} flows into itself; it has no column`
        )
        : []
    )
    const loop = self.length > 0 ? undefined : loopOf(model)
    return loop === undefined
      ? self
      : Chart.warn("sankey/cycle", "/links", `${loop} is on a loop of flows; the bands into the loop are drawn thin`)
  },
  (model) => [
    ...model.nodes.flatMap((n) =>
      n.color === undefined || Chart.cssColor(n.color) !== undefined
        ? []
        : Chart.warn(
          "sankey/color",
          `/nodes/${JsonPointer.escapeToken(n.name)}/color`,
          `${n.color} is not a CSS colour; the look's is drawn`
        )
    ),
    ...(model.linkColor === undefined || LINKS.includes(model.linkColor) ||
        Chart.cssColor(model.linkColor) !== undefined
      ? []
      : Chart.warn("sankey/color", "/linkColor", `${model.linkColor} is neither source, target, gradient nor a colour`))
  ]
]

type Flow = { source: number; target: number; value: number }
type Ctx = {
  model: Sankey
  flows: ReadonlyArray<Flow>
  keys: ReadonlyArray<string>
  measure: Text.Measure
  font: Text.Font
  line: number
  g: number
  style: Look.Styles
  ink: Chart.Paints
}

/** Places bars in `chartW` × `chartH` and dodges node labels clear of bands, bars, and earlier labels. */
const buildPlot = (
  { model, flows, measure, font, line, g }: Ctx,
  [chartW, chartH, lo, hi]: readonly [number, number, number, number]
) => {
  const [gap, nodeWidth] = [1.5 * g, Math.min(model.nodeWidth ?? 10, 200, chartW)]
  const placed = layout(model.nodes.length, flows, {
    width: chartW,
    height: chartH,
    nodeWidth,
    nodePadding: Math.min(model.nodePadding ?? 12, 200),
    labelHeight: line,
    alignment: model.alignment ?? "justify"
  })
  const bars = placed.nodes.map((p) => ({ x: p.x, y: p.y, width: nodeWidth, height: Math.max(p.height, 1) }))
  const bands = placed.links.flatMap((l, k): Array<Band> => {
    const [s, t] = [placed.nodes[flows[k]?.source ?? 0], placed.nodes[flows[k]?.target ?? 0]]
    const [x0, x1] = [(s?.x ?? 0) + nodeWidth, t?.x ?? 0]
    return x1 > x0 ? [{ x0, x1, sy: l.sourceY, ty: l.targetY, half: Math.max(l.thickness, 1) / 2 }] : []
  })
  const [left, right] = [Math.min(...placed.nodes.map((p) => p.x)), Math.max(...placed.nodes.map((p) => p.x))]
  const taken: Array<Box> = []
  const labels = placed.nodes.map((p, i) => {
    const name = model.nodes[i]?.name ?? ""
    const text = model.showValues === false ? name : `${name} ${valueOf(model, p.value)}`
    const least = Chart.widest(measure, font, text)
    const boxOf = (room: number) => measure({ text, font, maxWidth: Math.max(least, room) })
    const box = boxOf(chartW / 2)
    const edge = p.x <= left ? false : p.x >= right ? true : undefined
    const room = edge === true ? hi - p.x - nodeWidth - gap : p.x - gap - lo
    const outer = edge === undefined ? box : boxOf(Number.isFinite(room) ? room : chartW / 2)
    const out = edge ?? p.x >= chartW / 2
    const beside = (after: boolean, dy: number, t: Text.Box): Spot => ({
      x: after ? p.x + nodeWidth + gap : p.x - gap - t.width,
      y: p.y + p.height / 2 - t.height / 2 + dy,
      width: t.width,
      height: t.height,
      box: t
    })
    const reach = Math.max(4, Math.floor(p.height / line))
    const dys = [0, ...Array.from({ length: reach }, (_, k) => [-(k + 1), k + 1]).flat()].map((k) => (k * line) / 2)
    const [top, foot] = [p.y - g - box.height, p.y + Math.max(p.height, 1) + g]
    const xs = [p.x + nodeWidth / 2 - box.width / 2, p.x, p.x + nodeWidth - box.width]
    const spots = [
      ...dys.map((dy) => beside(out, dy, outer)),
      ...dys.map((dy) => beside(!out, dy, box)),
      ...[top, foot].flatMap((y) => xs.map((x): Spot => ({ x, y, width: box.width, height: box.height, box })))
    ]
    const cost = (b: Box) =>
      (b.y >= -line && b.y + b.height <= chartH + line && b.x >= lo && b.x + b.width <= hi ? 0 : 1e6) +
      1e4 * taken.filter((t) => hits(b, t, gap)).length +
      100 * bars.filter((t, j) => j !== i && hits(b, t, gap)).length +
      bands.filter((d) => covers(d, { x: b.x - g / 2, y: b.y, width: b.width + g, height: b.height })).length
    const [spot, low] = cheapest(spots, cost, beside(out, 0, outer))
    taken.push(spot)
    return { box: spot.box, spot, covered: low % 1e4 > 0 }
  })
  const extent = [...bars, ...taken]
  return {
    chartW,
    nodeWidth,
    placed,
    labels,
    minX: Math.min(0, ...extent.map((b) => b.x)),
    minY: Math.min(0, ...extent.map((b) => b.y)),
    maxX: Math.max(chartW, ...extent.map((b) => b.x + b.width)),
    maxY: Math.max(chartH, ...extent.map((b) => b.y + b.height))
  }
}

const paintSankey = (
  { model, flows, keys, font, g, style, ink }: Ctx,
  { nodeWidth, placed, labels }: ReturnType<typeof buildPlot>,
  [ox, oy]: readonly [number, number],
  titleMark: Scene.Text | undefined
) => {
  const series = ink.series(model.nodes.map(() => "bar"))
  const colours = model.nodes.map((n, i) =>
    Chart.colourOf("bar", style(`nodes/${n.name}`, "node"), n.color, series[i]?.colour)
  )
  const fixed = model.linkColor && !LINKS.includes(model.linkColor) ? Chart.cssColor(model.linkColor) : undefined
  const [marks, words, problems]: [Array<Scene.Mark>, Array<Scene.Mark>, Array<Problem.Problem>] = [
    titleMark ? [titleMark] : [],
    [],
    []
  ]
  placed.links.forEach((p, k) => {
    const [l, f] = [model.links[k], flows[k]]
    if (l === undefined || f === undefined) return
    const [key, part] = [keys[k] ?? "", `links/${keys[k] ?? ""}`]
    const st = style(part, "edge")
    if (st.hidden === true) return
    const colour = Chart.colourOf("bar", st, fixed, colours[model.linkColor === "target" ? f.target : f.source])
    const [half, x0, x1] = [
      Math.max(p.thickness, 1) / 2,
      ox + (placed.nodes[f.source]?.x ?? 0) + nodeWidth,
      ox + (placed.nodes[f.target]?.x ?? 0)
    ]
    const [sy, ty, mid] = [oy + p.sourceY, oy + p.targetY, (x0 + x1) / 2]
    const points = [x0, sy - half, mid, sy - half, mid, ty - half, x1, ty - half]
    Outlines.line(points, x1, ty + half)
    points.push(mid, ty + half, mid, sy + half, x0, sy + half)
    const mk = Chart.path(part, "edge", { points, closed: true }, { fill: colour, opacity: 0.4 }, { part, key, row: k })
    marks.push({ ...mk, label: `${l.source} to ${l.target}: ${valueOf(model, l.value)}` })
  })
  placed.nodes.forEach((p, i) => {
    const [n, label] = [model.nodes[i], labels[i]]
    if (n === undefined || label === undefined || style(`nodes/${n.name}`, "node").hidden === true) return
    const tags = { part: `nodes/${n.name}`, key: n.name, row: i }
    const bar = { x: ox + p.x, y: oy + p.y, width: nodeWidth, height: Math.max(p.height, 1) }
    const mk = Chart.rect(tags.part, "node", bar, { fill: colours[i] ?? "accent" }, tags, Math.min(2, bar.height / 2))
    marks.push({ ...mk, label: `${n.name}: ${valueOf(model, p.value)}` })
    const at = { x: ox + label.spot.x, y: oy + label.spot.y, width: label.box.width, height: label.box.height }
    if (label.covered) {
      const msg = `${n.name}'s label has no spot clear of the bands and bars`
      problems.push(Chart.problem("overlap", `/nodes/${JsonPointer.escapeToken(n.name)}`, msg))
    }
    if (model.outlined === true) words.push(Chart.halo(`${tags.part}.halo`, at, g / 2, tags))
    words.push(Chart.text(`${tags.part}.label`, label.box, font, { x: at.x, top: at.y }, tags))
  })
  return { marks: [...marks, ...words], problems }
}

export const drawing: Diagram.Drawing<Sankey> = (model, context) => {
  const { look, measure, settings } = context
  const [m, style, ink, keys] = [look.metrics, context.style, Chart.paints(look), keysOf(model.links)]
  const g = m.space.grid
  const parts = [
    ...model.nodes.map((n) => ({ collection: "nodes", key: n.name, element: n })),
    ...model.links.map((l, i) => ({ collection: "links", key: keys[i] ?? "", element: l }))
  ]
  const rules = Chart.rules(settings, parts, "sankey", ["Size", "Nudge"])
  const size = Chart.sizeRule(rules, "sankey", "a sankey sizes the chart (targets: [\"sankey\"])")
  const held = (v: number | undefined, d: number) => Math.min(10000, Math.max(1, v ?? d))
  const [natW, natH] = size === undefined
    ? [held(model.width, 600), held(model.height, 400)]
    : [rules.hold(size, size.width ?? 600, [1, 10000]), rules.hold(size, size.height ?? 400, [1, 10000])]
  const moved = Chart.nudges(rules, m.type.body.size)
  const font = Chart.fontOf(m, "caption")
  const { width: room, margin } = Chart.room(context, "sankey", natW + 2 * m.space.margin.wide)
  const title = Chart.heading(measure, m, model.title, margin, room - 2 * margin)
  const index = new Map(model.nodes.map((n, i) => [n.name, i]))
  const flows = model.links.map((l) => ({
    source: index.get(l.source) ?? 0,
    target: index.get(l.target) ?? 0,
    value: l.value
  }))
  const [line, avail] = [measure({ text: "Ag", font }).height, room - 2 * margin]
  const ctx: Ctx = { model, flows, keys, measure, font, line, g, style, ink }
  const first = buildPlot(ctx, [Math.max(16 * g, Math.min(natW, avail)), natH, -Infinity, Infinity])
  const [left, right] = [-first.minX, first.maxX - first.chartW]
  const w = Math.max(avail / 2, avail - left - right)
  const [spare, span] = [Math.max(0, avail - w), Math.max(1, left + right)]
  const built = first.maxX - first.minX <= avail
    ? first
    : buildPlot(ctx, [
      w,
      natH * Math.min(3, (first.maxX - first.minX) / avail),
      (-spare * left) / span,
      w + (spare * right) / span
    ])
  const head = title === undefined ? 0 : title.box.height + 3 * g
  const painted = paintSankey(ctx, built, [margin - built.minX, margin + head - built.minY], title?.mark)
  return Kernel.done(Chart.finish({
    type: "sankey",
    width: Math.max(built.maxX - built.minX + 2 * margin, title === undefined ? 0 : title.box.width + 2 * margin),
    height: built.maxY - built.minY + head + 2 * margin,
    marks: Chart.applyNudges(painted.marks, moved),
    title: model.title,
    description: model.description ?? describe(model),
    layout: rules.problems,
    problems: painted.problems
  }))
}

/** One form: the chart gives up width to its room. */
export const forms: ReadonlyArray<Fit.Form<Sankey>> = [{ name: "flow", settings: () => ({}), tight: false }]

/** How its parts are keyed, which a page with no catalog cannot guess. */
const collections = [{ key: "nodes", id: "name" }, { key: "links", ends: ["source", "target"] }] as const

/** The Schema-free members: `Diagram.draw(drawable)` draws a Sankey diagram; `index.ts` builds the type from them. */
export const drawable: Diagram.Drawable<Sankey> = { name: "sankey", drawing, forms, engines: [], lint, collections }
