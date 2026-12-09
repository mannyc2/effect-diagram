/**
 * Where a Sankey diagram's nodes and bands go, plain: nodes in columns by their distance from a source, sized by their
 * flow, then each column settled next to its neighbours (six passes each way) so the bands cross less. Today's
 * placer, from Pele 1.13.0 (src/diagrams/sankey/layout.ts), Copyright (c) 2026 kepano, MIT License; the licence's
 * text is in test/corpus/LICENSE-pele.
 *
 * @since 1.0.0
 */
import * as Array from "effect/Array"
import * as Number from "effect/Number"

export interface Options {
  readonly width: number
  readonly height: number
  readonly nodeWidth: number
  readonly nodePadding: number
  /** A label's height: a thin node keeps this much room where every column can afford it. */
  readonly labelHeight: number
  readonly alignment: "justify" | "left" | "right" | "center"
}

export interface Placed {
  readonly nodes: ReadonlyArray<{ layer: number; value: number; x: number; y: number; height: number }>
  /** Each band's thickness and the middles of its ends; a band into a loop has no thickness. */
  readonly links: ReadonlyArray<{ thickness: number; sourceY: number; targetY: number }>
  readonly layers: number
}

const PASSES = 6

type Link = {
  readonly source: number
  readonly target: number
  value: number
  thickness: number
  sourceY: number
  targetY: number
}
type Node = { layer: number; value: number; x: number; y: number; height: number }

/** The graph as the settling passes see it: each node's bands out and in, and where each band meets its ends. */
interface Net {
  readonly n: number
  readonly nodes: ReadonlyArray<Node>
  readonly links: ReadonlyArray<Link>
  readonly out: ReadonlyArray<Array<number>>
  readonly into: ReadonlyArray<Array<number>>
  /** Each band's offset at its source and at its target, from the node's top to the band's middle. */
  readonly from: Array<number>
  readonly to: Array<number>
  readonly margin: ReadonlyArray<number>
  readonly gap: number
  readonly height: number
}

/** Each node's bands out and in, by index. */
const edgesOf = (n: number, links: ReadonlyArray<Link>): readonly [Array<Array<number>>, Array<Array<number>>] => {
  const out: Array<Array<number>> = globalThis.Array.from({ length: n }, () => [])
  const into: Array<Array<number>> = globalThis.Array.from({ length: n }, () => [])
  Array.forEach(links, (l, k) => {
    out[l.source]?.push(k)
    into[l.target]?.push(k)
  })
  return [out, into]
}

/**
 * The longest distance from a source, in topological order (with the order); what is left lies on or after a loop,
 * and its bands carry nothing.
 */
const depthsOf = (
  n: number,
  links: ReadonlyArray<Link>,
  out: ReadonlyArray<ReadonlyArray<number>>,
  into: ReadonlyArray<ReadonlyArray<number>>
): readonly [depth: Array<number>, order: Array<number>] => {
  const [depth, pending] = [new globalThis.Array<number>(n).fill(0), Array.map(into, (l) => l.length)]
  const order = Array.flatMap(pending, (d, i) => (d === 0 ? [i] : []))
  for (let q = 0; q < order.length; q++) {
    const i = order[q] ?? 0
    for (const k of out[i] ?? []) {
      const t = links[k]?.target ?? 0
      depth[t] = Math.max(depth[t] ?? 0, (depth[i] ?? 0) + 1)
      if ((pending[t] = (pending[t] ?? 0) - 1) === 0) order.push(t)
    }
  }
  for (const l of links) if ((pending[l.target] ?? 0) > 0) l.value = 0
  return [depth, order]
}

/** The longest distance to the end, back along the topological order. */
const reachOf = (
  n: number,
  links: ReadonlyArray<Link>,
  out: ReadonlyArray<ReadonlyArray<number>>,
  order: ReadonlyArray<number>
): Array<number> => {
  const reach = new globalThis.Array<number>(n).fill(0)
  for (let q = order.length - 1; q >= 0; q--) {
    const i = order[q] ?? 0
    for (const k of out[i] ?? []) reach[i] = Math.max(reach[i] ?? 0, (reach[links[k]?.target ?? 0] ?? 0) + 1)
  }
  return reach
}

/**
 * A node's column by the alignment: its depth (left), its reach from the right (right), a source beside its nearest
 * target (center), or else its depth, an end in the last column (justify).
 */
const layerOf = (
  o: Options,
  layers: number,
  [d, reach]: readonly [number, number],
  [ins, outs]: readonly [ReadonlyArray<number>, ReadonlyArray<number>],
  sources: ReadonlyArray<number>
): number =>
  o.alignment === "left"
    ? d
    : o.alignment === "right"
    ? layers - 1 - reach
    : o.alignment === "center"
    ? ins.length === 0 && outs.length > 0 ? Math.min(layers, Number.ReducerMin.combineAll(sources)) : d
    : outs.length > 0
    ? d
    : layers - 1

/**
 * The flows' scale, the most every column fits at, and the room a thin node keeps for its label: kept where every
 * column can afford it, the flows shrinking (by bisection) to make it fit; else none.
 */
const scaleOf = (
  columns: ReadonlyArray<ReadonlyArray<number>>,
  flow: ReadonlyArray<number>,
  gap: number,
  o: Options
): readonly [scale: number, claim: number] => {
  const sums = Array.flatMap(columns, (c) => {
    const s = Array.reduce(c, 0, (t, i) => t + (flow[i] ?? 0))
    return s > 0 ? [(o.height - (c.length - 1) * gap) / s] : []
  })
  let scale = Math.max(0, Number.ReducerMin.combineAll(sums))
  if (!globalThis.Number.isFinite(scale)) scale = 0
  let claim = Math.max(0, o.labelHeight - gap)
  // pattern-exception: PAT-04 — whether the flows fit at a scale, for each of the bisection's 40 steps (bench: sankey draw 1.016 with Effect's every and reduce here, 1.009 native, 41 pairs)
  /* oxlint-disable effecttsgo/prefer-effect-array */
  const fits = (s: number) =>
    columns.every((c) =>
      c.reduce((e, i) => e + Math.max((flow[i] ?? 0) * s, claim), (c.length - 1) * gap) <= o.height + 1e-6
    )
  /* oxlint-enable effecttsgo/prefer-effect-array */
  if (claim > 0 && !fits(scale)) {
    if (!fits(0)) claim = 0
    else {
      let low = 0
      for (let k = 0; k < 40; k++) {
        ;[low, scale] = fits((low + scale) / 2)
          ? [(low + scale) / 2, scale]
          : [low, (low + scale) / 2]
      }
      scale = low
    }
  }
  return [scale, claim]
}

/**
 * Each column's nodes stacked from the top, sized by their flow, a thin one centred in its label's room, then the
 * column's spare room shared out between them; each node's margin.
 */
const placeColumns = (
  columns: ReadonlyArray<ReadonlyArray<number>>,
  nodes: ReadonlyArray<Node>,
  flow: ReadonlyArray<number>,
  [scale, claim]: readonly [number, number],
  gap: number,
  height: number
): Array<number> => {
  const margin: Array<number> = []
  for (const c of columns) {
    let y = 0
    for (const i of c) {
      const node = nodes[i]
      if (node === undefined) continue
      node.height = (flow[i] ?? 0) * scale
      margin[i] = Math.max(0, claim - node.height) / 2
      node.y = y + (margin[i] ?? 0)
      y += node.height + 2 * (margin[i] ?? 0) + gap
    }
    const spare = (height - y + gap) / (c.length + 1)
    Array.forEach(c, (i, k) => {
      const node = nodes[i]
      if (node !== undefined) node.y += spare * (k + 1)
    })
  }
  return margin
}

const mid = (net: Net, i: number) => (net.nodes[i]?.y ?? 0) + (net.nodes[i]?.height ?? 0) / 2

/** Bands leave and enter a node in the order of where they go, so they do not cross at it. */
const stack = (net: Net, i: number, outgoing: boolean) => {
  const links = net.links
  const list = (outgoing ? net.out : net.into)[i] ?? []
  list.sort((a, b) =>
    mid(net, (outgoing ? links[a]?.target : links[a]?.source) ?? 0) -
      mid(net, (outgoing ? links[b]?.target : links[b]?.source) ?? 0) || a - b
  )
  let y = 0
  for (const k of list) {
    const t = links[k]?.thickness ?? 0
    ;(outgoing ? net.from : net.to)[k] = y + t / 2
    y += t
  }
}

const stackAll = (net: Net) => {
  for (let i = 0; i < net.n; i++) {
    stack(net, i, true)
    stack(net, i, false)
  }
}

/** Where a node's bands would have it: their other ends' levels weighted by thickness, else its neighbours' middles. */
const aim = (net: Net, node: Node, list: ReadonlyArray<number>, forward: boolean): number => {
  const { nodes, links, from, to } = net
  let [weighted, weight, plain] = [0, 0, 0]
  for (const k of list) {
    const l = links[k]
    if (l === undefined) continue
    const end = forward ? l.source : l.target
    const level = (nodes[end]?.y ?? 0) + (forward ? (from[k] ?? 0) - (to[k] ?? 0) : (to[k] ?? 0) - (from[k] ?? 0))
    ;[weighted, weight, plain] = [
      weighted + level * l.thickness,
      weight + l.thickness,
      plain + mid(net, end) - node.height / 2
    ]
  }
  return weight > 0 ? weighted / weight : plain / list.length
}

/** A column's nodes pushed apart, down from the top and then up from the bottom, each keeping its margins and the gap. */
const spread = (net: Net, column: ReadonlyArray<number>) => {
  const { nodes, margin, gap } = net
  let y = 0
  for (const i of column) {
    const node = nodes[i]
    if (node === undefined) continue
    node.y = Math.max(node.y, y + (margin[i] ?? 0))
    y = node.y + node.height + (margin[i] ?? 0) + gap
  }
  y = net.height
  for (const i of [...column].reverse()) {
    const node = nodes[i]
    if (node === undefined) continue
    node.y = Math.min(node.y, y - node.height - (margin[i] ?? 0))
    y = node.y - (margin[i] ?? 0) - gap
  }
}

/** A column's nodes moved by `pull` toward where their bands would have them, sorted by their middles, then spread. */
const settle = (net: Net, column: Array<number>, pull: number, forward: boolean) => {
  for (const i of column) {
    const node = net.nodes[i]
    const list = (forward ? net.into : net.out)[i] ?? []
    if (node === undefined || list.length === 0) continue
    stack(net, i, !forward)
    node.y += (aim(net, node, list, forward) - node.y) * pull
  }
  column.sort((a, b) => mid(net, a) - mid(net, b) || a - b)
  spread(net, column)
}

export const layout = (
  n: number,
  input: ReadonlyArray<{ readonly source: number; readonly target: number; readonly value: number }>,
  o: Options
): Placed => {
  const links = Array.map(
    input,
    (l): Link => ({ ...l, value: l.value > 0 ? l.value : 0, thickness: 0, sourceY: 0, targetY: 0 })
  )
  const [out, into] = edgesOf(n, links)
  const [depth, order] = depthsOf(n, links, out, into)
  const reach = reachOf(n, links, out, order)
  const layers = Math.max(1, Number.ReducerMax.combineAll(Array.map(depth, Number.increment)))
  const largest = Math.max(0, Number.ReducerMax.combineAll(Array.map(links, (l) => l.value)))
  const unit = largest > 0 ? largest : 1
  const columns: Array<Array<number>> = globalThis.Array.from({ length: layers }, () => [])
  const step = layers > 1 ? (o.width - o.nodeWidth) / (layers - 1) : 0
  const flow: Array<number> = []
  const nodes = Array.map(depth, (d, i): Node => {
    const [ins, outs] = [into[i] ?? [], out[i] ?? []]
    const sources = Array.map(outs, (k) => (depth[links[k]?.target ?? 0] ?? 0) - 1)
    const layer = layerOf(o, layers, [d, reach[i] ?? 0], [ins, outs], sources)
    // In units of the largest flow, so neither a sum near the largest double nor one near the least runs to Infinity.
    const sum = (list: ReadonlyArray<number>, by: number) =>
      Array.reduce(list, 0, (s, k) => s + (links[k]?.value ?? 0) / by)
    flow[i] = Math.max(sum(ins, unit), sum(outs, unit))
    columns[layer]?.push(i)
    return { layer, value: Math.max(sum(ins, 1), sum(outs, 1)), x: layer * step, y: 0, height: 0 }
  })
  const tallest = Math.max(1, Number.ReducerMax.combineAll(Array.map(columns, (c) => c.length)))
  const gap = tallest > 1 ? Math.min(o.nodePadding, o.height / (tallest - 1)) : o.nodePadding
  const [scale, claim] = scaleOf(columns, flow, gap, o)
  for (const l of links) l.thickness = (l.value / unit) * scale
  const margin = placeColumns(columns, nodes, flow, [scale, claim], gap, o.height)
  const net: Net = {
    n,
    nodes,
    links,
    out,
    into,
    from: new globalThis.Array<number>(links.length).fill(0),
    to: new globalThis.Array<number>(links.length).fill(0),
    margin,
    gap,
    height: o.height
  }
  stackAll(net)
  for (let pass = 0; pass < PASSES; pass++) {
    const pull = Math.pow(0.99, pass)
    for (let l = layers - 2; l >= 0; l--) settle(net, columns[l] ?? [], pull, false)
    stackAll(net)
    for (let l = 1; l < layers; l++) settle(net, columns[l] ?? [], pull, true)
    stackAll(net)
  }
  Array.forEach(links, (l, k) => {
    l.sourceY = (nodes[l.source]?.y ?? 0) + (net.from[k] ?? 0)
    l.targetY = (nodes[l.target]?.y ?? 0) + (net.to[k] ?? 0)
  })
  return { nodes, links, layers }
}
