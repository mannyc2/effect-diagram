import type { Point } from "../model/Geometry.ts"
import type { Direction, Near, NearLevel, Ranks, Vertex } from "./Flow.ts"

/**
 * A drawing before, by the index of each node, group and line of the diagram drawn near it: where each node's box
 * and each group's frame had its middle, and the points each line ran through.
 */
export type Points = Readonly<{
  nodes: ReadonlyArray<Point | undefined>
  groups: ReadonlyArray<Point | undefined>
  lines: ReadonlyArray<ReadonlyArray<Point> | undefined>
}>

/** Where a line through points crosses a place along the flow, across it: on the first piece that reaches the place, or the nearest. */
const acrossAt = (line: ReadonlyArray<Point>, isAcross: boolean, at: number): number => {
  let found = Number.NaN
  if (Number.isNaN(at)) return found
  let gap = Infinity
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1]
    const b = line[i]
    if (a === undefined || b === undefined) continue
    const from = isAcross ? a.x : a.y
    const to = isAcross ? b.x : b.y
    const lo = from < to ? from : to
    const hi = from < to ? to : from
    const off = at < lo ? lo - at : at > hi ? at - hi : 0
    if (off >= gap) continue
    gap = off
    const share = from === to ? 0 : Math.max(0, Math.min(1, (at - from) / (to - from)))
    found = isAcross ? a.y + (b.y - a.y) * share : a.x + (b.x - a.x) * share
  }
  return found
}

/** How far along a direction a point stands. */
const alongOf = (point: Point | undefined, reading: Direction): number =>
  point === undefined ? Number.NaN : reading === "right" ? point.x : reading === "left" ? -point.x : reading === "down" ? point.y : -point.y

/** The direction across a way: down across right or left, and right across down or up. */
const acrossOf = (way: Direction): Direction => (way === "right" || way === "left" ? "down" : "right")

type Links = ReadonlyArray<Readonly<{ a: number; b: number; isMain: boolean }>>

const level = (points: Points) => (vertices: ReadonlyArray<Vertex>, links: Links, reading: Direction): NearLevel | undefined => {
  const n = vertices.length, along = new Float64Array(n), acrossDir = acrossOf(reading), across = new Float64Array(n)
  for (let v = 0; v < n; v++) {
    const found = vertices[v]
    const pt = found?.kind === "item" ? (found.ref.kind === "node" ? points.nodes : points.groups)[found.ref.index] : undefined
    along[v] = alongOf(pt, reading); across[v] = alongOf(pt, acrossDir)
  }
  let forward = 0, back = 0, sidePos = 0, sideNeg = 0
  for (const l of links) {
    if (!l.isMain) continue
    const da = (along[l.b] ?? Number.NaN) - (along[l.a] ?? Number.NaN), dc = (across[l.b] ?? Number.NaN) - (across[l.a] ?? Number.NaN)
    if (da > Math.abs(dc) / 2) forward++
    if (-da > Math.abs(dc) / 2) back++
    if (dc > Math.abs(da) / 2) sidePos++
    if (-dc > Math.abs(da) / 2) sideNeg++
  }
  const side = Math.max(sidePos, sideNeg)
  return back > forward || (side > 0 && side >= forward) ? undefined : { turned: turned(n, links, along), ranks: ranks(points) }
}

const turned = (n: number, links: Links, along: Float64Array): ReadonlyArray<boolean> => {
  const out = links.map(() => false)
  if (!links.some((l) => l.isMain && (along[l.a] ?? Number.NaN) > (along[l.b] ?? Number.NaN))) return out
  const adj: Array<Array<number>> = Array.from({ length: n }, () => [])
  for (const l of links) if (l.isMain) adj[l.a]?.push(l.b)
  const index = new Int32Array(n).fill(-1), low = new Int32Array(n), onStack = new Uint8Array(n), scc = new Int32Array(n).fill(-1)
  const stack: Array<number> = []
  let nextIdx = 0, comp = 0
  const visit = (u: number): void => {
    index[u] = low[u] = nextIdx++; stack.push(u); onStack[u] = 1
    for (const w of adj[u] ?? []) {
      if ((index[w] ?? -1) < 0) { visit(w); low[u] = Math.min(low[u] ?? 0, low[w] ?? 0) }
      else if (onStack[w] === 1) low[u] = Math.min(low[u] ?? 0, index[w] ?? 0)
    }
    if (low[u] === index[u]) {
      for (let w = -1; w !== u;) { w = stack.pop() ?? u; onStack[w] = 0; scc[w] = comp }
      comp++
    }
  }
  for (let u = 0; u < n; u++) if ((index[u] ?? -1) < 0) visit(u)
  links.forEach((l, i) => { if (l.isMain && (along[l.a] ?? Number.NaN) > (along[l.b] ?? Number.NaN) && scc[l.a] === scc[l.b]) out[i] = true })
  return out
}

const ranks = (points: Points) => (vertices: ReadonlyArray<Vertex>, rank: ReadonlyArray<number>, top: number, isAcross: boolean): Ranks | undefined => {
  const n = vertices.length
  const was = new Float64Array(n).fill(Number.NaN)
  const sums = new Float64Array(top + 1)
  const counts = new Float64Array(top + 1)
  for (let index = 0; index < n; index++) {
    const vertex = vertices[index]
    if (vertex === undefined || vertex.kind !== "item") continue
    const point = (vertex.ref.kind === "node" ? points.nodes : points.groups)[vertex.ref.index]
    if (point === undefined) continue
    was[index] = isAcross ? point.y : point.x
    const at = rank[index] ?? 0
    sums[at] = (sums[at] ?? 0) + (isAcross ? point.x : point.y)
    counts[at] = (counts[at] ?? 0) + 1
  }
  const standing = (at: number): number => (sums[at] ?? 0) / (counts[at] ?? 1)
  const alongAt = (at: number): number => {
    let before = at, after = at
    while (before >= 0 && counts[before] === 0) before--
    while (after <= top && counts[after] === 0) after++
    if (before < 0 || after > top) return before >= 0 ? standing(before) : after <= top ? standing(after) : Number.NaN
    return before === after ? standing(at) : standing(before) + ((standing(after) - standing(before)) * (at - before)) / (after - before)
  }
  const byRank: Array<Array<number>> = Array.from({ length: top + 1 }, () => [])
  let anyKept = false
  for (let i = 0; i < n; i++) {
    const v = vertices[i]
    if (v?.kind === "dummy") {
      const line = points.lines[v.edge]
      if (line !== undefined) was[i] = acrossAt(line, isAcross, alongAt(rank[i] ?? 0))
    }
    if (!Number.isNaN(was[i] ?? Number.NaN)) { anyKept = true; byRank[rank[i] ?? 0]?.push(i) }
  }
  if (!anyKept) return undefined
  const rankOrd = new Int32Array(n), rankMax = new Int32Array(top + 1)
  let maxRankSize = 0
  byRank.forEach((list, r) => {
    if (list.length === 0) return
    list.sort((a, b) => (was[a] ?? 0) - (was[b] ?? 0))
    let ord = 0, prev = Number.NaN
    list.forEach((v, i) => {
      const w = was[v] ?? 0
      if (i === 0 || w !== prev) { ord++; prev = w }
      rankOrd[v] = ord
    })
    rankMax[r] = ord
    if (ord > maxRankSize) maxRankSize = ord
  })
  const bit = new Int32Array(maxRankSize + 2)
  const countLayer = (buf: ReadonlyArray<number> | Int32Array, ls: number, le: number, maxOrd: number): number => {
    if (maxOrd <= 1 || le - ls <= 1) return 0
    bit.fill(0, 1, maxOrd + 1)
    let inserted = 0, inv = 0
    for (let i = ls; i < le; i++) {
      const ord = rankOrd[buf[i] ?? 0] ?? 0
      if (ord === 0) continue
      if (inserted > 0) {
        let leq = 0
        for (let p = ord; p > 0; p &= p - 1) leq += bit[p] ?? 0
        inv += inserted - leq
      }
      for (let p = ord; p <= maxOrd; p += p & -p) bit[p] = (bit[p] ?? 0) + 1
      inserted++
    }
    return inv
  }
  const isKept = (vertex: number): boolean => (rankOrd[vertex] ?? 0) > 0
  return {
    away: (order) => order.reduce((t, layer, r) => t + countLayer(layer, 0, layer.length, rankMax[r] ?? 0), 0),
    awayFlat: (buf, layerStart, layerCount) => {
      let total = 0
      for (let r = 0; r < layerCount; r++) total += countLayer(buf, layerStart[r] ?? 0, layerStart[r + 1] ?? 0, rankMax[r] ?? 0)
      return total
    },
    kept: (order) =>
      order.map((layer) => {
        const placed = layer.filter(isKept).sort((a, b) => (was[a] ?? 0) - (was[b] ?? 0))
        let next = 0
        return layer.map((vertex) => (isKept(vertex) ? (placed[next++] ?? vertex) : vertex))
      })
  }
}

/** A drawing before as a flow reads it to draw near it, from where its boxes, frames and lines stood. */
export const of = (points: Points): Near => ({ level: level(points) })
