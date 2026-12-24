/**
 * Layouts inside a `Visual` tree, through its public seam (`Visual.customLayout`, PAT-19): a graph placed by a layout
 * engine (`visualGraph`) and items on tracks (`visualTrack`), each child measured by the visual compiler first.
 */
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Visual from "@effect-diagram/scene/Visual"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Solver from "../../Solver.ts"
import * as Tracks from "../../Track.ts"
import { layered } from "./compose.ts"
import type { Asked, Direction, Engine, Rule, Side, Spacing } from "./layoutTypes.ts"
import * as P from "./place.ts"
import { solverOf } from "./solver.ts"

/** The spacing of a graph inside a visual. */
const SPACING: Spacing = { node: 32, rank: 48, edge: 16 }

/** A label's child id, beside its edge's. */
const labelId = (edge: string): string => `${edge}~label`

/** A port a node shows: its id, and where its lines meet the node, as a `Port` rule says it. */
export interface PortOptions {
  readonly id: string
  /** The side it is on; absent, the engine's to choose. */
  readonly side?: Side
  /** Its place among the ports on that side; absent, the engine's to choose. */
  readonly order?: number
  /** How far along the side it is, in px from its top or left, for an engine that keeps one (ELK). */
  readonly offset?: number
}

/** Options of `visualGraph`. */
export interface GraphOptions {
  /** Identifies the layout for the visual compiler's cache. */
  readonly key: string
  /** Bump it when the graph's meaning changes without its children changing. */
  readonly version: number
  /** The flow (default `"TB"`). */
  readonly direction?: Direction | undefined
  /**
   * The nodes, each a visual measured before placement, with the ports it shows. Each port is an anchor of its own
   * once placed: a point bound to `node.port` (`Visual.ref("a.out")`, its `center`), where the port's first line meets
   * the node, or on its side at its offset when none does.
   */
  readonly nodes: ReadonlyArray<
    { readonly id: string; readonly visual: Visual.Visual; readonly ports?: ReadonlyArray<PortOptions> | undefined }
  >
  /** The edges, each with an optional label: text, or a visual of one's own. */
  readonly edges: ReadonlyArray<{
    readonly id: string
    readonly from: string
    readonly to: string
    readonly label?: string | Visual.Visual | undefined
    /** The port of `from` the edge leaves by, one of its node's `ports`. */
    readonly fromPort?: string | undefined
    /** The port of `to` the edge arrives at. */
    readonly toPort?: string | undefined
  }>
  /** Layout rules over the nodes and edges (`Layout.Rule`). */
  readonly rules?: ReadonlyArray<Rule> | undefined
  /** The engine that places it; absent, the `Solver` in context, else `Layout.layered`. */
  readonly engine?: Engine | undefined
}

/**
 * A graph laid out inside a visual: the nodes and labels measured, the engine run on their sizes, each child put at
 * its box and each edge drawn along its route. The visual's box starts where the placement does (`Placed.origin`), so
 * what an engine keeps past the top or left edge (a box pinned there) is inside it.
 */
export const visualGraph = (options: GraphOptions): Visual.Visual => {
  const { direction = "TB", edges, engine, nodes } = options
  const labels = Array.flatMap(edges, ({ id, label }) =>
    label === undefined
      ? []
      : [{ id: labelId(id), visual: typeof label === "string" ? Visual.text(label, { size: "label" }) : label }])
  const ports = Array.flatMap(nodes, (n, node) =>
    Array.map(n.ports ?? [], ({ id: port, ...at }) => {
      const id = `${n.id}.${port}`
      const ends = Array.flatMap(edges, (e, k) => [
        ...(e.from === n.id && e.fromPort === port ? [{ k, line: e.id, end: "from" as const }] : []),
        ...(e.to === n.id && e.toPort === port ? [{ k, line: e.id, end: "to" as const }] : [])
      ])
      return { id, node, at, ends, visual: Visual.bind(Visual.empty, Visual.ref(id)) }
    }))
  const asked = Array.flatMap(ports, ({ at, ends, id: port }) =>
    Array.map(ends, ({ end, line }): Asked => {
      const free = at.side === undefined
      return { _tag: "Port", lines: [line], end, port, free, ...at, side: at.side ?? "right" }
    }))
  // The engine named, else the solver in context (read where the visual is prepared), else `layered`.
  const solver = engine !== undefined
    ? Effect.succeed(solverOf([engine]))
    : Effect.map(Effect.serviceOption(Solver.Solver), Option.getOrElse(() => solverOf([layered])))
  return Visual.customLayout({
    key: `layout/visualGraph/${options.key}`,
    version: options.version,
    children: Array.map([...nodes, ...labels, ...ports], ({ id, visual }) => ({ id, visual })),
    solve: (measured) => {
      const size = (id: string): Solver.Size => measured.get(id) ?? { width: 0, height: 0 }
      const request: Solver.Request = {
        kind: (engine ?? layered).name,
        spacing: SPACING,
        direction,
        nodes: Array.map(nodes, ({ id }) => ({ id, ...size(id) })),
        edges: Array.map(edges, ({ from, id, label, to }) => ({
          id,
          from,
          to,
          ...(label === undefined ? {} : { label: size(labelId(id)) })
        })),
        groups: [],
        rules: [...asked, ...(options.rules ?? [])]
      }
      return Effect.map(Effect.flatMap(solver, (s) => s.solve(request)), (placed) => {
        const { height, labels: mid = P.NONE, origin: { x: ox, y: oy } = { x: 0, y: 0 }, width, x, y } = placed
        /** A line's points: its start, then where each of its curves ends. */
        const routes = Array.map(
          placed.routes,
          (r) =>
            Array.map(P.indices(Math.ceil(r.length / 6)), (i) => ({ x: P.v(r, i * 6) - ox, y: P.v(r, i * 6 + 1) - oy }))
        )
        const positions = new Map<string, Scene.Point>()
        /** Puts the middle of a child at a place. */
        const put = (id: string, x: number, y: number) => {
          const { height, width } = size(id)
          positions.set(id, { x: x - width / 2 - ox, y: y - height / 2 - oy })
        }
        Array.forEach(nodes, ({ id }, i) => put(id, P.v(x, i), P.v(y, i)))
        for (const { at: { offset, side = "right" }, ends: [first], id, node } of ports) {
          const route = routes[first?.k ?? -1] ?? []
          const { height, width } = size(nodes[node]?.id ?? "")
          const [px, py] = P.sidePoint([P.v(x, node), P.v(y, node), width, height], side, direction, offset)
          positions.set(id, (first?.end === "from" ? route[0] : route.at(-1)) ?? { x: px - ox, y: py - oy })
        }
        Array.forEach(edges, ({ id, label }, k) => {
          const middle = routes[k]?.[Math.floor(routes[k].length / 2)]
          const lx = mid[k * 2] ?? NaN
          if (label === undefined) return
          if (!Number.isNaN(lx)) put(labelId(id), lx, P.v(mid, k * 2 + 1))
          else if (middle !== undefined) put(labelId(id), middle.x + ox, middle.y + oy)
        })
        return {
          size: { width: width - ox, height: height - oy },
          positions,
          routes: new Map(Array.map(edges, ({ id }, k) => [id, routes[k] ?? []]))
        }
      })
    }
  })
}

/** Options of `visualTrack`. */
export interface TrackOptions {
  /** Identifies the layout for the visual compiler's cache. */
  readonly key: string
  /** Bump it when the tracks' meaning changes without their items changing. */
  readonly version: number
  /** The named lines on each axis, and the gap between neighbours. */
  readonly tracks: Tracks.Tracks
  /** The items, each a visual measured before placement, spanning lines on each axis. */
  readonly items: ReadonlyArray<
    { readonly id: string; readonly visual: Visual.Visual; readonly x: Tracks.Span; readonly y: Tracks.Span }
  >
  /** Layout rules over the lines and items (`Layout.Rule`). */
  readonly rules?: ReadonlyArray<Rule> | undefined
}

/** Items laid out on named tracks inside a visual (`Track.solve` on the measured sizes): synchronous. */
export const visualTrack = (options: TrackOptions): Visual.Visual =>
  Visual.customLayout({
    key: `layout/visualTrack/${options.key}`,
    version: options.version,
    children: Array.map(options.items, (it) => ({ id: it.id, visual: it.visual })),
    solve: (measured) => {
      const solved = Tracks.solve(
        options.tracks,
        Array.map(
          options.items,
          (it) => ({ id: it.id, x: it.x, y: it.y, ...(measured.get(it.id) ?? { width: 0, height: 0 }) })
        ),
        options.rules ?? []
      )
      return {
        size: { width: solved.width, height: solved.height },
        positions: new Map(Array.map([...solved.boxes], ([id, b]) => [id, { x: b.x, y: b.y }]))
      }
    }
  })
