/**
 * The answers as a person reads them at a terminal: Markdown tables and indented trees, one function an analysis. The
 * questions show their answers with these (`../questions.ts`), and the workbench sets two runs' `report`s, made of the
 * same tables, side by side line by line (`effect/TextDiff`).
 */
import * as Observe from "@effect-diagram/doc/Observe"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Order from "effect/Order"
import * as Record from "effect/Record"
import * as String from "effect/String"
import type * as Fibers from "../fibers.ts"
import * as Flame from "../flamegraph.ts"
import * as Stats from "../stats.ts"
import type { Anomaly, Comparison } from "./schemas.ts"

/** A cell's text on one line, a `|` escaped so the table keeps its columns. */
const cell = (text: string): string => String.replace(String.replace(text, /\r?\n/g, " "), /\|/g, "\\|")

/** A table as Markdown: the first column to the left and the rest to the right, unless `align` says. */
export const table = (
  head: ReadonlyArray<string>,
  rows: ReadonlyArray<ReadonlyArray<string>>,
  align: ReadonlyArray<"l" | "r"> = []
): string =>
  Array.join(
    [
      `| ${Array.join(head, " | ")} |`,
      `|${Array.join(Array.map(head, (_, i) => ((align[i] ?? (i === 0 ? "l" : "r")) === "l" ? "---" : "---:")), "|")}|`,
      ...Array.map(rows, (r) => `| ${Array.join(Array.map(r, cell), " | ")} |`)
    ],
    "\n"
  )

/** Milliseconds as a table shows them: to the microsecond below 10 either way, to a tenth beyond. */
export const ms = (n: number): string => n.toFixed(Math.abs(n) < 10 ? 3 : 1)

/** A ratio as a percentage, signed. */
const pct = (n: number): string => `${n > 0 ? "+" : ""}${n.toFixed(1)}%`

/** Attributes on one line, `key=value` each. */
export const attrsOf = (attrs: Readonly<Record<string, unknown>>): string =>
  Array.join(Array.map(Record.toEntries(attrs), ([key, value]) => `${key}=${globalThis.String(value)}`), " ")

/** A line saying how many more there are, or nothing. */
const moreLine = (more: number, what: string): string => (more === 0 ? "" : `\n... ${more} more ${what}`)

/** A causal slice: its steps, nearest first, and the Mermaid flowchart of them. */
export const showSlice = (slice: Observe.CausalSlice): string =>
  slice.found
    ? `${slice.steps.length} causes of ${slice.target}${slice.more === 0 ? "" : ` (${slice.more} more)`}\n\n` +
      table(
        ["depth", "kind", "label", "entry", "detail"],
        Array.map(slice.steps, (s) => [
          `${s.depth}`,
          s.kind,
          s.label,
          s.seq === undefined ? "" : `#${s.seq}`,
          attrsOf(s.detail)
        ]),
        ["r", "l", "l", "r", "l"]
      ) + `\n\n${slice.mermaid}`
    : `no entry names ${slice.target}: a mark is named by its id (\`passes --boxes\` lists them), a part by its ` +
      "JSON Pointer (/nodes/api)"

/** The match-stats leaderboards: the rules, then the caches. */
export const showMatchStats = (
  stats: Observe.MatchStats,
  more: { readonly rules: number; readonly caches: number } = { rules: 0, caches: 0 }
): string =>
  Array.join(
    [
      stats.rules.length === 0 ? "no rules recorded (observe with the `match` category)" : table(
        ["subsystem", "rule", "passes", "matched", "missed", "overridden", "applied", "lost", "unhonored", "ms"],
        Array.map(stats.rules, (r) => [
          r.subsystem,
          r.rule,
          `${r.passes}`,
          `${r.matched}`,
          `${r.missed}`,
          `${r.overridden}`,
          `${r.applied}`,
          `${r.lost}`,
          `${r.unhonored}`,
          ms(r.ns / 1_000_000)
        ]),
        ["l", "l"]
      ) + moreLine(more.rules, "rules"),
      stats.caches.length === 0 ? "no caches recorded (observe with the `cache` category)" : table(
        ["cache", "hit", "miss", "store", "evict", "invalidate", "clone", "hit rate"],
        Array.map(stats.caches, (c) => [
          c.cache,
          `${c.hit}`,
          `${c.miss}`,
          `${c.store}`,
          `${c.evict}`,
          `${c.invalidate}`,
          `${c.clone}`,
          `${(c.hitRate * 100).toFixed(1)}%`
        ])
      ) + moreLine(more.caches, "caches")
    ],
    "\n\n"
  )

/** The widest a waterfall's bar is drawn, in characters. */
const BAR = 40

/** The critical path as a waterfall: each span's start from the first's, its time, its own time, and a bar. */
export const showCriticalPath = (path: Flame.CriticalPath): string => {
  if (path.steps.length === 0) return "no spans: the critical path is empty"
  const origin = Array.reduce(path.steps, Infinity, (least, s) => Math.min(least, s.start))
  const end = Array.reduce(path.steps, origin, (most, s) => Math.max(most, s.start + s.ms))
  const scale = end - origin <= 0 ? 0 : BAR / (end - origin)
  const bar = (s: Flame.PathStep): string =>
    String.repeat(Math.round((s.start - origin) * scale))(" ") +
    String.repeat(Math.max(1, Math.round(s.ms * scale)))("#")
  return `critical path: ${ms(path.ms)} ms over ${path.steps.length} spans\n\n` +
    table(
      ["span", "at", "ms", "self", "waterfall"],
      Array.map(path.steps, (s) => [s.name, ms(s.start - origin), ms(s.ms), ms(s.self), bar(s)]),
      ["l", "r", "r", "r", "l"]
    )
}

/** The fibers' report: waits by kind, what went wrong, then the fibers that waited the longest. */
export const showFibers = (report: Fibers.FiberReport, more = 0): string =>
  Array.join(
    Array.filter(
      [
        report.waits.length === 0 ? "no waits recorded (observe with the `fiber` category, ED_FIBERS=1)" : table(
          ["waited on", "waits", "ms", "longest"],
          Array.map(report.waits, (w) => [w.kind, `${w.waits}`, ms(w.ms), ms(w.maxMs)])
        ),
        ...Array.map(report.deadlocks, (cycle) => `DEADLOCK: ${Array.join(cycle, " -> ")}`),
        ...Array.map(report.unjoinedDefects, (d) => `defect no one joined in ${d.fiber}: ${d.message}`),
        ...Array.map(
          report.starving,
          (s) => `starving: ${s.fiber} spun ${s.spins} times, ${ms(s.longestMs)} ms at most`
        ),
        report.leaked.length === 0 ? "" : `leaked (never ended): ${Array.join(report.leaked, ", ")}`,
        report.fibers.length === 0 ? "" : table(
          ["fiber", "parent", "ms", "exit", "blocked ms", "blocks", "spins"],
          Array.map(report.fibers, (f) => [
            f.fiber,
            f.parent ?? "",
            f.ms === undefined ? "running" : ms(f.ms),
            f.exit ?? "",
            ms(f.blockedMs),
            `${f.blocks}`,
            `${f.spins}`
          ]),
          ["l", "l", "r", "l"]
        ) + moreLine(more, "fibers")
      ],
      String.isNonEmpty
    ),
    "\n\n"
  )

/** The anomalies, the worst first. */
export const showAnomalies = (anomalies: ReadonlyArray<Anomaly>, more = 0): string =>
  anomalies.length === 0
    ? "no anomalies"
    : table(
      ["severity", "kind", "score", "message", "at"],
      Array.map(anomalies, (a) => [
        a.severity,
        a.kind,
        a.score.toFixed(2),
        a.message,
        Array.join([...(a.span === undefined ? [] : [a.span]), ...(a.seq === undefined ? [] : [`#${a.seq}`])], " ")
      ]),
      ["l", "l", "r", "l", "l"]
    ) + moreLine(more, "anomalies")

/** Two runs' durations compared, group by group: the medians, the change, the test, the effect size, the verdict. */
export const showComparisons = (comparisons: ReadonlyArray<Comparison>): string =>
  comparisons.length === 0
    ? "nothing to compare: no group has samples in both runs"
    : table(
      ["group", "n", "median before", "after", "change", "p", "cliff's delta", "interval", "verdict"],
      Array.map(comparisons, (c) => [
        c.name,
        `${c.a.n} / ${c.b.n}`,
        ms(c.a.median),
        ms(c.b.median),
        pct(c.deltaPct),
        c.test.p < 0.001 ? "<0.001" : c.test.p.toFixed(3),
        `${c.cliff.delta.toFixed(2)} ${c.cliff.magnitude}`,
        `[${ms(c.ci.lo)}, ${ms(c.ci.hi)}]`,
        `${c.verdict}${c.bimodal.a || c.bimodal.b ? " (bimodal)" : ""}`
      ]),
      ["l", "r", "r", "r", "r", "r", "l", "l", "l"]
    )

/** A pass as `passes` lists it: its boxes and routes counted, its moves counted and the largest. */
export interface PassRow {
  readonly seq: number
  readonly stage: string
  readonly pass: number
  readonly span?: string
  readonly boxes: number
  readonly routes: number
  readonly moved: number
  readonly maxMove: number
}

/** The passes a recording holds, in order. */
export const showPasses = (rows: ReadonlyArray<PassRow>, more = 0): string =>
  rows.length === 0
    ? "no passes recorded (observe with the `pass` category)"
    : table(
      ["entry", "stage", "pass", "span", "boxes", "routes", "moved", "largest move"],
      Array.map(rows, (r) => [
        `#${r.seq}`,
        r.stage,
        `${r.pass}`,
        r.span ?? "",
        `${r.boxes}`,
        `${r.routes}`,
        `${r.moved}`,
        r.maxMove.toFixed(1)
      ]),
      ["r", "l", "r", "l"]
    ) + moreLine(more, "passes")

/** A wide event as `wide` lists it. */
export interface WideRow {
  readonly seq: number
  readonly at: number
  readonly span?: string
  readonly unit: string
  readonly ms?: number
  readonly ok: boolean
  readonly fields: Observe.Attrs
}

/** Wide events, one a row with every field. */
export const showWide = (rows: ReadonlyArray<WideRow>, matched: number): string =>
  rows.length === 0
    ? "no wide events (observe with the `wide` category)"
    : table(
      ["entry", "unit", "ms", "ok", "fields"],
      Array.map(rows, (w) => [
        `#${w.seq}`,
        w.unit,
        w.ms === undefined ? "" : ms(w.ms),
        w.ok ? "" : "FAILED",
        attrsOf(w.fields)
      ]),
      ["r", "l", "r", "l", "l"]
    ) + `\n${rows.length} of ${matched}`

const byTotal = Order.flip(Order.mapInput(Order.Number, (n: Flame.FlameNode) => n.total))

/** A flamegraph as an indented tree, `depth` levels deep, each node's children the widest first. */
export const showFlame = (node: Flame.FlameNode, depth: number, indent = 0): ReadonlyArray<string> => [
  `${String.repeat(indent)("  ")}${node.name}  ${ms(node.total)} ms (self ${ms(node.self)}, ${node.count}x)${
    node.delta === undefined || node.delta === 0 ? "" : `  ${node.delta > 0 ? "+" : ""}${ms(node.delta)} ms`
  }`,
  ...(depth <= 0
    ? []
    : Array.flatMap(Array.sort(node.children, byTotal), (c: Flame.FlameNode) => showFlame(c, depth - 1, indent + 1)))
]

/** The most rows of each table a run's report holds. */
const REPORT_ROWS = 25

/** Each span name's durations: how many, the median, p90 and longest, the most time in all first. */
const spanTable = (spans: ReadonlyArray<Observe.SpanData>): string => {
  const groups = Record.toEntries(Array.groupBy(spans, (s) => s.name))
  const rows = Array.map(groups, ([name, of]) => ({ name, total: Number.sumAll(Array.map(of, (s) => s.ms)), of }))
  const sorted = Array.sort(
    rows,
    Order.combine(
      Order.flip(Order.mapInput(Order.Number, (r: (typeof rows)[number]) => r.total)),
      Order.mapInput(Order.String, (r: (typeof rows)[number]) => r.name)
    )
  )
  return table(
    ["span", "count", "ms", "median", "p90", "max"],
    Array.map(Array.take(sorted, REPORT_ROWS), (r) => {
      const s = Stats.summary(Array.map(r.of, (span) => span.ms))
      return [r.name, `${s.n}`, ms(r.total), ms(s.median), ms(s.p90), ms(s.max)]
    })
  ) + moreLine(Math.max(0, sorted.length - REPORT_ROWS), "span names")
}

/**
 * A run as one text: its spans by name, its leaderboards, its critical path and its anomalies, each table in a fixed
 * order, so two runs' reports differ line by line where the runs do.
 */
export const report = (bundle: Observe.TraceBundle): string => {
  const stats = Observe.matchStats(bundle.entries)
  const anomalies = Stats.anomalies(bundle)
  return Array.join(
    [
      `# ${bundle.service} ${bundle.run}`,
      `${bundle.spans.length} spans, ${bundle.entries.length} entries, ${bundle.dropped} dropped`,
      "## spans by name",
      bundle.spans.length === 0 ? "no spans" : spanTable(bundle.spans),
      "## match stats",
      showMatchStats({ rules: Array.take(stats.rules, REPORT_ROWS), caches: Array.take(stats.caches, REPORT_ROWS) }),
      "## critical path",
      showCriticalPath(Flame.criticalPath(bundle.spans)),
      "## anomalies",
      showAnomalies(Array.take(anomalies, REPORT_ROWS), Math.max(0, anomalies.length - REPORT_ROWS))
    ],
    "\n\n"
  ) + "\n"
}
