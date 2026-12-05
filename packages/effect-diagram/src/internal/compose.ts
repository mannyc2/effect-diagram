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
import {
  type Box,
  type End,
  facing,
  indexOf,
  link,
  misaligned,
  moveFlat,
  NONE,
  pushMap,
  rounded,
  sizes,
  straight,
  targetIds,
  v,
  withRoutes
} from "./place.ts"
import * as Run from "./run.ts"

type Rule = Layout.Rule
type Graph = Layout.Graph
type Placed = Layout.Placed
type Engine = Layout.Engine
type Tag = Layout.Tag
type GroupRule = Extract<Rule, { readonly _tag: "Group" }>
type Box4 = readonly [number, number, number, number]
type Extent = [number, number, number, number]

interface Detour {
  readonly blocks: Obstacles
  readonly tb: boolean
  readonly s: number
  readonly u: number
  readonly start: number
  readonly end: number
  v0: number
  v1: number
}

type Leg = { readonly d: Detour; readonly atStart: boolean; readonly length: number }

interface Level {
  readonly id: string
  readonly graph: Graph
  readonly edges: ReadonlyArray<number>
  readonly engine: Engine
  readonly gap: number | undefined
  placed: Placed
  minX: number
  minY: number
  w: number
  h: number
}

const NO_BOX: Box4 = [0, 0, 0, 0]
const CELL = 128
const WIDE = 64

const warn = (
  code: Problem.Problem["code"],
  at: string,
  message: string,
  extra?: Partial<Problem.Problem>
): Problem.Problem => ({ code, severity: "warning", at, message, ...extra })

const grow = (b: Extent, x0: number, y0: number, x1: number, y1: number): void => {
  b[0] = Math.min(b[0], x0)
  b[1] = Math.min(b[1], y0)
  b[2] = Math.max(b[2], x1)
  b[3] = Math.max(b[3], y1)
}

const growBox = (b: Extent, cx: number, cy: number, w: number, h: number): void =>
  grow(b, cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2)

const growPts = (b: Extent, p: ArrayLike<number>): void => {
  for (let i = 0; i + 1 < p.length; i += 2) grow(b, v(p, i), v(p, i + 1), v(p, i), v(p, i + 1))
}

const growGraph = (
  b: Extent,
  nodes: Graph["nodes"],
  x: Float64Array,
  y: Float64Array,
  routes: ReadonlyArray<Float64Array>
): void => {
  for (let i = 0; i < nodes.length; i++) {
    const nd = nodes[i]
    if (nd !== undefined) growBox(b, v(x, i), v(y, i), nd.width, nd.height)
  }
  for (let i = 0; i < routes.length; i++) growPts(b, routes[i] ?? NONE)
}

const overlaps = (b: Box4, x0: number, y0: number, x1: number, y1: number, pad = 2): boolean =>
  x0 < b[2] - pad && x1 > b[0] + pad && y0 < b[3] - pad && y1 > b[1] + pad

const scanOut = (center: number, maxDist: number, ok: (at: number) => boolean): number | undefined => {
  if (ok(center)) return center
  for (let d = 4; d <= maxDist; d += 4) {
    if (ok(center + d)) return center + d
    if (ok(center - d)) return center - d
  }
  return undefined
}

const bezier = (r: Float64Array, i: number, t: number, axis: number): number => {
  const u = 1 - t
  const a = i + axis
  return u * u * u * v(r, a - 2) + 3 * u * u * t * v(r, a) + 3 * u * t * t * v(r, a + 2) + t * t * t * v(r, a + 4)
}

const cubicMid = (r: Float64Array, axis: number): number =>
  (v(r, axis) + 3 * v(r, axis + 2) + 3 * v(r, axis + 4) + v(r, axis + 6)) / 8

/** Whether a route (a chain of cubics) passes through an obstacle (each 2 px in from its borders). */
const throughBoxes = (route: Float64Array, query: Obstacles): boolean => {
  const b: Extent = [Infinity, Infinity, -Infinity, -Infinity]
  growPts(b, route)
  const near = (b[2] - b[0]) * (b[3] - b[1]) <= query.small ? query.rect(b[0], b[1], b[2], b[3]) : undefined
  if (near !== undefined && near.length === 0) return false
  for (let i = 2; i + 5 < route.length; i += 6) {
    for (let s = 1; s < 24; s++) {
      const x = bezier(route, i, s / 24, 0)
      const y = bezier(route, i, s / 24, 1)
      if (near === undefined) {
        if (query.point(x, y)) return true
      } else {
        for (let j = 0; j < near.length; j++) if (overlaps(near[j] ?? NO_BOX, x, y, x, y)) return true
      }
    }
  }
  return false
}

const uvRect = (q: Obstacles, tb: boolean, u0: number, u1: number, v0: number, v1: number): Array<Box4> => {
  const lu = Math.min(u0, u1)
  const hu = Math.max(u0, u1)
  const lv = Math.min(v0, v1)
  const hv = Math.max(v0, v1)
  return tb ? q.rect(lu, lv, hu, hv) : q.rect(lv, lu, hv, hu)
}

const clearLeg = (bx: Box, tb: boolean, query: Obstacles, from: number, u: number): number | undefined => {
  const len = tb ? bx[3] : bx[2]
  const m = tb ? bx[1] : bx[0]
  const near = uvRect(query, tb, from, u, m - len * 0.35 - 1, m + len * 0.35 + 1)
  const l = Math.min(from, u)
  const h = Math.max(from, u)
  return scanOut(m, len * 0.35, (pos) => {
    for (let i = 0; i < near.length; i++) {
      const o = near[i] ?? NO_BOX
      if (tb ? overlaps(o, l, pos, h, pos) : overlaps(o, pos, l, pos, h)) return false
    }
    return true
  })
}

/** Shorter clear bracket detour on either side of the flow; undefined when neither side is clear. */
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
  const side = (s: number): (Detour & { readonly cost: number }) | undefined => {
    const start = tb ? a[0] + (s * a[2]) / 2 : a[1] + (s * a[3]) / 2
    const end = tb ? b[0] + (s * b[2]) / 2 : b[1] + (s * b[3]) / 2
    let u = s < 0 ? Math.min(start, end) - gap : Math.max(start, end) + gap
    let v0 = tb ? a[1] : a[0]
    let v1 = tb ? b[1] : b[0]
    let clear = false
    for (let tries = 0; tries < 24 && !clear; tries++) {
      const legA = clearLeg(a, tb, query, start, u)
      const legB = clearLeg(b, tb, query, end, u)
      if (legA === undefined || legB === undefined) return undefined
      v0 = legA
      v1 = legB
      const lo = Math.min(v0, v1)
      const hi = Math.max(v0, v1)
      const hit = uvRect(query, tb, u, u, lo, hi)
      clear = hit.length === 0
      for (let i = 0; i < hit.length; i++) {
        const bx = hit[i] ?? NO_BOX
        u = s < 0 ? Math.min(u, (tb ? bx[0] : bx[1]) - gap) : Math.max(u, (tb ? bx[2] : bx[3]) + gap)
      }
      const free = clear && past !== undefined ? past(tb, s, u, lo, hi) : u
      if (free !== u) {
        u = free
        clear = false
      }
    }
    return clear && u >= min
      ? { blocks: query, tb, s, u, start, end, v0, v1, cost: Math.abs(u - start) + Math.abs(u - end) }
      : undefined
  }
  const left = side(-1)
  const right = side(1)
  return left === undefined || (right !== undefined && right.cost < left.cost) ? right : left
}

const clearDetour = (d: Detour): boolean =>
  uvRect(d.blocks, d.tb, d.start, d.u, d.v0, d.v0).length === 0 &&
  uvRect(d.blocks, d.tb, d.u, d.u, d.v0, d.v1).length === 0 &&
  uvRect(d.blocks, d.tb, d.u, d.end, d.v1, d.v1).length === 0

/** Spreads legs sharing one side of a box so brackets nest without crossing. */
const spreadLegs = (legs: ReadonlyArray<Leg>): void => {
  const pos = (l: Leg) => (l.atStart ? l.d.v0 : l.d.v1)
  const runs = (l: Leg) => Math.sign((l.atStart ? l.d.v1 : l.d.v0) - pos(l)) || 1
  const depth = (l: Leg) => Math.abs(l.d.u - (l.atStart ? l.d.start : l.d.end))
  const order = [...legs].sort((p, q) => runs(p) - runs(q) || (runs(p) < 0 ? depth(p) - depth(q) : depth(q) - depth(p)))
  const n = order.length
  const length = legs[0]?.length ?? 0
  const step = Math.min(16, (length * 0.6) / Math.max(1, n - 1))
  const centre = legs[0] === undefined ? 0 : pos(legs[0])
  const set = (l: Leg, val: number) => (l.atStart ? (l.d.v0 = val) : (l.d.v1 = val))
  const before = order.map(pos)
  const found = scanOut(0, Math.max(0, length * 0.35 - ((n - 1) / 2) * step), (sh) => {
    order.forEach((l, i) => set(l, centre + sh + (i - (n - 1) / 2) * step))
    return order.every((l) => clearDetour(l.d))
  })
  if (found === undefined) order.forEach((l, i) => set(l, before[i] ?? 0))
}

const flatOf = /*#__PURE__*/ new WeakMap<Engine, Engine>()
const flat = (e: Engine): Engine => flatOf.get(e) ?? e
const trusted = /*#__PURE__*/ new WeakSet<Engine>()
const whole = /*#__PURE__*/ new WeakSet<Engine>()
/** The built-in engines a page holds, each listed as it is made: a page that never names one never loads it. */
const held: Array<Engine> = []
const ALWAYS: ReadonlyArray<Tag> = ["Size", "Nudge"]

const unhonored = (
  rule: Rule,
  at: string,
  engine: Engine,
  available: ReadonlyArray<Engine>,
  group?: string
): Problem.Problem => {
  const other = available.find((e) => e.honors.includes(rule._tag) && e.name !== engine.name)
  const msg = `the ${engine.name} engine does not honour ${rule._tag}${group === undefined ? "" : ` in group ${group}`}`
  if (other === undefined) return warn("unhonored", at, msg)
  const description = group === undefined
    ? `lays out with ${other.name}, which honours ${rule._tag}`
    : `lays out group ${group} with ${other.name}`
  const fix = group === undefined
    ? { op: "add" as const, path: "/layout/engine", value: other.name, description }
    : { op: "add" as const, path: "/layout/rules/-", value: { _tag: "Group", group, engine: other.name }, description }
  return warn("unhonored", at, msg, { expected: other.name, fix: [fix] })
}

const unknownEngine = (at: string, msg: string, expected: ReadonlyArray<string>, value: string, path = at) =>
  warn("unknown-engine", at, msg, { expected, fix: [{ op: "replace", path, value }] })

/** Every part or line id a rule addresses; exhaustive over `Layout.Rule` (TypeScript narrows `r.targets`). */
const ruleIds = (r: Rule): ReadonlyArray<string> =>
  r._tag === "Pin"
    ? [r.part]
    : r._tag === "Gap"
    ? [r.from, r.to]
    : r._tag === "Group"
    ? [r.group]
    : r._tag === "Port"
    ? targetIds(r.lines)
    : targetIds(r.targets)

/** Keeps the parts of a rule that address a level's members; undefined when nothing is left. */
const narrow = (r: Rule, has: (id: string) => boolean, edges: ReadonlySet<string>): Rule | undefined => {
  if (r._tag === "Pin") return has(r.part) ? r : undefined
  if (r._tag === "Gap") return has(r.from) && has(r.to) ? r : undefined
  if (r._tag === "Group" || r._tag === "Nudge") return undefined
  const all = targetIds(r._tag === "Port" ? r.lines : r.targets)
  const kept = all.filter(r._tag === "Port" ? (id) => edges.has(id) : has)
  if (kept.length === 0) return undefined
  if (kept.length === all.length) return r
  return r._tag === "Port" ? { ...r, lines: kept } : { ...r, targets: kept }
}

/** Checks a custom engine's placement against the rules it says it honours; what it missed is `unmet`. */
const verify = (graph: Graph, placed: Placed, honors: ReadonlyArray<Tag>): Array<Rule> => {
  const index = indexOf(graph)
  const out: Array<Rule> = []
  let off: ReadonlyArray<Rule> | undefined
  for (const r of graph.rules) {
    if (!honors.includes(r._tag) || placed.unmet.includes(r)) continue
    if (r._tag === "Pin") {
      const i = index.get(r.part)
      if (
        i !== undefined && ((r.x !== undefined && Math.abs(v(placed.x, i) - r.x) > 0.5) ||
          (r.y !== undefined && Math.abs(v(placed.y, i) - r.y) > 0.5))
      ) out.push(r)
    } else if (r._tag === "Align") {
      if ((off ??= misaligned(graph, index, placed.x, placed.y, sizes(graph, index))).includes(r)) out.push(r)
    } else if (r._tag === "Gap") {
      const a = index.get(r.from)
      const b = index.get(r.to)
      if (a === undefined || b === undefined) continue
      if ((r.axis === "x" ? v(placed.x, b) - v(placed.x, a) : v(placed.y, b) - v(placed.y, a)) < r.min - 0.5) {
        out.push(r)
      }
    }
  }
  return out
}

const parentsOf = (groups: Graph["groups"], groupIx: ReadonlyMap<string, number>): Map<string, string> => {
  const parentOf = new Map<string, string>()
  for (const g of groups) {
    if (g.parent !== undefined && groupIx.has(g.parent) && g.parent !== g.id) parentOf.set(g.id, g.parent)
  }
  for (const g of groups) {
    const seen = new Set([g.id])
    for (let at = parentOf.get(g.id); at !== undefined; at = parentOf.get(at)) {
      if (seen.has(at)) {
        parentOf.delete(g.id)
        break
      }
      seen.add(at)
    }
  }
  return parentOf
}

const structure = (engine: Engine, given: Graph, spacing: Layout.Spacing, pointer = (_r: Rule) => "/layout/rules") => {
  const otherPin = (r: Rule) => r._tag === "Pin" && r.form !== undefined && r.form !== given.form
  const graph = given.rules.some(otherPin) ? { ...given, rules: given.rules.filter((r) => !otherPin(r)) } : given
  const nodeIx = indexOf(graph)
  const groupIx = new Map(graph.groups.map((g, i) => [g.id, i] as const))
  const parentOf = parentsOf(graph.groups, groupIx)
  const groupRules = new Map<string, GroupRule>()
  for (const r of graph.rules) if (r._tag === "Group") groupRules.set(r.group, r)
  const fe = flat(engine)
  const recursive = graph.groups.length > 0 && fe.honors.includes("Group") &&
    (!whole.has(fe) ||
      [...groupRules.values()].some((r) => r.gap !== undefined || (r.engine ?? engine.name) !== engine.name))
  const problems: Array<Problem.Problem> = []
  const chains = new Map<string, Array<string>>()
  const containerOf = (id: string): string => {
    const ni = nodeIx.get(id)
    if (ni === undefined) return parentOf.get(id) ?? ""
    const g = graph.nodes[ni]?.group
    return g !== undefined && groupIx.has(g) ? g : ""
  }
  const chainOf = (id: string): Array<string> => {
    const cached = chains.get(id)
    if (cached !== undefined) return cached
    const out: Array<string> = []
    chains.set(id, out)
    for (let c = containerOf(id); out.length <= graph.groups.length + 1; c = parentOf.get(c) ?? "") {
      out.push(c)
      if (c === "") break
    }
    return out
  }
  const repAt = (id: string, level: string): string | undefined => {
    const c = chainOf(id)
    const i = c.indexOf(level)
    return i < 0 ? undefined : i === 0 ? id : c[i - 1]
  }
  const known = (id: string): boolean => nodeIx.has(id) || groupIx.has(id)
  if (!recursive && !whole.has(fe)) {
    for (const r of groupRules.values()) problems.push(unhonored(r, pointer(r), engine, held))
  }
  const lines = new Set(graph.edges.map((e) => e.id))
  for (const r of graph.rules) {
    if (ruleIds(r).some((id) => known(id) || lines.has(id))) continue
    const at = pointer(r)
    problems.push(
      warn(
        "unmet",
        at,
        `the ${r._tag} rule names no part`,
        /\/\d+$/.test(at) ? { fix: [{ op: "remove", path: at }] } : undefined
      )
    )
  }
  const levelOfEdge = graph.edges.map((e) => {
    if (!known(e.from) || !known(e.to)) return undefined
    if (!recursive) return ""
    const b = chainOf(e.to)
    const lca = chainOf(e.from).find((c) => b.includes(c)) ?? ""
    const ra = repAt(e.from, lca)
    const rb = repAt(e.to, lca)
    if (ra !== undefined && rb !== undefined && (ra !== rb || e.from === e.to)) return lca
    problems.push(
      warn("omitted", "", `the line ${e.id} joins a part to the group around it and is not drawn`, { related: [e.id] })
    )
    return undefined
  })
  const children = new Map<string, Array<string>>()
  for (const g of graph.groups) pushMap(children, parentOf.get(g.id) ?? "", g.id)
  const order: Array<string> = []
  const visit = (g: string) => {
    for (const c of children.get(g) ?? []) visit(c)
    order.push(g)
  }
  if (recursive) visit("")
  else order.push("")
  return {
    graph,
    engine,
    edgeGap: Math.max(10, spacing.edge / 2),
    pointer,
    problems,
    nodeIx,
    groupIx,
    parentOf,
    groupRules,
    recursive,
    levelOfEdge,
    children,
    order,
    levels: new Map<string, Level>(),
    containerOf,
    chainOf,
    repAt,
    known
  }
}
type K = ReturnType<typeof structure>

const directionOf = (k: K, g: string): Layout.Direction =>
  g === "" ? k.graph.direction : k.groupRules.get(g)?.direction ?? directionOf(k, k.parentOf.get(g) ?? "")

const engineOf = (k: K, g: string): Engine => {
  if (g === "") return k.engine
  const rule = k.groupRules.get(g)
  const name = rule?.engine
  if (rule === undefined || name === undefined) return engineOf(k, k.parentOf.get(g) ?? "")
  const found = name === k.engine.name ? k.engine : held.find((e) => e.name === name)
  if (found !== undefined) return found
  const parent = engineOf(k, k.parentOf.get(g) ?? "")
  const at = k.pointer(rule)
  const msg = `no engine named ${name} is available for group ${g}`
  k.problems.push(unknownEngine(at, msg, held.map((e) => e.name), parent.name, `${at}/engine`))
  return parent
}

const UNPLACED: Placed = { width: 0, height: 0, x: NONE, y: NONE, routes: [], groups: NONE, unmet: [] }

const levelEdgesOf = (k: K, id: string, edges: ReadonlyArray<number>) => {
  const { graph, recursive } = k
  const end = (x: string) =>
    recursive ? k.repAt(x, id) : k.groupIx.has(x) ? graph.nodes.find((n) => k.chainOf(n.id).includes(x))?.id : x
  const list: Array<Graph["edges"][number]> = []
  const of: Array<number> = []
  for (let j = 0; j < edges.length; j++) {
    const i = v(edges, j)
    const e = graph.edges[i]
    const from = e === undefined ? undefined : end(e.from)
    const to = e === undefined ? undefined : end(e.to)
    if (e === undefined || from === undefined || to === undefined) continue
    list.push(from === e.from && to === e.to ? e : { ...e, from, to })
    of.push(i)
  }
  return { list, of }
}

const levelRules = (
  k: K,
  id: string,
  eng: Engine,
  memberSet: ReadonlySet<string>,
  edgeIds: ReadonlySet<string>
): Array<Rule> => {
  const { graph, recursive } = k
  const fe = flat(eng)
  const kept = graph.rules.flatMap((r) =>
    r._tag === "Group" && !recursive && whole.has(fe) ? [r] : narrow(r, (x) => memberSet.has(x), edgeIds) ?? []
  )
  for (const r of kept) {
    if (fe.honors.includes(r._tag) || ALWAYS.includes(r._tag)) continue
    const orig = graph.rules.find((o) => o === r) ?? graph.rules.find((o) => o._tag === r._tag) ?? r
    if (k.problems.some((p) => p.code === "unhonored" && p.at === k.pointer(orig))) continue
    k.problems.push(unhonored(orig, k.pointer(orig), eng, held, id === "" ? undefined : id))
  }
  return kept
}

const build = (k: K, id: string): Level => {
  const { graph, recursive } = k
  const memberNodes = recursive ? graph.nodes.filter((n) => k.containerOf(n.id) === id) : graph.nodes
  const memberGroups = recursive ? k.children.get(id) ?? [] : []
  const edges: Array<number> = []
  for (let i = 0; i < k.levelOfEdge.length; i++) if (k.levelOfEdge[i] === id) edges.push(i)
  const eng = engineOf(k, id)
  const direct = !recursive && edges.length === graph.edges.length &&
    graph.edges.every((e) => !k.groupIx.has(e.from) && !k.groupIx.has(e.to))
  const mapped = direct ? { list: graph.edges, of: edges } : levelEdgesOf(k, id, edges)
  const memberSet = new Set([...memberNodes.map((n) => n.id), ...memberGroups])
  const kept = levelRules(k, id, eng, memberSet, new Set(mapped.list.map((e) => e.id)))
  const levelGraph: Graph = direct ? graph : {
    direction: directionOf(k, id),
    nodes: recursive
      ? [
        ...memberNodes.map((n) => ({ id: n.id, width: n.width, height: n.height })),
        ...memberGroups.map((g) => ({ id: g, width: k.levels.get(g)?.w ?? 0, height: k.levels.get(g)?.h ?? 0 }))
      ]
      : memberNodes,
    edges: mapped.list,
    groups: recursive ? [] : graph.groups,
    rules: kept,
    ...(graph.previous === undefined ? {} : { previous: graph.previous })
  }
  const gap = id === "" ? undefined : k.groupRules.get(id)?.gap
  return { id, graph: levelGraph, edges: mapped.of, engine: eng, gap, placed: UNPLACED, minX: 0, minY: 0, w: 0, h: 0 }
}

const measure = (k: K, l: Level): void => {
  const ext: Extent = [Infinity, Infinity, -Infinity, -Infinity]
  growGraph(ext, l.graph.nodes, l.placed.x, l.placed.y, l.placed.routes)
  if (ext[0] === Infinity) ext.fill(0)
  l.minX = ext[0]
  l.minY = ext[1]
  const b = l.id === "" ? undefined : k.graph.groups[k.groupIx.get(l.id) ?? -1]
  if (b === undefined) {
    l.w = ext[2] - ext[0]
    l.h = ext[3] - ext[1]
    return
  }
  const empty = l.graph.nodes.length === 0
  l.w = Math.max(Math.max(ext[2] - ext[0], empty ? 48 : 0), b.label?.width ?? 0) + 2 * b.padding
  l.h = Math.max(ext[3] - ext[1], empty ? 24 : 0) + 2 * b.padding + (b.label === undefined ? 0 : b.label.height + 4)
}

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
    if (later !== undefined) {
      return warn("clash", k.pointer(r), `a later ${later._tag} rule places ${part} on ${axis} too; the later wins`, {
        related: [k.pointer(later)]
      })
    }
  }
  const n = r._tag === "Pin" ? l.graph.nodes.findIndex((o) => o.id === r.part) : -1
  if (r._tag !== "Pin" || n < 0 || flat(l.engine) !== layeredFlat) return undefined
  const dir = l.graph.direction
  const along = dir === "TB" || dir === "BT" ? "y" : "x"
  const asked = r[along]
  const d = v(along === "y" ? l.placed.y : l.placed.x, n) - (asked ?? 0)
  if (asked === undefined || d * (dir === "TB" || dir === "LR" ? 1 : -1) <= 0.5) return undefined
  const msg = `the pin puts ${r.part} before the lines into it; it is drawn ${Math.round(Math.abs(d))} px along`
  return warn("pin-against-flow", k.pointer(r), msg)
}

const rest = (r: Rule) => Object.entries(r).filter(([key]) => key !== "targets" && key !== "lines")
const sameRule = (a: Rule, b: Rule): boolean => {
  const p = rest(a)
  const q = rest(b)
  return p.length === q.length && p.every(([key, val], i) => q[i]?.[0] === key && q[i]?.[1] === val)
}

const makeOut = (graph: Graph) => ({
  X: new Float64Array(graph.nodes.length),
  Y: new Float64Array(graph.nodes.length),
  G: new Float64Array(graph.groups.length * 4),
  routes: graph.edges.map(() => NONE),
  labels: new Float64Array(graph.edges.length * 2).fill(NaN),
  unmet: new Array<Rule>(),
  said: new Set<Rule>()
})
type Out = ReturnType<typeof makeOut>

const recordUnmet = (k: K, l: Level, out: Out): void => {
  for (const r of l.placed.unmet) {
    const orig = k.graph.rules.find((o) => o === r) ?? k.graph.rules.find((o) => sameRule(o, r)) ?? r
    if (out.unmet.includes(orig) || out.said.has(orig)) continue
    const said = unmetAs(k, l, orig)
    if (said === undefined) out.unmet.push(orig)
    else {
      out.said.add(orig)
      k.problems.push(said)
    }
  }
}

const moveRoutes = (l: Level, out: Out, dx: number, dy: number): void => {
  const p = l.placed
  const own = trusted.has(flat(l.engine))
  for (let j = 0; j < l.edges.length; j++) {
    const i = l.edges[j] ?? -1
    const r = p.routes[j]
    if (r === undefined || i < 0) continue
    const moved = own ? r : new Float64Array(r)
    moveFlat(moved, dx, dy)
    out.routes[i] = moved
    const lx = p.labels?.[j * 2] ?? NaN
    if (Number.isNaN(lx)) continue
    out.labels[i * 2] = lx + dx
    out.labels[i * 2 + 1] = (p.labels?.[j * 2 + 1] ?? 0) + dy
  }
}

const assemble = (k: K): Out => {
  const { graph } = k
  const out = makeOut(graph)
  const pinned = graph.rules.some((r) => r._tag === "Pin")
  const place = (l: Level, ox: number, oy: number) => {
    const p = l.placed
    const dx = l.id === "" && pinned ? 0 : ox - l.minX
    const dy = l.id === "" && pinned ? 0 : oy - l.minY
    recordUnmet(k, l, out)
    for (let i = 0; i < l.graph.nodes.length; i++) {
      const node = l.graph.nodes[i]
      if (node === undefined) continue
      const cx = v(p.x, i) + dx
      const cy = v(p.y, i) + dy
      const ni = k.nodeIx.get(node.id)
      if (ni !== undefined && (!k.recursive || k.containerOf(node.id) === l.id)) {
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
      out.G.set([x, y, node.width, node.height], gi * 4)
      place(inner, x + b.padding, y + b.padding + (b.label === undefined ? 0 : b.label.height + 4))
    }
    moveRoutes(l, out, dx, dy)
    if (!k.recursive && p.groups.length === graph.groups.length * 4) {
      for (let i = 0; i < p.groups.length; i++) out.G[i] = v(p.groups, i) + (i % 4 === 0 ? dx : i % 4 === 1 ? dy : 0)
    }
  }
  const root = k.levels.get("")
  if (root !== undefined) place(root, 0, 0)
  return out
}

const boxOf = (k: K, out: Out, id: string): Box | undefined => {
  const ni = k.nodeIx.get(id)
  const node = k.graph.nodes[ni ?? -1]
  if (ni !== undefined && node !== undefined) return [v(out.X, ni), v(out.Y, ni), node.width, node.height]
  const gi = k.groupIx.get(id) ?? -1
  const w = v(out.G, gi * 4 + 2)
  const h = v(out.G, gi * 4 + 3)
  return gi < 0 || w === 0 ? undefined : [v(out.G, gi * 4) + w / 2, v(out.G, gi * 4 + 1) + h / 2, w, h]
}

const cellKey = (cx: number, cy: number): number => (cx + 32_768) * 65_536 + cy + 32_768

const indexBoxes = (k: K, out: Out) => {
  const items: Array<readonly [Box4, string, number]> = []
  for (let i = 0; i < k.graph.nodes.length; i++) {
    const nd = k.graph.nodes[i]
    if (nd === undefined) continue
    const x = v(out.X, i)
    const y = v(out.Y, i)
    items.push([[x - nd.width / 2, y - nd.height / 2, x + nd.width / 2, y + nd.height / 2], nd.id, 0])
  }
  for (let i = 0; i < k.graph.groups.length; i++) {
    const g = k.graph.groups[i]
    const w = v(out.G, i * 4 + 2)
    if (g === undefined || w <= 0) continue
    const x = v(out.G, i * 4)
    const y = v(out.G, i * 4 + 1)
    const p = g.padding
    items.push([[x, y, x + w, y + v(out.G, i * 4 + 3)], g.id, 1])
    if (g.label !== undefined) {
      items.push([[x + p - 4, y + p - 2, x + p + g.label.width + 6, y + p + g.label.height + 2], g.id, 2])
    }
  }
  const cells = new Map<number, Array<number>>()
  const wide: Array<number> = []
  if (items.length > 48) {
    for (let i = 0; i < items.length; i++) {
      const b = items[i]?.[0] ?? NO_BOX
      const cx0 = Math.floor(b[0] / CELL)
      const cx1 = Math.floor(b[2] / CELL)
      const cy0 = Math.floor(b[1] / CELL)
      const cy1 = Math.floor(b[3] / CELL)
      if (!((cx1 - cx0 + 1) * (cy1 - cy0 + 1) <= WIDE)) {
        wide.push(i)
        continue
      }
      for (let cx = cx0; cx <= cx1; cx++) for (let cy = cy0; cy <= cy1; cy++) pushMap(cells, cellKey(cx, cy), i)
    }
  }
  return { items, cells, wide, stamp: new Int32Array(items.length), tick: 0 }
}
type Boxes = ReturnType<typeof indexBoxes>

/** Visits boxes intersecting `(x0, y0, x1, y1)`; stops early when `test` returns true. */
const someNear = (ix: Boxes, x0: number, y0: number, x1: number, y1: number, test: (i: number) => boolean): boolean => {
  if (ix.items.length <= 48) {
    for (let i = 0; i < ix.items.length; i++) if (test(i)) return true
    return false
  }
  const tick = ++ix.tick
  for (let cx = Math.floor(x0 / CELL); cx <= Math.floor(x1 / CELL); cx++) {
    for (let cy = Math.floor(y0 / CELL); cy <= Math.floor(y1 / CELL); cy++) {
      const list = ix.cells.get(cellKey(cx, cy))
      for (let j = 0; list !== undefined && j < list.length; j++) {
        const i = v(list, j)
        if (ix.stamp[i] !== tick) {
          ix.stamp[i] = tick
          if (test(i)) return true
        }
      }
    }
  }
  for (let j = 0; j < ix.wide.length; j++) if (test(v(ix.wide, j))) return true
  return false
}

const obstaclesFor = (k: K, ix: Boxes, a: string, b: string, groups: boolean) => {
  const ca = k.chainOf(a)
  const cb = k.chainOf(b)
  const holds = (id: string) => id === a || id === b || ca.includes(id) || cb.includes(id)
  const boxIf = (i: number): Box4 | undefined => {
    const it = ix.items[i]
    if (it === undefined) return undefined
    const skip = it[2] === 0 ? it[1] === a || it[1] === b : it[2] === 1 ? !groups || holds(it[1]) : !holds(it[1])
    return skip ? undefined : it[0]
  }
  return {
    small: ix.items.length <= 48 ? Infinity : 9 * CELL * CELL,
    rect: (x0: number, y0: number, x1: number, y1: number): Array<Box4> => {
      const found: Array<Box4> = []
      someNear(ix, x0, y0, x1, y1, (i) => {
        const bx = boxIf(i)
        if (bx !== undefined && overlaps(bx, x0, y0, x1, y1)) found.push(bx)
        return false
      })
      return found
    },
    point: (x: number, y: number): boolean =>
      someNear(ix, x, y, x, y, (i) => {
        const bx = boxIf(i)
        return bx !== undefined && overlaps(bx, x, y, x, y)
      })
  }
}
type Obstacles = ReturnType<typeof obstaclesFor>

const boxesAround = (k: K, out: Out): void => {
  const parts = [...k.graph.nodes.map((n) => n.id), ...k.graph.groups.map((g) => g.id)]
  const byDepth = [...k.graph.groups].sort((a, b) => k.chainOf(b.id).length - k.chainOf(a.id).length)
  for (const g of byDepth) {
    const gi = k.groupIx.get(g.id) ?? 0
    if (v(out.G, gi * 4 + 2) > 0) continue
    const ext: Extent = [Infinity, Infinity, -Infinity, -Infinity]
    for (let pi = 0; pi < parts.length; pi++) {
      const id = parts[pi] ?? ""
      const b = k.chainOf(id).includes(g.id) ? boxOf(k, out, id) : undefined
      if (b !== undefined) growBox(ext, b[0], b[1], b[2], b[3])
    }
    if (ext[0] === Infinity) continue
    const labelH = g.label === undefined ? 0 : g.label.height + 4
    const p = g.padding
    out.G.set([
      ext[0] - p,
      ext[1] - p - labelH,
      Math.max(ext[2] - ext[0], g.label?.width ?? 0) + 2 * p,
      ext[3] - ext[1] + 2 * p + labelH
    ], gi * 4)
  }
}

const sideEnd = (bx: Box, s: number, tb: boolean): End =>
  tb ? [bx[0], bx[1] + (s * bx[3]) / 2, 0, s] : [bx[0] + (s * bx[2]) / 2, bx[1], s, 0]

const addLeg = (legsAt: Map<string, Array<Leg>>, key: string, d: Detour, atStart: boolean, bx: Box): void =>
  pushMap(legsAt, key, { d, atStart, length: d.tb ? bx[3] : bx[2] })

const lay = (
  out: Out,
  detours: ReadonlyArray<{ readonly i: number; readonly d: Detour }>,
  legsAt: ReadonlyMap<string, Array<Leg>>
): void => {
  for (const legs of legsAt.values()) if (legs.length > 1) spreadLegs(legs)
  for (const { d, i } of detours) {
    const pt = (u: number, pos: number): readonly [number, number] => (d.tb ? [u, pos] : [pos, u])
    out.routes[i] = rounded([pt(d.start, d.v0), pt(d.u, d.v0), pt(d.u, d.v1), pt(d.end, d.v1)], 12)
    if (Number.isNaN(out.labels[i * 2] ?? NaN)) continue
    const mid = (d.v0 + d.v1) / 2
    out.labels[i * 2] = d.tb ? d.u : mid
    out.labels[i * 2 + 1] = d.tb ? mid : d.u
  }
}

const directRoute = (a: Box, b: Box, dir: Layout.Direction): Float64Array => {
  const tb = dir === "TB" || dir === "BT"
  const sign = dir === "TB" || dir === "LR" ? 1 : -1
  const down = (tb ? b[1] : b[0]) * sign - (tb ? b[3] : b[2]) / 2 >=
    (tb ? a[1] : a[0]) * sign + (tb ? a[3] : a[2]) / 2
  const from = down ? sideEnd(a, sign, tb) : facing(a[0], a[1], a[2], a[3], b[0], b[1])
  const to = down ? sideEnd(b, -sign, tb) : facing(b[0], b[1], b[2], b[3], a[0], a[1])
  return link(from, to)
}

const reroute = (k: K, out: Out): void => {
  let ix: Boxes | undefined
  const detours: Array<{ readonly i: number; readonly d: Detour }> = []
  const legsAt = new Map<string, Array<Leg>>()
  for (let i = 0; i < k.graph.edges.length; i++) {
    const e = k.graph.edges[i]
    const lv = k.levelOfEdge[i]
    if (e === undefined || lv === undefined || (out.routes[i]?.length ?? 0) < 8) continue
    if (k.repAt(e.from, lv) === e.from && k.repAt(e.to, lv) === e.to) continue
    const a = boxOf(k, out, e.from)
    const b = boxOf(k, out, e.to)
    if (a === undefined || b === undefined) continue
    const dir = directionOf(k, lv)
    const r = directRoute(a, b, dir)
    ix ??= indexBoxes(k, out)
    const d = throughBoxes(r, obstaclesFor(k, ix, e.from, e.to, false))
      ? bracket(a, b, dir, obstaclesFor(k, ix, e.from, e.to, true), k.edgeGap)
      : undefined
    if (d === undefined) {
      out.routes[i] = r
      if (!Number.isNaN(out.labels[i * 2] ?? NaN)) {
        out.labels[i * 2] = cubicMid(r, 0)
        out.labels[i * 2 + 1] = cubicMid(r, 1)
      }
      continue
    }
    detours.push({ i, d })
    addLeg(legsAt, `${e.from}\u0000${d.s}`, d, true, a)
    addLeg(legsAt, `${e.to}\u0000${d.s}`, d, false, b)
  }
  lay(out, detours, legsAt)
}

const boxAt = (w: number, h: number, x: number, y: number): Box4 => [x - w / 2, y - h / 2, x + w / 2, y + h / 2]

const placeDetourLabels = (
  k: K,
  out: Out,
  ix: Boxes,
  lanes: ReadonlyArray<{ readonly d: Detour }>,
  detours: ReadonlyArray<{ readonly i: number; readonly d: Detour }>
): void => {
  const moved = new Set(detours.map((t) => t.i))
  const blocked: Array<Box4> = ix.items.flatMap((it) => (it[2] === 1 ? [] : [it[0]]))
  k.graph.edges.forEach((e, i) => {
    const r = out.routes[i] ?? NONE
    if (moved.has(i) || e.label === undefined) return
    if (!Number.isNaN(out.labels[i * 2] ?? NaN)) {
      blocked.push(boxAt(e.label.width, e.label.height, v(out.labels, i * 2), v(out.labels, i * 2 + 1)))
    } else if (r.length === 8) blocked.push(boxAt(e.label.width, e.label.height, cubicMid(r, 0), cubicMid(r, 1)))
  })
  const hit = (list: ReadonlyArray<Box4>, b: Box4) => list.some((o) => overlaps(o, b[0], b[1], b[2], b[3], 0))
  for (const { d, i } of detours) {
    const lb = k.graph.edges[i]?.label
    if (lb === undefined) continue
    const lo = Math.min(d.v0, d.v1)
    const hi = Math.max(d.v0, d.v1)
    const lines = lanes.flatMap(({ d: o }): Array<Box4> => {
      if (o === d) return []
      const [p, q] = [Math.min(o.v0, o.v1), Math.max(o.v0, o.v1)]
      return [o.tb ? [o.u - 1, p, o.u + 1, q] : [p, o.u - 1, q, o.u + 1]]
    })
    const at = (pos: number) => (d.tb ? boxAt(lb.width, lb.height, d.u, pos) : boxAt(lb.width, lb.height, pos, d.u))
    const free = (pos: number, apart: boolean) => !hit(blocked, at(pos)) && !(apart && hit(lines, at(pos)))
    const mid = (lo + hi) / 2
    const pos = scanOut(mid, (hi - lo) / 2, (s) => free(s, true)) ??
      scanOut(mid, (hi - lo) / 2, (s) => free(s, false)) ?? mid
    out.labels[i * 2] = d.tb ? d.u : pos
    out.labels[i * 2 + 1] = d.tb ? pos : d.u
    blocked.push(at(pos))
  }
}

const around = (k: K, out: Out): void => {
  let ix: Boxes | undefined
  const gap = k.edgeGap
  const wanted = k.graph.edges.flatMap((e, i) => {
    const r = out.routes[i]
    const a = boxOf(k, out, e.from)
    const b = boxOf(k, out, e.to)
    if (r === undefined || r.length < 8 || e.from === e.to || a === undefined || b === undefined) return []
    ix ??= indexBoxes(k, out)
    const blocks = obstaclesFor(k, ix, e.from, e.to, false)
    return throughBoxes(r, blocks) ? [{ i, e, a, b, blocks, far: Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) }] : []
  }).sort((p, q) => p.far - q.far)
  if (ix === undefined || wanted.length === 0) return
  const lanes: Array<{ readonly d: Detour; readonly half: number }> = []
  const past = (h: number) => (tb: boolean, s: number, u: number, lo: number, hi: number): number => {
    let at = u
    for (let moved = true; moved;) {
      moved = false
      for (const l of lanes) {
        const sep = Math.max(gap, Math.max(l.half, tb ? 0 : h) + 4)
        const p = Math.min(l.d.v0, l.d.v1)
        const q = Math.max(l.d.v0, l.d.v1)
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
    const sz = e.label ?? { width: 0, height: 0 }
    const h = sz.height / 2
    const tb = bracket(a, b, "TB", blocks, gap, sz.width / 2, past(h))
    const lr = bracket(a, b, "LR", blocks, Math.max(gap, h + 4), h, past(h))
    const d = tb === undefined || (lr !== undefined && cost(lr) < cost(tb)) ? lr : tb
    if (d === undefined) continue
    lanes.push({ d, half: d.tb ? 0 : h })
    detours.push({ i, d })
    addLeg(legsAt, `${e.from}\u0000${d.tb}\u0000${d.s}`, d, true, a)
    addLeg(legsAt, `${e.to}\u0000${d.tb}\u0000${d.s}`, d, false, b)
  }
  lay(out, detours, legsAt)
  placeDetourLabels(k, out, ix, lanes, detours)
}

const fixEnd = (k: K, out: Out, i: number, id: string, atEnd: boolean): void => {
  const b = boxOf(k, out, id)
  const cur = out.routes[i]
  if (b === undefined || cur === undefined) return
  const [cx, cy, w, h] = b
  const n = cur.length
  const px = v(cur, atEnd ? n - 2 : 0)
  const py = v(cur, atEnd ? n - 1 : 1)
  const within = Math.abs(px - cx) < w / 2 - 0.5 && Math.abs(py - cy) < h / 2 - 0.5
  if (!within && (Math.abs(Math.abs(px - cx) - w / 2) < 0.75 || Math.abs(Math.abs(py - cy) - h / 2) < 0.75)) return
  if (within) {
    const oi = atEnd ? n - 8 : 6
    const ox = v(cur, oi)
    const oy = v(cur, oi + 1)
    const q = facing(cx, cy, w, h, ox, oy)
    const seg = atEnd ? straight(ox, oy, q[0], q[1]).subarray(2) : straight(q[0], q[1], ox, oy)
    const r = new Float64Array(n)
    r.set(atEnd ? cur.subarray(0, n - 6) : seg)
    r.set(atEnd ? seg : cur.subarray(8), atEnd ? n - 6 : 8)
    out.routes[i] = r
    return
  }
  const q = facing(cx, cy, w, h, px, py)
  const reach = Math.max(10, Math.hypot(q[0] - px, q[1] - py) / 2)
  const ci = atEnd ? n - 4 : 2
  const tx = px - v(cur, ci)
  const ty = py - v(cur, ci + 1)
  const tl = Math.hypot(tx, ty) || 1
  const seg = [px + (tx / tl) * reach, py + (ty / tl) * reach, q[0] + q[2] * reach, q[1] + q[3] * reach, q[0], q[1]]
  const r = new Float64Array(n + 6)
  if (atEnd) {
    r.set(cur)
    r.set(seg, n)
  } else {
    for (let j = 0; j < 6; j += 2) {
      r[j] = v(seg, 4 - j)
      r[j + 1] = v(seg, 5 - j)
    }
    r.set(cur, 6)
  }
  out.routes[i] = r
}

const normalise = (k: K, out: Out): Placed & { readonly labels: Float64Array } => {
  const { graph } = k
  const { G, X, Y, labels, routes } = out
  const ext: Extent = [0, 0, 0, 0]
  growGraph(ext, graph.nodes, X, Y, routes)
  for (let i = 0; i < graph.groups.length; i++) {
    const w = v(G, i * 4 + 2)
    if (w > 0) grow(ext, v(G, i * 4), v(G, i * 4 + 1), v(G, i * 4) + w, v(G, i * 4 + 1) + v(G, i * 4 + 3))
  }
  for (let i = 0; i < graph.edges.length; i++) {
    const lb = graph.edges[i]?.label
    const lx = labels[i * 2] ?? NaN
    if (lb !== undefined && !Number.isNaN(lx)) growBox(ext, lx, v(labels, i * 2 + 1), lb.width, lb.height)
  }
  if (ext[0] < 0 || ext[1] < 0) {
    const sx = -ext[0]
    const sy = -ext[1]
    moveFlat(X, sx, 0, 1)
    moveFlat(Y, sy, 0, 1)
    for (let i = 0; i < G.length; i += 4) {
      if (v(G, i + 2) > 0) {
        G[i] = v(G, i) + sx
        G[i + 1] = v(G, i + 1) + sy
      }
    }
    for (let i = 0; i < routes.length; i++) moveFlat(routes[i] ?? NONE, sx, sy)
    moveFlat(labels, sx, sy)
    ext[2] += sx
    ext[3] += sy
  }
  return { width: ext[2], height: ext[3], x: X, y: Y, routes, groups: G, unmet: out.unmet, labels }
}

const finish = (k: K) => {
  const out = assemble(k)
  for (const r of k.recursive ? k.graph.rules : []) {
    const own = r._tag === "Size" || r._tag === "Nudge" || !("targets" in r)
    const ids = r._tag === "Gap" ? [r.from, r.to] : own ? [] : targetIds(r.targets)
    const levels = new Set(ids.filter(k.known).map(k.containerOf))
    if (levels.size > 1 && flat(k.engine).honors.includes(r._tag) && !out.unmet.includes(r)) out.unmet.push(r)
  }
  if (k.graph.groups.length > 0) {
    if (k.recursive) reroute(k, out)
    else boxesAround(k, out)
    k.graph.edges.forEach((e, i) => {
      if ((out.routes[i]?.length ?? 0) < 8) return
      const lv = k.levelOfEdge[i]
      const stoodIn = (id: string) => k.groupIx.has(id) || (k.recursive && lv !== undefined && k.repAt(id, lv) !== id)
      if (stoodIn(e.from)) fixEnd(k, out, i, e.from, false)
      if (stoodIn(e.to)) fixEnd(k, out, i, e.to, true)
    })
  }
  if (!k.recursive && flat(k.engine) === manualFlat) around(k, out)
  return { placed: normalise(k, out), problems: k.problems }
}
type Composed = ReturnType<typeof finish>

type RunState = {
  readonly k: K
  li: number
  cur?: { readonly level: Level; readonly run: Run.Run<Placed> } | undefined
}

const compose = (
  engine: Engine,
  graph: Graph,
  spacing: Layout.Spacing,
  pointer?: (rule: Rule) => string
): Run.Run<Composed> =>
  Run.make({
    init: (): RunState => ({ k: structure(engine, graph, spacing, pointer), li: 0 }),
    step: (s, budget) => {
      const id = s.k.order[s.li]
      if (id === undefined) return { units: 0, done: finish(s.k) }
      if (s.cur === undefined) {
        const level = build(s.k, id)
        const sp = level.gap === undefined ? spacing : { ...spacing, node: level.gap }
        s.cur = { level, run: flat(level.engine).run(level.graph, sp) }
      }
      const { level, run } = s.cur
      const before = run.units
      const placed = run.step(budget)
      const units = run.units - before
      if (placed === undefined) return { units }
      const fe = flat(level.engine)
      level.placed = trusted.has(fe)
        ? placed
        : { ...withRoutes(level.graph, placed), unmet: [...placed.unmet, ...verify(level.graph, placed, fe.honors)] }
      measure(s.k, level)
      s.k.levels.set(level.id, level)
      s.cur = undefined
      s.li++
      return s.li >= s.k.order.length ? { units, done: finish(s.k) } : { units }
    }
  })

export const leastWidth = (
  engine: Engine,
  graph: Graph,
  spacing: Layout.Spacing,
  least: (level: Graph, spacing: Layout.Spacing, engine: Engine) => number
): number | undefined => {
  const k = structure(engine, graph, spacing)
  if (!k.recursive) return undefined
  const wide = new Map<string, number>()
  for (const id of k.order) {
    const l = build(k, id)
    const nodes = l.graph.nodes.map((n) => (k.groupIx.has(n.id) ? { ...n, width: wide.get(n.id) ?? 0 } : n))
    const own = least({ ...l.graph, nodes }, l.gap === undefined ? spacing : { ...spacing, node: l.gap }, l.engine)
    const b = k.graph.groups[k.groupIx.get(id) ?? -1]
    wide.set(
      id,
      b === undefined ? own : b.padding * 2 + Math.max(own, nodes.length === 0 ? 48 : 0, b.label?.width ?? 0)
    )
  }
  return wide.get("")
}

const at = (graph: Graph) => (r: Rule): string => {
  const i = graph.rules.indexOf(r)
  return i < 0 ? "/layout/rules" : `/layout/rules/${i}`
}

const said = (c: Composed): Composed["placed"] =>
  c.problems.length === 0 ? c.placed : { ...c.placed, problems: c.problems }

export const withGroups = (engine: Engine, own = false, as?: "builtin" | "whole"): Engine => {
  const wrapped: Engine = {
    name: engine.name,
    honors: engine.honors,
    run: (graph, spacing) => Run.map(compose(wrapped, graph, spacing, at(graph)), said)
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

const SETTLE: Layout.Spacing = { node: 24, rank: 48, edge: 12 }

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
  const composed = compose(stub, graph, SETTLE, at(graph)).step(Infinity)
  return composed === undefined
    ? { ...placed, labels: new Float64Array(graph.edges.length * 2).fill(NaN) }
    : said(composed)
}

export const pick = (
  available: ReadonlyArray<Engine>,
  settings: Layout.Settings,
  fallback: Engine
): { readonly engine: Engine; readonly problems: ReadonlyArray<Problem.Problem> } => {
  const problems: Array<Problem.Problem> = []
  const names = available.map((e) => e.name)
  const found = settings.engine === undefined ? fallback : available.find((e) => e.name === settings.engine)
  if (settings.engine !== undefined && found === undefined) {
    const msg = `no engine named ${settings.engine} is available; drawn with ${fallback.name}`
    problems.push(unknownEngine("/layout/engine", msg, names, fallback.name))
  }
  const engine = found ?? fallback
  ;(settings.rules ?? []).forEach((r, i) => {
    if (r._tag === "Group" && r.engine !== undefined && !names.includes(r.engine) && r.engine !== engine.name) {
      const msg = `no engine named ${r.engine} is available for group ${r.group}`
      problems.push(unknownEngine(`/layout/rules/${i}/engine`, msg, names, engine.name))
    }
    if (!engine.honors.includes(r._tag) && !ALWAYS.includes(r._tag)) {
      problems.push(unhonored(r, `/layout/rules/${i}`, engine, available))
    }
  })
  return { engine, problems }
}

const sample = (r: Float64Array, per = 6): Array<number> => {
  if (r.length < 2) return []
  const out = [v(r, 0), v(r, 1)]
  for (let i = 2; i + 5 < r.length; i += 6) {
    for (let s = 1; s <= per; s++) out.push(bezier(r, i, s / per, 0), bezier(r, i, s / per, 1))
  }
  return out
}

const crosses = (a: ReadonlyArray<number>, b: ReadonlyArray<number>): boolean => {
  for (let i = 0; i + 3 < a.length; i += 2) {
    const [x1, y1, dx1, dy1] = [v(a, i), v(a, i + 1), v(a, i + 2) - v(a, i), v(a, i + 3) - v(a, i + 1)]
    for (let j = 0; j + 3 < b.length; j += 2) {
      const [x3, y3, dx2, dy2] = [v(b, j), v(b, j + 1), v(b, j + 2) - v(b, j), v(b, j + 3) - v(b, j + 1)]
      const d = dx1 * dy2 - dy1 * dx2
      if (d === 0) continue
      const t = ((x3 - x1) * dy2 - (y3 - y1) * dx2) / d
      const u = ((x3 - x1) * dy1 - (y3 - y1) * dx1) / d
      if (t >= 0 && t < 1 && u >= 0 && u < 1) return true
    }
  }
  return false
}

export const quality = (graph: Graph, placed: Placed) => {
  const lines = placed.routes.map((r) => sample(r))
  let crossings = 0
  let length = 0
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i] ?? []
    for (let k = 0; k + 3 < l.length; k += 2) length += Math.hypot(v(l, k + 2) - v(l, k), v(l, k + 3) - v(l, k + 1))
    for (let j = i + 1; j < lines.length; j++) {
      const a = graph.edges[i]
      const b = graph.edges[j]
      if (
        a !== undefined && b !== undefined && (a.from === b.from || a.to === b.to || a.from === b.to || a.to === b.from)
      ) continue
      if (crosses(l, lines[j] ?? [])) crossings++
    }
  }
  const bends = placed.routes.reduce((s, r) => s + Math.max(0, (r.length - 2) / 6 - 1), 0)
  const { height, width } = placed
  return {
    crossings,
    length,
    bends,
    area: width * height,
    aspect: width === 0 || height === 0 ? 1 : Math.max(width / height, height / width)
  }
}

export const best = (engines: ReadonlyArray<Engine>, score?: (placed: Placed) => number): Engine => ({
  name: `best(${engines.map((e) => e.name).join(",")})`,
  honors: (engines[0]?.honors ?? []).filter((t) => engines.every((e) => e.honors.includes(t))),
  run: (graph, spacing) =>
    Run.best(engines.map((e) => e.run(graph, spacing)), score ?? ((p) => quality(graph, p).crossings))
})
