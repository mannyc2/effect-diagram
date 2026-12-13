/**
 * Layout freedom, as data beside the model: a ladder whose rungs compose per group.
 *
 * 1. Automatic: the type's engine and defaults, re-formed for the width (see `Fit`).
 * 2. Hints: `engine`, `direction`, `spacing`, `routes`, `edgeLabels`.
 * 3. Partial constraints on some parts: `Pin` (one axis or both, per form), `Align`, `Distribute`, `Order` (by
 *    hand or by a model field), `Rank`, `Gap`, `Near`, `Size`.
 * 4. Ports: where a line leaves and enters, by flow-relative side (`before`, `after`, `start`, `end`, which turn
 *    when a form turns the drawing) or fixed side, and its order among the lines on that side.
 * 5. Per group: a group laid out on its own, in its own direction, by its own engine, so layouts mix.
 * 6. A custom engine: any `Engine` value; it lists the rules it honours. An engine that waits (ELK: elkjs's
 *    `layout()` returns a Promise) is an `EffectEngine`, which `Diagram.draw` awaits.
 * 7. Manual: pins on every part, or `Nudge` offsets after placement, which every type honours but those whose
 *    places are their meaning (packet's bit grid, railroad's track, treemap's tiling), which say it is unhonored.
 *
 * Rules address parts by id or by `Part.Select`, so one vocabulary works on all 33 types. Each engine lists the
 * rules it honours; any other comes back as `unhonored` with a fix naming an engine that honours it, a rule it
 * could not meet as `unmet`. Nothing is dropped silently. The engines and the composer are plain code
 * (internal/layout/), so a page that only draws loads no Schema.
 *
 * @since 1.0.0
 */
import * as Kernel from "@effect-diagram/doc/Kernel"
import type * as Problem from "@effect-diagram/doc/Problem"
import type * as Combiner from "effect/Combiner"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Record from "effect/Record"
import * as Reducer from "effect/Reducer"
import { combine as combineSettings } from "./internal/layout/combine.ts"
import * as Compose from "./internal/layout/compose.ts"
import * as GraphOps from "./internal/layout/graphOps.ts"
import type {
  EffectEngine,
  Engine,
  Graph,
  Placed,
  RunOptions,
  Settings,
  Spacing,
  Targets
} from "./internal/layout/layoutTypes.ts"
import * as Pick from "./internal/layout/pick.ts"
import * as Place from "./internal/layout/place.ts"
import * as Quality from "./internal/layout/quality.ts"

export { Axis, Direction, Rule, Settings, Side, Targets } from "./internal/layout/layoutTypes.ts"
export type {
  EffectEngine,
  Engine,
  EngineMeta,
  Graph,
  Placed,
  RunOptions,
  Spacing,
  Tag
} from "./internal/layout/layoutTypes.ts"

/** Where the layout rule at `index` sits in a model, for a problem about it or a fix that removes it. */
export const ruleAt = (index: number): string => `/layout/rules/${index}`

/** Later settings win per key; rules concatenate, and a later rule wins for the dimensions it places. */
export const ReducerSettings: Reducer.Reducer<Settings> = /*#__PURE__*/ Reducer.make<Settings>(combineSettings, {})

/** Alias for `ReducerSettings` as a `Combiner`. */
export const combiner: Combiner.Combiner<Settings> = ReducerSettings

/** Layered (Sugiyama): honours Pin (as rank and order), Order, Rank, Align, Port, Group, Size, Nudge. */
export const layered: Engine = Compose.layered
/** Trees and mind maps: honours Order, Port, Group, Size, Nudge. */
export const tree: Engine = Compose.tree
/** Rows and columns, with wire sides (today's Architecture placer, ported): honours Pin (to a cell), Order, Align, Port, Group, Size, Nudge. */
export const grid: Engine = Compose.grid
/** Rings around a centre: honours Order, Rank, Group, Size, Nudge. */
export const radial: Engine = Compose.radial
/** Stress majorization: honours Pin (exact), Align, Distribute, Gap, Near, Group, Size, Nudge. */
export const stress: Engine = Compose.stress
/** The phone rail: one column of stops with branches as indented runs. Honours Order, Nudge. */
export const rail: Engine = Compose.rail
/** Pinned parts where they are pinned, the rest in a grid after them. Honours Pin, Size, Nudge. */
export const manual: Engine = Compose.manual

/**
 * The built-in engines, in the order a group looks for one it names: what a group may name whatever engines a run is
 * handed. A fixed list: importing this module registers nothing, and an engine of one's own is named only when a run is
 * handed it (`RunOptions.engines`, `Diagram.Context.engines`).
 */
export const builtins: ReadonlyArray<Engine> = Compose.builtins

function custom(options: Engine): Engine
function custom(options: EffectEngine): EffectEngine
function custom(options: Engine | EffectEngine): Engine | EffectEngine {
  if ("run" in options) return Compose.withGroups(options)
  const { effect, honors, meta, name } = options
  return {
    name,
    honors,
    ...(meta === undefined ? {} : { meta }),
    effect: (graph, spacing) =>
      Effect.flatMap(
        effect(graph, spacing),
        (p) =>
          Effect.map(Kernel.Budget, (budget) =>
            Compose.settle(graph, p, options, spacing, Kernel.limits(budget).maxUnits))
      )
  }
}

/**
 * A custom engine: plain (`run`), or one that waits (`effect`). Either way the composer finishes its placement:
 * groups laid out on their own when it honours Group (else boxed round their members), lines it leaves unrouted
 * routed, and the rules it says it honours checked, a miss coming back as `unmet`.
 */
export const engine: {
  (options: Engine): Engine
  (options: EffectEngine): EffectEngine
} = custom

/** Engines a host offers by name, for models and files that name one the type does not ship. */
export interface Registry {
  readonly engines: Readonly<Record<string, Engine | EffectEngine>>
}

/** Empty by default: each type brings the engines it uses, so a pie never loads a graph layout. */
export class Engines extends /*#__PURE__*/ Context.Reference<Registry>("effect-diagram/Layout/Engines", {
  defaultValue: () => ({ engines: {} })
}) {}

/**
 * Offers engines by name to everything drawn inside, merged over the outer `Engines`: an inner engine wins over an
 * outer one of the same name, and leaving the layer's scope takes the offer back. Offering never chooses; a model or a
 * group names the engine it wants.
 */
export const register = (engines: ReadonlyArray<Engine | EffectEngine>): Layer.Layer<never> =>
  Layer.effect(
    Engines,
    Effect.map(Engines, (outer) =>
      Engines.of({
        engines: { ...outer.engines, ...Record.fromIterableBy(engines, (e) => e.name) }
      }))
  )

/** `register` by its first name. */
export const provide: (engines: ReadonlyArray<Engine | EffectEngine>) => Layer.Layer<never> = register

/**
 * The engine to run, from the settings, then the type's default. Unknown names and rules the chosen engine does
 * not honour come back as problems whose fix names an engine that does; a group's own engine is chosen the same way.
 */
export const pick: (
  available: ReadonlyArray<Engine>,
  settings: Settings,
  fallback: Engine
) => { readonly engine: Engine; readonly problems: ReadonlyArray<Problem.Problem> } = Pick.pick

/** An engine that runs several and keeps the placement with the lowest score (fewest crossings by default). */
export const best: (engines: ReadonlyArray<Engine>, score?: (placed: Placed) => number) => Engine = Pick.best

/**
 * The least width a graph's placement by `engine` spans, known before it is placed: by the layered engine with no
 * rules, its ranks' extent; by any other, its widest part; with groups, each group's own inside its parent's, as the
 * composer lays them out (0 when the engine does not lay its groups out one by one). A form's `needs` reads it. Plain.
 */
export const leastWidth: (engine: Engine, graph: Graph, spacing: Spacing, options?: RunOptions) => number =
  Compose.leastWidth

/** Node ids in topological order along the flow: back edges reversed, ties in input order. Plain. */
export const flowOrder: (
  nodes: ReadonlyArray<{ readonly id: string }>,
  edges: ReadonlyArray<{ readonly from: string; readonly to: string }>
) => Array<string> = GraphOps.flowOrder

/** A rule's target ids, once its selectors are expanded to ids (a selector here names only its `ids`). Plain. */
export const targetIds: (targets: Targets) => ReadonlyArray<string> = Place.targetIds

/** Each node's index in the graph, by id. Plain. */
export const nodeIndex: (graph: Graph) => Map<string, number> = Place.indexOf

/** Each node's size with the graph's `Size` rules applied, each kept within 0 to 65,536 px. Plain. */
export const sizes: (
  graph: Graph,
  index: ReadonlyMap<string, number>
) => { readonly w: Float64Array; readonly h: Float64Array } = Place.sizes

/** Crossings, total edge length, bends, area and aspect ratio of a placement. Plain. */
export const quality: (graph: Graph, placed: Placed) => {
  readonly crossings: number
  readonly length: number
  readonly bends: number
  readonly area: number
  readonly aspect: number
} = Quality.quality
