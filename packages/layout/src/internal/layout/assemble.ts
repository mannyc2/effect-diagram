/**
 * The composer's levels put back together: each level's placement moved into its group's box in its parent, rules
 * it did not meet said (or explained, when a later rule overrode them), lines routed round groups and their ends
 * fixed, and the whole moved to start at zero, but where a pin keeps its engine's frame. Plain.
 */
import type * as Observe from "@effect-diagram/doc/Observe"
import * as Patch from "@effect-diagram/doc/Patch"
import * as Problem from "@effect-diagram/doc/Problem"
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as Record from "effect/Record"
import { around, boxesAround, fixEnd, growGraph, reroute } from "./detour.ts"
import { type Extent, grow, growBox } from "./geom.ts"
import { flat, type K, type Level, metaOf } from "./groups.ts"
import type * as Layout from "./layoutTypes.ts"
import * as P from "./place.ts"

type Rule = Layout.Rule
type Graph = Layout.Graph
type Placed = Layout.Placed
type Tag = Layout.Tag

/** The rules an engine says it honours that its placement does not meet: pins, aligns and gaps, checked. */
export const verify = (graph: Graph, placed: Placed, honors: ReadonlyArray<Tag>): Array<Rule> => {
  const index = P.indexOf(graph)
  const out: Array<Rule> = []
  let off: ReadonlyArray<Rule> | undefined
  for (const r of graph.rules) {
    if (!honors.includes(r._tag) || placed.unmet.includes(r)) continue
    if (P.isPin(r)) {
      const i = index.get(r.part)
      const dx = r.x === undefined ? 0 : Math.abs(P.v(placed.x, i ?? 0) - r.x)
      const dy = r.y === undefined ? 0 : Math.abs(P.v(placed.y, i ?? 0) - r.y)
      if (i !== undefined && (dx > 0.5 || dy > 0.5)) out.push(r)
    } else if (P.isAlign(r)) {
      if ((off ??= P.misaligned(graph, index, placed.x, placed.y, P.sizes(graph, index))).includes(r)) out.push(r)
    } else if (P.isGap(r)) {
      const a = index.get(r.from)
      const b = index.get(r.to)
      if (a === undefined || b === undefined) continue
      const p = r.axis === "x" ? placed.x : placed.y
      if (P.v(p, b) - P.v(p, a) < r.min - 0.5) out.push(r)
    }
  }
  return out
}

const unmetAs = (k: K, l: Level, r: Rule): Problem.Problem | undefined => {
  const rules = k.graph.rules
  const i = rules.indexOf(r)
  const owns = (o: Rule, part: string, axis: "x" | "y") =>
    (P.isPin(o) && o.part === part && o[axis] !== undefined) ||
    (P.isAlign(o) && o.axis === axis && P.targetIds(o.targets).includes(part))
  const claims: Array<readonly [string, "x" | "y"]> = P.isPin(r)
    ? Array.flatMap(["x", "y"] as const, (a) => (r[a] === undefined ? [] : [[r.part, a] as const]))
    : P.isAlign(r)
    ? Array.map(P.targetIds(r.targets), (t) => [t, r.axis] as const)
    : []
  for (const [part, axis] of claims) {
    const later = Option.getOrUndefined(Array.findFirst(rules, (o, j) => j > i && owns(o, part, axis)))
    if (later !== undefined) {
      const msg = `a later ${later._tag} rule places ${part} on ${axis} too; the later wins`
      return Problem.make("clash", k.pointer(r), msg, { related: [k.pointer(later)] })
    }
  }
  if (!P.isPin(r)) return undefined
  const n = Option.getOrElse(Array.findFirstIndex(l.graph.nodes, (o) => o.id === r.part), () => -1)
  if (n < 0 || !metaOf(l.engine).flowOriented) return undefined
  const { sign, tb } = P.dirTransform(l.graph.direction)
  const asked = r[tb ? "y" : "x"]
  const d = P.v(tb ? l.placed.y : l.placed.x, n) - (asked ?? 0)
  if (asked === undefined || d * sign <= 0.5) return undefined
  const msg = `the pin puts ${r.part} before the lines into it; it is drawn ${Math.round(Math.abs(d))} px along`
  return Problem.make("pin-against-flow", k.pointer(r), msg)
}

/** A rule without the parts it addresses, to find the authored rule a narrowed one came from. */
const strip = (r: Rule) => Record.filter<string, unknown>(r, (_, k) => k !== "targets" && k !== "lines")

const makeOut = (graph: Graph) => ({
  X: new Float64Array(graph.nodes.length),
  Y: new Float64Array(graph.nodes.length),
  G: new Float64Array(graph.groups.length * 4),
  routes: Array.map(graph.edges, () => P.NONE),
  labels: new Float64Array(graph.edges.length * 2).fill(NaN),
  unmet: Array.empty<Rule>(),
  said: new Set<Rule>()
})
type Out = ReturnType<typeof makeOut>

/**
 * Whether the drawing keeps the frame its engine placed it in: always for an engine that meets `Pin` exactly (the
 * manual engine), and for another that honours it when a rule pins one of the parts.
 */
const keepsFrame = (k: K): boolean =>
  k.engine.capabilities?.honours.has("Pin") === true ||
  (k.engine.honors.includes("Pin") && Array.some(k.graph.rules, (r) => P.isPin(r) && k.known(r.part)))

const assemble = (k: K, kept: boolean): Out => {
  const { graph } = k
  const out = makeOut(graph)
  const place = (l: Level, ox: number, oy: number) => {
    const p = l.placed
    const [dx, dy] = l.id === "" && kept ? [0, 0] : [ox - l.minX, oy - l.minY]
    for (const r of p.unmet) {
      const orig = k.origOf.get(r) ??
        (graph.rules.includes(r)
          ? r
          : Option.getOrElse(Array.findFirst(graph.rules, (o) => Patch.same(strip(o), strip(r))), () => r))
      if (out.unmet.includes(orig) || out.said.has(orig)) continue
      const why = unmetAs(k, l, orig)
      if (why === undefined) out.unmet.push(orig)
      else {
        out.said.add(orig)
        k.problems.push(why)
      }
    }
    Array.forEach(l.graph.nodes, (node, i) => {
      const cx = P.v(p.x, i) + dx
      const cy = P.v(p.y, i) + dy
      const ni = k.nodeIx.get(node.id)
      if (ni !== undefined && (!k.recursive || k.containerOf(node.id) === l.id)) {
        out.X[ni] = cx
        out.Y[ni] = cy
        return
      }
      const gi = k.groupIx.get(node.id)
      const b = graph.groups[gi ?? -1]
      const inner = k.levels.get(node.id)
      if (gi === undefined || b === undefined || inner === undefined) return
      const x = cx - node.width / 2
      const y = cy - node.height / 2
      out.G.set([x, y, node.width, node.height], gi * 4)
      place(inner, x + b.padding, y + b.padding + (b.label === undefined ? 0 : b.label.height + 4))
    })
    const own = metaOf(l.engine).ownsRoutes
    Array.forEach(l.edges, (i, j) => {
      const r = p.routes[j]
      if (r === undefined || i < 0) return
      const moved = own ? r : new Float64Array(r)
      P.moveFlat(moved, dx, dy)
      out.routes[i] = moved
      const lx = p.labels?.[j * 2] ?? NaN
      if (!Number.isNaN(lx)) {
        out.labels[i * 2] = lx + dx
        out.labels[i * 2 + 1] = (p.labels?.[j * 2 + 1] ?? 0) + dy
      }
    })
    if (!k.recursive && p.groups.length === graph.groups.length * 4) {
      for (let i = 0; i < p.groups.length; i++) out.G[i] = P.v(p.groups, i) + (i % 4 === 0 ? dx : i % 4 === 1 ? dy : 0)
    }
  }
  const root = k.levels.get("")
  if (root !== undefined) place(root, 0, 0)
  return out
}

/**
 * The whole moved to start at zero, unless it keeps its engine's frame (`keepsFrame`): a pin is in px from that
 * engine's origin, so nothing past the top or left edge (a box pinned there, a neighbour of one, a line's loop, a label)
 * moves what it placed; the placement says where it starts (`origin`). The drawing's frame takes what passes the edge
 * (`points.origin`), and a visual's graph its own (`Solver.Placed.frame`).
 */
const normalise = (k: K, out: Out, kept: boolean): Placed & { readonly labels: Float64Array } => {
  const { G, X, Y, labels, routes } = out
  const ext: Extent = [0, 0, 0, 0]
  growGraph(ext, k.graph.nodes, X, Y, routes)
  for (let i = 0; i < k.graph.groups.length; i++) {
    const w = P.v(G, i * 4 + 2)
    if (w > 0) grow(ext, P.v(G, i * 4), P.v(G, i * 4 + 1), P.v(G, i * 4) + w, P.v(G, i * 4 + 1) + P.v(G, i * 4 + 3))
  }
  Array.forEach(k.graph.edges, (e, i) => {
    const lx = labels[i * 2] ?? NaN
    if (e.label !== undefined && !Number.isNaN(lx)) {
      growBox(ext, lx, P.v(labels, i * 2 + 1), e.label.width, e.label.height)
    }
  })
  const past = ext[0] < 0 || ext[1] < 0
  if (past && !kept) {
    const sx = -ext[0]
    const sy = -ext[1]
    P.moveFlat(X, sx, 0, 1)
    P.moveFlat(Y, sy, 0, 1)
    for (let i = 0; i < G.length; i += 4) {
      if (P.v(G, i + 2) > 0) {
        G[i] = P.v(G, i) + sx
        G[i + 1] = P.v(G, i + 1) + sy
      }
    }
    for (const r of routes) P.moveFlat(r, sx, sy)
    P.moveFlat(labels, sx, sy)
    ext[2] = ext[2] + sx
    ext[3] = ext[3] + sy
  }
  const origin = past && kept ? { origin: { x: ext[0], y: ext[1] } } : {}
  return { width: ext[2], height: ext[3], x: X, y: Y, routes, groups: G, unmet: out.unmet, labels, ...origin }
}

/**
 * The levels put together, lines routed round groups, and the whole moved to start at zero; with the problems. Each
 * line routed round the parts in its way says so to `sink` (`DetourStep`).
 */
export const finish = (k: K, sink?: Observe.Sink) => {
  const kept = keepsFrame(k)
  const out = assemble(k, kept)
  for (const r of k.recursive ? k.graph.rules : []) {
    const ids = P.isGap(r)
      ? [r.from, r.to]
      : P.isSize(r) || P.isNudge(r) || !("targets" in r)
      ? []
      : P.targetIds(r.targets)
    const cross = new Set(Array.map(Array.filter(ids, k.known), k.containerOf)).size > 1
    if (cross && flat(k.engine).honors.includes(r._tag) && !out.unmet.includes(r)) out.unmet.push(r)
  }
  if (k.graph.groups.length > 0) {
    if (k.recursive) reroute(k, out, sink)
    else boxesAround(k, out)
    Array.forEach(k.graph.edges, (e, i) => {
      if ((out.routes[i]?.length ?? 0) < 8) return
      const lv = k.levelOfEdge[i]
      const stoodIn = (id: string) => k.groupIx.has(id) || (k.recursive && lv !== undefined && k.repAt(id, lv) !== id)
      if (stoodIn(e.from)) fixEnd(k, out, i, e.from, false)
      if (stoodIn(e.to)) fixEnd(k, out, i, e.to, true)
    })
  }
  if (!k.recursive && metaOf(k.engine).obstacleDetour) around(k, out, sink)
  return { placed: normalise(k, out, kept), problems: k.problems }
}
