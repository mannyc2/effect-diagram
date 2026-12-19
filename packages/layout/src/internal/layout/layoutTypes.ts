/**
 * The layout contract `Layout` shares with its engines and composer (`./compose.ts`, `./place.ts`, `./engines/*`):
 * the rule and settings Schemas, and the graph an engine places, its spacing, its placement and the engine itself.
 * `Layout` re-exports them. The engines import only its types, so a page that only draws loads no Schema.
 */
import type * as Kernel from "@effect-diagram/doc/Kernel"
import type * as Observe from "@effect-diagram/doc/Observe"
import * as Part from "@effect-diagram/doc/Part"
import type * as Problem from "@effect-diagram/doc/Problem"
import type * as Solver from "@effect-diagram/scene/Solver"
import type * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"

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
   * Where the content starts when it passes the top or left edge and stays there (an engine that honours `Pin` keeps a
   * box pinned past it where it is pinned): the least x and y, the one below 0 or 0. Absent, the content starts at 0.
   */
  readonly origin?: { readonly x: number; readonly y: number } | undefined
  /**
   * What the composer found on the way, each `at` a rule's place in the graph's `rules` (`/layout/rules/2`), which
   * a drawing maps to the model's: a rule a group's engine does not honour, a clash, a pin against the flow, a rule
   * that names no part.
   */
  readonly problems?: ReadonlyArray<Problem.Problem> | undefined
}

/** What a run is handed besides the graph and its spacing. */
export interface RunOptions {
  /**
   * The engines a group in the graph may name: a draw's (`Diagram.DrawEnv.engines`), the type's own first. A name
   * none of them has goes to the built-in engines (`Layout.builtins`). An engine that runs another hands these on.
   */
  readonly engines?: ReadonlyArray<Engine> | undefined
}

/**
 * What the group composer knows of an engine, carried on the engine itself: a wrapped or copied engine says the same,
 * and an engine of one's own may say it too. Absent, every field is false.
 */
export interface EngineMeta {
  /** It lays a graph's groups out itself, as a whole, rather than level by level (grid). */
  readonly wholeGraph: boolean
  /** It places along a flow, where a pin can fall before the lines into it (layered). */
  readonly flowOriented: boolean
  /** Its straight lines are routed round the parts they cross (manual). */
  readonly obstacleDetour: boolean
  /**
   * Its routes are its own, and its placement is kept as it comes, with no routing or rule check after it. (Not
   * `Solver.Capabilities.deterministic`, which says equal requests give equal placements.)
   */
  readonly ownsRoutes: boolean
}

/** What every engine says of itself. */
export interface EngineInfo {
  readonly name: string
  readonly honors: ReadonlyArray<Tag>
  /** What the composer knows of the engine (`EngineMeta`); absent, nothing. */
  readonly meta?: EngineMeta | undefined
  /**
   * What the engine says it supports, in the solver contract's terms (`Solver.Capabilities`): the rule tags it meets
   * exactly as `Solver.LayoutRule` and `Layout.Rule` define them, whether it seeds from `previous`, and so on. Every
   * built-in and every `Layout.engine` carries one; absent, `Layout.capabilitiesOf` derives it from `honors`.
   */
  readonly capabilities?: Solver.Capabilities | undefined
}

/**
 * A layout engine: a sized graph placed, as an Effect. One that iterates runs its rounds cooperatively
 * (`Kernel.cooperative`), within the fiber's `Kernel.Budget`; one that places in a step is `Effect.sync`; one that waits
 * (a Promise, a worker) waits. It says what it does to the sink in effect (`Observe.Current`), read where it starts.
 */
export interface Engine extends EngineInfo {
  readonly run: (
    graph: Graph,
    spacing: Spacing,
    options?: RunOptions
  ) => Effect.Effect<Placed, Solver.LayoutError | Kernel.BudgetExceeded>
  /**
   * The engine each level of a grouped graph runs, for an engine composed for groups (every built-in, and each
   * `Layout.engine`); absent, the engine itself.
   */
  readonly level?: Engine | undefined
  /**
   * The same placement as a resumable run, while a drawing is one (`Diagram.Drawing`): what the built-in engines hand a
   * drawing. An engine without it places between a draw's passes.
   */
  readonly resumable?: ((graph: Graph, spacing: Spacing, options?: ResumableOptions) => Kernel.Run<Placed>) | undefined
}

/** What a resumable run is handed: `RunOptions`, and the sink it has no fiber to read from. */
export interface ResumableOptions extends RunOptions {
  readonly sink?: Observe.Sink | undefined
}
