/**
 * Sankey. Nodes in columns by their distance from a source (`alignment`), each a bar as tall as its flow, the columns
 * settled so the bands cross less (layout.ts); each link a band as thick as its flow, in its source's colour
 * (`linkColor`: the target's, or one colour), faint. A node's label (its name, and its flow unless `showValues` is
 * false) sits clear of every band and bar: the first and last columns' outside the chart, in a column of their own;
 * another beside its bar, anywhere along it, or above or below it. One with no clear spot takes the one that covers
 * least, which is said. The chart gives up width to its room; words keep their size and wrap between words past half
 * the chart, and no label is dropped.
 */
import type * as Diagram from "@effect-diagram/core/Diagram"
import * as Chart from "@effect-diagram/core/kit/Chart"
import * as D from "@effect-diagram/core/kit/Draw"
import * as S from "@effect-diagram/core/kit/Sheet"
import * as Part from "@effect-diagram/doc/Part"
import type * as Text from "@effect-diagram/text/Text"
import * as Array from "effect/Array"
import * as Graph from "effect/Graph"
import * as JsonPointer from "effect/JsonPointer"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import { layout } from "./layout.ts"
import { ALIGNMENT, HEIGHT, NODE_PADDING, NODE_WIDTH, type Sankey, SHOW_VALUES, WIDTH } from "./model.ts"

const LINKS = ["source", "target", "gradient"]
const keying = { key: "links", ends: ["source", "target"] } as const
const collections: ReadonlyArray<Part.Keying> = [{ key: "nodes", id: "name" }, keying]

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
const covers = (b: Band, [x, y, w, h]: S.Box) => {
  const a = Math.max(x, b.x0)
  const c = Math.min(x + w, b.x1)
  if (a >= c || Math.max(b.sy, b.ty) + b.half <= y || Math.min(b.sy, b.ty) - b.half >= y + h) return false
  const ya = middle(b, a)
  const yc = middle(b, c)
  return Math.min(ya, yc) - b.half < y + h && Math.max(ya, yc) + b.half > y
}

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

const lint: ReadonlyArray<Diagram.Lint<Sankey>> = [
  (model) =>
    model.links.length === 0
      ? Chart.warn("sankey/empty", "/links", "the diagram has no links to draw")
      : Array.every(model.links, (l) => l.value === 0)
      ? Chart.warn("sankey/zero", "/links", "every flow is 0, so no band has a thickness")
      : [],
  (model) => {
    const keys = Part.keysOf(model.links, keying)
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

/** The bars, bands and labels of a chart `width` by `height`, its labels between `lo` and `hi` where they fit. */
const plan = (s: S.Sheet, model: Sankey, measure: Text.Measure, [width, height]: S.At, [lo, hi]: S.At) => {
  const { g } = s
  const gap = 1.5 * g
  const line = s.m.type.caption.line
  const wide = Math.min(model.nodeWidth ?? NODE_WIDTH, 200, width)
  const index = new Map(Array.map(model.nodes, (n, i) => [n.name, i]))
  const flows = Array.map(model.links, (l) => ({
    source: index.get(l.source) ?? 0,
    target: index.get(l.target) ?? 0,
    value: l.value
  }))
  const placed = layout(model.nodes.length, flows, {
    width,
    height,
    nodeWidth: wide,
    nodePadding: Math.min(model.nodePadding ?? NODE_PADDING, 200),
    labelHeight: line,
    alignment: model.alignment ?? ALIGNMENT
  })
  const bars = Array.map(placed.nodes, (p): S.Box => [p.x, p.y, wide, Math.max(p.height, 1)])
  const bands = Array.map(placed.links, ({ sourceY, targetY, thickness }, k) => {
    const source = flows[k]?.source ?? 0
    const target = flows[k]?.target ?? 0
    const half = Math.max(thickness, 1) / 2
    return {
      source,
      target,
      x0: (bars[source]?.[0] ?? 0) + wide,
      x1: bars[target]?.[0] ?? 0,
      sy: sourceY,
      ty: targetY,
      half
    }
  })
  const left = Number.ReducerMin.combineAll(Array.map(bars, ([x]) => x))
  const right = Number.ReducerMax.combineAll(Array.map(bars, ([x]) => x))
  const taken: Array<S.Box> = []
  const labels = Array.map(placed.nodes, ({ height: tall, value, x, y }, i) => {
    const name = model.nodes[i]?.name ?? ""
    const text = model.showValues ?? SHOW_VALUES ? `${name} ${valueOf(model, value)}` : name
    const least = Chart.widest(measure, D.fontOf(s.m, "caption"), text)
    const set = (room: number) => s.words(text, "caption", { width: Math.max(least, room), breaks: true })
    const inner = set(width / 2)
    const edge = x <= left || x >= right
    const after = edge ? x > left : x >= width / 2
    const room = after ? hi - x - wide - gap : x - gap - lo
    const outer = edge ? set(room < Infinity ? room : width / 2) : inner
    const spot = (words: S.Words, x: number, y: number) => ({ words, box: [x, y, words.width, words.height] as const })
    const beside = (words: S.Words, after: boolean, dy: number) =>
      spot(words, after ? x + wide + gap : x - gap - words.width, y + tall / 2 - words.height / 2 + dy)
    const steps = Array.makeBy(
      Math.max(4, Math.floor(tall / line)),
      (k) => [((-k - 1) * line) / 2, ((k + 1) * line) / 2]
    )
    const along = [0, ...Array.flatten(steps)]
    const spots = [
      ...Array.map(along, (dy) => beside(outer, after, dy)),
      ...Array.map(along, (dy) => beside(inner, !after, dy)),
      ...Array.map(
        Array.cartesian([y - g - inner.height, y + Math.max(tall, 1) + g], [0.5, 0, 1]),
        ([top, share]) => spot(inner, x + share * (wide - inner.width), top)
      )
    ]
    // pattern-exception: PAT-04 — a spot's cost, for every spot tried for every node's label (bench: sankey draw 1.053 with Effect's filter here, 1.020 native)
    /* oxlint-disable effecttsgo/prefer-effect-array */
    const cost = ({ box }: ReturnType<typeof spot>) => {
      const [bx, by, w, h] = box
      return (by >= -line && by + h <= height + line && bx >= lo && bx + w <= hi ? 0 : 1e6) +
        1e4 * taken.filter((t) => D.meets(box, t, gap)).length +
        100 * bars.filter((t, j) => j !== i && D.meets(box, t, gap)).length +
        bands.filter((b) => covers(b, [bx - g / 2, by, w + g, h])).length
    }
    /* oxlint-enable effecttsgo/prefer-effect-array */
    const [best, low] = D.cheapest(spots, cost, beside(outer, after, 0))
    taken.push(best.box)
    return { ...best, value, covered: low % 1e4 > 0 }
  })
  const all = [...bars, ...taken, [0, 0, width, height] as const]
  const x = Math.min(...Array.map(all, ([x]) => x))
  const y = Math.min(...Array.map(all, ([, y]) => y))
  const box: S.Box = [
    x,
    y,
    Math.max(...Array.map(all, ([x, , w]) => x + w)) - x,
    Math.max(...Array.map(all, ([, y, , h]) => y + h)) - y
  ]
  return { bars, bands, labels, box }
}

const drawing: Diagram.Drawing<Sankey> = (model, attempt) => {
  const s = S.sheet("sankey", model, attempt, { honors: ["Size"], collections })
  const { g } = s
  const held = (v: number) => Number.clamp(v, { minimum: 1, maximum: 10000 })
  const own: S.At = [held(model.width ?? WIDTH), held(model.height ?? HEIGHT)]
  const [width, height] = s.size("sankey", own, [1, 10000], true)
  const avail = s.room < Infinity ? s.room : width
  const first = plan(s, model, attempt.measure, [Math.max(16 * g, Math.min(avail, width)), height], [
    -Infinity,
    Infinity
  ])
  // Too wide with its labels: the chart gives up what they take, to half the room, and they wrap in what is left.
  const again = () => {
    const [x, , across] = first.box
    const over = across - Math.max(16 * g, Math.min(avail, width))
    const chart = Math.max(avail / 2, avail - over)
    const spare = Math.max(0, avail - chart) / Math.max(1, over)
    return plan(s, model, attempt.measure, [chart, height * Math.min(3, across / avail)], [
      spare * x,
      chart + spare * (over + x)
    ])
  }
  const { bands, bars, box, labels } = first.box[2] <= avail ? first : again()

  const series = s.ink.series(Array.map(model.nodes, () => "bar"))
  const nodes = s.keyed("nodes", model.nodes)
  const colours = Array.map(
    nodes,
    ([part, n], i) => Chart.colourOf("bar", attempt.style(part, "node"), n.color, series[i]?.colour)
  )
  const { linkColor = "source" } = model
  const fixed = LINKS.includes(linkColor) ? undefined : Chart.cssColor(linkColor)
  Array.forEach(
    Array.zip(s.keyed("links", model.links), bands),
    ([[part, l], { half, source, sy, target, ty, x0, x1 }], row) => {
      const look = attempt.style(part, "edge")
      if (look.hidden === true) return
      const [dx, dy] = s.nudge(part)
      const mid = (x0 + x1) / 2
      const line = [x0, sy - half, mid, sy - half, mid, ty - half, x1, ty - half]
      D.lines(line, x1, ty + half)
      line.push(mid, ty + half, mid, sy + half, x0, sy + half)
      const fill = Chart.colourOf("bar", look, fixed, colours[linkColor === "target" ? target : source])
      s.path({ part, key: part.slice(6), row }, "", Array.map(line, (v, i) => v + (i % 2 === 0 ? dx : dy)), {
        fill,
        opacity: 0.4
      }, {
        closed: true,
        label: `${l.source} to ${l.target}: ${valueOf(model, l.value)}`
      })
    }
  )
  Array.forEach(Array.zip(nodes, Array.zip(bars, labels)), ([[part, { name }], [[x, y, w, h], label]], row) => {
    if (attempt.style(part, "node").hidden === true) return
    const of = { part, key: name, row }
    const [dx, dy] = s.nudge(part)
    s.rect(of, "", [x + dx, y + dy, w, h], { fill: colours[row] ?? "accent" }, {
      radius: Math.min(2, h / 2),
      label: `${name}: ${valueOf(model, label.value)}`
    })
    if (label.covered) {
      const at = `/nodes/${JsonPointer.escapeToken(name)}`
      s.say("overlap", at, `${name}'s label has no spot clear of the bands and bars`)
    }
    s.over.text(of, "label", label.words, [label.box[0] + dx, label.box[1] + dy], { halo: model.outlined ?? false })
  })
  return s.done(describe(model), { plot: box })
}

export const drawable: Diagram.Drawable<Sankey> = {
  name: "sankey",
  describe,
  drawing,
  // One form: the chart gives up width to its room.
  forms: [{ name: "flow", settings: () => ({}), tight: false }],
  engines: [],
  lint,
  collections
}
