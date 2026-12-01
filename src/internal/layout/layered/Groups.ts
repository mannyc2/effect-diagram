// Follows Pele 1.13.0's compoundLayout (src/layout/compound.ts): its algorithm and constants. Portions Copyright
// (c) 2026 kepano, MIT License; the licence's text is in test/corpus/LICENSE-pele.
/**
 * A diagram whose boxes may sit in groups, nested, laid out level by level. Each group is laid out on its own,
 * innermost first, and stands in the level around it as one box the size of its frame, so no two frames overlap. A
 * line between boxes in different groups is drawn in the level of the group that holds both, and through a port on
 * each border it crosses: at the group's start or its end, whichever faces the line's other end along the flow. Its
 * route is the routes of those levels, joined at the ports.
 *
 * Each level's first order comes from an order of the whole diagram with its groups left out, so a group's ports
 * and the boxes around it start in the order of where their lines lead. Where its lines cross, Pele's two other
 * layouts are drawn too: one without that order, and one with each port held where its line goes outside its
 * group. Of those drawn, the one whose lines cross least is kept.
 */
import type { Box, Point } from "../../model/Geometry.ts"
import type { Options } from "./Graph.ts"
import * as Level from "./Level.ts"
import { withoutRepeats } from "./Route.ts"

export type Node = Readonly<{ width: number; height: number; group: number }>

/** A group: the group it is in, or -1, and the width of its title, if it has one. */
export type Group = Readonly<{ group: number; title: number | undefined }>

export type Edge = Readonly<{ from: number; to: number; label: Readonly<{ width: number; height: number }> | undefined }>

export type Spec = Options & Readonly<{
  /** Whether the flow reads across the page, where it otherwise reads down it. */
  isAcross: boolean
  /** The room a frame keeps around what is in it, and the height of its title. */
  padding: number
  header: number
  /** How far from a box's corners the ends of its lines keep. */
  inset: number
}>

export type Placed = Readonly<{
  width: number
  height: number
  nodes: ReadonlyArray<Box>
  groups: ReadonlyArray<Box>
  routes: ReadonlyArray<ReadonlyArray<Point>>
  labels: ReadonlyArray<Point | undefined>
}>

const ROOT = -1

/** Past this many edges, a diagram is laid out once, as written: choosing among up to three layouts would triple its time. */
const MOST_EDGES = 500

/** A box or a group, as a member of a level. */
type Member = Readonly<{ isGroup: boolean; index: number }>

/** Where an edge runs: the level of the group that holds both its ends, the members there that hold each end, and the groups it leaves and enters, innermost first. */
type Path = Readonly<{ level: number; from: Member; to: Member; outOf: ReadonlyArray<number>; into: ReadonlyArray<number> }>

/** Where a line crosses a group's border, from the group's corner, and its route inside the group, from the border or to it. */
type Port = Readonly<{ at: Point; route: ReadonlyArray<Point> }>

type LaidLevel = Readonly<{
  /** The group's box, across and along, or the whole diagram's size. */
  size: Level.Size
  /** Where the level's own layout starts in the box. */
  offset: Point
  laid: Level.Laid
  members: ReadonlyArray<Member>
  /** Each line in the level, by its edge. */
  lineOf: ReadonlyMap<number, number>
  /** Each port on the group's border, by its edge. */
  ports: ReadonlyMap<number, Port>
}>

type Layout = Readonly<{ keys: ReadonlyArray<number> | undefined; levels: ReadonlyMap<number, LaidLevel>; origins: ReadonlyMap<number, Point>; nodes: ReadonlyArray<Point>; routes: ReadonlyArray<ReadonlyArray<Point>>; labels: ReadonlyArray<Point | undefined> }>

const add = (a: Point, b: Point): Point => ({ x: a.x + b.x, y: a.y + b.y })
const shift = (points: ReadonlyArray<Point>, by: Point): ReadonlyArray<Point> => points.map((point) => add(point, by))
const mean = (values: ReadonlyArray<number>): number | undefined => (values.length === 0 ? undefined : values.reduce((sum, value) => sum + value, 0) / values.length)

/** The diagram's groups and the paths of its edges, read once for every layout. */
const structureOf = (nodes: ReadonlyArray<Node>, groups: ReadonlyArray<Group>, edges: ReadonlyArray<Edge>) => {
  const chainOf = (group: number): ReadonlyArray<number> => {
    const chain: Array<number> = []
    for (let at = group; at !== ROOT && chain.length <= groups.length; at = groups[at]?.group ?? ROOT) chain.push(at)
    return chain
  }
  const inside = groups.map((): Array<number> => [])
  nodes.forEach((node, index) => chainOf(node.group).forEach((group) => inside[group]?.push(index)))
  const firstOf = (member: Member): number => (member.isGroup ? (inside[member.index]?.[0] ?? nodes.length + member.index) : member.index)
  const membersOf = (level: number): ReadonlyArray<Member> =>
    [
      ...nodes.flatMap((node, index) => (node.group === level ? [{ isGroup: false, index }] : [])),
      ...groups.flatMap((group, index) => (group.group === level ? [{ isGroup: true, index }] : []))
    ].sort((a, b) => firstOf(a) - firstOf(b) || +a.isGroup - +b.isGroup)
  const paths = edges.map((edge): Path | undefined => {
    const outer = chainOf(nodes[edge.from]?.group ?? ROOT)
    const inner = chainOf(nodes[edge.to]?.group ?? ROOT)
    const level = outer.find((group) => inner.includes(group)) ?? ROOT
    const outOf = level === ROOT ? outer : outer.slice(0, outer.indexOf(level))
    const into = level === ROOT ? inner : inner.slice(0, inner.indexOf(level))
    const memberOf = (crossed: ReadonlyArray<number>, node: number): Member => {
      const outermost = crossed.at(-1)
      return outermost === undefined ? { isGroup: false, index: node } : { isGroup: true, index: outermost }
    }
    return edge.from === edge.to ? undefined : { level, from: memberOf(outOf, edge.from), to: memberOf(into, edge.to), outOf, into }
  })
  const depthFirst = groups.map((_, index) => index).sort((a, b) => chainOf(b).length - chainOf(a).length || a - b)
  return { chainOf, inside, membersOf, paths, depthFirst }
}

type Structure = ReturnType<typeof structureOf>

const sameMember = (a: Member, b: Member): boolean => a.isGroup === b.isGroup && a.index === b.index

const BARE: Level.Item = { size: { across: 0, along: 0 }, span: 0, port: undefined, hint: undefined, key: undefined }

/** Which side of each group a port takes, by group and edge: the end where the line runs on with the flow from it, the start where it runs against it. */
const sidesOf = (groups: ReadonlyArray<Group>, structure: Structure): ReadonlyMap<string, "start" | "end"> => {
  const sides = new Map<string, "start" | "end">()
  for (const level of [ROOT, ...groups.map((_, index) => index)]) {
    const members = structure.membersOf(level)
    const at = (member: Member): number => members.findIndex((other) => sameMember(other, member))
    const own = structure.paths.flatMap((path, edge) => (path !== undefined && path.level === level ? [{ path, edge }] : []))
    const lines = own.map(({ path }): Level.Line => ({ from: at(path.from), to: at(path.to), label: undefined, fromAt: undefined, toAt: undefined }))
    const turned = Level.turnedOf(members.map(() => BARE), lines)
    own.forEach(({ path, edge }, index) => {
      const isTurned = turned[index] === true
      for (const group of path.outOf) sides.set(`${group} ${edge}`, isTurned ? "start" : "end")
      for (const group of path.into) sides.set(`${group} ${edge}`, isTurned ? "end" : "start")
    })
  }
  return sides
}

/** A size of the page as a size across the flow and along it. */
const flowSize = (spec: Spec, size: Readonly<{ width: number; height: number }>): Level.Size =>
  spec.isAcross ? { across: size.height, along: size.width } : { across: size.width, along: size.height }

/** Lays out every level, innermost first, with the keys and hints given, and joins the routes of each edge. */
const layout = (
  nodes: ReadonlyArray<Node>,
  groups: ReadonlyArray<Group>,
  edges: ReadonlyArray<Edge>,
  spec: Spec,
  structure: Structure,
  sides: ReadonlyMap<string, "start" | "end">,
  keys: ReadonlyArray<number> | undefined,
  hints: ReadonlyMap<string, number>
): Layout => {
  const levels = new Map<number, LaidLevel>()
  const keyOf = (member: Member): number | undefined =>
    keys === undefined ? undefined : member.isGroup ? mean((structure.inside[member.index] ?? []).map((node) => keys[node] ?? 0)) : keys[member.index]
  const lay = (level: number): LaidLevel => {
    const group = groups[level]
    const members = structure.membersOf(level)
    const at = (member: Member): number => members.findIndex((other) => sameMember(other, member))
    const held = (member: Member, edge: number): number | undefined => {
      const inner = member.isGroup ? levels.get(member.index) : undefined
      const port = inner?.ports.get(edge)
      return inner === undefined || port === undefined ? undefined : port.at.x - inner.size.across / 2
    }
    const own = structure.paths.flatMap((path, edge) => (path !== undefined && path.level === level ? [{ path, edge }] : []))
    const crossing = structure.paths.flatMap((path, edge) => (path !== undefined && (path.outOf.includes(level) || path.into.includes(level)) ? [{ path, edge }] : []))
    const items: ReadonlyArray<Level.Item> = [
      ...members.map((member): Level.Item => {
        const laid = member.isGroup ? levels.get(member.index) : undefined
        const node = nodes[member.index]
        const size = laid?.size ?? (node === undefined ? BARE.size : flowSize(spec, node))
        return { size, span: laid === undefined ? Math.max(0, size.across - 2 * spec.inset) : 0, port: undefined, hint: undefined, key: keyOf(member) }
      }),
      ...crossing.map(({ path, edge }): Level.Item => {
        const isOut = path.outOf.includes(level)
        const far = isOut ? edges[edge]?.to : edges[edge]?.from
        return { size: BARE.size, span: 0, port: sides.get(`${level} ${edge}`) ?? "end", hint: hints.get(`${level} ${edge}`), key: far === undefined ? undefined : keys?.[far] }
      })
    ]
    const lines: ReadonlyArray<Level.Line> = [
      ...own.map(({ path, edge }): Level.Line => {
        const label = edges[edge]?.label
        return { from: at(path.from), to: at(path.to), label: label === undefined ? undefined : flowSize(spec, label), fromAt: held(path.from, edge), toAt: held(path.to, edge) }
      }),
      ...crossing.map(({ path, edge }, index): Level.Line => {
        const isOut = path.outOf.includes(level)
        const crossed = isOut ? path.outOf : path.into
        const inside = crossed[crossed.indexOf(level) - 1]
        const node = (isOut ? edges[edge]?.from : edges[edge]?.to) ?? 0
        const inner = at(inside === undefined ? { isGroup: false, index: node } : { isGroup: true, index: inside })
        const port = members.length + index
        const innerAt = held(members[inner] ?? { isGroup: false, index: node }, edge)
        return isOut ? { from: inner, to: port, label: undefined, fromAt: innerAt, toAt: undefined } : { from: port, to: inner, label: undefined, fromAt: undefined, toAt: innerAt }
      })
    ]
    const title = group?.title
    const laid = Level.layOut(items, lines, { ...spec, title: title === undefined || spec.isAcross ? undefined : { across: title, along: spec.header } })
    const pad = group === undefined ? 0 : spec.padding
    const header = title !== undefined && spec.isAcross ? spec.header : 0
    const least = title === undefined ? 0 : title + 2 * spec.padding
    const size = {
      across: Math.max(laid.size.across + 2 * pad + header, spec.isAcross ? 0 : least),
      along: Math.max(laid.size.along + 2 * pad, spec.isAcross ? least : 0)
    }
    const offset = spec.isAcross
      ? { x: pad + header, y: (size.along - laid.size.along) / 2 }
      : { x: (size.across - laid.size.across) / 2, y: pad }
    const ports = new Map(crossing.map(({ path, edge }, index): readonly [number, Port] => {
      const isOut = path.outOf.includes(level)
      const middle = add(laid.items[members.length + index] ?? { x: 0, y: 0 }, offset)
      const border = { x: middle.x, y: sides.get(`${level} ${edge}`) === "start" ? 0 : size.along }
      const inside = shift(laid.routes[own.length + index] ?? [], offset)
      return [edge, { at: border, route: isOut ? [...inside, border] : [border, ...inside] }]
    }))
    return { size, offset, laid, members, lineOf: new Map(own.map(({ edge }, index) => [edge, index])), ports }
  }
  for (const level of [...structure.depthFirst, ROOT]) levels.set(level, lay(level))
  const origins = new Map<number, Point>([[ROOT, { x: 0, y: 0 }]])
  const centers = nodes.map(() => ({ x: 0, y: 0 }))
  for (const level of [ROOT, ...[...structure.depthFirst].reverse()]) {
    const laid = levels.get(level)
    if (laid === undefined) continue
    const base = add(origins.get(level) ?? { x: 0, y: 0 }, laid.offset)
    laid.members.forEach((member, index) => {
      const middle = add(base, laid.laid.items[index] ?? { x: 0, y: 0 })
      const size = levels.get(member.index)?.size
      if (!member.isGroup) centers[member.index] = middle
      else if (size !== undefined) origins.set(member.index, { x: middle.x - size.across / 2, y: middle.y - size.along / 2 })
    })
  }
  const portRoute = (group: number, edge: number): ReadonlyArray<Point> => shift(levels.get(group)?.ports.get(edge)?.route ?? [], origins.get(group) ?? { x: 0, y: 0 })
  const placedIn = (path: Path, edge: number) => {
    const laid = levels.get(path.level)
    const line = laid?.lineOf.get(edge)
    const base = add(origins.get(path.level) ?? { x: 0, y: 0 }, laid?.offset ?? { x: 0, y: 0 })
    const label = line === undefined ? undefined : laid?.laid.labels[line]
    return { route: shift(line === undefined ? [] : (laid?.laid.routes[line] ?? []), base), label: label === undefined ? undefined : add(label, base) }
  }
  const routes = structure.paths.map((path, edge) =>
    path === undefined ? [] : withoutRepeats([
      ...path.outOf.flatMap((group) => portRoute(group, edge)),
      ...placedIn(path, edge).route,
      ...[...path.into].reverse().flatMap((group) => portRoute(group, edge))
    ])
  )
  const labels = structure.paths.map((path, edge) => (path === undefined ? undefined : placedIn(path, edge).label))
  return { keys, levels, origins, nodes: centers, routes, labels }
}

const turn = (a: Point, b: Point, c: Point): number => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)
const side = (value: number): number => (Math.abs(value) < 1e-6 ? 0 : Math.sign(value))
const meet = (a: Point, b: Point, c: Point, d: Point): boolean =>
  side(turn(a, b, c)) * side(turn(a, b, d)) < 0 && side(turn(c, d, a)) * side(turn(c, d, b)) < 0

/** A straight run of a route, with the line it is part of and how far it reaches each way. */
type Run = Readonly<{ line: number; start: Point; end: Point; left: number; right: number; top: number; bottom: number }>

/**
 * How many pairs of routes cross, each taken as the straight runs between its points. The runs are sorted from
 * left to right, so each is held only to those that start within its reach across.
 */
export const crossings = (routes: ReadonlyArray<ReadonlyArray<Point>>): number => {
  const runs = routes.flatMap((route, line) =>
    route.slice(1).map((end, index): Run => {
      const start = route[index] ?? end
      return { line, start, end, left: Math.min(start.x, end.x), right: Math.max(start.x, end.x), top: Math.min(start.y, end.y), bottom: Math.max(start.y, end.y) }
    })
  ).sort((a, b) => a.left - b.left)
  const crossed = new Set<number>()
  runs.forEach((run, index) => {
    for (let next = index + 1, other = runs[next]; other !== undefined && other.left <= run.right; other = runs[++next]) {
      if (other.line === run.line || other.top > run.bottom || run.top > other.bottom || !meet(run.start, run.end, other.start, other.end)) continue
      crossed.add(Math.min(run.line, other.line) * routes.length + Math.max(run.line, other.line))
    }
  })
  return crossed.size
}

/** Where each port's line goes outside its group, across the flow from the group's corner: the first point past its straight run out of the port. */
const hintsOf = (structure: Structure, done: Layout): ReadonlyMap<string, number> => {
  const hints = new Map<string, number>()
  structure.paths.forEach((path, edge) => {
    const route = done.routes[edge] ?? []
    for (const group of [...(path?.outOf ?? []), ...(path?.into ?? [])]) {
      const origin = done.origins.get(group) ?? { x: 0, y: 0 }
      const port = done.levels.get(group)?.ports.get(edge)
      if (port === undefined) continue
      const border = add(port.at, origin)
      const at = route.findIndex((point) => Math.abs(point.x - border.x) < 0.01 && Math.abs(point.y - border.y) < 0.01)
      const step = path?.outOf.includes(group) === true ? 1 : -1
      let next = at + step
      while (at >= 0 && Math.abs((route[next]?.x ?? Infinity) - border.x) < 0.5) next += step
      const turned = route[next]
      if (at >= 0 && turned !== undefined) hints.set(`${group} ${edge}`, turned.x - origin.x)
    }
  })
  return hints
}

/** The diagram laid out: each box and frame on the page, and each edge's route and label. */
export const place = (nodes: ReadonlyArray<Node>, groups: ReadonlyArray<Group>, edges: ReadonlyArray<Edge>, spec: Spec): Placed => {
  const structure = structureOf(nodes, groups, edges)
  const sides = sidesOf(groups, structure)
  const laidWith = (keys: ReadonlyArray<number> | undefined, hints: ReadonlyMap<string, number>): Layout =>
    layout(nodes, groups, edges, spec, structure, sides, keys, hints)
  const counted = new Map<Layout, number>()
  const crossed = (laid: Layout): number => counted.get(laid) ?? counted.set(laid, crossings(laid.routes)).get(laid) ?? 0
  const fewer = (a: Layout, b: Layout): Layout => (crossed(b) < crossed(a) ? b : a)
  const hasPorts = structure.paths.some((path) => path !== undefined && path.outOf.length + path.into.length > 0)
  const chosen = (): Layout => {
    if (!hasPorts || edges.length > MOST_EDGES) return laidWith(undefined, new Map())
    const order = Level.keys(
      nodes.map((node): Level.Item => ({ ...BARE, size: flowSize(spec, node) })),
      edges.flatMap((edge): ReadonlyArray<Level.Line> =>
        edge.from === edge.to ? [] : [{ from: edge.from, to: edge.to, label: edge.label === undefined ? undefined : flowSize(spec, edge.label), fromAt: undefined, toAt: undefined }]
      ),
      { ...spec, title: undefined }
    )
    const keyed = laidWith(order, new Map())
    if (crossed(keyed) === 0) return keyed
    const better = fewer(keyed, laidWith(undefined, new Map()))
    return crossed(better) === 0 ? better : fewer(better, laidWith(better.keys, hintsOf(structure, better)))
  }
  const best = chosen()
  const root = best.levels.get(ROOT)?.size ?? { across: 0, along: 0 }
  const page = (point: Point): Point => (spec.isAcross ? { x: point.y, y: point.x } : point)
  const boxAt = (corner: Point, size: Level.Size): Box => {
    const at = page(corner)
    return spec.isAcross ? { x: at.x, y: at.y, width: size.along, height: size.across } : { x: at.x, y: at.y, width: size.across, height: size.along }
  }
  return {
    width: spec.isAcross ? root.along : root.across,
    height: spec.isAcross ? root.across : root.along,
    nodes: nodes.map((node, index) => {
      const size = flowSize(spec, node)
      const middle = best.nodes[index] ?? { x: 0, y: 0 }
      return boxAt({ x: middle.x - size.across / 2, y: middle.y - size.along / 2 }, size)
    }),
    groups: groups.map((_, index) => boxAt(best.origins.get(index) ?? { x: 0, y: 0 }, best.levels.get(index)?.size ?? { across: 0, along: 0 })),
    routes: best.routes.map((route) => route.map(page)),
    labels: best.labels.map((label) => (label === undefined ? undefined : page(label)))
  }
}
