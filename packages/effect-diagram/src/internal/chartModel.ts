/**
 * The charts' number check for their models: a least value and, when given, a greatest, both included. It carries
 * what Effect's `isGreaterThanOrEqualTo` and `isBetween` carry for a model (the JSON Schema's `minimum` and
 * `maximum`, the arbitrary's constraint) in one filter: about 25 B gzip where those two take about 480, and every
 * chart's Schema is on a page that reads Mermaid.
 *
 * @since 1.0.0
 */
import * as Order from "effect/Order"
import * as Schema from "effect/Schema"

/** Numbers from `minimum` to `maximum` (when given), both included. */
export const range = (minimum: number, maximum?: number) =>
  Schema.makeFilter((n: number) => n >= minimum && (maximum === undefined || n <= maximum), {
    expected: maximum === undefined ? `a number from ${minimum}` : `a number from ${minimum} to ${maximum}`,
    toJsonSchema: () => (maximum === undefined ? { minimum } : { minimum, maximum }),
    arbitraryConstraint: { order: Order.Number, minimum, ...(maximum === undefined ? {} : { maximum }) }
  })
