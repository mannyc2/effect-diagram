/**
 * What the workbench's page shows of a run, as one value: its passes for the scrubber, the obstacle rays its detours
 * cast, the slices of its marks, its leaderboards, its critical path, its flamegraph and its anomalies; the problems
 * it found and where, its boxes' bounds and diffs (`./problems.ts`, `./geometry.ts`), its spans by fiber (`./lanes.ts`)
 * and its curves (`./curves.ts`); and beside a second run, the two compared. The page (`./page.ts`) inlines it as JSON, so a report written to a file (`dev viz
 * --html`) shows everything with no server; served (`dev viz`), the page asks the API for what the report left out.
 *
 * Every list is bounded, so a report of a long run stays a page: what was left out is counted (`counts`).
 */
import * as Observe from "@effect-diagram/doc/Observe"
import * as Array from "effect/Array"
import * as Record from "effect/Record"
import * as Schema from "effect/Schema"
import * as TextDiff from "effect/TextDiff"
import * as Flame from "../flamegraph.ts"
import * as Stats from "../stats.ts"
import * as Curves from "./curves.ts"
import * as Geometry from "./geometry.ts"
import * as Lanes from "./lanes.ts"
import * as Problems from "./problems.ts"
import * as Answers from "./schemas.ts"
import * as Text from "./text.ts"

/** The most passes a report holds: the first of the run. */
export const FRAMES = 400

/** The most detours' rays a report holds. */
export const RAYS = 2_000

/** The most rows of each leaderboard, and anomalies, a report holds. */
export const ROWS = 50

/** The most steps of each slice a report holds. */
export const SLICE_STEPS = 80

/** The most groups an A/B comparison holds. */
export const COMPARISONS = 60

/** A detour's rays, as the scrubber draws them over the pass of its span: `x1, y1, x2, y2` each. */
export const Ray = Schema.Struct({
  seq: Schema.Int,
  span: Schema.optionalKey(Schema.String),
  edge: Schema.String,
  tries: Schema.Int,
  exhausted: Schema.Boolean,
  obstacles: Schema.Int,
  rays: Schema.Array(Schema.Finite)
})
export type Ray = typeof Ray.Type

/** Two runs compared: the second's source and run, the distributions by span name, the reports' diff, the flamegraph. */
export const AB = Schema.Struct({
  source: Schema.String,
  run: Schema.String,
  comparisons: Schema.Array(Answers.Comparison),
  diff: Schema.String,
  flame: Schema.String
})

/** A run as the page shows it. */
export const Report = Schema.Struct({
  title: Schema.String,
  source: Schema.String,
  service: Schema.String,
  run: Schema.String,
  started: Schema.Finite,
  /** How many of each the run holds, kept or not: `frames` and `marks` count every pass, not only those held. */
  counts: Schema.Struct({
    spans: Schema.Int,
    entries: Schema.Int,
    dropped: Schema.Int,
    frames: Schema.Int,
    rays: Schema.Int,
    marks: Schema.Int,
    pins: Schema.Int
  }),
  frames: Schema.Array(Observe.PassFrame),
  rays: Schema.Array(Ray),
  slices: Schema.Record(Schema.String, Observe.CausalSlice),
  stats: Observe.MatchStats,
  critical: Answers.CriticalPath,
  flame: Schema.String,
  anomalies: Schema.Array(Answers.Anomaly),
  ab: Schema.optionalKey(AB),
  /** The bounding-box tree of each pass held, the first whose bounds fit (`Geometry.BOUNDS`). */
  rtreeBounds: Schema.Array(Geometry.RtreeBounds),
  /** What the run found wrong, the worst first, each on its mark where the run names one. */
  problemPins: Schema.Array(Problems.ProblemPin),
  /** The last scene with its checks' findings, when the run tells of any: the scrubber's last stage. */
  lintStage: Schema.optionalKey(Problems.LintStage),
  swimlanes: Lanes.Swimlanes,
  geometryDiffs: Geometry.GeometryDiffs,
  convergence: Curves.Convergence,
  /** Whether the page is served, so it may ask the API (`/api/<question>`) for what the report left out. */
  served: Schema.Boolean,
  /** Whether the source is a bundle still being written, which the page tails (`/api/live`). */
  live: Schema.Boolean
})
export type Report = typeof Report.Type

/** How a report is made. */
export interface Options {
  /** The source the run was read from, as the API names it. */
  readonly source: string
  /** A second run to compare with. */
  readonly against?: { readonly source: string; readonly bundle: Observe.TraceBundle } | undefined
  /** How many marks' slices to hold (none when served: the page asks the API). */
  readonly slices?: number | undefined
  readonly served?: boolean | undefined
  readonly live?: boolean | undefined
}

/** The most marks' slices a report written to a file holds. */
export const SLICES = 150

/** Whether an event is a route's try round its obstacles. */
const isDetourStep = Observe.Event.isAnyOf(["DetourStep"])

const rayOf = (entry: Observe.Entry): ReadonlyArray<Ray> => {
  const e = entry.event
  if (!isDetourStep(e) || e.rays === undefined || e.rays.length === 0) return []
  return [{
    seq: entry.seq,
    ...(entry.span === undefined ? {} : { span: entry.span }),
    edge: e.edge,
    tries: e.tries,
    exhausted: e.exhausted,
    obstacles: e.obstacles,
    rays: e.rays
  }]
}

/** The ids of the boxes the frames place, each once, in the order first placed. */
const marksOf = (frames: ReadonlyArray<Observe.PassFrame>): ReadonlyArray<string> =>
  Array.dedupe(Array.flatMap(frames, (f) => Array.map(f.boxes, (b) => b.id)))

/**
 * Each mark's slice, all cut from one causal graph of the run, made once and only when a mark is sliced. The graph is
 * the whole bundle's: its spans and `meta` say which seed a law's or a soak's draw was made from.
 */
const slicesOf = (
  bundle: Observe.TraceBundle,
  marks: ReadonlyArray<string>
): Record<string, Observe.CausalSlice> => {
  if (marks.length === 0) return {}
  const index = Observe.causalIndex(bundle)
  return Record.fromEntries(Array.map(marks, (id) => [id, Observe.slice(index, id, SLICE_STEPS)] as const))
}

/** Two runs compared: by span name, as text, and as a differential flamegraph. */
const abOf = (bundle: Observe.TraceBundle, against: NonNullable<Options["against"]>): typeof AB.Type => ({
  source: against.source,
  run: against.bundle.run,
  comparisons: Array.take(Stats.compareBundles(bundle, against.bundle), COMPARISONS),
  diff: TextDiff.unified(TextDiff.lines(Text.report(bundle), Text.report(against.bundle)), {
    fromFile: `${bundle.service} ${bundle.run}`,
    toFile: `${against.bundle.service} ${against.bundle.run}`
  }),
  flame: bundle.spans.length === 0 && against.bundle.spans.length === 0
    ? ""
    : Flame.flameSvg(
      Flame.differential(Flame.flamegraph(bundle.spans), Flame.flamegraph(against.bundle.spans)),
      { title: `${bundle.run} to ${against.bundle.run}`, differential: true }
    )
})

/** A run's report: everything the page shows, each list bounded. */
export const make = (bundle: Observe.TraceBundle, options: Options): Report => {
  const all = Observe.passFrames(bundle.entries)
  const frames = Array.take(all, FRAMES)
  const rays = Array.flatMap(bundle.entries, rayOf)
  const marks = marksOf(frames)
  const stats = Observe.matchStats(bundle.entries)
  const slices = slicesOf(bundle, Array.take(marks, options.slices ?? (options.served === true ? 0 : SLICES)))
  const pins = Problems.problemPins(bundle.entries, all)
  const lint = Problems.lintStage(bundle.entries, all, pins)
  const against = options.against?.bundle
  return {
    title: `${bundle.service} ${bundle.run}`,
    source: options.source,
    service: bundle.service,
    run: bundle.run,
    started: bundle.started,
    counts: {
      spans: bundle.spans.length,
      entries: bundle.entries.length,
      dropped: bundle.dropped,
      frames: all.length,
      rays: rays.length,
      marks: frames.length === all.length ? marks.length : marksOf(all).length,
      pins: pins.length
    },
    frames,
    rays: Array.take(rays, RAYS),
    slices,
    stats: { rules: Array.take(stats.rules, ROWS), caches: Array.take(stats.caches, ROWS) },
    critical: Flame.criticalPath(bundle.spans),
    flame: bundle.spans.length === 0
      ? ""
      : Flame.flameSvg(Flame.flamegraph(bundle.spans), { title: `${bundle.service} ${bundle.run}` }),
    anomalies: Array.take(Stats.anomalies(bundle), ROWS),
    ...(options.against === undefined ? {} : { ab: abOf(bundle, options.against) }),
    rtreeBounds: Geometry.rtreeBounds(frames),
    problemPins: Array.take(pins, Problems.PINS),
    ...(lint === undefined ? {} : { lintStage: lint }),
    swimlanes: Lanes.swimlanes(bundle),
    geometryDiffs: Geometry.geometryDiffs(
      bundle.run,
      frames,
      Geometry.finalFrame(all),
      against === undefined
        ? undefined
        : { run: against.run, final: Geometry.finalFrame(Observe.passFrames(against.entries)) }
    ),
    convergence: Curves.convergence(bundle.entries, all),
    served: options.served === true,
    live: options.live === true
  }
}
