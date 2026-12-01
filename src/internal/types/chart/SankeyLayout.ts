/**
 * Where a Sankey diagram's nodes and bands go: nodes in columns by their distance from a source, sized by
 * their flow, each column then settled next to its neighbours so the bands cross less.
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/sankey/layout.ts), Copyright (c) 2026 kepano, MIT License;
 * the licence's text is in test/corpus/LICENSE-pele.
 */
export type Alignment = "justify" | "left" | "right" | "center"

/** The graph to lay out: how many nodes, and each band by the indexes of its ends. */
export interface Graph {
  count: number
  links: ReadonlyArray<{ source: number; target: number; value: number }>
}

export interface LayoutOptions {
  width: number
  height: number
  nodeWidth: number
  nodePadding: number
  // Height of a label line; thin nodes are kept at least this far apart where there is room.
  labelHeight: number
  alignment: Alignment
}

export interface PlacedNode {
  layer: number
  // Total flow through the node, in the diagram's units.
  value: number
  x: number
  y: number
  height: number
}

export interface PlacedLink {
  source: number
  target: number
  value: number
  thickness: number
  // Vertical centers of the band where it leaves its source and where it enters its target.
  sourceY: number
  targetY: number
}

export interface SankeyLayout {
  nodes: Array<PlacedNode>
  links: Array<PlacedLink>
}

const PASSES = 6

const num = (values: Int32Array | Float64Array, index: number): number => values[index] ?? 0

// Most nodes have a handful of bands, and the built-in sort is slow to start on short lists.
function sort(list: Array<number>, compare: (a: number, b: number) => number): void {
  if (list.length > 8) {
    list.sort(compare)
    return
  }
  for (let i = 1; i < list.length; i++) {
    const item = list[i]
    if (item === undefined) continue
    let j = i - 1
    while (j >= 0) {
      const prev = list[j]
      if (prev === undefined || compare(prev, item) <= 0) break
      list[j + 1] = prev
      j--
    }
    list[j + 1] = item
  }
}

const computeDepthAndReach = (
  n: number,
  links: Array<PlacedLink>,
  outgoing: ReadonlyArray<ReadonlyArray<number>>,
  incoming: ReadonlyArray<ReadonlyArray<number>>
) => {
  // Longest distance from a source, in topological order; what is left over lies on a cycle.
  const depth = new Int32Array(n)
  const pending = new Int32Array(n)
  const order: Array<number> = []
  for (let i = 0; i < n; i++) {
    const deg = incoming[i]?.length ?? 0
    pending[i] = deg
    if (deg === 0) order.push(i)
  }
  for (let q = 0; q < order.length; q++) {
    const i = order[q]
    if (i === undefined) continue
    const nextDepth = num(depth, i) + 1
    for (const k of outgoing[i] ?? []) {
      const link = links[k]
      if (link === undefined) continue
      const t = link.target
      if (num(depth, t) < nextDepth) depth[t] = nextDepth
      const rem = num(pending, t) - 1
      pending[t] = rem
      if (rem === 0) order.push(t)
    }
  }
  if (order.length < n) {
    // What is left over lies on a loop or after one. A band into it has nothing to say about a column, so it is
    // left at no thickness, and `check` is what tells the author.
    for (const link of links) if (num(pending, link.target) > 0) link.value = 0
  }
  let layers = 1
  for (let i = 0; i < n; i++) if (num(depth, i) + 1 > layers) layers = num(depth, i) + 1
  const reach = new Int32Array(n)
  for (let q = order.length - 1; q >= 0; q--) {
    const i = order[q]
    if (i === undefined) continue
    for (const k of outgoing[i] ?? []) {
      const link = links[k]
      if (link === undefined) continue
      const candidate = num(reach, link.target) + 1
      if (num(reach, i) < candidate) reach[i] = candidate
    }
  }
  return { depth, reach, layers }
}

const relaxSankey = (
  n: number,
  layers: number,
  columns: ReadonlyArray<Array<number>>,
  nodes: ReadonlyArray<PlacedNode>,
  links: ReadonlyArray<PlacedLink>,
  outgoing: ReadonlyArray<Array<number>>,
  incoming: ReadonlyArray<Array<number>>,
  margin: Float64Array,
  gap: number,
  height: number
): void => {
  const center = (i: number): number => {
    const node = nodes[i]
    return node === undefined ? 0 : node.y + node.height / 2
  }
  // Bands leave and enter a node in the order of where they go, so they do not cross at it.
  // These are the offsets of each band's middle from the top of the node at either end.
  const sourceOffset = new Float64Array(links.length)
  const targetOffset = new Float64Array(links.length)
  const byTarget = (a: number, b: number): number => center(links[a]?.target ?? 0) - center(links[b]?.target ?? 0) || a - b
  const bySource = (a: number, b: number): number => center(links[a]?.source ?? 0) - center(links[b]?.source ?? 0) || a - b
  const byCenter = (a: number, b: number): number => center(a) - center(b) || a - b
  const stackOut = (i: number): void => {
    const list = outgoing[i]
    if (list === undefined) return
    let y = 0
    sort(list, byTarget)
    for (const k of list) {
      const thickness = links[k]?.thickness ?? 0
      sourceOffset[k] = y + thickness / 2
      y += thickness
    }
  }
  const stackIn = (i: number): void => {
    const list = incoming[i]
    if (list === undefined) return
    let y = 0
    sort(list, bySource)
    for (const k of list) {
      const thickness = links[k]?.thickness ?? 0
      targetOffset[k] = y + thickness / 2
      y += thickness
    }
  }
  const stackAll = (): void => {
    for (let i = 0; i < n; i++) {
      stackOut(i)
      stackIn(i)
    }
  }
  // Moves each node of a column towards where its bands would run level, then restores the
  // order and the gaps. `forward` looks at the bands coming in, otherwise at those going out.
  const settle = (column: Array<number>, pull: number, forward: boolean): void => {
    for (const i of column) {
      const node = nodes[i]
      const list = forward ? incoming[i] : outgoing[i]
      if (node === undefined || list === undefined || list.length === 0) continue
      if (forward) stackIn(i)
      else stackOut(i)
      let weighted = 0
      let weight = 0
      let plain = 0
      for (const k of list) {
        const link = links[k]
        if (link === undefined) continue
        const end = forward ? link.source : link.target
        const endY = nodes[end]?.y ?? 0
        const level = forward
          ? endY + num(sourceOffset, k) - num(targetOffset, k)
          : endY + num(targetOffset, k) - num(sourceOffset, k)
        weighted += level * link.thickness
        weight += link.thickness
        plain += center(end) - node.height / 2
      }
      const wanted = weight > 0 ? weighted / weight : plain / list.length
      node.y += (wanted - node.y) * pull
    }
    sort(column, byCenter)
    let y = 0
    for (const i of column) {
      const node = nodes[i]
      if (node === undefined) continue
      const m = num(margin, i)
      if (node.y - m < y) node.y = y + m
      y = node.y + node.height + m + gap
    }
    y = height
    for (let k = column.length - 1; k >= 0; k--) {
      const i = column[k]
      if (i === undefined) continue
      const node = nodes[i]
      if (node === undefined) continue
      const m = num(margin, i)
      if (node.y + node.height + m > y) node.y = y - node.height - m
      y = node.y - m - gap
    }
  }

  stackAll()
  for (let pass = 0; pass < PASSES; pass++) {
    const pull = Math.pow(0.99, pass)
    for (let l = layers - 2; l >= 0; l--) {
      const column = columns[l]
      if (column !== undefined) settle(column, pull, false)
    }
    stackAll()
    for (let l = 1; l < layers; l++) {
      const column = columns[l]
      if (column !== undefined) settle(column, pull, true)
    }
    stackAll()
  }
  for (let k = 0; k < links.length; k++) {
    const link = links[k]
    if (link === undefined) continue
    link.sourceY = (nodes[link.source]?.y ?? 0) + num(sourceOffset, k)
    link.targetY = (nodes[link.target]?.y ?? 0) + num(targetOffset, k)
  }
}

// Places nodes in columns by their distance from a source, sizes them by their flow, and
// then lets each column settle next to its neighbours so that the bands cross less.
export function layoutSankey(graph: Graph, options: LayoutOptions): SankeyLayout {
  const n = graph.count
  const links: Array<PlacedLink> = graph.links.map((link) => ({
    source: link.source,
    target: link.target,
    value: Number.isFinite(link.value) && link.value > 0 ? link.value : 0,
    thickness: 0,
    sourceY: 0,
    targetY: 0
  }))
  const outgoing: Array<Array<number>> = Array.from({ length: n }, () => [])
  const incoming: Array<Array<number>> = Array.from({ length: n }, () => [])
  links.forEach((link, k) => {
    outgoing[link.source]?.push(k)
    incoming[link.target]?.push(k)
  })

  const { depth, reach, layers } = computeDepthAndReach(n, links, outgoing, incoming)

  // Flows are scaled to the largest one, so that sums of huge values stay finite.
  let largest = 0
  for (const link of links) if (link.value > largest) largest = link.value
  const unit = largest > 0 ? 1 / largest : 0

  const nodes: Array<PlacedNode> = []
  const flow = new Float64Array(n)
  const columns: Array<Array<number>> = Array.from({ length: layers }, () => [])
  const step = layers > 1 ? (options.width - options.nodeWidth) / (layers - 1) : 0
  for (let i = 0; i < n; i++) {
    const outList = outgoing[i] ?? []
    const inList = incoming[i] ?? []
    let layer: number
    if (options.alignment === "left") {
      layer = num(depth, i)
    } else if (options.alignment === "right") {
      layer = layers - 1 - num(reach, i)
    } else if (options.alignment === "center") {
      layer = num(depth, i)
      if (inList.length === 0 && outList.length > 0) {
        layer = layers
        for (const k of outList) {
          const link = links[k]
          if (link !== undefined && num(depth, link.target) - 1 < layer) layer = num(depth, link.target) - 1
        }
      }
    } else {
      layer = outList.length > 0 ? num(depth, i) : layers - 1
    }
    let into = 0
    let out = 0
    let value = 0
    let valueOut = 0
    for (const k of inList) {
      const link = links[k]
      if (link === undefined) continue
      into += link.value * unit
      value += link.value
    }
    for (const k of outList) {
      const link = links[k]
      if (link === undefined) continue
      out += link.value * unit
      valueOut += link.value
    }
    flow[i] = Math.max(into, out)
    nodes.push({ layer, value: Math.max(value, valueOut), x: layer * step, y: 0, height: 0 })
    columns[layer]?.push(i)
  }

  let tallest = 1
  for (const column of columns) if (column.length > tallest) tallest = column.length
  const gap = tallest > 1 ? Math.min(options.nodePadding, options.height / (tallest - 1)) : options.nodePadding
  let scale = Infinity
  for (const column of columns) {
    let sum = 0
    for (const i of column) sum += num(flow, i)
    if (sum > 0) scale = Math.min(scale, (options.height - (column.length - 1) * gap) / sum)
  }
  if (!Number.isFinite(scale) || scale < 0) scale = 0

  // A thin node still needs room for its label. Where every column can afford it, each node
  // claims at least a label's height, and the flows are scaled down to make that fit.
  let claim = Math.max(0, options.labelHeight - gap)
  const fits = (s: number): boolean => {
    for (const column of columns) {
      let extent = (column.length - 1) * gap
      for (const i of column) extent += Math.max(num(flow, i) * s, claim)
      if (extent > options.height + 1e-6) return false
    }
    return true
  }
  if (claim > 0 && !fits(scale)) {
    if (fits(0)) {
      let low = 0
      for (let k = 0; k < 40; k++) {
        const mid = (low + scale) / 2
        if (fits(mid)) low = mid
        else scale = mid
      }
      scale = low
    } else {
      claim = 0
    }
  }

  // The room a node keeps clear above and below itself.
  const margin = new Float64Array(n)
  for (const link of links) link.thickness = link.value * unit * scale
  for (const column of columns) {
    let y = 0
    for (const i of column) {
      const node = nodes[i]
      if (node === undefined) continue
      node.height = num(flow, i) * scale
      const m = Math.max(0, claim - node.height) / 2
      margin[i] = m
      node.y = y + m
      y += node.height + 2 * m + gap
    }
    // Spare room is shared out between the nodes of a column.
    const spare = (options.height - y + gap) / (column.length + 1)
    column.forEach((i, k) => {
      const node = nodes[i]
      if (node !== undefined) node.y += spare * (k + 1)
    })
  }

  relaxSankey(n, layers, columns, nodes, links, outgoing, incoming, margin, gap, options.height)
  return { nodes, links }
}
