/**
 * The Schemas of what the analyzers answer (`../stats.ts`, `../flamegraph.ts`, `../fibers.ts`), whose own types are
 * plain interfaces: what a question's answer is encoded by, as JSON for `--json`, for MCP and for the workbench's API.
 * Each is checked against the analyzer's interface (`satisfies`, or a declared type where it is recursive), so the two
 * cannot drift apart.
 */
import * as Observe from "@effect-diagram/doc/Observe"
import * as Array from "effect/Array"
import * as Schema from "effect/Schema"
import type * as Fibers from "../fibers.ts"
import type * as Flame from "../flamegraph.ts"
import type * as Stats from "../stats.ts"

/** A sample's summary: its size, mean, median, p90, p99, least, most and median absolute deviation. */
export const Summary = Schema.Struct({
  n: Schema.Int,
  mean: Schema.Finite,
  median: Schema.Finite,
  p90: Schema.Finite,
  p99: Schema.Finite,
  min: Schema.Finite,
  max: Schema.Finite,
  mad: Schema.Finite
}) satisfies Schema.Codec<Stats.Summary>

/** A Mann-Whitney U test: the statistic, its normal approximation and the two-sided p-value. */
export const MannWhitney = Schema.Struct({
  u: Schema.Finite,
  z: Schema.Finite,
  p: Schema.Finite
}) satisfies Schema.Codec<Stats.MannWhitney>

/** Cliff's delta between two samples, and how large it is. */
export const Cliff = Schema.Struct({
  delta: Schema.Finite,
  magnitude: Schema.Literals(["negligible", "small", "medium", "large"])
}) satisfies Schema.Codec<Stats.Cliff>

/** A bootstrap confidence interval. */
export const Interval = Schema.Struct({
  estimate: Schema.Finite,
  lo: Schema.Finite,
  hi: Schema.Finite,
  level: Schema.Finite
}) satisfies Schema.Codec<Stats.Interval>

/** One span name's (or group's) durations in two runs, compared: summaries, test, effect size, interval, verdict. */
export const Comparison = Schema.Struct({
  name: Schema.String,
  a: Summary,
  b: Summary,
  deltaPct: Schema.Finite,
  test: MannWhitney,
  cliff: Cliff,
  ci: Interval,
  verdict: Schema.Literals(["faster", "slower", "same"]),
  bimodal: Schema.Struct({ a: Schema.Boolean, b: Schema.Boolean })
}) satisfies Schema.Codec<Stats.Comparison>
export type Comparison = typeof Comparison.Type

/** One thing in a run worth a look, scored so the worst comes first. */
export const Anomaly = Schema.Struct({
  kind: Schema.Literals([
    "slow-span",
    "failed-span",
    "kernel-overrun",
    "dropped-frames",
    "pool-wait",
    "cache-collapse",
    "open-scope",
    "deadlock",
    "defect",
    "change-point",
    "bimodal",
    "exhausted-detour",
    "unhonored-rule",
    "dropped-events"
  ]),
  severity: Schema.Literals(["info", "warning", "error"]),
  message: Schema.String,
  span: Schema.optionalKey(Schema.String),
  seq: Schema.optionalKey(Schema.Int),
  score: Schema.Finite
}) satisfies Schema.Codec<Stats.Anomaly>
export type Anomaly = typeof Anomaly.Type

/** A flamegraph's node (ms): its total and self time, how many spans it merges, its children, and in a differential the change. */
export const FlameNode: Schema.Codec<Flame.FlameNode> = Schema.Struct({
  name: Schema.String,
  total: Schema.Finite,
  self: Schema.Finite,
  count: Schema.Int,
  children: Schema.Array(Schema.suspend((): Schema.Codec<Flame.FlameNode> => FlameNode)),
  delta: Schema.optionalKey(Schema.Finite)
})

/** One span on the critical path: when it began, how long it took and how much of that was its own. */
export const PathStep = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  start: Schema.Finite,
  ms: Schema.Finite,
  self: Schema.Finite
}) satisfies Schema.Codec<Flame.PathStep>

/** The chain of spans that ends last, and its length in ms. */
export const CriticalPath = Schema.Struct({
  ms: Schema.Finite,
  steps: Schema.Array(PathStep)
}) satisfies Schema.Codec<Flame.CriticalPath>

/** A fiber's life: its parent, when it began and ended, how it ended, and how long it waited and spun. */
export const FiberRow = Schema.Struct({
  fiber: Schema.String,
  parent: Schema.optionalKey(Schema.String),
  start: Schema.Finite,
  end: Schema.optionalKey(Schema.Finite),
  ms: Schema.optionalKey(Schema.Finite),
  exit: Schema.optionalKey(Schema.String),
  blockedMs: Schema.Finite,
  blocks: Schema.Int,
  spins: Schema.Int
}) satisfies Schema.Codec<Fibers.FiberRow>

/** The waits on one kind of thing (a join, a deferred, a queue, a semaphore...): how many, and how long. */
export const WaitRow = Schema.Struct({
  kind: Schema.String,
  waits: Schema.Int,
  ms: Schema.Finite,
  maxMs: Schema.Finite
}) satisfies Schema.Codec<Fibers.WaitRow>

/** The fibers' report: each fiber, the waits by kind, deadlocks, defects no one joined, starving and leaked fibers. */
export const FiberReport = Schema.Struct({
  fibers: Schema.Array(FiberRow),
  waits: Schema.Array(WaitRow),
  deadlocks: Schema.Array(Schema.Array(Schema.String)),
  unjoinedDefects: Schema.Array(Schema.Struct({ fiber: Schema.String, message: Schema.String })),
  starving: Schema.Array(Schema.Struct({ fiber: Schema.String, spins: Schema.Int, longestMs: Schema.Finite })),
  leaked: Schema.Array(Schema.String)
}) satisfies Schema.Codec<Fibers.FiberReport>

/** A pass as `passes` lists it: where it is, its boxes and routes, how many boxes it moved and by how much at most. */
export const PassRow = Schema.Struct({
  seq: Schema.Int,
  stage: Schema.String,
  pass: Schema.Int,
  span: Schema.optionalKey(Schema.String),
  boxes: Schema.Int,
  routes: Schema.Int,
  moved: Schema.Int,
  maxMove: Schema.Finite
})

/** A pass frame as a row of `passes`. */
export const passRowOf = (f: Observe.PassFrame): typeof PassRow.Type => ({
  seq: f.seq,
  stage: f.stage,
  pass: f.pass,
  ...(f.span === undefined ? {} : { span: f.span }),
  boxes: f.boxes.length,
  routes: f.routes.length,
  moved: f.moved.length,
  maxMove: Array.reduce(f.moved, 0, (most, m) => Math.max(most, Math.hypot(m.dx, m.dy)))
})

/** A wide event as `wide` lists it: the entry it came in and the event's own fields. */
export const WideRow = Schema.Struct({
  seq: Schema.Int,
  at: Schema.Finite,
  span: Schema.optionalKey(Schema.String),
  unit: Schema.String,
  ms: Schema.optionalKey(Schema.Finite),
  ok: Schema.Boolean,
  fields: Observe.Attrs
})

/** Whether an event is a unit of work's wide event. */
const isWide = Observe.Event.isAnyOf(["WideEvent"])

/** An entry's wide event as a row of `wide`, or none when the entry is not one. */
export const wideRowsOf = (entry: Observe.Entry): ReadonlyArray<typeof WideRow.Type> => {
  const e = entry.event
  if (!isWide(e)) return []
  return [{
    seq: entry.seq,
    at: entry.at,
    ...(entry.span === undefined ? {} : { span: entry.span }),
    unit: e.unit,
    ...(e.ms === undefined ? {} : { ms: e.ms }),
    ok: e.ok,
    fields: e.fields
  }]
}
