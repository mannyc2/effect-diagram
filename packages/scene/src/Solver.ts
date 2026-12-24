/**
 * Solver: the contract a layout solver keeps, in the scene package so that a visual can ask for a layout without the
 * scene depending on the layout package (the layout package implements it; the scene never imports layout).
 *
 * A solver says honestly what it does (`Capabilities`): the rules it respects, whether it seeds from a previous
 * placement, whether it reuses work across small edits, whether it is deterministic, and how many nodes it takes. It
 * is handed a normalized problem (`LayoutRequest`: measured nodes, edges, rules) and gives back placed boxes, routed
 * edges, the content size and the rules it could not honour (`Placed`), or a typed `LayoutError` that names the node,
 * the dimensions and the relations involved.
 *
 * The service is swappable in a few lines of `Layer` (PAT-20): a router picks one by input, `Layer.catchCause` falls
 * back at build time, and an `ExecutionPlan` retries at call time.
 *
 * @since 1.0.0
 */
import * as Array from "effect/Array"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import type * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import type * as Scene from "./Scene.ts"

// ── 1. Model, capabilities and errors ────────────────────────────────────────

/**
 * A width and a height in world px. The scene package's `Scene.Size` will be this same shape; until it lands the
 * solver contract names its own.
 */
export interface Size {
  /** Width in world px. */
  readonly width: number
  /** Height in world px. */
  readonly height: number
}

/** Honest declaration of what a layout solver supports (PAT-20). */
export interface Capabilities {
  /** `LayoutRule` `_tag` names this solver genuinely respects (e.g. `"Pin"`, `"Order"`, `"Rank"`, `"PortConstraint"`). */
  readonly honours: ReadonlySet<string>
  /** True when the solver seeds layering and placement from `request.previous` for mental-map stability. */
  readonly interactive: boolean
  /** True when the solver reuses partial results across small graph edits. */
  readonly incremental: boolean
  /** True when identical requests always yield `Equal` placements. */
  readonly deterministic: boolean
  /** Optional node-count ceiling above which routers should select another solver. */
  readonly maxNodes?: number | undefined
}

/** Port attachment specification on a graph node. */
export interface PortSpec {
  /** Stable port identifier unique within its owning node. */
  readonly id: string
  /** Preferred side of the node box (`"auto"` lets the solver pick). */
  readonly side?: "top" | "right" | "bottom" | "left" | "auto" | undefined
  /** Fixed offset along the chosen side in world px (used with `"FIXED_POS"` port constraints). */
  readonly offset?: number | undefined
}

/** Input node for a `LayoutRequest`. */
export interface LayoutNode {
  /** Stable node identifier. */
  readonly id: string
  /** Measured outer box width in world px. */
  readonly width: number
  /** Measured outer box height in world px. */
  readonly height: number
  /** Optional enclosing compound-node parent id. */
  readonly parent?: string | undefined
  /** Optional ports exposed on this node's boundary. */
  readonly ports?: ReadonlyArray<PortSpec> | undefined
}

/** Input directed edge for a `LayoutRequest`. */
export interface LayoutEdge {
  /** Stable edge identifier. */
  readonly id: string
  /** Source node identifier. */
  readonly from: string
  /** Target node identifier. */
  readonly to: string
  /** Optional source port identifier on `from`. */
  readonly fromPort?: string | undefined
  /** Optional target port identifier on `to`. */
  readonly toPort?: string | undefined
  /** Optional measured edge label size in world px. */
  readonly labelSize?: Size | undefined
  /** Edge weight influencing ranking and crossing priority (default `1`). */
  readonly weight?: number | undefined
}

/** Declarative layout constraint honoured by capable solvers or reported as `unhonored`. */
export type LayoutRule =
  | {
    readonly _tag: "Pin"
    /** The pinned node. */
    readonly node: string
    /** Where its box's top-left goes, in world px. */
    readonly at: Scene.Point
  }
  | {
    readonly _tag: "Order"
    /** Nodes in the order they should appear along their rank. */
    readonly nodes: ReadonlyArray<string>
  }
  | {
    readonly _tag: "Rank"
    /** Nodes the rank relation holds for. */
    readonly nodes: ReadonlyArray<string>
    /** The same rank, the first rank, or the last rank. */
    readonly relation: "same" | "min" | "max"
  }
  | {
    readonly _tag: "PortConstraint"
    /** The node whose ports are constrained. */
    readonly node: string
    /**
     * How freely the solver may move the node's ports: `"FIXED_ORDER"` keeps a side's ports in the order listed, left
     * to right or top to bottom; `"FIXED_POS"` and `"FIXED_RATIO"` put each at its `offset`, else its side's middle.
     */
    readonly mode: "FREE" | "FIXED_SIDE" | "FIXED_ORDER" | "FIXED_RATIO" | "FIXED_POS"
  }

/** Normalized layout problem passed to any `Solver` implementation. */
export interface LayoutRequest {
  /** Layout family hint (e.g. `"layered"`, `"stress"`, `"tree"`, `"track"`, `"grid"`). */
  readonly kind: string
  /** Primary flow direction (default `"TB"`). */
  readonly direction?: "TB" | "BT" | "LR" | "RL" | undefined
  /** Nodes to place. */
  readonly nodes: ReadonlyArray<LayoutNode>
  /** Edges to route. */
  readonly edges: ReadonlyArray<LayoutEdge>
  /** Optional declarative constraints checked against `capabilities.honours`. */
  readonly rules?: ReadonlyArray<LayoutRule> | undefined
  /** Minimum spacing between nodes in world px (default `32`). */
  readonly nodeSpacing?: number | undefined
  /** Minimum spacing between ranks or layers in world px (default `48`). */
  readonly rankSpacing?: number | undefined
  /** Previous placement for interactive seeding and mental-map stability. */
  readonly previous?: Option.Option<Placed> | undefined
}

/** Solved bounding box of a single node in world coordinates. */
export interface PlacedNode {
  /** Node identifier matching `LayoutNode.id`. */
  readonly id: string
  /** Placed bounding box in world coordinates. */
  readonly box: Scene.Box
  /** Resolved world positions of declared ports keyed by `PortSpec.id`. */
  readonly ports?: Readonly<Record<string, Scene.Point>> | undefined
}

/** Solved polyline route of a single edge in world coordinates. */
export interface PlacedEdge {
  /** Edge identifier matching `LayoutEdge.id`. */
  readonly id: string
  /** Ordered polyline vertices from source boundary to target boundary. */
  readonly points: ReadonlyArray<Scene.Point>
  /** Optional solved center point for the edge label. */
  readonly labelAt?: Scene.Point | undefined
}

/** Complete output of a `Solver.solve` run. */
export interface Placed {
  /** Placed nodes keyed by node id. */
  readonly nodes: Readonly<Record<string, PlacedNode>>
  /** Routed edges keyed by edge id. */
  readonly edges: Readonly<Record<string, PlacedEdge>>
  /** The content's far edges in world px, from 0, 0: its size when nothing passes the top or left edge (`frame`). */
  readonly size: Size
  /**
   * The content's box in world px: from its near edges (0, unless something placed passes the top or left edge and
   * stays there, as a box pinned there does under a solver that honours `Pin`) to its far ones, `size`'s. Absent, the
   * box from 0, 0 to `size`.
   */
  readonly frame?: Scene.Box | undefined
  /** Rule `_tag` values from `request.rules` that this solver could not honour. */
  readonly unhonored: ReadonlyArray<string>
}

/** The dimensions a layout failed on and who claims them, as `left, width by a, b`. */
const claimed = (e: LayoutError): string =>
  Array.join(
    Array.filter([Array.join(e.dimensions, ", "), Array.join(e.owners, ", ")], (names) => names !== ""),
    " by "
  )

/** Typed failure emitted by `Visual.prepare` or any `Solver` implementation. */
export class LayoutError extends /*#__PURE__*/ Schema.TaggedError<
  LayoutError,
  { readonly "~effect-diagram/scene/LayoutError": unique symbol }
>()("LayoutError", {
  /** Machine-readable failure reason. */
  reason: /*#__PURE__*/ Schema.Literals(["Overconstrained", "Cycle", "Unresolved", "NotConverged", "SolverFailed"]),
  /** Primary node or ref id where the failure was detected. */
  node: Schema.String,
  /** Dimensions involved (e.g. `["centerX"]`, `["left", "width"]`). */
  dimensions: /*#__PURE__*/ Schema.Array(Schema.String),
  /** Relation ids claiming the same dimension (`Overconstrained`) or forming a cycle (`Cycle`). */
  owners: /*#__PURE__*/ Schema.Array(Schema.String),
  /** Optional human- and agent-readable diagnostic detail. */
  detail: /*#__PURE__*/ Schema.optionalKey(Schema.String)
}) {
  override get message(): string {
    const why = this.detail ?? claimed(this)
    return `${this.reason} at "${this.node}"${why === "" ? "" : `: ${why}`}`
  }
}

/** Whether a value is a `LayoutError`. */
export const isLayoutError: (u: unknown) => u is LayoutError = /*#__PURE__*/ Schema.is(LayoutError)

// ── 6. Service and module accessor ──────────────────────────────────────────

/** Swappable layout solver contract (PAT-20), in Layer 0 so that `scene` and `layout` stay acyclic. */
export class Solver extends /*#__PURE__*/ Context.Service<Solver, {
  /** What this solver honestly supports. */
  readonly capabilities: Capabilities
  /** Places a normalized layout problem. */
  readonly solve: (request: LayoutRequest) => Effect.Effect<Placed, LayoutError>
}>()("~effect-diagram/scene/Solver") {}

/** Invokes the `Solver` in context (API-06). */
export const solve: (request: LayoutRequest) => Effect.Effect<Placed, LayoutError, Solver> = /*#__PURE__*/ Effect.fn(
  "effect-diagram/Solver/solve"
)(function*(request: LayoutRequest) {
  const solver = yield* Solver
  return yield* solver.solve(request)
})
