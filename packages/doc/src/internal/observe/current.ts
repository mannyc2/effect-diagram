/**
 * The sink in effect, and the span a fiber is in: what every boundary reads to decide whether to observe at all, and
 * what it files events under.
 */
import * as Context from "effect/Context"
import * as Tracer from "effect/Tracer"
import type { Link, Sink } from "./types.ts"

/**
 * The sink in effect: `undefined` (nothing observed) unless a host provides one. Read once where work starts; a value
 * of the fiber's, so concurrent draws and tests each see their own.
 */
export class Current extends /*#__PURE__*/ Context.Reference<Sink | undefined>(
  "effect-diagram/Observe/Current",
  { defaultValue: () => undefined }
) {}

/**
 * The span a fiber is in, as a link: none outside one. Its ids are read now, though a native span makes them only
 * when first read: a link that kept the span to read them later would keep all it ended with (its exit, a draw's
 * scene) for as long as a recorder keeps the event.
 */
export const linkIn = (context: Context.Context<never>): Link | undefined => {
  const span = Context.getOrUndefined(context, Tracer.ParentSpan)
  return span === undefined ? undefined : { trace: span.traceId, span: span.spanId }
}
