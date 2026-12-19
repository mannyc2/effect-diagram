/**
 * How a run's iterative work converged, as curves: each engine's rounds (crossings, stress, a solver's residual), the
 * tries of its detours, how far each pass of a stage moved its boxes and how long after the one before it came, the
 * kernel's time slices, and the cost of a drag's frames. A series of one point is no curve, and is left out.
 */
import * as Observe from "@effect-diagram/doc/Observe"
import * as Array from "effect/Array"
import * as Order from "effect/Order"
import * as Schema from "effect/Schema"

/** The most series a report holds: those with the most points. */
export const SERIES = 40

/** The most points a report holds of one series: past it, the least and the greatest of each stretch. */
export const CURVE_POINTS = 400

/** A point of a curve: its step, its value, and what it was (`round 3`, `slice 7, over its 8 ms`). */
export const CurvePoint = Schema.Struct({
  step: Schema.Int,
  value: Schema.Finite,
  label: Schema.optionalKey(Schema.String)
})
export type CurvePoint = typeof CurvePoint.Type

/** A curve: its name, its unit, how many points the run has of it, their least, greatest and last, and those held. */
export const Curve = Schema.Struct({
  name: Schema.String,
  unit: Schema.String,
  span: Schema.optionalKey(Schema.String),
  n: Schema.Int,
  min: Schema.Finite,
  max: Schema.Finite,
  final: Schema.Finite,
  points: Schema.Array(CurvePoint)
})
export type Curve = typeof Curve.Type

/** The curves, and how many more the run has. */
export const Convergence = Schema.Struct({ series: Schema.Array(Curve), more: Schema.Int })
export type Convergence = typeof Convergence.Type

/** One value of a series, as an entry tells it. */
interface Sample {
  readonly name: string
  readonly unit: string
  readonly span: string | undefined
  readonly value: number
  readonly label: string
}

/** What a round of each phase measures; another phase's value has no unit the event says. */
const UNITS: Readonly<Record<string, string>> = {
  order: "crossings",
  restart: "crossings",
  kept: "crossings",
  position: "px moved",
  stress: "stress",
  separate: "pairs pushed apart",
  settle: "residual px"
}

/** Phases that count what was placed: not a measure that converges. */
const COUNTS: ReadonlyArray<string> = ["rank", "done"]

const samplesOf = ({ event, span }: Observe.Entry): ReadonlyArray<Sample> =>
  Observe.Event.matchOrElse(event, {
    EngineRound: (e): ReadonlyArray<Sample> =>
      e.engine === "layout/compose" || Array.contains(COUNTS, e.phase) ? [] : [{
        name: `${e.engine} ${e.phase}`,
        unit: UNITS[e.phase] ?? "value",
        span,
        value: e.value,
        label: `round ${e.round}${e.moved === undefined ? "" : `, ${e.moved} moved`}`
      }],
    DetourStep: (e): ReadonlyArray<Sample> => [{
      name: "detour tries",
      unit: "tries",
      span,
      value: e.tries,
      label: `${e.edge}${e.exhausted ? ", ran out" : ""}`
    }],
    KernelSlice: (e): ReadonlyArray<Sample> => [{
      name: `kernel slice ${e.run}`,
      unit: "ms",
      span,
      value: e.ms,
      label: `slice ${e.slice}, ${e.units} units${e.overrun ? `, over its ${e.budgetMs} ms` : ""}`
    }],
    DragFrame: (e): ReadonlyArray<Sample> =>
      e.ewmaMs === undefined ? [] : [{
        name: `drag frame cost ${e.session}`,
        unit: "ms",
        span,
        value: e.ewmaMs,
        label: `${e.phase}${e.budgetMs === undefined ? "" : `, budget ${e.budgetMs} ms`}`
      }]
  }, (): ReadonlyArray<Sample> => [])

/** Each pass after the first of its stage in its span: how far it moved a box at most, and how long after that one. */
const passSamples = (frames: ReadonlyArray<Observe.PassFrame>): ReadonlyArray<Sample> => {
  const last = new Map<string, number>()
  return Array.flatMap(frames, (f): ReadonlyArray<Sample> => {
    const key = `${f.span ?? ""}|${f.stage}`
    const before = last.get(key)
    last.set(key, f.at)
    if (before === undefined) return []
    const of = { span: f.span, label: `pass ${f.pass}, ${f.moved.length} moved` }
    return [
      {
        ...of,
        name: `${f.stage} largest move`,
        unit: "px",
        value: Array.reduce(f.moved, 0, (most, m) => Math.max(most, Math.hypot(m.dx, m.dy)))
      },
      { ...of, name: `${f.stage} time a pass`, unit: "ms", value: f.at - before }
    ]
  })
}

const byValue = Order.mapInput(Order.Number, (p: CurvePoint) => p.value)
const byStep = Order.mapInput(Order.Number, (p: CurvePoint) => p.step)

/** A series of `CURVE_POINTS` points at most: its first and last, and between them each stretch's least and greatest. */
const thinned = (points: ReadonlyArray<CurvePoint>): ReadonlyArray<CurvePoint> => {
  if (points.length <= CURVE_POINTS) return points
  const inner = Array.drop(Array.dropRight(points, 1), 1)
  const stretch = Math.ceil(inner.length / (CURVE_POINTS / 2 - 1))
  return [
    ...Array.take(points, 1),
    ...Array.flatMap(
      Array.chunksOf(inner, stretch),
      (some) => some.length === 1 ? some : Array.sort([Array.min(some, byValue), Array.max(some, byValue)], byStep)
    ),
    ...Array.takeRight(points, 1)
  ]
}

const curveOf = (samples: Array.NonEmptyReadonlyArray<Sample>): Curve => {
  const points = Array.map(samples, (s, step): CurvePoint => ({ step, value: s.value, label: s.label }))
  const { name, span, unit } = samples[0]
  return {
    name,
    unit,
    ...(span === undefined ? {} : { span }),
    n: points.length,
    min: Array.min(points, byValue).value,
    max: Array.max(points, byValue).value,
    final: Array.lastNonEmpty(points).value,
    points: thinned(points)
  }
}

const longest = Order.flip(Order.mapInput(Order.Number, (c: Curve) => c.n))

/** A run's curves, one a series and span, the ones with the most points first. */
export const convergence = (
  entries: ReadonlyArray<Observe.Entry>,
  frames: ReadonlyArray<Observe.PassFrame>
): Convergence => {
  const series = new Map<string, Array.NonEmptyArray<Sample>>()
  for (const sample of [...Array.flatMap(entries, samplesOf), ...passSamples(frames)]) {
    const key = `${sample.name}\n${sample.span ?? ""}`
    const known = series.get(key)
    if (known === undefined) series.set(key, [sample])
    else known.push(sample)
  }
  const curves = Array.map(Array.filter(series.values(), (s) => s.length > 1), curveOf)
  return { series: Array.take(Array.sort(curves, longest), SERIES), more: Math.max(0, curves.length - SERIES) }
}
