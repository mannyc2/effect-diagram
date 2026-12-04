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
import type * as Diagram from "../../Diagram.ts"
import type * as Fit from "../../Fit.ts"
import * as Chart from "../../internal/chart.ts"
import * as Color from "../../internal/color.ts"
import { escape } from "../../internal/keys.ts"
import * as Looks from "../../internal/look.ts"
import * as Run from "../../internal/run.ts"
import * as Scenes from "../../internal/scene.ts"
import type * as Problem from "../../Problem.ts"
import type * as Scene from "../../Scene.ts"
import type * as Text from "../../Text.ts"
import { layout } from "./layout.ts"
import type { Link, Sankey } from "./model.ts"

const LINKS = ["source", "target", "gradient"]
type Box = { x: number; y: number; width: number; height: number }
type Spot = Box & { readonly box: Text.Box }
const hits = (a: Box, b: Box, gap = 0) =>
  a.x < b.x + b.width + gap && b.x < a.x + a.width + gap && a.y < b.y + b.height && b.y < a.y + a.height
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

/** The first spot that costs nothing, else the cheapest (`first` when none is given), and its cost. */
const cheapest = <S>(first: S, spots: ReadonlyArray<S>, cost: (s: S) => number): readonly [S, number] => {
  let [best, low] = [first, Infinity]
  for (const spot of spots) {
    const c = cost(spot)
    if (c < low) [best, low] = [spot, c]
    if (c === 0) break
  }
  return [best, low]
}

/** Each link's key as the core gives it: `source->target`, `#2` for a repeat. */
const keysOf = (links: ReadonlyArray<Link>): Array<string> => {
  const seen = new Map<string, number>()
  return links.map((l) => {
    const base = `${l.source}->${l.target}`
    const n = (seen.get(base) ?? 0) + 1
    seen.set(base, n)
    return n === 1 ? base : `${base}#${n}`
  })
}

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
          `/links/${escape(keys[i] ?? "")}`,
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
      n.color === undefined || Color.rgba(n.color) !== undefined
        ? []
        : Chart.warn(
          "sankey/color",
          `/nodes/${escape(n.name)}/color`,
          `${n.color} is not a CSS colour; the look's is drawn`
        )
    ),
    ...(model.linkColor === undefined || LINKS.includes(model.linkColor) || Color.rgba(model.linkColor) !== undefined
      ? []
      : Chart.warn("sankey/color", "/linkColor", `${model.linkColor} is neither source, target, gradient nor a colour`))
  ]
]

export const drawing: Diagram.Drawing<Sankey> = (model, context) => {
  const { look, measure, settings } = context
  const [m, style, ink] = [look.metrics, Looks.styler(look, "sankey"), Chart.paints(look)]
  const [g, em] = [m.space.grid, m.type.body.size]
  const keys = keysOf(model.links)
  const parts = [
    ...model.nodes.map((n) => ({ collection: "nodes", key: n.name, element: n })),
    ...model.links.map((l, i) => ({ collection: "links", key: keys[i] ?? "", element: l }))
  ]
  const rules = Chart.rules(settings, parts, "sankey", ["Size", "Nudge"])
  const size = rules.of("Size").findLast((r) => rules.targets(r.targets).includes("sankey"))
  for (const r of rules.of("Size")) {
    if (!rules.targets(r.targets).includes("sankey")) rules.unmet(r, "a sankey sizes the chart (targets: [\"sankey\"])")
  }
  const held = (v: number | undefined, d: number) => Math.min(10000, Math.max(1, v ?? d))
  const [natW, natH] = size === undefined
    ? [held(model.width, 600), held(model.height, 400)]
    : [rules.hold(size, size.width ?? 600, [1, 10000]), rules.hold(size, size.height ?? 400, [1, 10000])]
  const moved = new Map<string, [number, number]>()
  for (const r of rules.of("Nudge")) {
    const by: [number, number] = [rules.hold(r, r.dx ?? 0, [-50, 50]) * em, rules.hold(r, r.dy ?? 0, [-50, 50]) * em]
    for (const k of rules.targets(r.targets)) moved.set(k, by)
  }
  const fonts = { title: Chart.fontOf(m, "title"), label: Chart.fontOf(m, "caption") }
  const { width: room, margin } = Chart.room(context, "sankey", natW + 2 * m.space.margin.wide)
  const title = model.title === undefined || model.title === ""
    ? undefined
    : measure({ text: model.title, font: fonts.title, maxWidth: room - 2 * margin })
  const index = new Map(model.nodes.map((n, i) => [n.name, i]))
  const flows = model.links.map((l) => ({
    source: index.get(l.source) ?? 0,
    target: index.get(l.target) ?? 0,
    value: l.value
  }))
  const line = measure({ text: "Ag", font: fonts.label }).height
  const gap = 1.5 * g
  // The nodes placed in `chartW`, and each label beside its bar towards the middle; one that covers a label or a bar
  // moves a line or two, or across, within `lo` to `hi`, else stays (the overlap is said).
  const build = (chartW: number, chartH: number, lo: number, hi: number) => {
    const nodeWidth = Math.min(model.nodeWidth ?? 10, 200, chartW)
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
      const least = Chart.widest(measure, fonts.label, text)
      const boxOf = (room: number) => measure({ text, font: fonts.label, maxWidth: Math.max(least, room) })
      const box = boxOf(chartW / 2)
      // A first or last column's label sits outside the chart, in a column of its own, wrapped to the room there;
      // another beside its bar towards the middle, then on the other side, then above or below the bar.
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
      // Beside, it moves along its bar in half lines, two lines at the least, so it finds a gap between the bands.
      const reach = Math.max(4, Math.floor(p.height / line))
      const dys = [0, ...Array.from({ length: reach }, (_, k) => [-(k + 1), k + 1]).flat()].map((k) => (k * line) / 2)
      const [top, foot] = [p.y - g - box.height, p.y + Math.max(p.height, 1) + g]
      const xs = [p.x + nodeWidth / 2 - box.width / 2, p.x, p.x + nodeWidth - box.width]
      const spots = [
        ...dys.map((dy) => beside(out, dy, outer)),
        ...dys.map((dy) => beside(!out, dy, box)),
        ...[top, foot].flatMap((y) => xs.map((x): Spot => ({ x, y, width: box.width, height: box.height, box })))
      ]
      // What a spot covers: past the bounds most, then a label, a bar, a band; the first that covers nothing wins.
      const cost = (b: Box) =>
        (b.y >= -line && b.y + b.height <= chartH + line && b.x >= lo && b.x + b.width <= hi ? 0 : 1e6) +
        1e4 * taken.filter((t) => hits(b, t, gap)).length +
        100 * bars.filter((t, j) => j !== i && hits(b, t, gap)).length +
        bands.filter((d) => covers(d, { x: b.x - g / 2, y: b.y, width: b.width + g, height: b.height })).length
      const [spot, low] = cheapest(spots[0] ?? beside(out, 0, outer), spots, cost)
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
  // Labels past the chart's sides take width from it, to half the room at the least, and the chart grows taller by
  // as much (three times at the most), so its labels have room to move.
  const avail = room - 2 * margin
  const first = build(Math.max(16 * g, Math.min(natW, avail)), natH, -Infinity, Infinity)
  const [left, right] = [-first.minX, first.maxX - first.chartW]
  const w = Math.max(avail / 2, avail - left - right)
  const spare = Math.max(0, avail - w)
  const { nodeWidth, placed, labels, minX, minY, maxX, maxY } = first.maxX - first.minX <= avail
    ? first
    : build(
      w,
      natH * Math.min(3, (first.maxX - first.minX) / avail),
      (-spare * left) / Math.max(1, left + right),
      w + (spare * right) / Math.max(1, left + right)
    )
  const series = ink.series(model.nodes.map(() => "bar"))
  const colours = model.nodes.map((n, i) => {
    const own = n.color !== undefined && Color.rgba(n.color) !== undefined ? n.color : undefined
    return style("nodes", n.name, n, "node").fill ?? own ?? series[i]?.colour ?? "accent"
  })
  const fixed =
    model.linkColor !== undefined && !LINKS.includes(model.linkColor) && Color.rgba(model.linkColor) !== undefined
      ? model.linkColor
      : undefined
  const head = title === undefined ? 0 : title.height + 3 * g
  const [ox, oy] = [margin - minX, margin + head - minY]
  const marks: Array<Scene.Mark> = []
  if (title !== undefined) {
    marks.push(Chart.text("title", title, fonts.title, { x: margin, top: margin, role: "title" }))
  }
  placed.links.forEach((p, k) => {
    const [l, f] = [model.links[k], flows[k]]
    if (l === undefined || f === undefined) return
    const [key, part] = [keys[k] ?? "", `links/${keys[k] ?? ""}`]
    const st = style("links", key, l, "edge")
    if (st.hidden === true) return
    const colour = st.fill ?? fixed ?? colours[model.linkColor === "target" ? f.target : f.source] ?? "accent"
    const [half, x0, x1] = [
      Math.max(p.thickness, 1) / 2,
      ox + (placed.nodes[f.source]?.x ?? 0) + nodeWidth,
      ox + (placed.nodes[f.target]?.x ?? 0)
    ]
    const [sy, ty, mid] = [oy + p.sourceY, oy + p.targetY, (x0 + x1) / 2]
    const points = [x0, sy - half, mid, sy - half, mid, ty - half, x1, ty - half]
    Scenes.line(points, x1, ty + half)
    points.push(mid, ty + half, mid, sy + half, x0, sy + half)
    const band = Chart.path(part, "edge", { points, closed: true }, { fill: colour, opacity: 0.4 }, {
      part,
      key,
      row: k
    })
    marks.push({ ...band, label: `${l.source} to ${l.target}: ${valueOf(model, l.value)}` })
  })
  const [words, problems] = [new Array<Scene.Mark>(), new Array<Problem.Problem>()]
  placed.nodes.forEach((p, i) => {
    const n = model.nodes[i]
    const label = labels[i]
    if (n === undefined || label === undefined || style("nodes", n.name, n, "node").hidden === true) return
    const tags = { part: `nodes/${n.name}`, key: n.name, row: i }
    const bar = { x: ox + p.x, y: oy + p.y, width: nodeWidth, height: Math.max(p.height, 1) }
    const paint = { fill: colours[i] ?? "accent" }
    marks.push({
      ...Chart.rect(tags.part, "node", bar, paint, tags, Math.min(2, bar.height / 2)),
      label: `${n.name}: ${valueOf(model, p.value)}`
    })
    const at = { x: ox + label.spot.x, y: oy + label.spot.y, width: label.box.width, height: label.box.height }
    if (label.covered) {
      problems.push(
        Chart.problem(
          "overlap",
          `/nodes/${escape(n.name)}`,
          `${n.name}'s label has no spot clear of the bands and bars`
        )
      )
    }
    if (model.outlined === true) words.push(Chart.halo(`${tags.part}.halo`, at, g / 2, tags))
    words.push(Chart.text(`${tags.part}.label`, label.box, fonts.label, { x: at.x, top: at.y }, tags))
  })
  const all = [...marks, ...words].map((k) => {
    const by = k.part === undefined ? undefined : moved.get(k.part)
    return by === undefined ? k : Chart.move(k, ...by)
  })
  return Run.done(Chart.finish({
    type: "sankey",
    width: Math.max(maxX - minX + 2 * margin, title === undefined ? 0 : title.width + 2 * margin),
    height: maxY - minY + head + 2 * margin,
    marks: all,
    title: model.title,
    description: model.description ?? describe(model),
    layout: rules.problems,
    problems
  }))
}

/** One form: the chart gives up width to its room. */
export const forms: ReadonlyArray<Fit.Form<Sankey>> = [{ name: "flow", settings: () => ({}), tight: false }]

/** The Schema-free members: `Diagram.draw(drawable)` draws a Sankey diagram; `index.ts` builds the type from them. */
export const drawable: Diagram.Drawable<Sankey> = { name: "sankey", drawing, forms, engines: [], lint }
