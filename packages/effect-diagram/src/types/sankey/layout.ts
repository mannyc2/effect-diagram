/**
 * Where a Sankey diagram's nodes and bands go, plain: nodes in columns by their distance from a source, sized by their
 * flow, then each column settled next to its neighbours (six passes each way) so the bands cross less. Today's
 * placer, from Pele 1.13.0 (src/diagrams/sankey/layout.ts), Copyright (c) 2026 kepano, MIT License; the licence's
 * text is in test/corpus/LICENSE-pele.
 *
 * @since 1.0.0
 */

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

export const layout = (
  n: number,
  input: ReadonlyArray<{ readonly source: number; readonly target: number; readonly value: number }>,
  o: Options
): Placed => {
  const links = input.map((l) => ({ ...l, value: l.value > 0 ? l.value : 0, thickness: 0, sourceY: 0, targetY: 0 }))
  const out: Array<Array<number>> = Array.from({ length: n }, () => [])
  const into: Array<Array<number>> = Array.from({ length: n }, () => [])
  links.forEach((l, k) => {
    out[l.source]?.push(k)
    into[l.target]?.push(k)
  })
  // The longest distance from a source, in topological order; what is left lies on or after a loop.
  const [depth, reach, pending] = [
    new Array<number>(n).fill(0),
    new Array<number>(n).fill(0),
    into.map((l) => l.length)
  ]
  const order = pending.flatMap((d, i) => (d === 0 ? [i] : []))
  for (let q = 0; q < order.length; q++) {
    const i = order[q] ?? 0
    for (const k of out[i] ?? []) {
      const t = links[k]?.target ?? 0
      depth[t] = Math.max(depth[t] ?? 0, (depth[i] ?? 0) + 1)
      if ((pending[t] = (pending[t] ?? 0) - 1) === 0) order.push(t)
    }
  }
  for (const l of links) if ((pending[l.target] ?? 0) > 0) l.value = 0
  for (let q = order.length - 1; q >= 0; q--) {
    const i = order[q] ?? 0
    for (const k of out[i] ?? []) reach[i] = Math.max(reach[i] ?? 0, (reach[links[k]?.target ?? 0] ?? 0) + 1)
  }
  const layers = Math.max(1, ...depth.map((d) => d + 1))
  const largest = Math.max(0, ...links.map((l) => l.value))
  const unit = largest > 0 ? largest : 1
  const columns: Array<Array<number>> = Array.from({ length: layers }, () => [])
  const step = layers > 1 ? (o.width - o.nodeWidth) / (layers - 1) : 0
  const flow: Array<number> = []
  const nodes = depth.map((d, i) => {
    const [ins, outs] = [into[i] ?? [], out[i] ?? []]
    const sources = outs.map((k) => (depth[links[k]?.target ?? 0] ?? 0) - 1)
    const layer = o.alignment === "left"
      ? d
      : o.alignment === "right"
      ? layers - 1 - (reach[i] ?? 0)
      : o.alignment === "center"
      ? ins.length === 0 && outs.length > 0 ? Math.min(layers, ...sources) : d
      : outs.length > 0
      ? d
      : layers - 1
    // In units of the largest flow, so neither a sum near the largest double nor one near the least runs to Infinity.
    const sum = (list: ReadonlyArray<number>, by: number) => list.reduce((s, k) => s + (links[k]?.value ?? 0) / by, 0)
    flow[i] = Math.max(sum(ins, unit), sum(outs, unit))
    columns[layer]?.push(i)
    return { layer, value: Math.max(sum(ins, 1), sum(outs, 1)), x: layer * step, y: 0, height: 0 }
  })
  const tallest = Math.max(1, ...columns.map((c) => c.length))
  const gap = tallest > 1 ? Math.min(o.nodePadding, o.height / (tallest - 1)) : o.nodePadding
  const sums = columns.flatMap((c) => {
    const s = c.reduce((t, i) => t + (flow[i] ?? 0), 0)
    return s > 0 ? [(o.height - (c.length - 1) * gap) / s] : []
  })
  let scale = Math.max(0, Math.min(...sums))
  if (!Number.isFinite(scale)) scale = 0
  // A thin node keeps room for its label where every column can afford it; the flows shrink to make that fit.
  let claim = Math.max(0, o.labelHeight - gap)
  const fits = (s: number) =>
    columns.every((c) =>
      c.reduce((e, i) => e + Math.max((flow[i] ?? 0) * s, claim), (c.length - 1) * gap) <= o.height + 1e-6
    )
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
  const margin: Array<number> = []
  for (const l of links) l.thickness = (l.value / unit) * scale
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
    const spare = (o.height - y + gap) / (c.length + 1)
    c.forEach((i, k) => void (nodes[i] !== undefined && (nodes[i].y += spare * (k + 1))))
  }
  // Bands leave and enter a node in the order of where they go, so they do not cross at it.
  const [from, to] = [new Array<number>(links.length).fill(0), new Array<number>(links.length).fill(0)]
  const mid = (i: number) => (nodes[i]?.y ?? 0) + (nodes[i]?.height ?? 0) / 2
  const stack = (i: number, outgoing: boolean) => {
    const list = (outgoing ? out : into)[i] ?? []
    list.sort((a, b) =>
      mid((outgoing ? links[a]?.target : links[a]?.source) ?? 0) -
        mid((outgoing ? links[b]?.target : links[b]?.source) ?? 0) || a - b
    )
    let y = 0
    for (const k of list) {
      const t = links[k]?.thickness ?? 0
      ;(outgoing ? from : to)[k] = y + t / 2
      y += t
    }
  }
  const stackAll = () => {
    for (let i = 0; i < n; i++) {
      stack(i, true)
      stack(i, false)
    }
  }
  const settle = (column: Array<number>, pull: number, forward: boolean) => {
    for (const i of column) {
      const node = nodes[i]
      const list = (forward ? into : out)[i] ?? []
      if (node === undefined || list.length === 0) continue
      stack(i, !forward)
      let [weighted, weight, plain] = [0, 0, 0]
      for (const k of list) {
        const l = links[k]
        if (l === undefined) continue
        const end = forward ? l.source : l.target
        const level = (nodes[end]?.y ?? 0) + (forward ? (from[k] ?? 0) - (to[k] ?? 0) : (to[k] ?? 0) - (from[k] ?? 0))
        ;[weighted, weight, plain] = [
          weighted + level * l.thickness,
          weight + l.thickness,
          plain + mid(end) - node.height / 2
        ]
      }
      node.y += ((weight > 0 ? weighted / weight : plain / list.length) - node.y) * pull
    }
    column.sort((a, b) => mid(a) - mid(b) || a - b)
    let y = 0
    for (const i of column) {
      const node = nodes[i]
      if (node === undefined) continue
      node.y = Math.max(node.y, y + (margin[i] ?? 0))
      y = node.y + node.height + (margin[i] ?? 0) + gap
    }
    y = o.height
    for (const i of [...column].reverse()) {
      const node = nodes[i]
      if (node === undefined) continue
      node.y = Math.min(node.y, y - node.height - (margin[i] ?? 0))
      y = node.y - (margin[i] ?? 0) - gap
    }
  }
  stackAll()
  for (let pass = 0; pass < PASSES; pass++) {
    const pull = Math.pow(0.99, pass)
    for (let l = layers - 2; l >= 0; l--) settle(columns[l] ?? [], pull, false)
    stackAll()
    for (let l = 1; l < layers; l++) settle(columns[l] ?? [], pull, true)
    stackAll()
  }
  links.forEach((l, k) => {
    l.sourceY = (nodes[l.source]?.y ?? 0) + (from[k] ?? 0)
    l.targetY = (nodes[l.target]?.y ?? 0) + (to[k] ?? 0)
  })
  return { nodes, links, layers }
}
