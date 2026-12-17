/**
 * Sankey, part 2 of 4: the drawing and its form. Type-only imports of the model: no Schema here.
 *
 * Nodes in columns by their distance from a source (`alignment`), each a bar as tall as its flow, the columns settled
 * so the bands cross less (layout.ts); each link a band as thick as its flow, in its source's colour (`linkColor`:
 * the target's, or one colour), faint. A node's label (its name, and its flow unless `showValues` is false) sits
 * clear of every band and bar: the first and last columns' outside the chart, in a column of their own; another
 * beside its bar, anywhere along it, or above or below it, wherever none of that covers a band, a bar or a
 * label. One with no clear spot takes the one that covers least and the drawing says `overlap`. The chart is
 * `width` by `height` (`WIDTH` by `HEIGHT`) and gives up width to its room; words keep their size and wrap between words
 * past half the chart, and no label is dropped.
 *
 * Rules: `Size` sizes the chart (targets `sankey`); `Nudge` moves a node's bar and label, or a band. One form.
 *
 * @since 1.0.0
 */
import type * as Diagram from "@effect-diagram/core/Diagram"
import type * as Fit from "@effect-diagram/core/Fit"
import * as Chart from "@effect-diagram/core/kit/Chart"
import * as D from "@effect-diagram/core/kit/Draw"
import * as Kernel from "@effect-diagram/doc/Kernel"
import * as Part from "@effect-diagram/doc/Part"
import * as Problem from "@effect-diagram/doc/Problem"
import type * as Look from "@effect-diagram/scene/Look"
import * as Scene from "@effect-diagram/scene/Scene"
import type * as Text from "@effect-diagram/text/Text"
import * as Array from "effect/Array"
import * as Graph from "effect/Graph"
import * as JsonPointer from "effect/JsonPointer"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import { layout } from "./layout.ts"
import { ALIGNMENT, HEIGHT, type Link, NODE_PADDING, NODE_WIDTH, type Sankey, SHOW_VALUES, WIDTH } from "./model.ts"

const LINKS = ["source", "target", "gradient"]
const LINK_COLL = { key: "links", id: "id", ends: ["source", "target"] as const }
type Spot = D.Rect & { readonly box: Text.Box }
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
  // pattern-exception: PAT-04 — for every x a band is sampled at, in every label spot tried (bench: corpus draw 1.110 with effect/Number on this and the other per-call paths, 0.977 native, A/A 1.004)
  // oxlint-disable-next-line effecttsgo/prefer-effect-number
  const u = Math.min(1, Math.max(0, (x - b.x0) / (b.x1 - b.x0)))
  let t = u
  for (let k = 0; k < 6; k++) t -= (t * t * t - 1.5 * t * t + 1.5 * t - u) / (3 * t * t - 3 * t + 1.5)
  return b.sy + (b.ty - b.sy) * t * t * (3 - 2 * t)
}
/** Whether a band covers any of a box: its middle is monotonic, so its ends over the box's span bound it. */
const covers = (b: Band, r: D.Rect) => {
  const a = Math.max(r.x, b.x0)
  const c = Math.min(r.x + r.width, b.x1)
  if (a >= c || Math.max(b.sy, b.ty) + b.half <= r.y || Math.min(b.sy, b.ty) - b.half >= r.y + r.height) return false
  const ya = middle(b, a)
  const yc = middle(b, c)
  return Math.min(ya, yc) - b.half < r.y + r.height && Math.max(ya, yc) + b.half > r.y
}
const keysOf = (links: ReadonlyArray<Link>) => Part.keysOf(links, LINK_COLL)

/**
 * A node on a loop of flows (a node into itself is said apart), or undefined: `effect/Graph`'s depth-first
 * `findCycle`, from the nodes in their order and along each one's flows in theirs, names the node the loop closes on.
 */
const loopOf = (model: Sankey): string | undefined => {
  const graph = Graph.directed<string, undefined>((g) => {
    const at = new Map<string, Graph.NodeIndex>()
    const node = (name: string) => {
      const known = at.get(name)
      if (known !== undefined) return known
      const made = Graph.addNode(g, name)
      at.set(name, made)
      return made
    }
    for (const n of model.nodes) node(n.name)
    for (const l of model.links) if (l.source !== l.target) Graph.addEdge(g, node(l.source), node(l.target), undefined)
  })
  return Option.getOrUndefined(
    Option.flatMap(
      Graph.findCycle(graph),
      (cycle) => Option.flatMap(Array.head(cycle.path), (i) => Graph.getNode(graph, i))
    )
  )
}

const valueOf = (model: Sankey, v: number) => `${model.prefix ?? ""}${Chart.formatNumber(v)}${model.suffix ?? ""}`

/** Alt text: the title, the kind, and each flow. */
export const describe = (model: Sankey): string =>
  D.says({
    title: model.title,
    kind: "Sankey diagram",
    counts: [[model.nodes.length, "node", "nodes"], [model.links.length, "flow", "flows"]],
    items: Array.map(model.links, (l) => `${l.source} to ${l.target} ${valueOf(model, l.value)}`),
    most: Infinity
  })

export const lint: ReadonlyArray<Diagram.Lint<Sankey>> = [
  (model) =>
    model.links.length === 0
      ? Chart.warn("sankey/empty", "/links", "the diagram has no links to draw")
      : Array.every(model.links, (l) => l.value === 0)
      ? Chart.warn("sankey/zero", "/links", "every flow is 0, so no band has a thickness")
      : [],
  (model) => {
    const keys = keysOf(model.links)
    const self = Array.flatMap(model.links, (l, i) =>
      l.source === l.target
        ? Chart.warn(
          "sankey/self",
          `/links/${JsonPointer.escapeToken(keys[i] ?? "")}`,
          `${l.source} flows into itself; it has no column`
        )
        : [])
    const loop = self.length > 0 ? undefined : loopOf(model)
    return loop === undefined
      ? self
      : Chart.warn("sankey/cycle", "/links", `${loop} is on a loop of flows; the bands into the loop are drawn thin`)
  },
  (model) => [
    ...Array.flatMap(model.nodes, (n) =>
      n.color === undefined || Chart.cssColor(n.color) !== undefined
        ? []
        : Chart.warn(
          "sankey/color",
          `/nodes/${JsonPointer.escapeToken(n.name)}/color`,
          `${n.color} is not a CSS colour; the look's is drawn`
        )),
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
  const gap = 1.5 * g
  const nodeWidth = Math.min(model.nodeWidth ?? NODE_WIDTH, 200, chartW)
  const placed = layout(model.nodes.length, flows, {
    width: chartW,
    height: chartH,
    nodeWidth,
    nodePadding: Math.min(model.nodePadding ?? NODE_PADDING, 200),
    labelHeight: line,
    alignment: model.alignment ?? ALIGNMENT
  })
  const bars = Array.map(placed.nodes, (p) => ({ x: p.x, y: p.y, width: nodeWidth, height: Math.max(p.height, 1) }))
  const bands = Array.flatMap(placed.links, (l, k): Array<Band> => {
    const s = placed.nodes[flows[k]?.source ?? 0]
    const t = placed.nodes[flows[k]?.target ?? 0]
    const x0 = (s?.x ?? 0) + nodeWidth
    const x1 = t?.x ?? 0
    return x1 > x0 ? [{ x0, x1, sy: l.sourceY, ty: l.targetY, half: Math.max(l.thickness, 1) / 2 }] : []
  })
  const left = Number.ReducerMin.combineAll(Array.map(placed.nodes, (p) => p.x))
  const right = Number.ReducerMax.combineAll(Array.map(placed.nodes, (p) => p.x))
  const taken: Array<D.Rect> = []
  const labels = Array.map(placed.nodes, (p, i) => {
    const name = model.nodes[i]?.name ?? ""
    const text = (model.showValues ?? SHOW_VALUES) ? `${name} ${valueOf(model, p.value)}` : name
    const least = Chart.widest(measure, font, text)
    const boxOf = (room: number) => measure({ text, font, maxWidth: Math.max(least, room) })
    const box = boxOf(chartW / 2)
    const edge = p.x <= left ? false : p.x >= right ? true : undefined
    const room = edge === true ? hi - p.x - nodeWidth - gap : p.x - gap - lo
    const outer = edge === undefined ? box : boxOf(globalThis.Number.isFinite(room) ? room : chartW / 2)
    const out = edge ?? p.x >= chartW / 2
    const beside = (after: boolean, dy: number, t: Text.Box): Spot => ({
      x: after ? p.x + nodeWidth + gap : p.x - gap - t.width,
      y: p.y + p.height / 2 - t.height / 2 + dy,
      width: t.width,
      height: t.height,
      box: t
    })
    const reach = Math.max(4, Math.floor(p.height / line))
    const dys = Array.map(
      [0, ...globalThis.Array.from({ length: reach }, (_, k) => [-(k + 1), k + 1]).flat()],
      (k) => (k * line) / 2
    )
    const top = p.y - g - box.height
    const foot = p.y + Math.max(p.height, 1) + g
    const xs = [p.x + nodeWidth / 2 - box.width / 2, p.x, p.x + nodeWidth - box.width]
    const spots = [
      ...Array.map(dys, (dy) => beside(out, dy, outer)),
      ...Array.map(dys, (dy) => beside(!out, dy, box)),
      ...Array.flatMap(
        [top, foot],
        (y) => Array.map(xs, (x): Spot => ({ x, y, width: box.width, height: box.height, box }))
      )
    ]
    // pattern-exception: PAT-04 — a spot's cost, for every spot tried for every node's label (bench: sankey draw 1.053 with Effect's filter here, 1.020 native)
    /* oxlint-disable effecttsgo/prefer-effect-array */
    const cost = (b: D.Rect) =>
      (b.y >= -line && b.y + b.height <= chartH + line && b.x >= lo && b.x + b.width <= hi ? 0 : 1e6) +
      1e4 * taken.filter((t) => D.hits(b, t, gap)).length +
      100 * bars.filter((t, j) => j !== i && D.hits(b, t, gap)).length +
      bands.filter((d) => covers(d, { x: b.x - g / 2, y: b.y, width: b.width + g, height: b.height })).length
    /* oxlint-enable effecttsgo/prefer-effect-array */
    const [spot, low] = D.cheapest(spots, cost, beside(out, 0, outer))
    taken.push(spot)
    return { box: spot.box, spot, covered: low % 1e4 > 0 }
  })
  const extent = [...bars, ...taken]
  return {
    chartW,
    nodeWidth,
    placed,
    labels,
    minX: Math.min(0, Number.ReducerMin.combineAll(Array.map(extent, (b) => b.x))),
    minY: Math.min(0, Number.ReducerMin.combineAll(Array.map(extent, (b) => b.y))),
    maxX: Math.max(chartW, Number.ReducerMax.combineAll(Array.map(extent, (b) => b.x + b.width))),
    maxY: Math.max(chartH, Number.ReducerMax.combineAll(Array.map(extent, (b) => b.y + b.height)))
  }
}

const paintSankey = (
  { model, flows, keys, font, g, style, ink }: Ctx,
  { nodeWidth, placed, labels }: ReturnType<typeof buildPlot>,
  [ox, oy]: readonly [number, number],
  titleMark: Scene.Text | undefined
) => {
  const series = ink.series(Array.map(model.nodes, () => "bar"))
  const colours = Array.map(
    model.nodes,
    (n, i) => Chart.colourOf("bar", style(`nodes/${n.name}`, "node"), n.color, series[i]?.colour)
  )
  const fixed = model.linkColor && !LINKS.includes(model.linkColor) ? Chart.cssColor(model.linkColor) : undefined
  const board = D.board()
  if (titleMark) board.marks.push(titleMark)
  Array.forEach(placed.links, (p, k) => {
    const l = model.links[k]
    const f = flows[k]
    if (l === undefined || f === undefined) return
    const key = keys[k] ?? ""
    const part = `links/${keys[k] ?? ""}`
    const st = style(part, "edge")
    if (st.hidden === true) return
    const colour = Chart.colourOf("bar", st, fixed, colours[model.linkColor === "target" ? f.target : f.source])
    const half = Math.max(p.thickness, 1) / 2
    const x0 = ox + (placed.nodes[f.source]?.x ?? 0) + nodeWidth
    const x1 = ox + (placed.nodes[f.target]?.x ?? 0)
    const sy = oy + p.sourceY
    const ty = oy + p.targetY
    const mid = (x0 + x1) / 2
    const points = [x0, sy - half, mid, sy - half, mid, ty - half, x1, ty - half]
    D.lines(points, x1, ty + half)
    points.push(mid, ty + half, mid, sy + half, x0, sy + half)
    const mk = Chart.path(
      part,
      "edge",
      Scene.cubicOutline([{ points, closed: true }]),
      { fill: colour, opacity: 0.4 },
      {
        part,
        key,
        row: k
      }
    )
    board.marks.push({ ...mk, label: `${l.source} to ${l.target}: ${valueOf(model, l.value)}` })
  })
  Array.forEach(placed.nodes, (p, i) => {
    const n = model.nodes[i]
    const label = labels[i]
    if (n === undefined || label === undefined || style(`nodes/${n.name}`, "node").hidden === true) return
    const tags = { part: `nodes/${n.name}`, key: n.name, row: i }
    const bar = { x: ox + p.x, y: oy + p.y, width: nodeWidth, height: Math.max(p.height, 1) }
    const mk = Chart.rect(tags.part, "node", bar, { fill: colours[i] ?? "accent" }, tags, Math.min(2, bar.height / 2))
    board.marks.push({ ...mk, label: `${n.name}: ${valueOf(model, p.value)}` })
    const at = { x: ox + label.spot.x, y: oy + label.spot.y, width: label.box.width, height: label.box.height }
    if (label.covered) {
      const msg = `${n.name}'s label has no spot clear of the bands and bars`
      board.problems.push(Problem.make("overlap", `/nodes/${JsonPointer.escapeToken(n.name)}`, msg))
    }
    if (model.outlined === true) board.over.push(Chart.halo(`${tags.part}.halo`, at, g / 2, tags))
    board.over.push(Chart.text(`${tags.part}.label`, label.box, font, { x: at.x, top: at.y }, tags))
  })
  return { marks: D.layered(board), problems: board.problems }
}

export const drawing: Diagram.Drawing<Sankey> = (model, context) => {
  const { look, measure, settings } = context
  const m = look.metrics
  const style = context.style
  const ink = Chart.paints(look)
  const keys = keysOf(model.links)
  const g = m.space.grid
  const parts = [
    ...Array.map(model.nodes, (n) => ({ collection: "nodes", key: n.name, element: n })),
    ...Array.map(model.links, (l, i) => ({ collection: "links", key: keys[i] ?? "", element: l }))
  ]
  const rules = Chart.rules(settings, parts, "sankey", ["Size", "Nudge"])
  const size = Chart.sizeRule(rules, "sankey", "a sankey sizes the chart (targets: [\"sankey\"])")
  const held = (v: number | undefined, d: number) => Number.clamp(v ?? d, { minimum: 1, maximum: 10000 })
  const [natW, natH] = size === undefined
    ? [held(model.width, WIDTH), held(model.height, HEIGHT)]
    : [rules.hold(size, size.width ?? WIDTH, [1, 10000]), rules.hold(size, size.height ?? HEIGHT, [1, 10000])]
  const moved = Chart.nudges(rules, m.type.body.size)
  const font = D.fontOf(m, "caption")
  const { width: room, margin } = Chart.room(context, "sankey", natW + 2 * m.space.margin.wide)
  const title = D.heading(measure, m, model.title, margin, room - 2 * margin, 0)
  const index = new Map(Array.map(model.nodes, (n, i) => [n.name, i]))
  const flows = Array.map(model.links, (l) => ({
    source: index.get(l.source) ?? 0,
    target: index.get(l.target) ?? 0,
    value: l.value
  }))
  const line = measure({ text: "Ag", font }).height
  const avail = room - 2 * margin
  const ctx: Ctx = { model, flows, keys, measure, font, line, g, style, ink }
  const first = buildPlot(ctx, [
    Number.clamp(avail, { minimum: 16 * g, maximum: Math.max(16 * g, natW) }),
    natH,
    -Infinity,
    Infinity
  ])
  const left = -first.minX
  const right = first.maxX - first.chartW
  const w = Math.max(avail / 2, avail - left - right)
  const spare = Math.max(0, avail - w)
  const span = Math.max(1, left + right)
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
    env: context,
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
export const drawable: Diagram.Drawable<Sankey> = {
  name: "sankey",
  describe,
  drawing,
  forms,
  engines: [],
  lint,
  collections
}
