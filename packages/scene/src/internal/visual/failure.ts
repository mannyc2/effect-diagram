/** The one way a visual, or a solver that lays it out, fails: which reason, and the node, dimensions and owners it names. */
import * as Array from "effect/Array"
import * as Schema from "effect/Schema"

/** The dimensions a layout failed on and who claims them, as `left, width by a, b`. */
const claimed = (e: LayoutError): string =>
  Array.join(
    Array.filter([Array.join(e.dimensions, ", "), Array.join(e.owners, ", ")], (names) => names !== ""),
    " by "
  )

/** Typed failure emitted by `Visual.prepare` or any layout solver. */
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
