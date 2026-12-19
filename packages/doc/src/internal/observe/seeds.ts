/**
 * Which seed a draw's model was drawn from, for a run of laws or a soak: the first cause in a draw's slice, and what
 * draws the same model again. A law says it on each check's wide event (`law/model`) and on its spans (`seed`), a soak
 * on its root span; a host may say it of the whole run (`meta`).
 */
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import { type Attrs, type Entry, isWideEvent, type TraceBundle } from "./types.ts"

/** A recording to slice: its entries alone, or the whole bundle, whose spans say which run a draw was in. */
export type Recording = ReadonlyArray<Entry> | TraceBundle

/** A recording's entries. A bundle is told by its `spans`, as a list has an `entries` of its own. */
export const entriesOf = (from: Recording): ReadonlyArray<Entry> => "spans" in from ? from.entries : from

/** What drew a model: its seed, and the law and type it was drawn for, where they are said. */
export interface Seeded {
  readonly seed: string | number
  readonly law?: string
  readonly type?: string
}

/** The seed attributes say (`soak.seed`, else `seed`), with the law and type beside it, or none. */
const seededBy = (attrs: Attrs): Seeded | undefined => {
  const seed = attrs["soak.seed"] ?? attrs["seed"]
  if (seed === undefined || Predicate.isBoolean(seed)) return undefined
  const { law, type } = attrs
  return {
    seed,
    ...(Predicate.isString(law) ? { law } : {}),
    ...(Predicate.isString(type) ? { type } : {})
  }
}

/** A span as the way up from a draw reads it: its attributes, and its parent in the same trace. */
interface Above {
  readonly attrs: Attrs
  readonly parent: string | undefined
}

/** A wide event that says a seed: when it was told, and what it says. */
interface Told {
  readonly seq: number
  readonly seeded: Seeded
}

const keyOf = (trace: string | undefined, span: string | undefined): string => `${trace ?? ""}\u0000${span ?? ""}`

/** A bundle's spans by trace and id, the ended and the open: a draw that hung is under spans still open. */
const spansOf = (bundle: TraceBundle): ReadonlyMap<string, Above> => {
  const spans = new Map<string, Above>()
  for (const s of bundle.spans) spans.set(keyOf(s.trace, s.id), { attrs: s.attrs, parent: s.parent })
  for (const b of bundle.breadcrumbs ?? []) {
    spans.set(keyOf(b.traceId, b.spanId), { attrs: b.attributes, parent: b.parentSpanId })
  }
  return spans
}

/**
 * Of which seed an entry of `from` is, or none: what the span it was made in says, by a wide event filed there or its
 * attributes, else the nearest span above it that says one. Where no span does (a recording of entries alone has
 * none), it is the next wide event of its trace that says one, as a check is told once its draws are, or its trace's
 * one seed when all agree. Last, what the run's `meta` says.
 */
export const seedsOf = (from: Recording): (entry: Entry) => Seeded | undefined => {
  const bundle = "spans" in from ? from : undefined
  const spans = bundle === undefined ? new Map<string, Above>() : spansOf(bundle)
  const run = seededBy(bundle?.meta ?? {})
  const bySpan = new Map<string, Seeded>()
  const byTrace = new Map<string, Array<Told>>()
  for (const { event, seq, span, trace } of entriesOf(from)) {
    const seeded = isWideEvent(event) ? seededBy(event.fields) : undefined
    if (seeded === undefined || trace === undefined) continue
    bySpan.set(keyOf(trace, span), seeded)
    const told = byTrace.get(trace) ?? []
    told.push({ seq, seeded })
    byTrace.set(trace, told)
  }
  const above = (trace: string, start: string | undefined): Seeded | undefined => {
    const seen = new Set<string>()
    for (let at = start; at !== undefined && !seen.has(at);) {
      seen.add(at)
      const key = keyOf(trace, at)
      const span = spans.get(key)
      const seeded = bySpan.get(key) ?? (span === undefined ? undefined : seededBy(span.attrs))
      if (seeded !== undefined) return seeded
      at = span?.parent
    }
    return undefined
  }
  const inTrace = (trace: string, seq: number): Seeded | undefined => {
    const told = byTrace.get(trace) ?? []
    const next = Option.getOrUndefined(Array.findFirst(told, (t) => t.seq >= seq))
    if (next !== undefined) return next.seeded
    const last = told[told.length - 1]
    return last !== undefined && Array.every(told, (t) => t.seeded.seed === last.seeded.seed) ? last.seeded : undefined
  }
  return ({ seq, span, trace }) => (trace === undefined ? undefined : above(trace, span) ?? inTrace(trace, seq)) ?? run
}
