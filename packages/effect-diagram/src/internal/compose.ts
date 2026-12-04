/**
 * The plain half of `Layout`: the composer (groups laid out on their own, each in its own direction and by its own
 * engine, deepest first, then placed in its parent as one sized part), the built-in engines run through it, routes
 * round other parts for lines between groups, routes for lines a custom engine leaves out, the rules a custom engine
 * says it honours checked, and `pick`, `best` and `quality`. No Schema and no Effect, so a page that only draws loads
 * neither.
 */
import { grid as gridFlat } from "../engines/grid.ts"
import { layered as layeredFlat } from "../engines/layered.ts"
import { manual as manualFlat } from "../engines/manual.ts"
import { radial as radialFlat } from "../engines/radial.ts"
import { rail as railFlat } from "../engines/rail.ts"
import { stress as stressFlat } from "../engines/stress.ts"
import { tree as treeFlat } from "../engines/tree.ts"
import type * as Layout from "../Layout.ts"
import type * as Problem from "../Problem.ts"
import { nearest } from "./keys.ts"
import {
  type Box,
  type End,
  facing,
  indexOf,
  link,
  misaligned,
  NONE,
  sizes,
  straight,
  targetIds,
  withRoutes
} from "./place.ts"
import * as Run from "./run.ts"

type Rule = Layout.Rule
type Graph = Layout.Graph
type Placed = Layout.Placed
type Engine = Layout.Engine
type Tag = Layout.Tag
type GroupRule = Extract<Rule, { readonly _tag: "Group" }>
/** A box as its corners: x0, y0, x1, y1. */
type Box4 = readonly [number, number, number, number]

/** What a line may not cross: the obstacles overlapping a rectangle, and whether a point is inside one. */
interface Obstacles {
  readonly rect: (x0: number, y0: number, x1: number, y1: number) => Array<Box4>
  readonly point: (x: number, y: number) => boolean
  /** The largest area `rect` answers cheaply (every area, for a plain scan). */
  readonly small: number
}

/** A point of a cubic segment starting at `i - 2` (t in 0..1). */
const bezier = (r: Float64Array, i: number, t: number, axis: number): number => {
  const v = 1 - t
  const a = i + axis
  return v * v * v * (r[a - 2] ?? 0) + 3 * v * v * t * (r[a] ?? 0) + 3 * v * t * t * (r[a + 2] ?? 0) +
    t * t * t * (r[a + 4] ?? 0)
}

/** No box: what an index past the end reads as, inside nothing. */
const NO_BOX: Box4 = [0, 0, 0, 0]

/** Whether a route (a chain of cubics) passes through an obstacle (each 2 px in from its borders). */
const throughBoxes = (route: Float64Array, query: Obstacles): boolean => {
  // A cubic lies inside its control points' box. When that box is small, the few obstacles overlapping it are
  // found once and the curve is sampled against those only (none, mostly); else each sample asks the grid.
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
  for (let i = 0; i + 1 < route.length; i += 2) {
    x0 = Math.min(x0, route[i] ?? 0)
    x1 = Math.max(x1, route[i] ?? 0)
    y0 = Math.min(y0, route[i + 1] ?? 0)
    y1 = Math.max(y1, route[i + 1] ?? 0)
  }
  const near = (x1 - x0) * (y1 - y0) <= query.small ? query.rect(x0, y0, x1, y1) : undefined
  if (near !== undefined && near.length === 0) return false
  for (let i = 2; i + 5 < route.length; i += 6) {
    for (let s = 1; s < 24; s++) {
      const x = bezier(route, i, s / 24, 0)
      const y = bezier(route, i, s / 24, 1)
      if (near === undefined) {
        if (query.point(x, y)) return true
        continue
      }
      for (let j = 0; j < near.length; j++) if (inside(near[j] ?? NO_BOX, x, y)) return true
    }
  }
  return false
}

const inside = (b: Box4, x: number, y: number): boolean => x > b[0] + 2 && x < b[2] - 2 && y > b[1] + 2 && y < b[3] - 2

/** A polyline as a chain of cubics: straight runs, corners rounded with `radius`. */
const rounded = (pts: ReadonlyArray<readonly [number, number]>, radius: number): Float64Array => {
  let [cx, cy] = pts[0] ?? [0, 0]
  const out: Array<number> = [cx, cy]
  const line = (x: number, y: number) => {
    out.push(cx + (x - cx) / 3, cy + (y - cy) / 3, cx + (2 * (x - cx)) / 3, cy + (2 * (y - cy)) / 3, x, y)
    ;[cx, cy] = [x, y]
  }
  for (let i = 1; i < pts.length; i++) {
    const [px, py] = pts[i] ?? [0, 0]
    const next = pts[i + 1]
    if (next === undefined) {
      line(px, py)
      break
    }
    const l0 = Math.hypot(px - cx, py - cy)
    const l1 = Math.hypot(next[0] - px, next[1] - py)
    if (l0 < 1e-9 || l1 < 1e-9) continue
    const [d0x, d0y, d1x, d1y] = [(px - cx) / l0, (py - cy) / l0, (next[0] - px) / l1, (next[1] - py) / l1]
    const r = Math.min(radius, l0 / 2, l1 / 2)
    line(px - d0x * r, py - d0y * r)
    const [qx, qy] = [px + d1x * r, py + d1y * r]
    out.push(cx + d0x * r * 0.55, cy + d0y * r * 0.55, qx - d1x * r * 0.55, qy - d1y * r * 0.55, qx, qy)
    ;[cx, cy] = [qx, qy]
  }
  return Float64Array.from(out)
}

/** A bracket detour: the side across the flow (s), the channel (u), each end's side (start, end) and leg (v0, v1). */
interface Detour {
  /** The boxes it must stay clear of. */
  readonly blocks: Obstacles
  readonly tb: boolean
  readonly s: number
  readonly u: number
  readonly start: number
  readonly end: number
  v0: number
  v1: number
}

/**
 * A detour for a line whose direct curve crosses other parts: it leaves `a` from the side across the flow, runs
 * along the flow in a channel clear of every box, and enters `b` from the same side, like a bracket. Both sides
 * are tried and the shorter clear one is kept; undefined when neither is clear (the direct curve stays). A channel
 * below `min` is not taken, and `past` gives the channel clear of other lines' (`u` itself when none is in the way).
 */
const bracket = (
  a: Box,
  b: Box,
  dir: Layout.Direction,
  query: Obstacles,
  gap: number,
  min = -Infinity,
  past?: (tb: boolean, s: number, u: number, lo: number, hi: number) => number
): Detour | undefined => {
  const tb = dir === "TB" || dir === "BT"
  // Across the flow is u: x for TB and BT, y for LR and RL. A box's span across, and its centre along.
  const lo = (bx: Box) => (tb ? bx[0] - bx[2] / 2 : bx[1] - bx[3] / 2)
  const hi = (bx: Box) => (tb ? bx[0] + bx[2] / 2 : bx[1] + bx[3] / 2)
  const mid = (bx: Box) => (tb ? bx[1] : bx[0])
  const rect = (u0: number, u1: number, v0: number, v1: number) =>
    tb ? query.rect(Math.min(u0, u1), v0, Math.max(u0, u1), v1) : query.rect(v0, Math.min(u0, u1), v1, Math.max(u0, u1))
  // A leg may slide along its box's side (a caption beside it, often) before the side counts as blocked: the
  // first slot (v, v + 4, v - 4, v + 8, ... up to 0.35 of the side) whose leg, from the box side `from` across to
  // the channel `u`, crosses nothing. The boxes in reach of any slot are found once, then each slot is tried.
  const leg = (bx: Box, from: number, u: number): number | undefined => {
    const len = tb ? bx[3] : bx[2]
    const m = mid(bx)
    const near = rect(from, u, m - len * 0.35 - 1, m + len * 0.35 + 1)
    const l = Math.min(from, u)
    const h = Math.max(from, u)
    const clearAt = (v: number): boolean => {
      for (let i = 0; i < near.length; i++) {
        const o = near[i] ?? NO_BOX
        const hit = tb
          ? l < o[2] - 2 && h > o[0] + 2 && v < o[3] - 2 && v > o[1] + 2
          : v < o[2] - 2 && v > o[0] + 2 && l < o[3] - 2 && h > o[1] + 2
        if (hit) return false
      }
      return true
    }
    if (clearAt(m)) return m
    for (let d = 4; d <= len * 0.35; d += 4) {
      if (clearAt(m + d)) return m + d
      if (clearAt(m - d)) return m - d
    }
    return undefined
  }
  let best: (Detour & { readonly cost: number }) | undefined
  for (let s = -1; s <= 1; s += 2) {
    const start = s < 0 ? lo(a) : hi(a)
    const end = s < 0 ? lo(b) : hi(b)
    let u = s < 0 ? Math.min(start, end) - gap : Math.max(start, end) + gap
    let v0 = mid(a)
    let v1 = mid(b)
    let clear = false
    for (let tries = 0; tries < 24 && !clear; tries++) {
      const legA = leg(a, start, u)
      const legB = leg(b, end, u)
      // A box on the way out of a or into b cannot be passed by moving the channel: this side is blocked.
      if (legA === undefined || legB === undefined) break
      v0 = legA
      v1 = legB
      const hit = rect(u, u, Math.min(v0, v1), Math.max(v0, v1))
      clear = hit.length === 0
      for (let i = 0; i < hit.length; i++) {
        const bx = hit[i] ?? NO_BOX
        u = s < 0
          ? Math.min(u, (tb ? bx[0] : bx[1]) - gap)
          : Math.max(u, (tb ? bx[2] : bx[3]) + gap)
      }
      const free = clear && past !== undefined ? past(tb, s, u, Math.min(v0, v1), Math.max(v0, v1)) : u
      if (free !== u) [u, clear] = [free, false]
    }
    const cost = Math.abs(u - start) + Math.abs(u - end)
    if (clear && u >= min && (best === undefined || cost < best.cost)) {
      best = { blocks: query, tb, s, u, start, end, v0, v1, cost }
    }
  }
  return best
}

/** The detour's corners, from `a` to `b`. */
const corners = (d: Detour): Array<readonly [number, number]> => {
  const at = (u: number, v: number): readonly [number, number] => (d.tb ? [u, v] : [v, u])
  return [at(d.start, d.v0), at(d.u, d.v0), at(d.u, d.v1), at(d.end, d.v1)]
}

/** Whether the stretch from (u0, v0) to (u1, v1) of a detour (u across the flow) crosses none of its boxes. */
const clearSpan = (d: Detour, u0: number, v0: number, u1: number, v1: number): boolean => {
  const lu = Math.min(u0, u1)
  const hu = Math.max(u0, u1)
  const lv = Math.min(v0, v1)
  const hv = Math.max(v0, v1)
  return (d.tb ? d.blocks.rect(lu, lv, hu, hv) : d.blocks.rect(lv, lu, hv, hu)).length === 0
}

/** Whether a detour's three legs stay clear of its boxes. */
const clearDetour = (d: Detour): boolean =>
  clearSpan(d, d.start, d.v0, d.u, d.v0) && clearSpan(d, d.u, d.v0, d.u, d.v1) && clearSpan(d, d.u, d.v1, d.end, d.v1)

interface Leg {
  readonly d: Detour
  readonly atStart: boolean
  readonly length: number
}

/**
 * Legs that meet one side of one box are spread along it so the brackets nest instead of crossing: legs whose
 * channel runs toward lower positions come first, the shallowest first, then those running toward higher
 * positions, the deepest first.
 */
const spreadLegs = (legs: ReadonlyArray<Leg>) => {
  const pos = (l: Leg) => (l.atStart ? l.d.v0 : l.d.v1)
  const runs = (l: Leg) => Math.sign((l.atStart ? l.d.v1 : l.d.v0) - pos(l)) || 1
  const depth = (l: Leg) => Math.abs(l.d.u - (l.atStart ? l.d.start : l.d.end))
  const order = [...legs].sort((p, q) => runs(p) - runs(q) || (runs(p) < 0 ? depth(p) - depth(q) : depth(q) - depth(p)))
  const n = order.length
  const length = legs[0]?.length ?? 0
  const step = Math.min(16, (length * 0.6) / Math.max(1, n - 1))
  const centre = legs[0] === undefined ? 0 : pos(legs[0])
  const set = (l: Leg, v: number) => (l.atStart ? (l.d.v0 = v) : (l.d.v1 = v))
  const before = order.map(pos)
  // The spread slides along the side until no leg crosses a box (a caption beside the box, often).
  const room = Math.max(0, length * 0.35 - ((n - 1) / 2) * step)
  for (let shift = 0; shift <= room; shift += 4) {
    for (const sh of shift === 0 ? [0] : [shift, -shift]) {
      order.forEach((l, i) => set(l, centre + sh + (i - (n - 1) / 2) * step))
      if (order.every((l) => clearDetour(l.d))) return
    }
  }
  // No clear spread: the legs stay where each found room, sharing a point rather than crossing a part.
  order.forEach((l, i) => set(l, before[i] ?? 0))
}

/** The flat engine behind each composed one. */
const flatOf = /*#__PURE__*/ new WeakMap<Engine, Engine>()
const flat = (e: Engine): Engine => flatOf.get(e) ?? e
/** Engines whose placements need no checking: they route every line and report what they miss themselves. */
const trusted = /*#__PURE__*/ new WeakSet<Engine>()
/** Engines that box groups themselves: they get the whole graph, unless a `Group` rule asks for another engine or gap. */
const whole = /*#__PURE__*/ new WeakSet<Engine>()
/** The built-in engines a page holds, each listed as it is made: a page that never names one never loads it. */
const held: Array<Engine> = []

/** Rules the composer and the drawing honour for every engine: sizes are applied before layout, nudges after. */
const ALWAYS: ReadonlyArray<Tag> = ["Size", "Nudge"]

/** A rule the engine does not honour, with a fix naming an available engine that does. */
export const unhonored = (
  rule: Rule,
  at: string,
  engine: Engine,
  available: ReadonlyArray<Engine>,
  group?: string
): Problem.Problem => {
  const other = available.find((e) => e.honors.includes(rule._tag) && e.name !== engine.name)
  const message = `the ${engine.name} engine does not honour ${rule._tag}${
    group === undefined ? "" : ` in group ${group}`
  }`
  if (other === undefined) return { code: "unhonored", severity: "warning", at, message }
  const description = group === undefined
    ? `lays out with ${other.name}, which honours ${rule._tag}`
    : `lays out group ${group} with ${other.name}`
  return {
    code: "unhonored",
    severity: "warning",
    at,
    message,
    expected: other.name,
    fix: [
      group === undefined
        ? { op: "add", path: "/layout/engine", value: other.name, description }
        : { op: "add", path: "/layout/rules/-", value: { _tag: "Group", group, engine: other.name }, description }
    ]
  }
}

/** Checks a custom engine's placement against the rules it says it honours; what it missed is `unmet`. */
const verify = (graph: Graph, placed: Placed, honors: ReadonlyArray<Tag>): Array<Rule> => {
  const index = indexOf(graph)
  const { x, y } = placed
  const out: Array<Rule> = []
  let off: ReadonlyArray<Rule> | undefined
  for (const r of graph.rules) {
    if (!honors.includes(r._tag) || placed.unmet.includes(r)) continue
    if (r._tag === "Pin") {
      const i = index.get(r.part)
      if (i === undefined) continue
      if (
        (r.x !== undefined && Math.abs((x[i] ?? 0) - r.x) > 0.5) ||
        (r.y !== undefined && Math.abs((y[i] ?? 0) - r.y) > 0.5)
      ) out.push(r)
    } else if (r._tag === "Align") {
      // By centres, or by starts or ends (`at`), at the sizes the engine placed.
      off ??= misaligned(graph, index, x, y, sizes(graph, index))
      if (off.includes(r)) out.push(r)
    } else if (r._tag === "Gap") {
      const [a, b] = [index.get(r.from), index.get(r.to)]
      if (a === undefined || b === undefined) continue
      const d = r.axis === "x" ? (x[b] ?? 0) - (x[a] ?? 0) : (y[b] ?? 0) - (y[a] ?? 0)
      if (d < r.min - 0.5) out.push(r)
    }
  }
  return out
}

interface Level {
  readonly id: string
  readonly graph: Graph
  /** Each of the level graph's edges as its index in the graph. */
  readonly edges: ReadonlyArray<number>
  readonly engine: Engine
  readonly gap: number | undefined
  placed: Placed
  minX: number
  minY: number
  w: number
  h: number
}

/** What composing gives: the placement in graph order, and the problems on the way. */
export interface Composed {
  readonly placed: Placed & { readonly labels: Float64Array }
  readonly problems: ReadonlyArray<Problem.Problem>
}

export interface Options {
  /** Engines a `Group` rule may name; absent or empty, the built-in ones. */
  readonly available?: ReadonlyArray<Engine> | undefined
  /** Where a rule lives in the model, for problems; default `/layout/rules`. */
  readonly pointer?: ((rule: Rule) => string) | undefined
}

/** One composition's structure: containment, the level of each edge, and the levels in the order they run. */
interface K {
  readonly graph: Graph
  readonly engine: Engine
  readonly spacing: Layout.Spacing
  readonly available: ReadonlyArray<Engine>
  readonly pointer: (rule: Rule) => string
  readonly problems: Array<Problem.Problem>
  readonly nodeIx: ReadonlyMap<string, number>
  readonly groupIx: ReadonlyMap<string, number>
  readonly parentOf: Map<string, string>
  readonly chains: Map<string, Array<string>>
  readonly groupRules: ReadonlyMap<string, GroupRule>
  /** Groups laid out on their own (the engine honours Group), else the whole graph at once. */
  readonly recursive: boolean
  /** Each edge's level: the innermost group holding both ends ("" for the top); undefined when not drawn. */
  readonly levelOfEdge: ReadonlyArray<string | undefined>
  readonly children: ReadonlyMap<string, ReadonlyArray<string>>
  readonly order: ReadonlyArray<string>
  readonly levels: Map<string, Level>
}

/** The group a node or group sits in; "" for the top. */
const containerOf = (k: K, id: string): string => {
  const ni = k.nodeIx.get(id)
  if (ni === undefined) return k.parentOf.get(id) ?? ""
  const g = k.graph.nodes[ni]?.group
  return g !== undefined && k.groupIx.has(g) ? g : ""
}

/** The groups around a part, innermost first, ending with "". */
const chainOf = (k: K, id: string): Array<string> => {
  const known = k.chains.get(id)
  if (known !== undefined) return known
  const out: Array<string> = []
  k.chains.set(id, out)
  for (let c = containerOf(k, id); out.length <= k.graph.groups.length + 1; c = k.parentOf.get(c) ?? "") {
    out.push(c)
    if (c === "") break
  }
  return out
}

/** The part standing for `id` at a level: itself, or the group around it that sits in the level. */
const repAt = (k: K, id: string, level: string): string | undefined => {
  let x = id
  for (let guard = 0; guard <= k.graph.groups.length + 1; guard++) {
    const c = containerOf(k, x)
    if (c === level) return x
    if (c === "") return undefined
    x = c
  }
  return undefined
}

const known = (k: K, id: string): boolean => k.nodeIx.has(id) || k.groupIx.has(id)

/** A Pin with another form than the one drawn is left out. */
const forForm = (graph: Graph): Graph => {
  const other = (r: Rule) => r._tag === "Pin" && r.form !== undefined && r.form !== graph.form
  return graph.rules.some(other) ? { ...graph, rules: graph.rules.filter((r) => !other(r)) } : graph
}

const structure = (engine: Engine, given: Graph, spacing: Layout.Spacing, options: Options): K => {
  const graph = forForm(given)
  const nodeIx = new Map<string, number>()
  graph.nodes.forEach((n, i) => nodeIx.set(n.id, i))
  const groupIx = new Map<string, number>()
  graph.groups.forEach((g, i) => groupIx.set(g.id, i))
  const parentOf = new Map<string, string>()
  for (const g of graph.groups) {
    if (g.parent !== undefined && groupIx.has(g.parent) && g.parent !== g.id) parentOf.set(g.id, g.parent)
  }
  // A loop of parents is cut where it closes.
  for (const g of graph.groups) {
    const seen = new Set([g.id])
    for (let at = parentOf.get(g.id); at !== undefined; at = parentOf.get(at)) {
      if (seen.has(at)) {
        parentOf.delete(g.id)
        break
      }
      seen.add(at)
    }
  }
  const groupRules = new Map<string, GroupRule>()
  for (const r of graph.rules) if (r._tag === "Group") groupRules.set(r.group, r)
  const given_ = options.available ?? []
  const k: K = {
    graph,
    engine,
    spacing,
    available: given_.length > 0 ? given_ : builtins,
    pointer: options.pointer ?? (() => "/layout/rules"),
    problems: [],
    nodeIx,
    groupIx,
    parentOf,
    chains: new Map(),
    groupRules,
    recursive: graph.groups.length > 0 && flat(engine).honors.includes("Group") &&
      (!whole.has(flat(engine)) ||
        [...groupRules.values()].some((r) => r.gap !== undefined || (r.engine ?? engine.name) !== engine.name)),
    levelOfEdge: [],
    children: new Map(),
    order: [],
    levels: new Map()
  }
  if (!k.recursive && !whole.has(flat(engine))) {
    for (const r of groupRules.values()) k.problems.push(unhonored(r, k.pointer(r), engine, k.available))
  }
  // A rule that names no part of the graph can do nothing: unmet, said once, with a fix that removes it.
  const lines = new Set(graph.edges.map((e) => e.id))
  for (const r of graph.rules) {
    const ids = r._tag === "Pin"
      ? [r.part]
      : r._tag === "Gap"
      ? [r.from, r.to]
      : r._tag === "Group"
      ? [r.group]
      : targetIds(r._tag === "Port" ? r.lines : r.targets)
    if (ids.some((id) => known(k, id) || lines.has(id))) continue
    const at = k.pointer(r)
    const fix = /\/\d+$/.test(at) ? { fix: [{ op: "remove" as const, path: at }] } : {}
    k.problems.push({ code: "unmet", severity: "warning", at, message: `the ${r._tag} rule names no part`, ...fix })
  }
  const levelOfEdge = graph.edges.map((e) => {
    if (!known(k, e.from) || !known(k, e.to)) return undefined
    if (!k.recursive) return ""
    // The innermost group around both ends: the first of from's chain that is in to's (chains are short).
    const a = chainOf(k, e.from)
    const b = chainOf(k, e.to)
    let lca = ""
    for (let i = 0; i < a.length; i++) {
      if (!b.includes(a[i] ?? "")) continue
      lca = a[i] ?? ""
      break
    }
    const ra = repAt(k, e.from, lca)
    const rb = repAt(k, e.to, lca)
    return ra === undefined || rb === undefined || (ra === rb && e.from !== e.to) ? undefined : lca
  })
  graph.edges.forEach((e, i) => {
    if (levelOfEdge[i] !== undefined || !known(k, e.from) || !known(k, e.to)) return
    const message = `the line ${e.id} joins a part to the group around it and is not drawn`
    k.problems.push({ code: "omitted", severity: "warning", at: "", message, related: [e.id] })
  })
  const children = new Map<string, Array<string>>()
  for (const g of graph.groups) {
    const p = parentOf.get(g.id) ?? ""
    children.set(p, [...(children.get(p) ?? []), g.id])
  }
  const order: Array<string> = []
  const visit = (g: string) => {
    for (const c of children.get(g) ?? []) visit(c)
    order.push(g)
  }
  if (k.recursive) visit("")
  else order.push("")
  return { ...k, levelOfEdge, children, order }
}

const directionOf = (k: K, g: string): Layout.Direction =>
  g === "" ? k.graph.direction : k.groupRules.get(g)?.direction ?? directionOf(k, k.parentOf.get(g) ?? "")

const engineOf = (k: K, g: string): Engine => {
  if (g === "") return k.engine
  const rule = k.groupRules.get(g)
  const name = rule?.engine
  if (rule === undefined || name === undefined) return engineOf(k, k.parentOf.get(g) ?? "")
  const found = name === k.engine.name ? k.engine : k.available.find((e) => e.name === name)
  if (found !== undefined) return found
  const names = k.available.map((e) => e.name)
  const near = nearest(name, names)
  k.problems.push({
    code: "unknown-engine",
    severity: "warning",
    at: k.pointer(rule),
    message: `no engine named ${name} is available for group ${g}`,
    expected: names,
    ...(near === undefined ? {} : { fix: [{ op: "replace", path: `${k.pointer(rule)}/engine`, value: near }] })
  })
  return engineOf(k, k.parentOf.get(g) ?? "")
}

/** Keeps the parts of a rule that address a level's members; undefined when nothing is left. */
const narrow = (r: Rule, has: (id: string) => boolean, edges: ReadonlySet<string>): Rule | undefined => {
  switch (r._tag) {
    case "Pin":
      return has(r.part) ? r : undefined
    case "Gap":
      return has(r.from) && has(r.to) ? r : undefined
    case "Group":
    case "Nudge":
      return undefined
    case "Port": {
      const all = targetIds(r.lines)
      const lines = all.filter((id) => edges.has(id))
      return lines.length === 0 ? undefined : lines.length === all.length ? r : { ...r, lines }
    }
    default: {
      const all = targetIds(r.targets)
      const targets = all.filter(has)
      return targets.length === 0 ? undefined : targets.length === all.length ? r : { ...r, targets }
    }
  }
}

/** The graph one level lays out: its nodes and groups (as sized parts), its edges and the rules about them. */
const build = (k: K, id: string): Level => {
  const { graph, recursive } = k
  const memberNodes = recursive ? graph.nodes.filter((n) => containerOf(k, n.id) === id) : graph.nodes
  const memberGroups = recursive ? k.children.get(id) ?? [] : []
  const edges: Array<number> = []
  k.levelOfEdge.forEach((lv, i) => lv === id && edges.push(i))
  const firstMember = (g: string) => graph.nodes.find((n) => chainOf(k, n.id).includes(g))?.id
  const end = (x: string) => (recursive ? repAt(k, x, id) : k.groupIx.has(x) ? firstMember(x) : x)
  const eng = engineOf(k, id)
  // Flat with no line at a group: the graph as given (an engine ignores the rules it does not read).
  const direct = !recursive && edges.length === graph.edges.length &&
    graph.edges.every((e) => !k.groupIx.has(e.from) && !k.groupIx.has(e.to))
  let levelEdges = graph.edges
  let edgeOf: ReadonlyArray<number> = edges
  if (!direct) {
    const list: Array<Graph["edges"][number]> = []
    const of: Array<number> = []
    for (let j = 0; j < edges.length; j++) {
      const i = edges[j] ?? 0
      const e = graph.edges[i]
      const from = e === undefined ? undefined : end(e.from)
      const to = e === undefined ? undefined : end(e.to)
      if (e === undefined || from === undefined || to === undefined) continue
      list.push(from === e.from && to === e.to ? e : { ...e, from, to })
      of.push(i)
    }
    levelEdges = list
    edgeOf = of
  }
  const memberSet = new Set([...memberNodes.map((n) => n.id), ...memberGroups])
  const edgeIds = new Set(levelEdges.map((e) => e.id))
  const kept = graph.rules.flatMap((r) =>
    r._tag === "Group" && !recursive && whole.has(flat(eng)) ? [r] : narrow(r, (x) => memberSet.has(x), edgeIds) ?? []
  )
  for (const r of kept) {
    if (flat(eng).honors.includes(r._tag) || ALWAYS.includes(r._tag)) continue
    const original = graph.rules.find((o) => o === r) ?? graph.rules.find((o) => o._tag === r._tag) ?? r
    if (k.problems.some((p) => p.code === "unhonored" && p.at === k.pointer(original))) continue
    k.problems.push(unhonored(original, k.pointer(original), eng, k.available, id === "" ? undefined : id))
  }
  const sized = memberGroups.map((g) => {
    const l = k.levels.get(g)
    return { id: g, width: l?.w ?? 0, height: l?.h ?? 0 }
  })
  const levelGraph: Graph = direct ? graph : {
    direction: directionOf(k, id),
    // Flat runs keep each node's group: an engine that draws groups its own way (the rail's cards) needs it.
    nodes: recursive
      ? [...memberNodes.map((n) => ({ id: n.id, width: n.width, height: n.height })), ...sized]
      : memberNodes,
    edges: levelEdges,
    groups: recursive ? [] : graph.groups,
    rules: kept,
    ...(graph.previous === undefined ? {} : { previous: graph.previous })
  }
  const gap = id === "" ? undefined : k.groupRules.get(id)?.gap
  return { id, graph: levelGraph, edges: edgeOf, engine: eng, gap, placed: UNPLACED, minX: 0, minY: 0, w: 0, h: 0 }
}

/** What a level holds until its engine has placed it. */
const UNPLACED: Placed = { width: 0, height: 0, x: NONE, y: NONE, routes: [], groups: NONE, unmet: [] }

/** A level's extent, and its size as a part of its parent (padding and caption included). */
const measure = (k: K, l: Level): void => {
  const p = l.placed
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (let i = 0; i < l.graph.nodes.length; i++) {
    const n = l.graph.nodes[i]
    if (n === undefined) continue
    const x = p.x[i] ?? 0
    const y = p.y[i] ?? 0
    minX = Math.min(minX, x - n.width / 2)
    maxX = Math.max(maxX, x + n.width / 2)
    minY = Math.min(minY, y - n.height / 2)
    maxY = Math.max(maxY, y + n.height / 2)
  }
  for (let ri = 0; ri < p.routes.length; ri++) {
    const r = p.routes[ri] ?? NONE
    for (let i = 0; i + 1 < r.length; i += 2) {
      minX = Math.min(minX, r[i] ?? 0)
      maxX = Math.max(maxX, r[i] ?? 0)
      minY = Math.min(minY, r[i + 1] ?? 0)
      maxY = Math.max(maxY, r[i + 1] ?? 0)
    }
  }
  if (minX === Infinity) {
    minX = 0
    minY = 0
    maxX = 0
    maxY = 0
  }
  l.minX = minX
  l.minY = minY
  const b = l.id === "" ? undefined : k.graph.groups[k.groupIx.get(l.id) ?? -1]
  if (b === undefined) {
    l.w = maxX - minX
    l.h = maxY - minY
    return
  }
  const labelH = b.label === undefined ? 0 : b.label.height + 4
  const empty = l.graph.nodes.length === 0
  l.w = Math.max(Math.max(maxX - minX, empty ? 48 : 0) + 2 * b.padding, (b.label?.width ?? 0) + 2 * b.padding)
  l.h = Math.max(maxY - minY, empty ? 24 : 0) + 2 * b.padding + labelH
}

/** The composed placement as it is built: positions, group boxes, routes and labels in graph order. */
interface Out {
  readonly X: Float64Array
  readonly Y: Float64Array
  readonly G: Float64Array
  readonly routes: Array<Float64Array>
  readonly labels: Float64Array
  readonly unmet: Array<Rule>
  /** Unmet rules said as a clash or a pin against the flow instead. */
  readonly said: Set<Rule>
}

/**
 * An unmet rule said for what it is: a `clash` when a later rule owns one dimension of one of its parts (a pin's
 * axis, an align's), the later winning; a `pin-against-flow` when the layered engine put a pinned part further along
 * the flow than the pin asks. Undefined for any other miss, which stays `unmet`.
 */
const unmetAs = (k: K, l: Level, r: Rule): Problem.Problem | undefined => {
  const rules = k.graph.rules
  const i = rules.indexOf(r)
  const owns = (o: Rule, part: string, axis: "x" | "y") =>
    (o._tag === "Pin" && o.part === part && o[axis] !== undefined) ||
    (o._tag === "Align" && o.axis === axis && targetIds(o.targets).includes(part))
  const claims: Array<readonly [string, "x" | "y"]> = r._tag === "Pin"
    ? (["x", "y"] as const).flatMap((a) => (r[a] === undefined ? [] : [[r.part, a] as const]))
    : r._tag === "Align"
    ? targetIds(r.targets).map((t) => [t, r.axis] as const)
    : []
  for (const [part, axis] of claims) {
    const later = rules.find((o, j) => j > i && owns(o, part, axis))
    if (later === undefined) continue
    const message = `a later ${later._tag} rule places ${part} on ${axis} too; the later wins`
    return { code: "clash", severity: "warning", at: k.pointer(r), message, related: [k.pointer(later)] }
  }
  const n = r._tag === "Pin" ? l.graph.nodes.findIndex((o) => o.id === r.part) : -1
  if (r._tag !== "Pin" || n < 0 || flat(l.engine) !== layeredFlat) return undefined
  const dir = l.graph.direction
  const along = dir === "TB" || dir === "BT" ? "y" : "x"
  const asked = r[along]
  const d = ((along === "y" ? l.placed.y[n] : l.placed.x[n]) ?? 0) - (asked ?? 0)
  if (asked === undefined || d * (dir === "TB" || dir === "LR" ? 1 : -1) <= 0.5) return undefined
  const message = `the pin puts ${r.part} before the lines into it; it is drawn ${Math.round(Math.abs(d))} px along`
  return { code: "pin-against-flow", severity: "warning", at: k.pointer(r), message }
}

const rest = (r: Rule) => Object.entries(r).filter(([key]) => key !== "targets" && key !== "lines")

/** The same rule, but for the targets a level narrowed it to. */
const sameRule = (a: Rule, b: Rule): boolean => {
  const [p, q] = [rest(a), rest(b)]
  return p.length === q.length && p.every(([key, v], i) => q[i]?.[0] === key && q[i]?.[1] === v)
}

/** Each level's placement moved into its place: the top at the origin, each group's inside its box. */
const assemble = (k: K): Out => {
  const { graph } = k
  const out: Out = {
    X: new Float64Array(graph.nodes.length),
    Y: new Float64Array(graph.nodes.length),
    G: new Float64Array(graph.groups.length * 4),
    routes: graph.edges.map(() => NONE),
    labels: new Float64Array(graph.edges.length * 2).fill(NaN),
    unmet: [],
    said: new Set()
  }
  const pinned = graph.rules.some((r) => r._tag === "Pin")
  const place = (l: Level, ox: number, oy: number) => {
    const p = l.placed
    const still = l.id === "" && pinned
    const dx = still ? 0 : ox - l.minX
    const dy = still ? 0 : oy - l.minY
    for (const r of p.unmet) {
      const original = graph.rules.find((o) => o === r) ?? graph.rules.find((o) => sameRule(o, r)) ?? r
      if (out.unmet.includes(original) || out.said.has(original)) continue
      const said = unmetAs(k, l, original)
      if (said === undefined) out.unmet.push(original)
      else {
        out.said.add(original)
        k.problems.push(said)
      }
    }
    for (let i = 0; i < l.graph.nodes.length; i++) {
      const node = l.graph.nodes[i]
      if (node === undefined) continue
      const cx = (p.x[i] ?? 0) + dx
      const cy = (p.y[i] ?? 0) + dy
      const ni = k.nodeIx.get(node.id)
      if (ni !== undefined && (!k.recursive || containerOf(k, node.id) === l.id)) {
        out.X[ni] = cx
        out.Y[ni] = cy
        continue
      }
      const gi = k.groupIx.get(node.id)
      const b = graph.groups[gi ?? -1]
      const inner = k.levels.get(node.id)
      if (gi === undefined || b === undefined || inner === undefined) continue
      const x = cx - node.width / 2
      const y = cy - node.height / 2
      out.G[gi * 4] = x
      out.G[gi * 4 + 1] = y
      out.G[gi * 4 + 2] = node.width
      out.G[gi * 4 + 3] = node.height
      place(inner, x + b.padding, y + b.padding + (b.label === undefined ? 0 : b.label.height + 4))
    }
    // A built-in engine's routes are its own, made for this run: moved where they lie. Others are copied first.
    const own = trusted.has(flat(l.engine))
    for (let j = 0; j < l.edges.length; j++) {
      const i = l.edges[j] ?? -1
      const r = p.routes[j]
      if (r === undefined || i < 0) continue
      const moved = own ? r : new Float64Array(r)
      move(moved, dx, dy)
      out.routes[i] = moved
      const lx = p.labels?.[j * 2] ?? NaN
      if (Number.isNaN(lx)) continue
      out.labels[i * 2] = lx + dx
      out.labels[i * 2 + 1] = (p.labels?.[j * 2 + 1] ?? 0) + dy
    }
    if (!k.recursive && p.groups.length === graph.groups.length * 4) {
      for (let i = 0; i < p.groups.length; i++) {
        out.G[i] = (p.groups[i] ?? 0) + (i % 4 === 0 ? dx : i % 4 === 1 ? dy : 0)
      }
    }
  }
  const root = k.levels.get("")
  if (root !== undefined) place(root, 0, 0)
  return out
}

/** A placed node's or group's box as centre and size. */
const boxOf = (k: K, out: Out, id: string): Box | undefined => {
  const ni = k.nodeIx.get(id)
  const node = k.graph.nodes[ni ?? -1]
  if (ni !== undefined && node !== undefined) return [out.X[ni] ?? 0, out.Y[ni] ?? 0, node.width, node.height]
  const gi = k.groupIx.get(id) ?? -1
  const w = out.G[gi * 4 + 2] ?? 0
  const h = out.G[gi * 4 + 3] ?? 0
  return gi < 0 || w === 0 ? undefined : [(out.G[gi * 4] ?? 0) + w / 2, (out.G[gi * 4 + 1] ?? 0) + h / 2, w, h]
}

const CELL = 128
const cellKey = (cx: number, cy: number): number => (cx + 32_768) * 65_536 + cy + 32_768

/**
 * Every node, group and caption box once, in a grid of 128 px cells, so a query looks at a few boxes only. A box
 * over more than `WIDE` cells (a large group, or a huge drawing) is kept aside and every query scans it instead.
 */
interface Boxes {
  readonly boxes: Array<Box4>
  readonly ids: Array<string>
  /** 0 a node, 1 a group, 2 a group's caption. */
  readonly kinds: Array<number>
  readonly cells: Map<number, Array<number>>
  readonly wide: Array<number>
  readonly stamp: Int32Array
  tick: number
}

const WIDE = 64

const indexBoxes = (k: K, out: Out): Boxes => {
  const boxes: Array<Box4> = []
  const ids: Array<string> = []
  const kinds: Array<number> = []
  const add = (b: Box4, id: string, kind: number) => {
    boxes.push(b)
    ids.push(id)
    kinds.push(kind)
  }
  for (let i = 0; i < k.graph.nodes.length; i++) {
    const nd = k.graph.nodes[i]
    if (nd === undefined) continue
    const x = out.X[i] ?? 0
    const y = out.Y[i] ?? 0
    add([x - nd.width / 2, y - nd.height / 2, x + nd.width / 2, y + nd.height / 2], nd.id, 0)
  }
  for (let i = 0; i < k.graph.groups.length; i++) {
    const g = k.graph.groups[i]
    const w = out.G[i * 4 + 2] ?? 0
    if (g === undefined || w <= 0) continue
    const x = out.G[i * 4] ?? 0
    const y = out.G[i * 4 + 1] ?? 0
    add([x, y, x + w, y + (out.G[i * 4 + 3] ?? 0)], g.id, 1)
    const p = g.padding
    const label = g.label
    if (label !== undefined) add([x + p - 4, y + p - 2, x + p + label.width + 6, y + p + label.height + 2], g.id, 2)
  }
  const cells = new Map<number, Array<number>>()
  const wide: Array<number> = []
  if (boxes.length > 48) {
    for (let i = 0; i < boxes.length; i++) {
      const b = boxes[i] ?? NO_BOX
      const cx0 = Math.floor(b[0] / CELL)
      const cx1 = Math.floor(b[2] / CELL)
      const cy0 = Math.floor(b[1] / CELL)
      const cy1 = Math.floor(b[3] / CELL)
      if (!((cx1 - cx0 + 1) * (cy1 - cy0 + 1) <= WIDE)) {
        wide.push(i)
        continue
      }
      for (let cx = cx0; cx <= cx1; cx++) {
        for (let cy = cy0; cy <= cy1; cy++) {
          const list = cells.get(cellKey(cx, cy))
          if (list === undefined) cells.set(cellKey(cx, cy), [i])
          else list.push(i)
        }
      }
    }
  }
  return { boxes, ids, kinds, cells, wide, stamp: new Int32Array(boxes.length), tick: 0 }
}

const overlaps = (b: Box4, x0: number, y0: number, x1: number, y1: number): boolean =>
  x0 < b[2] - 2 && x1 > b[0] + 2 && y0 < b[3] - 2 && y1 > b[1] + 2

/**
 * What a line between two parts must not cross: every other node, every group that holds neither end (when
 * `groups`), and the captions of the groups that hold one (a line through a caption hides it).
 */
const obstaclesFor = (k: K, ix: Boxes, a: string, b: string, groups: boolean): Obstacles => {
  // The groups that hold an end: its chain (a few ids), searched in place rather than copied into a set.
  const ca = chainOf(k, a)
  const cb = chainOf(k, b)
  const holds = (id: string) => id === a || id === b || ca.includes(id) || cb.includes(id)
  const skip = (i: number) => {
    const kind = ix.kinds[i] ?? 0
    const id = ix.ids[i] ?? ""
    return kind === 0 ? id === a || id === b : kind === 1 ? !groups || holds(id) : !holds(id)
  }
  // Few boxes: a plain scan beats the grid.
  const scan = ix.boxes.length <= 48
  return {
    small: scan ? Infinity : 9 * CELL * CELL,
    rect: (x0, y0, x1, y1) => {
      const found: Array<Box4> = []
      const take = (i: number) => {
        const bx = ix.boxes[i] ?? NO_BOX
        if (overlaps(bx, x0, y0, x1, y1) && !skip(i)) found.push(bx)
      }
      if (scan) {
        for (let i = 0; i < ix.boxes.length; i++) take(i)
        return found
      }
      const tick = ++ix.tick
      for (let cx = Math.floor(x0 / CELL); cx <= Math.floor(x1 / CELL); cx++) {
        for (let cy = Math.floor(y0 / CELL); cy <= Math.floor(y1 / CELL); cy++) {
          const list = ix.cells.get(cellKey(cx, cy))
          for (let j = 0; list !== undefined && j < list.length; j++) {
            const i = list[j] ?? 0
            if (ix.stamp[i] === tick) continue
            ix.stamp[i] = tick
            take(i)
          }
        }
      }
      for (let j = 0; j < ix.wide.length; j++) take(ix.wide[j] ?? 0)
      return found
    },
    point: (x, y) => {
      const list = scan ? undefined : ix.cells.get(cellKey(Math.floor(x / CELL), Math.floor(y / CELL)))
      const count = scan ? ix.boxes.length : (list?.length ?? 0) + ix.wide.length
      for (let j = 0; j < count; j++) {
        const i = scan
          ? j
          : list !== undefined && j < list.length
          ? list[j] ?? 0
          : ix.wide[j - (list?.length ?? 0)] ?? 0
        if (inside(ix.boxes[i] ?? NO_BOX, x, y) && !skip(i)) return true
      }
      return false
    }
  }
}

/** Flat: each group as the box around its members, innermost first, unless the engine drew one. */
const boxesAround = (k: K, out: Out): void => {
  const { graph } = k
  const parts = [...graph.nodes.map((n) => n.id), ...graph.groups.map((g) => g.id)]
  const byDepth = [...graph.groups].sort((a, b) => chainOf(k, b.id).length - chainOf(k, a.id).length)
  for (const g of byDepth) {
    const gi = k.groupIx.get(g.id) ?? 0
    if ((out.G[gi * 4 + 2] ?? 0) > 0) continue
    let minX = Infinity
    let minY = Infinity
    let maxX = -Infinity
    let maxY = -Infinity
    for (let pi = 0; pi < parts.length; pi++) {
      const id = parts[pi] ?? ""
      const b = chainOf(k, id).includes(g.id) ? boxOf(k, out, id) : undefined
      if (b === undefined) continue
      minX = Math.min(minX, b[0] - b[2] / 2)
      maxX = Math.max(maxX, b[0] + b[2] / 2)
      minY = Math.min(minY, b[1] - b[3] / 2)
      maxY = Math.max(maxY, b[1] + b[3] / 2)
    }
    if (minX === Infinity) continue
    const labelH = g.label === undefined ? 0 : g.label.height + 4
    out.G[gi * 4] = minX - g.padding
    out.G[gi * 4 + 1] = minY - g.padding - labelH
    out.G[gi * 4 + 2] = Math.max(maxX - minX, g.label?.width ?? 0) + 2 * g.padding
    out.G[gi * 4 + 3] = maxY - minY + 2 * g.padding + labelH
  }
}

/** The label at a cubic's middle (t = 0.5). */
const middle = (out: Out, i: number, r: Float64Array): void => {
  if (Number.isNaN(out.labels[i * 2] ?? NaN)) return
  out.labels[i * 2] = ((r[0] ?? 0) + 3 * (r[2] ?? 0) + 3 * (r[4] ?? 0) + (r[6] ?? 0)) / 8
  out.labels[i * 2 + 1] = ((r[1] ?? 0) + 3 * (r[3] ?? 0) + 3 * (r[5] ?? 0) + (r[7] ?? 0)) / 8
}

/** The middle of a box's side along the flow (`s` 1 the far side, -1 the near one), leaving along the flow. */
const sideEnd = (bx: Box, s: number, tb: boolean): End =>
  tb ? [bx[0], bx[1] + (s * bx[3]) / 2, 0, s] : [bx[0] + (s * bx[2]) / 2, bx[1], s, 0]

/**
 * Ends inside nested groups: the level routed to the group's box. Route to the real parts instead, leaving and
 * entering along the level's flow when one is downstream of the other, else by the facing sides (a route extended
 * inside the group ran along the group's own row and doubled its lines). A direct curve that would cross another
 * part or a caption takes a bracket round it, clear of other groups too, with legs spread; crossing a group it
 * does not belong to is left as it is.
 */
const reroute = (k: K, out: Out): void => {
  let ix: Boxes | undefined
  const detours: Array<{ readonly i: number; readonly d: Detour }> = []
  const legsAt = new Map<string, Array<Leg>>()
  const addLeg = (id: string, d: Detour, atStart: boolean, bx: Box) => {
    const key = `${id}\u0000${d.s}`
    const leg = { d, atStart, length: d.tb ? bx[3] : bx[2] }
    const list = legsAt.get(key)
    if (list === undefined) legsAt.set(key, [leg])
    else list.push(leg)
  }
  for (let i = 0; i < k.graph.edges.length; i++) {
    const e = k.graph.edges[i]
    const lv = k.levelOfEdge[i]
    if (e === undefined || lv === undefined || (out.routes[i]?.length ?? 0) < 8) continue
    if (repAt(k, e.from, lv) === e.from && repAt(k, e.to, lv) === e.to) continue
    const a = boxOf(k, out, e.from)
    const b = boxOf(k, out, e.to)
    if (a === undefined || b === undefined) continue
    const dir = directionOf(k, lv)
    const tb = dir === "TB" || dir === "BT"
    const sign = dir === "TB" || dir === "LR" ? 1 : -1
    const downstream = (tb ? b[1] : b[0]) * sign - (tb ? b[3] : b[2]) / 2 >= (tb ? a[1] : a[0]) * sign +
        (tb ? a[3] : a[2]) / 2
    const from = downstream ? sideEnd(a, sign, tb) : facing(a[0], a[1], a[2], a[3], b[0], b[1])
    const to = downstream ? sideEnd(b, -sign, tb) : facing(b[0], b[1], b[2], b[3], a[0], a[1])
    const r = link(from, to)
    ix ??= indexBoxes(k, out)
    const around = throughBoxes(r, obstaclesFor(k, ix, e.from, e.to, false))
      ? bracket(a, b, dir, obstaclesFor(k, ix, e.from, e.to, true), Math.max(10, k.spacing.edge / 2))
      : undefined
    if (around === undefined) {
      out.routes[i] = r
      middle(out, i, r)
      continue
    }
    detours.push({ i, d: around })
    addLeg(e.from, around, true, a)
    addLeg(e.to, around, false, b)
  }
  lay(out, detours, legsAt)
}

/** Detours laid: legs on one side of one box spread, each route its bracket's corners rounded, its label mid-channel. */
const lay = (
  out: Out,
  detours: ReadonlyArray<{ readonly i: number; readonly d: Detour }>,
  legsAt: ReadonlyMap<string, Array<Leg>>
): void => {
  for (const legs of legsAt.values()) if (legs.length > 1) spreadLegs(legs)
  for (const { d, i } of detours) {
    out.routes[i] = rounded(corners(d), 12)
    if (Number.isNaN(out.labels[i * 2] ?? NaN)) continue
    const v = (d.v0 + d.v1) / 2
    out.labels[i * 2] = d.tb ? d.u : v
    out.labels[i * 2 + 1] = d.tb ? v : d.u
  }
}

/**
 * Lines the manual engine ran straight through a part they do not join (a column's card between their ends, a card
 * beside a diagonal): each takes a bracket beside the parts, clear of them, across the flow or along it, whichever is
 * shorter, never past the top or the left of the parts (where a dragged part would move with the frame); with
 * neither clear, the line stays. The shortest line goes first and takes the inner channel, a longer one the next out,
 * so the brackets nest, a label's height apart where they run along a row. Each label then sits on its channel,
 * nearest the middle, clear of every part, caption and label, and of the other channels where it can be.
 */
const around = (k: K, out: Out): void => {
  let ix: Boxes | undefined
  const gap = Math.max(10, k.spacing.edge / 2)
  const size = (i: number) => k.graph.edges[i]?.label ?? { width: 0, height: 0 }
  const half = (i: number) => size(i).height / 2
  const wanted = k.graph.edges.flatMap((e, i) => {
    const r = out.routes[i]
    const [a, b] = [boxOf(k, out, e.from), boxOf(k, out, e.to)]
    if (r === undefined || r.length < 8 || e.from === e.to || a === undefined || b === undefined) return []
    ix ??= indexBoxes(k, out)
    const blocks = obstaclesFor(k, ix, e.from, e.to, false)
    return throughBoxes(r, blocks) ? [{ i, e, a, b, blocks, far: Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) }] : []
  }).sort((p, q) => p.far - q.far)
  if (ix === undefined || wanted.length === 0) return
  // A lane is a channel taken: another on its axis over its stretch keeps a gap from it, and a label's half height
  // more along a row, where the labels sit on the lines.
  const lanes: Array<{ readonly d: Detour; readonly half: number }> = []
  const past = (h: number) => (tb: boolean, s: number, u: number, lo: number, hi: number): number => {
    let at = u
    for (let moved = true; moved;) {
      moved = false
      for (const l of lanes) {
        const sep = Math.max(gap, Math.max(l.half, tb ? 0 : h) + 4)
        const [p, q] = [Math.min(l.d.v0, l.d.v1), Math.max(l.d.v0, l.d.v1)]
        if (l.d.tb === tb && Math.abs(at - l.d.u) < sep - 0.5 && lo < q + gap && hi > p - gap) {
          at = l.d.u + s * sep
          moved = true
        }
      }
    }
    return at
  }
  const cost = (d: Detour) => Math.abs(d.u - d.start) + Math.abs(d.u - d.end) + Math.abs(d.v1 - d.v0)
  const detours: Array<{ readonly i: number; readonly d: Detour }> = []
  const legsAt = new Map<string, Array<Leg>>()
  for (const { a, b, blocks, e, i } of wanted) {
    const h = half(i)
    // Along a row the channel keeps a label's half height and more from the parts; neither it nor its label passes
    // the top or the left.
    const [d] = (["TB", "LR"] as const).flatMap((dir) =>
      bracket(
        a,
        b,
        dir,
        blocks,
        dir === "LR" ? Math.max(gap, h + 4) : gap,
        dir === "LR" ? h : size(i).width / 2,
        past(h)
      )
        ?? []
    ).sort((p, q) => cost(p) - cost(q))
    if (d === undefined) continue
    lanes.push({ d, half: d.tb ? 0 : h })
    detours.push({ i, d })
    for (const [id, atStart, bx] of [[e.from, true, a], [e.to, false, b]] as const) {
      const key = `${id}\u0000${d.tb}\u0000${d.s}`
      const leg = { d, atStart, length: d.tb ? bx[3] : bx[2] }
      legsAt.set(key, [...(legsAt.get(key) ?? []), leg])
    }
  }
  lay(out, detours, legsAt)
  // The labels: the other lines' where the engine put them (a straight line's, unplaced, at its middle, where the
  // drawing tries first), then each detour's along its channel.
  const parts = ix.boxes.filter((_, j) => ix?.kinds[j] !== 1)
  const moved = new Set(detours.map((t) => t.i))
  const boxAt = (i: number, x: number, y: number): Box4 => {
    const { height, width } = size(i)
    return [x - width / 2, y - height / 2, x + width / 2, y + height / 2]
  }
  const meets = (p: Box4, o: Box4) => p[0] < o[2] && o[0] < p[2] && p[1] < o[3] && o[1] < p[3]
  const taken = k.graph.edges.flatMap((e, i): Array<Box4> => {
    const r = out.routes[i] ?? NONE
    if (moved.has(i) || e.label === undefined) return []
    if (!Number.isNaN(out.labels[i * 2] ?? NaN)) return [boxAt(i, out.labels[i * 2] ?? 0, out.labels[i * 2 + 1] ?? 0)]
    if (r.length !== 8) return []
    const mid = (j: number) => ((r[j] ?? 0) + 3 * (r[j + 2] ?? 0) + 3 * (r[j + 4] ?? 0) + (r[j + 6] ?? 0)) / 8
    return [boxAt(i, mid(0), mid(1))]
  })
  for (const { d, i } of detours) {
    if (k.graph.edges[i]?.label === undefined) continue
    const [lo, hi] = [Math.min(d.v0, d.v1), Math.max(d.v0, d.v1)]
    const lines = lanes.flatMap(({ d: o }): Array<Box4> => {
      if (o === d) return []
      const [p, q] = [Math.min(o.v0, o.v1), Math.max(o.v0, o.v1)]
      return [o.tb ? [o.u - 1, p, o.u + 1, q] : [p, o.u - 1, q, o.u + 1]]
    })
    const at = (v: number) => (d.tb ? boxAt(i, d.u, v) : boxAt(i, v, d.u))
    const steps = [(lo + hi) / 2]
    for (let s = 4; s <= (hi - lo) / 2; s += 4) steps.push((lo + hi) / 2 + s, (lo + hi) / 2 - s)
    const free = (v: number, apart: boolean) => {
      const box = at(v)
      return !parts.some((o) => meets(box, o)) && !taken.some((o) => meets(box, o)) &&
        !(apart && lines.some((o) => meets(box, o)))
    }
    const v = steps.find((s) => free(s, true)) ?? steps.find((s) => free(s, false)) ?? (lo + hi) / 2
    out.labels[i * 2] = d.tb ? d.u : v
    out.labels[i * 2 + 1] = d.tb ? v : d.u
    taken.push(at(v))
  }
}

/** A route's end at a group (or a part a level stood a group in for) cut or extended to the part's border. */
const fixEnd = (k: K, out: Out, i: number, id: string, atEnd: boolean): void => {
  const b = boxOf(k, out, id)
  const cur = out.routes[i]
  if (b === undefined || cur === undefined) return
  const cx = b[0]
  const cy = b[1]
  const w = b[2]
  const h = b[3]
  const n = cur.length
  const px = atEnd ? cur[n - 2] ?? 0 : cur[0] ?? 0
  const py = atEnd ? cur[n - 1] ?? 0 : cur[1] ?? 0
  const within = Math.abs(px - cx) < w / 2 - 0.5 && Math.abs(py - cy) < h / 2 - 0.5
  const onBorder = Math.abs(Math.abs(px - cx) - w / 2) < 0.75 || Math.abs(Math.abs(py - cy) - h / 2) < 0.75
  if (onBorder && !within) return
  if (within) {
    // The route runs to a member inside: cut it where it crosses the box, its last (first) cubic made straight.
    const ox = atEnd ? cur[n - 8] ?? 0 : cur[6] ?? 0
    const oy = atEnd ? cur[n - 7] ?? 0 : cur[7] ?? 0
    const q = facing(cx, cy, w, h, ox, oy)
    const r = new Float64Array(n)
    if (atEnd) {
      r.set(cur.subarray(0, n - 6))
      r.set(straight(ox, oy, q[0], q[1]).subarray(2), n - 6)
    } else {
      r.set(straight(q[0], q[1], ox, oy))
      r.set(cur.subarray(8), 8)
    }
    out.routes[i] = r
    return
  }
  const q = facing(cx, cy, w, h, px, py)
  const reach = Math.max(10, Math.hypot(q[0] - px, q[1] - py) / 2)
  const tx = px - (atEnd ? cur[n - 4] ?? 0 : cur[2] ?? 0)
  const ty = py - (atEnd ? cur[n - 3] ?? 0 : cur[3] ?? 0)
  const tl = Math.hypot(tx, ty) || 1
  // A cubic from the route's end (start) to the border: on along the route, then square into the side.
  const added = [px + (tx / tl) * reach, py + (ty / tl) * reach, q[0] + q[2] * reach, q[1] + q[3] * reach, q[0], q[1]]
  const r = new Float64Array(n + 6)
  if (atEnd) {
    r.set(cur)
    r.set(added, n)
  } else {
    for (let j = 0; j < 6; j += 2) {
      r[j] = added[4 - j] ?? 0
      r[j + 1] = added[5 - j] ?? 0
    }
    r.set(cur, 6)
  }
  out.routes[i] = r
}

/** Adds `dx` to every x and `dy` to every y of a flat array of points (`stride` 1 adds `dx` to every value). */
const move = (a: Float64Array, dx: number, dy: number, stride = 2): void => {
  for (let i = 0; i < a.length; i += stride) {
    a[i] = (a[i] ?? 0) + dx
    if (stride > 1) a[i + 1] = (a[i + 1] ?? 0) + dy
  }
}

/** Everything moved to non-negative coordinates; the extent takes in labels. */
const normalise = (k: K, out: Out): Placed & { readonly labels: Float64Array } => {
  const { graph } = k
  const { G, X, Y, labels, routes } = out
  let minX = 0
  let minY = 0
  let maxX = 0
  let maxY = 0
  const grow = (x0: number, y0: number, x1: number, y1: number) => {
    minX = Math.min(minX, x0)
    minY = Math.min(minY, y0)
    maxX = Math.max(maxX, x1)
    maxY = Math.max(maxY, y1)
  }
  for (let i = 0; i < graph.nodes.length; i++) {
    const nd = graph.nodes[i]
    const x = X[i] ?? 0
    const y = Y[i] ?? 0
    if (nd !== undefined) grow(x - nd.width / 2, y - nd.height / 2, x + nd.width / 2, y + nd.height / 2)
  }
  for (let i = 0; i < graph.groups.length; i++) {
    const x = G[i * 4] ?? 0
    const y = G[i * 4 + 1] ?? 0
    const w = G[i * 4 + 2] ?? 0
    if (w > 0) grow(x, y, x + w, y + (G[i * 4 + 3] ?? 0))
  }
  for (let ri = 0; ri < routes.length; ri++) {
    const r = routes[ri] ?? NONE
    for (let i = 0; i + 1 < r.length; i += 2) grow(r[i] ?? 0, r[i + 1] ?? 0, r[i] ?? 0, r[i + 1] ?? 0)
  }
  for (let i = 0; i < graph.edges.length; i++) {
    const label = graph.edges[i]?.label
    const x = labels[i * 2] ?? NaN
    const y = labels[i * 2 + 1] ?? 0
    if (label !== undefined && !Number.isNaN(x)) {
      grow(x - label.width / 2, y - label.height / 2, x + label.width / 2, y + label.height / 2)
    }
  }
  if (minX < 0 || minY < 0) {
    const sx = -minX
    const sy = -minY
    move(X, sx, 0, 1)
    move(Y, sy, 0, 1)
    for (let i = 0; i < graph.groups.length; i++) {
      if ((G[i * 4 + 2] ?? 0) <= 0) continue
      G[i * 4] = (G[i * 4] ?? 0) + sx
      G[i * 4 + 1] = (G[i * 4 + 1] ?? 0) + sy
    }
    for (let ri = 0; ri < routes.length; ri++) move(routes[ri] ?? NONE, sx, sy)
    move(labels, sx, sy)
    maxX += sx
    maxY += sy
  }
  return { width: maxX, height: maxY, x: X, y: Y, routes, groups: G, unmet: out.unmet, labels }
}

const finish = (k: K): Composed => {
  const out = assemble(k)
  // A rule relating parts of several levels (that the engine honours) is met within each level, not across them. A
  // size or a nudge is each part's own.
  for (const r of k.recursive ? k.graph.rules : []) {
    const own = r._tag === "Size" || r._tag === "Nudge" || !("targets" in r)
    const ids = r._tag === "Gap" ? [r.from, r.to] : own ? [] : targetIds(r.targets)
    const levels = new Set(ids.filter((x) => known(k, x)).map((x) => containerOf(k, x)))
    if (levels.size > 1 && flat(k.engine).honors.includes(r._tag) && !out.unmet.includes(r)) out.unmet.push(r)
  }
  if (k.graph.groups.length > 0) {
    if (k.recursive) reroute(k, out)
    else boxesAround(k, out)
    // Ends a level did not route to themselves: a group's member stood in, or a nested part. A node's own route is
    // the engine's (the rail runs between its dots, inside the label boxes).
    k.graph.edges.forEach((e, i) => {
      if ((out.routes[i]?.length ?? 0) < 8) return
      const lv = k.levelOfEdge[i]
      const stoodIn = (id: string) => k.groupIx.has(id) || (k.recursive && lv !== undefined && repAt(k, id, lv) !== id)
      if (stoodIn(e.from)) fixEnd(k, out, i, e.from, false)
      if (stoodIn(e.to)) fixEnd(k, out, i, e.to, true)
    })
  }
  if (!k.recursive && flat(k.engine) === manualFlat) around(k, out)
  return { placed: normalise(k, out), problems: k.problems }
}

/**
 * Lays out a graph with groups: every group on its own (its `Group` rule's direction and engine, else its
 * parent's), deepest first, each then placed in its parent as one sized part; edges are laid out at the level of
 * their ends' common group and extended to ends inside nested groups. An engine that does not honour Group lays
 * out the whole graph at once, and groups become the boxes around their members. A custom engine's placement gets
 * routes for the lines it left out and `unmet` for the rules it honours but missed. One resumable run.
 */
export const compose = (
  engine: Engine,
  graph: Graph,
  spacing: Layout.Spacing,
  options: Options = {}
): Run.Run<Composed> => {
  let k: K | undefined
  let li = 0
  let current: { readonly level: Level; readonly run: Run.Run<Placed> } | undefined
  let finished = 0
  let out: Composed | undefined
  return {
    get units() {
      return finished + (current?.run.units ?? 0)
    },
    step(budget) {
      if (out !== undefined) return out
      k ??= structure(engine, graph, spacing, options)
      for (let left = budget; left > 0;) {
        const id = k.order[li]
        if (id === undefined) return (out = finish(k))
        if (current === undefined) {
          const level = build(k, id)
          current = {
            level,
            run: flat(level.engine).run(
              level.graph,
              level.gap === undefined ? spacing : { ...spacing, node: level.gap }
            )
          }
        }
        const { level, run } = current
        const before = run.units
        const placed = run.step(left)
        left -= Math.max(1, run.units - before)
        if (placed === undefined) continue
        const honors = flat(level.engine).honors
        level.placed = trusted.has(flat(level.engine))
          ? placed
          : { ...withRoutes(level.graph, placed), unmet: [...placed.unmet, ...verify(level.graph, placed, honors)] }
        measure(k, level)
        k.levels.set(level.id, level)
        finished += run.units
        current = undefined
        li++
      }
      return undefined
    }
  }
}

/**
 * The least width `compose` gives a graph whose groups it lays out on their own, before any level is laid out: each
 * level's own (`least`, given its graph with each group in it at its least width, its spacing and its engine), a group
 * that wide (48 px when it holds nothing) or as wide as its caption, with its padding, up to the top. Undefined when
 * the engine lays the whole graph out at once.
 */
export const leastWidth = (
  engine: Engine,
  graph: Graph,
  spacing: Layout.Spacing,
  least: (level: Graph, spacing: Layout.Spacing, engine: Engine) => number
): number | undefined => {
  const k = structure(engine, graph, spacing, {})
  if (!k.recursive) return undefined
  const wide = new Map<string, number>()
  for (const id of k.order) {
    const l = build(k, id)
    const nodes = l.graph.nodes.map((n) => (k.groupIx.has(n.id) ? { ...n, width: wide.get(n.id) ?? 0 } : n))
    const own = least({ ...l.graph, nodes }, l.gap === undefined ? spacing : { ...spacing, node: l.gap }, l.engine)
    const b = k.graph.groups[k.groupIx.get(id) ?? -1]
    const box = (b?.padding ?? 0) * 2 + Math.max(own, nodes.length === 0 ? 48 : 0, b?.label?.width ?? 0)
    wide.set(id, b === undefined ? own : box)
  }
  return wide.get("")
}

/** A rule's place in the graph's own rules, for the drawing to map to the model's. */
const at = (graph: Graph) => (r: Rule): string => {
  const i = graph.rules.indexOf(r)
  return i < 0 ? "/layout/rules" : `/layout/rules/${i}`
}

/** The placement, carrying the problems composing found (`Placed.problems`). */
const said = (c: Composed): Composed["placed"] =>
  c.problems.length === 0 ? c.placed : { ...c.placed, problems: c.problems }

/**
 * An engine run through the composer: groups laid out on their own when it honours Group, lines it leaves out
 * routed, and the rules it says it honours checked. `own`: a built-in engine that routes every line and reports what
 * it misses itself, trusted only where it is used. `as`: a built-in a `Group` rule may name, listed where it is
 * used; "whole", one that boxes groups itself.
 */
export const withGroups = (engine: Engine, own = false, as?: "builtin" | "whole"): Engine => {
  const wrapped: Engine = {
    name: engine.name,
    honors: engine.honors,
    run: (graph, spacing) => Run.map(compose(wrapped, graph, spacing, { pointer: at(graph) }), said)
  }
  flatOf.set(wrapped, flat(engine))
  if (own) trusted.add(flat(engine))
  if (as === "whole") whole.add(flat(engine))
  if (as !== undefined) held.push(wrapped)
  return wrapped
}

export const layered: Engine = /*#__PURE__*/ withGroups(layeredFlat, true, "builtin")
export const grid: Engine = /*#__PURE__*/ withGroups(gridFlat, true, "whole")
export const manual: Engine = /*#__PURE__*/ withGroups(manualFlat, true, "builtin")
export const rail: Engine = /*#__PURE__*/ withGroups(railFlat, true, "builtin")
export const tree: Engine = /*#__PURE__*/ withGroups(treeFlat)
export const radial: Engine = /*#__PURE__*/ withGroups(radialFlat)
export const stress: Engine = /*#__PURE__*/ withGroups(stressFlat)
/**
 * The built-in engines (layered, grid, manual and rail) the page holds: those a `Group` rule may name when the
 * caller offers none. A page that never names grid never loads it.
 */
export const builtins: ReadonlyArray<Engine> = held

const SETTLE: Layout.Spacing = { node: 24, rank: 48, edge: 12 }

/**
 * A placement made elsewhere (an `EffectEngine`'s) finished as the composer finishes its own: lines it left out
 * routed, the rules it says it honours checked, and groups it drew no box for boxed round their members.
 */
export const settle = (
  graph: Graph,
  placed: Placed,
  engine: { readonly name: string; readonly honors: ReadonlyArray<Tag> }
): Placed & { readonly labels: Float64Array } => {
  const stub: Engine = {
    name: engine.name,
    honors: engine.honors.filter((t) => t !== "Group"),
    run: () => Run.done(placed)
  }
  const composed = compose(stub, graph, SETTLE, { pointer: at(graph) }).step(Infinity)
  return composed === undefined
    ? { ...placed, labels: new Float64Array(graph.edges.length * 2).fill(NaN) }
    : said(composed)
}

/**
 * The engine to run: the settings' engine when available, else the fallback. An unknown name (the settings' or a
 * group's) and every rule the engine does not honour come back as problems whose fix names an engine that does.
 */
export const pick = (
  available: ReadonlyArray<Engine>,
  settings: Layout.Settings,
  fallback: Engine
): { readonly engine: Engine; readonly problems: ReadonlyArray<Problem.Problem> } => {
  const problems: Array<Problem.Problem> = []
  const names = available.map((e) => e.name)
  const unknown = (name: string, at: string, message: string): Problem.Problem => ({
    code: "unknown-engine",
    severity: "warning",
    at,
    message,
    expected: names,
    fix: [{ op: "replace", path: at, value: nearest(name, names) ?? fallback.name }]
  })
  const found = settings.engine === undefined ? fallback : available.find((e) => e.name === settings.engine)
  if (settings.engine !== undefined && found === undefined) {
    problems.push(
      unknown(
        settings.engine,
        "/layout/engine",
        `no engine named ${settings.engine} is available; drawn with ${fallback.name}`
      )
    )
  }
  const engine = found ?? fallback
  ;(settings.rules ?? []).forEach((r, i) => {
    if (r._tag === "Group" && r.engine !== undefined && !names.includes(r.engine) && r.engine !== engine.name) {
      problems.push(
        unknown(r.engine, `/layout/rules/${i}/engine`, `no engine named ${r.engine} is available for group ${r.group}`)
      )
    }
    if (engine.honors.includes(r._tag) || ALWAYS.includes(r._tag)) return
    problems.push(unhonored(r, `/layout/rules/${i}`, engine, available))
  })
  return { engine, problems }
}

/** A route sampled into a polyline, `per` points a cubic. */
const sample = (r: Float64Array, per = 6): Array<number> => {
  if (r.length < 2) return []
  const out = [r[0] ?? 0, r[1] ?? 0]
  for (let i = 2; i + 5 < r.length; i += 6) {
    for (let s = 1; s <= per; s++) out.push(bezier(r, i, s / per, 0), bezier(r, i, s / per, 1))
  }
  return out
}

const crosses = (a: ReadonlyArray<number>, b: ReadonlyArray<number>): boolean => {
  for (let i = 0; i + 3 < a.length; i += 2) {
    const [x1, y1, x2, y2] = [a[i] ?? 0, a[i + 1] ?? 0, a[i + 2] ?? 0, a[i + 3] ?? 0]
    for (let j = 0; j + 3 < b.length; j += 2) {
      const [x3, y3, x4, y4] = [b[j] ?? 0, b[j + 1] ?? 0, b[j + 2] ?? 0, b[j + 3] ?? 0]
      const d = (x2 - x1) * (y4 - y3) - (y2 - y1) * (x4 - x3)
      if (d === 0) continue
      const t = ((x3 - x1) * (y4 - y3) - (y3 - y1) * (x4 - x3)) / d
      const u = ((x3 - x1) * (y2 - y1) - (y3 - y1) * (x2 - x1)) / d
      // Half-open, so a crossing at a sample point counts once.
      if (t >= 0 && t < 1 && u >= 0 && u < 1) return true
    }
  }
  return false
}

/** Crossings, total edge length, bends, area and aspect ratio of a placement. Plain. */
export const quality = (graph: Graph, placed: Placed): {
  readonly crossings: number
  readonly length: number
  readonly bends: number
  readonly area: number
  readonly aspect: number
} => {
  const lines = placed.routes.map((r) => sample(r))
  let crossings = 0
  for (let i = 0; i < lines.length; i++) {
    for (let j = i + 1; j < lines.length; j++) {
      const [a, b] = [graph.edges[i], graph.edges[j]]
      if (
        a !== undefined && b !== undefined && (a.from === b.from || a.to === b.to || a.from === b.to || a.to === b.from)
      ) continue
      if (crosses(lines[i] ?? [], lines[j] ?? [])) crossings++
    }
  }
  let length = 0
  for (const l of lines) {
    for (let i = 0; i + 3 < l.length; i += 2) {
      length += Math.hypot((l[i + 2] ?? 0) - (l[i] ?? 0), (l[i + 3] ?? 0) - (l[i + 1] ?? 0))
    }
  }
  const bends = placed.routes.reduce((s, r) => s + Math.max(0, (r.length - 2) / 6 - 1), 0)
  const { height, width } = placed
  const aspect = width === 0 || height === 0 ? 1 : Math.max(width / height, height / width)
  return { crossings, length, bends, area: width * height, aspect }
}

/** Runs several engines and keeps the placement with the lowest score (fewest crossings by default). */
export const best = (engines: ReadonlyArray<Engine>, score?: (placed: Placed) => number): Engine => ({
  name: `best(${engines.map((e) => e.name).join(",")})`,
  honors: (engines[0]?.honors ?? []).filter((t) => engines.every((e) => e.honors.includes(t))),
  run: (graph, spacing) =>
    Run.best(engines.map((e) => e.run(graph, spacing)), score ?? ((p) => quality(graph, p).crossings))
})
