/**
 * The layout contract `Layout` shares with its engines and composer (`./compose.ts`, `./place.ts`, `./engines/*`):
 * the rule and settings Schemas, and the graph an engine places, its spacing, its placement and the engine itself.
 * `Layout` re-exports them. The engines import only its types, so a page that only draws loads no Schema.
 */
import type * as Kernel from "@effect-diagram/doc/Kernel"
import * as Part from "@effect-diagram/doc/Part"
import type * as Problem from "@effect-diagram/doc/Problem"
import type { LayoutError } from "@effect-diagram/scene/Visual"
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
  /** Fix a part's middle on one axis or both, in px from the drawing's origin; with `form`, only in that form. */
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
/**
 * A rule as a graph holds it. `pointer` is where it was written, a JSON pointer into the model (`/layout/rules/2`),
 * kept when the rule's parts are put in other words; absent, its place in the list it is in says it. One that no author
 * wrote has the pointer `RULES` (its type made it from the model) or `OWN` (the library asks it for itself): an engine
 * treats it as any other. A program's `Port` may say more than a model's: how far along the side its lines meet the
 * part (`offset`, px from its top or left), and the name of a port they share (`port`), which an engine that joins
 * lines there brings them all to: on the side it likes, when the port is `free`.
 */
export type Asked = Rule & {
  readonly pointer?: string | undefined
  readonly offset?: number | undefined
  readonly port?: string | undefined
  readonly free?: boolean | undefined
}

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
  /**
   * On the line, beside it (in a sequence diagram: a graph still sets them on the line), or as numbered notes under
   * the drawing (narrow forms choose notes).
   */
  edgeLabels: /*#__PURE__*/ Schema.optionalKey(/*#__PURE__*/ Schema.Literals(["inline", "beside", "notes"])),
  /**
   * The forms to try first, in this order: where none of them fits the room, the type's others follow. `["as-written"]`
   * keeps these settings at every width.
   */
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
    /** How much the edge pulls on ranks and crossings, for a solver that weighs edges; default 1. */
    readonly weight?: number | undefined
  }>
  readonly groups: ReadonlyArray<{
    readonly id: string
    readonly parent?: string | undefined
    readonly padding: number
    readonly label?: { readonly width: number; readonly height: number } | undefined
  }>
  /** Rules with selectors already expanded to ids. */
  readonly rules: ReadonlyArray<Asked>
  /** Where the middles of parts sat before this edit: engines start from it, so an edit moves only what it must. */
  readonly previous?: ReadonlyMap<string, { readonly x: number; readonly y: number }> | undefined
  /** The form being drawn (`Fit`): a `Pin` with another `form` is left out. */
  readonly form?: string | undefined
}

export interface Spacing {
  readonly node: number
  readonly rank: number
  readonly edge: number
}

/** Positions and routes in node, edge and group order; typed arrays inside. `x` and `y` are the middles of nodes. */
export interface Placed {
  readonly width: number
  readonly height: number
  readonly x: Float64Array
  readonly y: Float64Array
  /** Per edge: where it starts (x, y), then six numbers a cubic Bezier curve: two control points and its end. */
  readonly routes: ReadonlyArray<Float64Array>
  /** Per group: x, y, width, height. */
  readonly groups: Float64Array
  /**
   * Per edge: the label centre (x, y) the engine chose, when it places labels (layered puts them on a half rank); `NaN`
   * for an edge without one, whose label is then put at its line.
   */
  readonly labels?: Float64Array | undefined
  /** Rules the engine honours but could not meet: what it says itself, and what the composer finds the placement misses. */
  readonly unmet: ReadonlyArray<Asked>
  /**
   * Where the content starts when it passes the top or left edge and stays there (an engine that honours `Pin` keeps a
   * box pinned past it where it is pinned): the least x and y, the one below 0 or 0. Absent, the content starts at 0.
   */
  readonly origin?: { readonly x: number; readonly y: number } | undefined
  /**
   * What the composer found on the way, each `at` where its rule was written (`Asked.pointer`): a rule a group's
   * engine does not honour, a clash, a pin against the flow, a rule that names no part. What an engine or a solver of
   * one's own says here is kept beside it.
   */
  readonly problems?: ReadonlyArray<Problem.Problem> | undefined
}

/** What a run is handed besides the graph and its spacing. */
export interface RunOptions {
  /**
   * The engines a group in the graph may name: a draw's (`Diagram.DrawAttempt.engines`), the type's own first. A name
   * none of them has goes to the built-in engines (`Layout.builtins`). An engine that runs another hands these on.
   */
  readonly engines?: ReadonlyArray<Engine> | undefined
}

/**
 * What the group composer knows of an engine, carried on the engine itself: a wrapped or copied engine says the same,
 * and an engine of one's own may say it too. A field left out is false.
 */
export interface EngineMeta {
  /** It lays a graph's groups out itself, as a whole, rather than level by level (grid). */
  readonly wholeGraph?: boolean | undefined
  /** It places along a flow, where a pin can fall before the lines into it (layered). */
  readonly flowOriented?: boolean | undefined
  /**
   * How a part of a drawing it made is moved by hand: to any place, along its ranks, or in its sequence. Absent, as the
   * built-in engine of its name; else in its sequence, when it honours `Order` and not `Pin`; else not at all.
   */
  readonly moves?: "free" | "ranks" | "sequence" | undefined
  /** Its straight lines are routed round the parts they cross (manual). */
  readonly obstacleDetour?: boolean | undefined
  /**
   * Its routes are its own, kept as they come, with no routing after it. (Not `Capabilities.deterministic`,
   * which says equal requests give equal placements.)
   */
  readonly ownsRoutes?: boolean | undefined
  /**
   * The rules it honours in its own sense only, so a placement is not checked for them: grid orders cells in reading
   * order, rail and tree along their column or branch, and radial ranks in rings and orders around them.
   */
  readonly rough?: ReadonlyArray<Tag> | undefined
  /**
   * For an engine made over another of its name (a swimlane's lanes over the flow's): itself again, with `meet` of that
   * other placing the parts. So a solver stands in for the engine inside, never for what is made over it.
   */
  readonly over?: ((meet: (inner: Engine) => Engine) => Engine) | undefined
  /**
   * A solver stands in for it, so which rules are honoured is known once a graph is placed, and said then by whoever
   * placed it: `Layout.pick` says nothing of them.
   */
  readonly solved?: boolean | undefined
}

/** What every engine says of itself. */
export interface EngineInfo {
  readonly name: string
  readonly honors: ReadonlyArray<Tag>
  /** What the composer knows of the engine (`EngineMeta`); absent, nothing. */
  readonly meta?: EngineMeta | undefined
  /**
   * What the engine supports as a solver would: the rules it keeps to the letter, whether it seeds from `previous`,
   * and so on. Every built-in and every `Layout.engine` carries one; absent, `Layout.capabilitiesOf` derives it from
   * `honors`.
   */
  readonly capabilities?: Capabilities | undefined
}

/** What a solver supports, said honestly (PAT-20). */
export interface Capabilities {
  /**
   * The rules it keeps to the letter, by tag. A draw tells the author of each rule of theirs that is not among them, so
   * a solver has only to say, in `Placed.unmet`, which of these it could not meet this time.
   */
  readonly honours: ReadonlySet<Tag>
  /** Whether it starts from `Graph.previous`, so an edit moves only what it must. */
  readonly interactive: boolean
  /** Whether it reuses work across small edits. */
  readonly incremental: boolean
  /** Whether equal requests always give equal placements. */
  readonly deterministic: boolean
  /** The most nodes it takes, above which a router should choose another. */
  readonly maxNodes?: number | undefined
}

/** An engine's run as one value: the graph, the engine the drawing named (`"layered"`) and its spacing. */
export interface Request extends Graph {
  readonly kind: string
  readonly spacing: Spacing
}

/** Places a request as an engine places a graph. */
export interface Solve {
  (request: Request): Effect.Effect<Placed, LayoutError>
  /** Which requests the built-in engines in process place here (`true`, all): a draw runs those engines itself. */
  readonly builtin?: true | ((request: Request) => boolean) | undefined
  /** The rules honoured for a request, where that depends on it (`Layout.route`); absent, `Capabilities.honours`. */
  readonly honours?: ((request: Request) => ReadonlySet<Tag>) | undefined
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
  ) => Effect.Effect<Placed, LayoutError | Kernel.BudgetExceeded>
  /**
   * The engine each level of a grouped graph runs, for an engine composed for groups (every built-in, and each
   * `Layout.engine`); absent, the engine itself.
   */
  readonly level?: Engine | undefined
}
