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
 * (internal/compose.ts, engines/), so a page that only draws loads no Schema.
 *
 * @since 1.0.0
 */
import type * as Combiner from "effect/Combiner"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Reducer from "effect/Reducer"
import * as Schema from "effect/Schema"
import * as Compose from "./internal/compose.ts"
import { combine as combineSettings } from "./internal/layoutCombine.ts"
import * as Run from "./internal/run.ts"
import * as Kernel from "./Kernel.ts"
import * as Part from "./Part.ts"
import type * as Problem from "./Problem.ts"

export const Direction = /*#__PURE__*/ Schema.Literals(["TB", "BT", "LR", "RL"])
export type Direction = typeof Direction.Type

export const Axis = /*#__PURE__*/ Schema.Literals(["x", "y"])
export type Axis = typeof Axis.Type

/** A port side: flow-relative sides turn with the drawing; fixed sides do not. */
export const Side = /*#__PURE__*/ Schema.Literals(["before", "after", "start", "end", "top", "right", "bottom", "left"])
export type Side = typeof Side.Type

/** Parts by id (`review`, or `nodes/review` when ids repeat across collections) or by selector. */
export type Targets = ReadonlyArray<string> | Part.Select
export const Targets: Schema.Codec<Targets, Targets> = /*#__PURE__*/ Schema.Union([
  /*#__PURE__*/ Schema.Array(Schema.String),
  Part.Select
])

/** A layout rule. Every rule is JSON: in a model's `layout`, a file, Mermaid front matter, props, or an agent's edit. */
const RuleSchema = /*#__PURE__*/ Schema.TaggedUnion({
  /** Fix a part on one axis or both, in px from the drawing's origin; with `form`, only in that form. */
  Pin: {
    part: Schema.String,
    x: /*#__PURE__*/ Schema.optionalKey(Schema.Finite),
    y: /*#__PURE__*/ Schema.optionalKey(Schema.Finite),
    form: /*#__PURE__*/ Schema.optionalKey(Schema.String)
  },
  /**
   * Move parts after placement, in em, labels included; a line follows the parts it joins. Every type honours it
   * but packet, railroad and treemap, whose places are their meaning (a bit grid, a track, cells that tile): they
   * say it is `unhonored`, and why.
   */
  Nudge: {
    targets: Targets,
    dx: /*#__PURE__*/ Schema.optionalKey(Schema.Finite),
    dy: /*#__PURE__*/ Schema.optionalKey(Schema.Finite)
  },
  Align: {
    targets: Targets,
    axis: Axis,
    at: /*#__PURE__*/ Schema.optionalKey(/*#__PURE__*/ Schema.Literals(["start", "center", "end"]))
  },
  Distribute: { targets: Targets, axis: Axis },
  /** Keep parts in order along the flow or across it; with `by`, in the order of a model field (`priority`). */
  Order: {
    targets: Targets,
    axis: /*#__PURE__*/ Schema.optionalKey(/*#__PURE__*/ Schema.Literals(["flow", "across"])),
    by: /*#__PURE__*/ Schema.optionalKey(Schema.String)
  },
  Rank: { targets: Targets, rank: /*#__PURE__*/ Schema.Literals(["same", "first", "last"]) },
  /** `to` sits at least `min` px past `from` along an axis. */
  Gap: { from: Schema.String, to: Schema.String, axis: Axis, min: Schema.Finite },
  /** Keep parts close: a soft pull. */
  Near: { targets: Targets, gap: /*#__PURE__*/ Schema.optionalKey(Schema.Finite) },
  /** Where lines meet their parts: the side, and the order among lines on that side. */
  Port: {
    lines: Targets,
    end: /*#__PURE__*/ Schema.Literals(["from", "to", "both"]),
    side: Side,
    order: /*#__PURE__*/ Schema.optionalKey(Schema.Finite)
  },
  /** A group laid out on its own, then placed in the outer layout as one sized part. */
  Group: {
    group: Schema.String,
    direction: /*#__PURE__*/ Schema.optionalKey(Direction),
    engine: /*#__PURE__*/ Schema.optionalKey(Schema.String),
    gap: /*#__PURE__*/ Schema.optionalKey(Schema.Finite)
  },
  Size: {
    targets: Targets,
    width: /*#__PURE__*/ Schema.optionalKey(Schema.Finite),
    height: /*#__PURE__*/ Schema.optionalKey(Schema.Finite),
    minWidth: /*#__PURE__*/ Schema.optionalKey(Schema.Finite),
    aspect: /*#__PURE__*/ Schema.optionalKey(Schema.Finite)
  }
})
export type Rule = typeof RuleSchema.Type
export const Rule: Schema.Codec<Rule, Rule> = RuleSchema
export type Tag = Rule["_tag"]

/** What a model, a file or a draw may ask of layout. Absent keys are the library's to decide, per width. */
export interface Settings {
  readonly engine?: string | undefined
  readonly direction?: Direction | undefined
  readonly spacing?: { readonly node?: number | undefined; readonly rank?: number | undefined } | undefined
  readonly routes?: "curved" | "orthogonal" | "straight" | undefined
  readonly edgeLabels?: "inline" | "beside" | "notes" | undefined
  readonly forms?: ReadonlyArray<string> | undefined
  readonly rules?: ReadonlyArray<Rule> | undefined
}
export const Settings: Schema.Codec<Settings, Settings> = /*#__PURE__*/ Schema.Struct({
  engine: /*#__PURE__*/ Schema.optionalKey(Schema.String),
  /**
   * Honoured wherever the drawing fits. At a width where it would scroll, the fitting ladder turns it and reports
   * `form-changed`; `forms: ["as-written"]` keeps it at every width.
   */
  direction: /*#__PURE__*/ Schema.optionalKey(Direction),
  spacing: /*#__PURE__*/ Schema.optionalKey(
    /*#__PURE__*/ Schema.Struct({
      node: /*#__PURE__*/ Schema.optionalKey(Schema.Finite),
      rank: /*#__PURE__*/ Schema.optionalKey(Schema.Finite)
    })
  ),
  routes: /*#__PURE__*/ Schema.optionalKey(/*#__PURE__*/ Schema.Literals(["curved", "orthogonal", "straight"])),
  /** On the line, beside it, or as numbered notes under the drawing (narrow forms choose notes). */
  edgeLabels: /*#__PURE__*/ Schema.optionalKey(/*#__PURE__*/ Schema.Literals(["inline", "beside", "notes"])),
  /** The author's order of forms, before the type's; `["as-written"]` keeps these settings at every width. */
  forms: /*#__PURE__*/ Schema.optionalKey(/*#__PURE__*/ Schema.Array(Schema.String)),
  rules: /*#__PURE__*/ Schema.optionalKey(/*#__PURE__*/ Schema.Array(Rule))
}).annotate({ identifier: "LayoutSettings" })

/** Later settings win per key; rules concatenate, and a later rule wins for the dimensions it places. */
export const ReducerSettings: Reducer.Reducer<Settings> = /*#__PURE__*/ Reducer.make<Settings>(combineSettings, {})

/** Alias for `ReducerSettings` as a `Combiner`. */
export const combiner: Combiner.Combiner<Settings> = ReducerSettings

/** A graph to place: sized nodes, edges with ports and label sizes, nested groups, rules, previous positions. */
export interface Graph {
  readonly direction: Direction
  readonly nodes: ReadonlyArray<{
    readonly id: string
    readonly width: number
    readonly height: number
    readonly group?: string | undefined
  }>
  readonly edges: ReadonlyArray<{
    readonly id: string
    readonly from: string
    readonly to: string
    readonly label?: { readonly width: number; readonly height: number } | undefined
    /** The fewest ranks the edge spans (Mermaid's extra dashes); default 1. */
    readonly minlen?: number | undefined
  }>
  readonly groups: ReadonlyArray<{
    readonly id: string
    readonly parent?: string | undefined
    readonly padding: number
    readonly label?: { readonly width: number; readonly height: number } | undefined
  }>
  /** Rules with selectors already expanded to ids. */
  readonly rules: ReadonlyArray<Rule>
  /** Where parts sat before this edit: engines start from it, so an edit moves only what it must. */
  readonly previous?: ReadonlyMap<string, { readonly x: number; readonly y: number }> | undefined
  /** The form being drawn (`Fit`): a `Pin` with another `form` is left out. */
  readonly form?: string | undefined
}

export interface Spacing {
  readonly node: number
  readonly rank: number
  readonly edge: number
}

/** Positions and routes in node, edge and group order; typed arrays inside. */
export interface Placed {
  readonly width: number
  readonly height: number
  readonly x: Float64Array
  readonly y: Float64Array
  /** Per edge: flat cubic Bezier points. */
  readonly routes: ReadonlyArray<Float64Array>
  /** Per group: x, y, width, height. */
  readonly groups: Float64Array
  /** Per edge: the label centre (x, y) the engine chose, when it places labels (layered puts them on a half rank). */
  readonly labels?: Float64Array | undefined
  /** Rules the engine honours but could not meet (a pin inside another node, a cycle of orders). */
  readonly unmet: ReadonlyArray<Rule>
  /**
   * What the composer found on the way, each `at` a rule's place in the graph's `rules` (`/layout/rules/2`), which
   * a drawing maps to the model's: a rule a group's engine does not honour, a clash, a pin against the flow, a rule
   * that names no part.
   */
  readonly problems?: ReadonlyArray<Problem.Problem> | undefined
}

/** A layout engine: plain resumable code over a sized graph, which `Diagram.draw` runs in slices. */
export interface Engine {
  readonly name: string
  readonly honors: ReadonlyArray<Tag>
  readonly run: (graph: Graph, spacing: Spacing) => Kernel.Run<Placed>
}

/**
 * An engine that waits: elkjs's `layout()` returns a Promise, so ELK is `effect: (g, s) => Effect.promise(...)`.
 * `Diagram.draw` and its streams run `effect` on the graph the drawing builds and hand the drawing the placement.
 */
export interface EffectEngine {
  readonly name: string
  readonly honors: ReadonlyArray<Tag>
  readonly effect: (graph: Graph, spacing: Spacing) => Effect.Effect<Placed>
}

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

function custom(options: Engine): Engine
function custom(options: EffectEngine): EffectEngine
function custom(options: Engine | EffectEngine): Engine | EffectEngine {
  if ("run" in options) return Compose.withGroups(options)
  const { effect, honors, name } = options
  return {
    name,
    honors,
    effect: (graph, spacing) =>
      Effect.flatMap(
        effect(graph, spacing),
        (p) =>
          Effect.map(Kernel.Budget, (budget) => Compose.settle(graph, p, options, spacing, Run.limits(budget).maxUnits))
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

/** Offers engines to everything drawn inside, merging over outer `Engines`. Offering never chooses. */
export const provide = (engines: ReadonlyArray<Engine | EffectEngine>): Layer.Layer<never> =>
  Layer.effect(
    Engines,
    Effect.map(Engines, (outer) => ({
      engines: { ...outer.engines, ...Object.fromEntries(engines.map((e) => [e.name, e])) }
    }))
  )

/**
 * The engine to run, from the settings, then the type's default. Unknown names and rules the chosen engine does
 * not honour come back as problems whose fix names an engine that does; a group's own engine is chosen the same way.
 */
export const pick: (
  available: ReadonlyArray<Engine>,
  settings: Settings,
  fallback: Engine
) => { readonly engine: Engine; readonly problems: ReadonlyArray<Problem.Problem> } = Compose.pick

/** An engine that runs several and keeps the placement with the lowest score (fewest crossings by default). */
export const best: (engines: ReadonlyArray<Engine>, score?: (placed: Placed) => number) => Engine = Compose.best

/** Crossings, total edge length, bends, area and aspect ratio of a placement. Plain. */
export const quality: (graph: Graph, placed: Placed) => {
  readonly crossings: number
  readonly length: number
  readonly bends: number
  readonly area: number
  readonly aspect: number
} = Compose.quality
