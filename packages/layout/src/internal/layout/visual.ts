/**
 * Layouts inside a `Visual` tree, through its public seam (`Visual.customLayout`, PAT-19): a graph placed by a layout
 * engine (`visualGraph`) and items on tracks (`visualTrack`), each child measured by the visual compiler first.
 */
import type * as Solver from "@effect-diagram/scene/Solver"
import * as Visual from "@effect-diagram/scene/Visual"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Record from "effect/Record"
import * as Tracks from "../../Track.ts"
import { layered } from "./compose.ts"
import type { Direction, EffectEngine, Engine, Rule } from "./layoutTypes.ts"
import { solverOf } from "./solver.ts"

/** A label's child id, beside its edge's. */
const labelId = (edge: string): string => `${edge}~label`

/** Options of `visualGraph`. */
export interface GraphOptions {
  /** Identifies the layout for the visual compiler's cache. */
  readonly key: string
  /** Bump it when the graph's meaning changes without its children changing. */
  readonly version: number
  /** The flow (default `"TB"`). */
  readonly direction?: Direction | undefined
  /** The nodes, each a visual measured before placement, with the ports it shows. */
  readonly nodes: ReadonlyArray<
    { readonly id: string; readonly visual: Visual.Visual; readonly ports?: ReadonlyArray<Solver.PortSpec> | undefined }
  >
  /** The edges, each with an optional label: text, or a visual of one's own. */
  readonly edges: ReadonlyArray<{
    readonly id: string
    readonly from: string
    readonly to: string
    readonly label?: string | Visual.Visual<"sync"> | undefined
  }>
  /** Rules for the engine, reported back as unhonoured when it does not honour them. */
  readonly rules?: ReadonlyArray<Solver.LayoutRule> | undefined
  /** The engine that places it (default `Layout.layered`). */
  readonly engine?: Engine | EffectEngine | undefined
}

/**
 * A graph laid out inside a visual: the nodes and labels measured, the engine run on their sizes, each child put at
 * its box and each edge drawn along its route.
 */
export const visualGraph = (options: GraphOptions): Visual.Visual<"async"> => {
  const labels = Array.flatMap(options.edges, (e) =>
    e.label === undefined
      ? []
      : [{
        id: labelId(e.id),
        edge: e.id,
        visual: typeof e.label === "string" ? Visual.text(e.label, { size: "label" }) : e.label
      }])
  const solver = solverOf([options.engine ?? layered])
  return Visual.customLayout({
    key: `layout/visualGraph/${options.key}`,
    version: options.version,
    mode: "async",
    children: Array.map([...options.nodes, ...labels], (c) => ({ id: c.id, visual: c.visual })),
    solve: (measured) => {
      const size = (id: string): Solver.Size => measured.get(id) ?? { width: 0, height: 0 }
      const request: Solver.LayoutRequest = {
        kind: (options.engine ?? layered).name,
        direction: options.direction ?? "TB",
        nodes: Array.map(options.nodes, (n) => ({ id: n.id, ...size(n.id), ...(n.ports ? { ports: n.ports } : {}) })),
        edges: Array.map(options.edges, (e) => ({
          id: e.id,
          from: e.from,
          to: e.to,
          ...(e.label === undefined ? {} : { labelSize: size(labelId(e.id)) })
        })),
        ...(options.rules === undefined ? {} : { rules: options.rules })
      }
      return Effect.map(solver.solve(request), (placed) => {
        const positions = new Map(Array.map(Record.values(placed.nodes), (n) => [n.id, { x: n.box.x, y: n.box.y }]))
        Array.forEach(labels, ({ edge: edgeId, id }) => {
          const edge = placed.edges[edgeId]
          const centre = Option.getOrUndefined(
            Option.orElse(
              Option.fromNullishOr(edge?.labelAt),
              () => Array.get(edge?.points ?? [], Math.floor((edge?.points.length ?? 0) / 2))
            )
          )
          if (centre !== undefined) {
            positions.set(id, { x: centre.x - size(id).width / 2, y: centre.y - size(id).height / 2 })
          }
        })
        return {
          size: placed.size,
          positions,
          routes: new Map(Array.map(Record.values(placed.edges), (e) => [e.id, e.points]))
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
export const visualTrack = (options: TrackOptions): Visual.Visual<"sync"> =>
  Visual.customLayout({
    key: `layout/visualTrack/${options.key}`,
    version: options.version,
    mode: "sync",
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
