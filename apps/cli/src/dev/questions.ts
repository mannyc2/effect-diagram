/**
 * The dev tools' questions about what a run did, asked by a person at a terminal, an agent over MCP or the workbench's
 * page. Each question is one entry of `QUESTIONS` (its name, what it answers, the Schema of what it takes and gives,
 * the function that answers it and how a person reads the answer), and the three ways to ask are all made from that
 * list, so they cannot differ: the subcommands (`./command.ts`, their flags read off the Schema), the MCP tools here
 * (`ed_obs_<name>`, and `ed_spans_<name>` too for the six the span log began with) and the workbench's HTTP API
 * (`./workbench.ts`, `GET /api/<name>?<fields>`).
 *
 * A source (`from`) is a trace bundle (`.ndjson` as `ED_BUNDLE` writes it, `.json`, `.bin`: `./bundle.ts`), a span
 * log's file or a folder of them, `jaeger:<service>` for a service's latest traces in Jaeger (`ED_JAEGER_URL`, gpu's
 * unless set), or `trace:<id>` for one trace. A question that names none is asked of the latest run under
 * `.cache/telemetry` (`logs` lists them).
 */
import * as Observe from "@effect-diagram/doc/Observe"
import * as McpProtocol from "effect/ai/McpProtocol"
import * as McpServer from "effect/ai/McpServer"
import * as Tool from "effect/ai/Tool"
import * as Toolkit from "effect/ai/Toolkit"
import * as Array from "effect/Array"
import * as ByteSize from "effect/ByteSize"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as Path from "effect/Path"
import * as Record from "effect/Record"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import * as Bundle from "./bundle.ts"
import * as Fibers from "./fibers.ts"
import * as Flame from "./flamegraph.ts"
import * as Profiles from "./profiles.ts"
import { type Answer, type Field, fieldsOf, type Kind, type Question, question, type Writes } from "./question.ts"
import * as Spans from "./spans.ts"
import * as Stats from "./stats.ts"
import { SPAN_LOGS } from "./telemetry.ts"
import * as Page from "./workbench/page.ts"
import * as Report from "./workbench/report.ts"
import * as Answers from "./workbench/schemas.ts"
import {
  load,
  type Read,
  Reader,
  readSource,
  Run,
  runsIn,
  type Services,
  sourceOf,
  spansOf,
  Unanswered
} from "./workbench/source.ts"
import * as Text from "./workbench/text.ts"

/** Where a question's run comes from. */
const Source = Schema.String.annotate({
  description: "A trace bundle (.ndjson as ED_BUNDLE writes it, .json, .bin), a span log's file or a folder of them " +
    "(default: the latest run under .cache/telemetry), `jaeger:<service>[?limit=20&lookback=1h]` for a service's " +
    "latest traces in Jaeger, or `trace:<id>` for one trace."
})
const from = Schema.optionalKey(Source)
const log = Schema.optionalKey(
  Schema.String.annotate({ description: "`from`, by the name the ed_spans_* tools gave it." })
)
/** The most rows, none below 0; a row not answered with is counted in the answer's `more`. */
const limit = Schema.optionalKey(Schema.Natural.annotate({ description: "The most rows to answer with." }))
const by = Schema.optionalKey(
  Schema.Array(Schema.NonEmptyString).annotate({
    description: "The fields to total by: `name`, or any attribute (`type`, `law`, `width`, `seed`, `run`, `file`); " +
      "`name` when none is named."
  })
)
const out = Schema.optionalKey(
  Schema.String.annotate({ description: "A file to write the answer to, in place of answering with it." })
)

export { fieldsOf, load, Reader, readSource, sourceOf, Unanswered }
export type { Answer, Field, Kind, Question, Read, Services, Writes }

/** The first `n` of `all` (40 unless given), and how many of them are left out. */
const firstOf = <A>(all: ReadonlyArray<A>, n: number = 40) => {
  const shown = Array.take(all, n)
  return { shown, more: all.length - shown.length }
}

/** A source that could not be read (a folder that does not list, a file that is not there) as an answer saying why. */
const unreadable = (what: string) => (error: { readonly message: string }): Unanswered =>
  new Unanswered({ message: `${what}: ${error.message}`, reason: "source" })

const keyHead = (rows: ReadonlyArray<{ readonly key: Readonly<Record<string, string>> }>): ReadonlyArray<string> =>
  Record.keys(rows[0]?.key ?? {})

const showTree = (tree: Spans.Tree, depth = 0): ReadonlyArray<string> => [
  `${String.repeat(depth)("  ")}#${tree.index} ${tree.name} ${Text.ms(tree.ms)} ms${tree.ok ? "" : " FAILED"}  ${
    Text.attrsOf(tree.attrs)
  }${tree.under === 0 ? "" : `  (${tree.under} under)`}`,
  ...Array.map(
    tree.events ?? [],
    (e) => `${String.repeat(depth + 1)("  ")}! ${Text.ms(e.ms)} ms ${e.attrs["effect.logLevel"] ?? "event"}: ${e.name}`
  ),
  ...Array.flatMap(tree.children, (child) => showTree(child, depth + 1)),
  ...(tree.more > 0 && tree.children.length > 0
    ? [`${String.repeat(depth + 1)("  ")}... ${tree.more} more children`]
    : [])
]

/** The fewest samples a group needs in each run to be compared. */
const SAMPLES = 2

type Grouping = Spans.Filter & { readonly by?: ReadonlyArray<string> | undefined }

/** The durations of the spans a filter picks, by the fields `by` names. */
const durations = (spans: Spans.Log, options: Grouping): Record<string, ReadonlyArray<number>> => {
  const fields = Spans.groupedBy(options.by)
  const keyOf = (s: Spans.SpanRecord): string =>
    Array.join(Array.map(fields, (f) => (f === "name" ? s.name : globalThis.String(s.attrs[f] ?? ""))), " / ")
  return Record.map(
    Array.groupBy(Array.filter(spans, Spans.matches(options)), keyOf),
    (group) => Array.map(group, (s) => s.ms)
  )
}

/** Each group in both runs compared by its distribution (`Stats.compare`), the largest slowdown first. */
const compared = (
  before: Spans.Log,
  after: Spans.Log,
  options: Grouping & { readonly alpha?: number | undefined; readonly seed?: number | undefined }
): ReadonlyArray<Answers.Comparison> => {
  const a = durations(before, options)
  const b = durations(after, options)
  const settings = {
    ...(options.alpha === undefined ? {} : { alpha: options.alpha }),
    ...(options.seed === undefined ? {} : { seed: options.seed })
  }
  const groups = Array.filter(
    Record.keys(a),
    (key) => (a[key]?.length ?? 0) >= SAMPLES && (b[key]?.length ?? 0) >= SAMPLES
  )
  return Array.sort(
    Array.map(groups, (key) => Stats.compare(key, a[key] ?? [], b[key] ?? [], settings)),
    Order.flip(Order.mapInput(Order.Number, (c: Answers.Comparison) => c.deltaPct))
  )
}

/** What a question that writes a file answers: the file, or the text it would hold; its size, and what it counts. */
const Written = Schema.Struct({
  file: Schema.optionalKey(Schema.String),
  bytes: Schema.Int,
  count: Schema.Int.annotate({ description: "What the text holds: a trace's events, a flamegraph's stacks." }),
  text: Schema.optionalKey(Schema.String)
})
type Written = typeof Written.Type

const encoder = new TextEncoder()

/** Writes `content` to `file` (its folder made), the failure an answer that says why. */
const writeTo = Effect.fn("effect-diagram/dev/writeTo")(function*(file: string, content: string | Uint8Array) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const written = path.resolve(file)
  yield* Effect.mapError(
    Effect.andThen(
      fs.makeDirectory(path.dirname(written), { recursive: true }),
      typeof content === "string" ? fs.writeFileString(written, content) : fs.writeFile(written, content)
    ),
    (error) => new Unanswered({ message: `could not write ${written}: ${error.message}`, reason: "output" })
  )
  return written
})

/** The text as the answer, or written to `file` when one is named. */
const written = (file: string | undefined, text: string, count: number) => {
  const bytes = encoder.encode(text).length
  return file === undefined
    ? Effect.succeed<Written>({ bytes, count, text })
    : Effect.map(writeTo(file, text), (path): Written => ({ file: path, bytes, count }))
}

const showWritten = (w: Written): string =>
  w.text ?? `wrote ${w.file ?? ""}: ${ByteSize.format(ByteSize.bytes(w.bytes))}, ${w.count} items`

const perfettoJson = Schema.encodeEffect(Schema.fromJsonString(Observe.PerfettoTrace))
const speedscopeJson = Schema.encodeEffect(Schema.fromJsonString(Observe.SpeedscopeFile))

/** An event's case, as `perfetto --skip` names it. */
const Tag = Schema.Literals(Record.keys(Observe.CATEGORY_OF))

/** The most children of one node a flamegraph's tree answers with. */
const FLAME_WIDE = 12

/** A flamegraph `depth` levels deep, each node's widest `FLAME_WIDE` children. */
const pruned = (node: Flame.FlameNode, depth: number): Flame.FlameNode => ({
  ...node,
  children: depth <= 0 ? [] : Array.map(
    Array.take(
      Array.sort(node.children, Order.flip(Order.mapInput(Order.Number, (n: Flame.FlameNode) => n.total))),
      FLAME_WIDE
    ),
    (child) => pruned(child, depth - 1)
  )
})

/** A span's CPU samples, as a CPU profile laid over the run's spans gives them (`Flame.stitchCpu`). */
const SpanSamples = Schema.Struct({
  span: Schema.String,
  name: Schema.String,
  samples: Schema.Int,
  ms: Schema.Finite,
  top: Schema.Array(Schema.Struct({ fn: Schema.String, samples: Schema.Int }))
})

/** A function of a heap profile: the bytes allocated in it, and in it or under it (`Flame.heapTop`). */
const HeapRow = Schema.Struct({
  fn: Schema.String,
  url: Schema.String,
  selfBytes: Schema.Finite,
  totalBytes: Schema.Finite
})

const FlameAnswer = Schema.Struct({
  format: Schema.Literals(["tree", "folded", "svg", "speedscope", "cpu", "heap"]),
  root: Schema.optionalKey(Answers.FlameNode),
  samples: Schema.optionalKey(Schema.Array(SpanSamples)),
  heap: Schema.optionalKey(Schema.Array(HeapRow)),
  more: Schema.optionalKey(Schema.Int),
  ...Written.fields
})
type FlameAnswer = typeof FlameAnswer.Type

const FlameInput = Schema.Struct({
  from,
  diff: Schema.optionalKey(Source.annotate({
    description: "A second run: the tree or SVG is then differential, from `from` to it (red slower, blue faster)."
  })),
  folded: Schema.optionalKey(Schema.Boolean.annotate({
    description: "Folded stacks (`a;b;c <µs>`, one a line), for flamegraph.pl, inferno or speedscope."
  })),
  mode: Schema.optionalKey(
    Schema.Literals(["inclusive", "exclusive"]).annotate({
      description: "Folded stacks' time: each frame's own (exclusive) or with its children's (inclusive)."
    })
  ),
  svg: Schema.optionalKey(
    Schema.Boolean.annotate({ description: "A self-contained SVG icicle, tooltips on each frame." })
  ),
  speedscope: Schema.optionalKey(Schema.Boolean.annotate({ description: "speedscope's JSON, one profile a lane." })),
  cpuProfile: Schema.optionalKey(Schema.String.annotate({
    description: "A V8 CPU profile (.cpuprofile, `dev profile run`) laid over the run's spans: each span's samples " +
      "and the functions they were taken in, the most time first."
  })),
  heapProfile: Schema.optionalKey(Schema.String.annotate({
    description:
      "A V8 sampling heap profile (.heapprofile from `node --heap-prof`, `dev profile vitest --heap`): the " +
      "functions that allocated the most bytes. It needs no run."
  })),
  depth: Schema.optionalKey(Schema.Natural.annotate({ description: "How deep the tree goes (6)." })),
  width: Schema.optionalKey(Schema.Natural.annotate({ description: "The SVG's width in pixels." })),
  limit: Schema.optionalKey(
    Schema.Natural.annotate({ description: "The most spans or functions a profile's answer holds (40)." })
  ),
  out
})
type FlameInput = typeof FlameInput.Type

/** The most rows a profile's answer holds unless `limit` says. */
const PROFILE_ROWS = 40

/** The profile in `file` (`Profiles.decode`): one that is not there, or is no V8 profile, an answer that says so. */
const profileAt = Effect.fn("effect-diagram/dev/profileAt")(function*(file: string) {
  const fs = yield* FileSystem.FileSystem
  const text = yield* Effect.mapError(fs.readFileString(file), unreadable(`no profile to read at ${file}`))
  return yield* Effect.mapError(Profiles.decode(text), unreadable(`${file} is no V8 profile`))
})

/** A profile that is not of the kind a field takes, as the answer that says so. */
const wrongKind = (field: string, file: string, wanted: string) =>
  new Unanswered({ message: `flamegraph: ${field} takes ${wanted}, and ${file} is not one`, reason: "input" })

/** A CPU profile laid over the run's spans: each span's samples, the most time first (`Flame.stitchCpu`). */
const cpuOf = Effect.fn("effect-diagram/dev/cpuOf")(function*(input: FlameInput, file: string) {
  const profile = yield* profileAt(file)
  if ("head" in profile || "snapshot" in profile) {
    return yield* wrongKind("cpuProfile", file, "a CPU profile (.cpuprofile)")
  }
  // The run's clock anchor (`Flame.CLOCK_WALL_MS`, `Flame.CLOCK_MONOTONIC_US` in its meta) lines the profile up with
  // its spans; a run without one is lined up by its earliest span.
  const run = yield* load(input.from)
  const rows = Flame.stitchCpu(run.spans, profile, { meta: run.meta })
  const shown = Array.take(rows, input.limit ?? PROFILE_ROWS)
  const text = Text.table(
    ["span", "name", "samples", "ms", "functions"],
    Array.map(shown, (r) => [
      r.span,
      r.name,
      `${r.samples}`,
      Text.ms(r.ms),
      Array.join(Array.map(Array.take(r.top, 3), (f) => `${f.fn} (${f.samples})`), ", ")
    ]),
    ["l", "l", "r", "r", "l"]
  )
  return {
    format: "cpu" as const,
    samples: shown,
    more: rows.length - shown.length,
    ...yield* written(input.out, text, rows.length)
  }
})

/** A sampling heap profile's functions by the bytes allocated in them (`Flame.heapTop`); a heap snapshot has none. */
const heapOf = Effect.fn("effect-diagram/dev/heapOf")(function*(input: FlameInput, file: string) {
  const profile = yield* profileAt(file)
  if (!("head" in profile)) {
    return yield* wrongKind("heapProfile", file, "a sampling heap profile (node --heap-prof; Bun's is a snapshot)")
  }
  const all = Flame.heapTop(profile, globalThis.Number.MAX_SAFE_INTEGER)
  const shown = Array.take(all, input.limit ?? PROFILE_ROWS)
  const bytes = (n: number) => ByteSize.format(ByteSize.bytes(n))
  const text = Text.table(
    ["function", "file", "self", "total"],
    Array.map(shown, (r) => [r.fn, r.url, bytes(r.selfBytes), bytes(r.totalBytes)]),
    ["l", "l"]
  )
  return {
    format: "heap" as const,
    heap: shown,
    more: all.length - shown.length,
    ...yield* written(input.out, text, all.length)
  }
})

/** The flamegraph a question asks for: its tree, folded stacks, an SVG or a speedscope file. */
const spanFlame = Effect.fn("effect-diagram/dev/spanFlame")(function*(input: FlameInput) {
  const bundle = yield* load(input.from)
  if (input.folded === true) {
    const text = Flame.folded(bundle.spans, input.mode)
    const lines = Array.filter(String.split(text, "\n"), String.isNonEmpty).length
    return { format: "folded" as const, ...yield* written(input.out, text, lines) }
  }
  if (input.speedscope === true) {
    const file = Observe.toSpeedscope(bundle)
    const text = yield* Effect.orDie(speedscopeJson(file))
    return { format: "speedscope" as const, ...yield* written(input.out, text, file.profiles.length) }
  }
  const mine = Flame.flamegraph(bundle.spans)
  const root = input.diff === undefined
    ? mine
    : Flame.differential(mine, Flame.flamegraph((yield* load(input.diff)).spans))
  if (input.svg === true) {
    const text = Flame.flameSvg(root, {
      title: input.diff === undefined ? `${bundle.service} ${bundle.run}` : `${bundle.run} to ${input.diff}`,
      differential: input.diff !== undefined,
      ...(input.width === undefined ? {} : { width: input.width })
    })
    return { format: "svg" as const, ...yield* written(input.out, text, root.count) }
  }
  const tree = pruned(root, input.depth ?? 6)
  const text = Array.join(Text.showFlame(tree, input.depth ?? 6), "\n")
  return { format: "tree" as const, root: tree, ...yield* written(input.out, text, root.count) }
})

/** The flamegraph a question asks for, or the CPU or heap profile it names: one of them. */
const flameOf = (input: FlameInput): Effect.Effect<FlameAnswer, Unanswered, Services> => {
  if (input.cpuProfile !== undefined && input.heapProfile !== undefined) {
    return Effect.fail(
      new Unanswered({ message: "flamegraph: name a cpuProfile or a heapProfile, not both", reason: "input" })
    )
  }
  if (input.cpuProfile !== undefined) return cpuOf(input, input.cpuProfile)
  if (input.heapProfile !== undefined) return heapOf(input, input.heapProfile)
  return spanFlame(input)
}

const SEVERITY = { info: 0, warning: 1, error: 2 } as const

/** The six questions the span log began with. */
const SPAN_QUESTIONS: ReadonlyArray<Question> = [
  question({
    name: "logs",
    legacy: true,
    description: "The runs there are span logs and bundles of under a folder (.cache/telemetry unless given), the " +
      "latest first: each the source the other questions take as `from`. A run writes a span log when ED_SPAN_LOG " +
      "is set, a bundle when ED_BUNDLE is; a question that names no source is asked of the latest.",
    input: Schema.Struct({ folder: Schema.optionalKey(Schema.String) }),
    output: Schema.Struct({ runs: Schema.Array(Run) }),
    run: ({ folder = SPAN_LOGS }) =>
      Effect.map(
        Effect.mapError(runsIn(folder), unreadable(`cannot list the runs under ${folder}`)),
        (runs) => ({ runs })
      ),
    show: ({ runs }) =>
      runs.length === 0
        ? "no span logs or bundles: run with ED_SPAN_LOG=1 or ED_BUNDLE=<folder>"
        : Text.table(
          ["source", "kind", "files", "size", "written"],
          Array.map(runs, (r) => [r.folder, r.kind, `${r.files}`, ByteSize.format(ByteSize.bytes(r.bytes)), r.written]),
          ["l", "l"]
        )
  }),
  question({
    name: "laws",
    legacy: true,
    description: "What each law cost on each diagram type, the costliest first: the models it checked, the draws " +
      "those made (in all and for each model), one draw's mean, median, p95 and longest time, the mean marks of a " +
      "scene, and a draw's time by stage (check, measure, layout, engine, paint). Says whether a slow law is many " +
      "draws or slow draws.",
    input: Schema.Struct({ from, log, ...Spans.Filter.fields, limit }),
    output: Schema.Struct({ laws: Schema.Array(Spans.LawCost), more: Schema.Int }),
    run: ({ from: source, limit: most, log: old, ...filter }) =>
      Effect.map(spansOf(source ?? old), (spans) => {
        const { more, shown } = firstOf(Spans.laws(spans, filter), most)
        return { laws: shown, more }
      }),
    show: ({ laws, more }) =>
      Text.table(
        [
          "type",
          "law",
          "ms",
          "models",
          "ms/model",
          "draws",
          "draws/model",
          "ms/draw",
          "p50",
          "p95",
          "max",
          "marks",
          "layout",
          "paint",
          "measure",
          "other"
        ],
        Array.map(laws, (c) => [
          c.type,
          c.law,
          Text.ms(c.ms),
          `${c.models}`,
          Text.ms(c.msPerModel),
          `${c.draws}`,
          c.drawsPerModel.toFixed(1),
          Text.ms(c.msPerDraw),
          Text.ms(c.p50),
          Text.ms(c.p95),
          Text.ms(c.max),
          c.marks.toFixed(0),
          Text.ms(c.stages["layout"] ?? 0),
          Text.ms(c.stages["paint"] ?? 0),
          Text.ms(c.stages["measure"] ?? 0),
          Text.ms(Math.max(0, c.ms - c.drawMs))
        ]),
        ["l", "l"]
      ) + (more === 0 ? "" : `\n... ${more} more`)
  }),
  question({
    name: "count",
    legacy: true,
    description: "The spans a filter picks, totalled by fields (`name` unless given; any attribute too): how many, " +
      "their time in all, and one's mean, median, p95 and longest. The groups that took the most time first.",
    input: Schema.Struct({ from, log, ...Spans.Filter.fields, by, limit }),
    output: Spans.Totals,
    run: ({ from: source, log: old, ...options }) =>
      Effect.map(spansOf(source ?? old), (spans) => Spans.count(spans, options)),
    show: ({ groups, matched, more, total }) =>
      Text.table(
        [...keyHead(groups), "count", "ms", "mean", "p50", "p95", "max"],
        Array.map(groups, (g) => [
          ...Record.values(g.key),
          `${g.count}`,
          Text.ms(g.ms),
          Text.ms(g.mean),
          Text.ms(g.p50),
          Text.ms(g.p95),
          Text.ms(g.max)
        ]),
        Array.map(keyHead(groups), () => "l" as const)
      ) + `\n${matched} of ${total} spans${more === 0 ? "" : `, ${more} more groups`}`
  }),
  question({
    name: "list",
    legacy: true,
    description: "The spans a filter picks, a page of them: the first to end, the last (`fromEnd`), or the slowest " +
      "(`sort: slowest`). Each has its index, which `get` takes.",
    input: Schema.Struct({
      from,
      log,
      ...Spans.Filter.fields,
      limit,
      fromEnd: Schema.optionalKey(Schema.Boolean.annotate({ description: "The last spans to end, not the first." })),
      sort: Schema.optionalKey(Spans.Sort.annotate({ description: "`slowest` for the slowest first." }))
    }),
    output: Spans.Page,
    run: ({ from: source, log: old, ...options }) =>
      Effect.map(spansOf(source ?? old), (spans) => Spans.list(spans, options)),
    show: ({ matched, spans, total }) =>
      Text.table(
        ["index", "name", "ms", "ok", "attributes", "trace"],
        Array.map(spans, (s) => [
          `${s.index}`,
          s.name,
          Text.ms(s.ms),
          s.ok ? "" : "FAILED",
          Text.attrsOf(s.attrs),
          s.trace
        ]),
        ["r", "l", "r", "l", "l", "l"]
      ) + `\n${spans.length} of ${matched} matching, of ${total} spans`
  }),
  question({
    name: "get",
    legacy: true,
    description: "One span by its index, with the spans under it `depth` levels deep (2): the slowest 20 children " +
      "of each, in the order they began, and how many spans are under each in all.",
    input: Schema.Struct({
      from,
      log,
      index: Schema.Int.annotate({ description: "The span's index, as `list` gives it." }),
      depth: Schema.optionalKey(Schema.Natural.annotate({ description: "How many levels of spans under it (2)." }))
    }),
    output: Spans.Tree,
    run: ({ depth, from: source, index, log: old }) =>
      Effect.flatMap(spansOf(source ?? old), (spans) =>
        Effect.mapError(
          Effect.fromOption(Spans.get(spans, index, depth)),
          () => new Unanswered({ message: `no span ${index}: the run has ${spans.length}`, reason: "input" })
        )),
    show: (tree) => Array.join(showTree(tree), "\n")
  }),
  question({
    name: "diff",
    legacy: true,
    description: "Two runs side by side, by fields (`name` unless given): each group's count and time before and " +
      "after, the change and the ratio, the groups whose time changed the most first; and each group's " +
      "distributions compared (median, Mann-Whitney U, Cliff's delta, a bootstrap interval, bimodality), the " +
      "largest slowdown first, so a change is told from noise. For a before and an after of a fix.",
    input: Schema.Struct({
      before: Source,
      after: Source,
      ...Spans.Filter.fields,
      by,
      limit,
      alpha: Schema.optionalKey(Schema.Finite.annotate({ description: "The significance level (0.05)." })),
      seed: Schema.optionalKey(Schema.Int.annotate({ description: "The bootstrap's seed." }))
    }),
    output: Schema.Struct({ ...Spans.Changes.fields, comparisons: Schema.Array(Answers.Comparison) }),
    run: ({ after, before, ...options }) =>
      Effect.map(
        Effect.all([spansOf(before), spansOf(after)], { concurrency: 2 }),
        ([a, b]) => ({
          ...Spans.diff(a, b, options),
          comparisons: firstOf(compared(a, b, options), options.limit).shown
        })
      ),
    show: ({ changes, comparisons, more }) =>
      Text.table(
        [...keyHead(changes), "count before", "after", "ms before", "after", "change", "ratio"],
        Array.map(changes, (c) => [
          ...Record.values(c.key),
          `${c.before.count}`,
          `${c.after.count}`,
          Text.ms(c.before.ms),
          Text.ms(c.after.ms),
          `${c.ms > 0 ? "+" : ""}${Text.ms(c.ms)}`,
          c.ratio === 0 ? "" : `${c.ratio.toFixed(2)}x`
        ]),
        Array.map(keyHead(changes), () => "l" as const)
      ) + (more === 0 ? "" : `\n... ${more} more groups`) + `\n\n${Text.showComparisons(comparisons)}`
  })
]

/** The questions of the observability layer: what the events of a run say, and its exports. */
const EVENT_QUESTIONS: ReadonlyArray<Question> = [
  question({
    name: "slice",
    description: "Why a mark is where it is and looks as it does: every cause the run's events hold of it, nearest " +
      "first, back to the draw and the model's parts (the pass that placed it, the rung that laid the pass out, the " +
      "engine rounds that converged to it, the look rules that styled it, the detour that routed it, the cache that " +
      "reused it), with the edges' reasons and a Mermaid flowchart.",
    input: Schema.Struct({
      from,
      target: Schema.String.annotate({
        description: "A mark's id (`passes --boxes` lists the boxes) or a part's JSON Pointer (/nodes/api)."
      }),
      limit: Schema.optionalKey(Schema.Natural.annotate({ description: "The most steps (200)." }))
    }),
    output: Observe.CausalSlice,
    run: ({ from: source, limit: most, target }) =>
      Effect.map(load(source), (bundle) => Observe.slice(bundle.entries, target, most)),
    show: Text.showSlice
  }),
  question({
    name: "match-stats",
    description: "The match-stats leaderboards: each look rule's (and any subsystem's) marks matched, missed and " +
      "overridden over the passes, its decisions applied, lost and unhonored, and its time; and each cache's hits, " +
      "misses, stores, evictions, invalidations, clones and hit rate. The busiest first.",
    input: Schema.Struct({
      from,
      subsystem: Schema.optionalKey(Schema.String.annotate({ description: "Only this subsystem's rules (`look`)." })),
      cache: Schema.optionalKey(Schema.String.annotate({ description: "Only caches whose name starts with this." })),
      limit
    }),
    output: Schema.Struct({
      ...Observe.MatchStats.fields,
      moreRules: Schema.Int,
      moreCaches: Schema.Int
    }),
    run: ({ cache, from: source, limit: most, subsystem }) =>
      Effect.map(load(source), (bundle) => {
        const all = Observe.matchStats(bundle.entries)
        const rules = Array.filter(all.rules, (r) => subsystem === undefined || r.subsystem === subsystem)
        const caches = Array.filter(all.caches, (c) => cache === undefined || String.startsWith(cache)(c.cache))
        const r = firstOf(rules, most)
        const c = firstOf(caches, most)
        return { rules: r.shown, caches: c.shown, moreRules: r.more, moreCaches: c.more }
      }),
    show: (s) => Text.showMatchStats(s, { rules: s.moreRules, caches: s.moreCaches })
  }),
  question({
    name: "critical-path",
    description: "The chain of spans that ends last, walked back from the latest end through parents and span " +
      "links: what bounds the run's time, as a waterfall, each span's own time beside its whole.",
    input: Schema.Struct({
      from,
      trace: Schema.optionalKey(Schema.String.annotate({ description: "Only this trace's spans." }))
    }),
    output: Answers.CriticalPath,
    run: ({ from: source, trace }) =>
      Effect.map(
        load(source),
        (bundle) => Flame.criticalPath(Array.filter(bundle.spans, (s) => trace === undefined || s.trace === trace))
      ),
    show: Text.showCriticalPath
  }),
  question({
    name: "fibers",
    description: "The run's fibers (ED_FIBERS=1, the `fiber` category): their waits by what they waited on, " +
      "deadlocks, defects no one joined, fibers that spun past the starvation threshold or never ended, and the " +
      "fibers that waited the longest.",
    input: Schema.Struct({ from, limit }),
    output: Schema.Struct({ ...Answers.FiberReport.fields, more: Schema.Int }),
    run: ({ from: source, limit: most }) =>
      Effect.map(load(source), (bundle) => {
        const report = Fibers.fiberReport(bundle.entries)
        const { more, shown } = firstOf(
          Array.sort(report.fibers, Order.flip(Order.mapInput(Order.Number, (f: Fibers.FiberRow) => f.blockedMs))),
          most
        )
        return { ...report, fibers: shown, more }
      }),
    show: (r) => Text.showFibers(r, r.more)
  }),
  question({
    name: "wide",
    description: "The run's wide events: one per unit of work (a draw, a commit, a drag session, a sync, a law's " +
      "model) with every field it knows, in order.",
    input: Schema.Struct({
      from,
      unit: Schema.optionalKey(Schema.String.annotate({ description: "Only this unit's (`draw`)." })),
      failed: Schema.optionalKey(Schema.Boolean.annotate({ description: "Only units that failed." })),
      where: Schema.optionalKey(Spans.pairs("Only events whose fields equal these, as text: `type=packet`.")),
      limit
    }),
    output: Schema.Struct({ events: Schema.Array(Answers.WideRow), matched: Schema.Int, total: Schema.Int }),
    run: ({ failed, from: source, limit: most, unit, where }) =>
      Effect.map(load(source), (bundle) => {
        const all = Array.flatMap(bundle.entries, Answers.wideRowsOf)
        const matching = Array.filter(all, (w) =>
          (unit === undefined || w.unit === unit) && (failed === undefined || w.ok !== failed) &&
          (where === undefined ||
            Array.every(Record.toEntries(where), ([k, v]) =>
              globalThis.String(w.fields[k] ?? "") === v)))
        return { events: Array.take(matching, most ?? 50), matched: matching.length, total: all.length }
      }),
    show: ({ events, matched }) => Text.showWide(events, matched)
  }),
  question({
    name: "anomalies",
    description: "What in the run is worth a look, the worst first: slow spans (robust z-score by name), failed " +
      "spans, kernel overruns, dropped frames, pool waits, a cache's hit rate collapsing, scopes left open, " +
      "deadlocks and unjoined defects, change points and bimodal timings, exhausted detours, unhonored rules and " +
      "dropped events.",
    input: Schema.Struct({
      from,
      severity: Schema.optionalKey(
        Schema.Literals(["info", "warning", "error"]).annotate({
          description: "Only anomalies at least this severe."
        })
      ),
      kind: Schema.optionalKey(Schema.String.annotate({ description: "Only this kind (`slow-span`)." })),
      limit
    }),
    output: Schema.Struct({ anomalies: Schema.Array(Answers.Anomaly), more: Schema.Int }),
    run: ({ from: source, kind, limit: most, severity }) =>
      Effect.map(load(source), (bundle) => {
        const { more, shown } = firstOf(
          Array.filter(Stats.anomalies(bundle), (a) =>
            (kind === undefined || a.kind === kind) &&
            (severity === undefined || SEVERITY[a.severity] >= SEVERITY[severity])),
          most
        )
        return { anomalies: shown, more }
      }),
    show: ({ anomalies, more }) => Text.showAnomalies(anomalies, more)
  }),
  question({
    name: "passes",
    description: "Each layout pass and fitting rung the run recorded (the `pass` category), in order: its stage, " +
      "its boxes and routes, how many boxes it moved from the last pass of its stage and by how much at most. " +
      "`boxes` answers with each pass's boxes, routes and moves too.",
    input: Schema.Struct({
      from,
      stage: Schema.optionalKey(Schema.String.annotate({ description: "Only this stage's passes (`layered`)." })),
      span: Schema.optionalKey(Schema.String.annotate({ description: "Only passes made in this span." })),
      boxes: Schema.optionalKey(Schema.Boolean.annotate({ description: "Each pass's boxes, routes and moves too." })),
      limit
    }),
    output: Schema.Struct({
      passes: Schema.Array(Answers.PassRow),
      more: Schema.Int,
      frames: Schema.optionalKey(Schema.Array(Observe.PassFrame))
    }),
    run: ({ boxes, from: source, limit: most, span, stage }) =>
      Effect.map(load(source), (bundle) => {
        const frames = Array.filter(
          Observe.passFrames(bundle.entries),
          (f) => (stage === undefined || f.stage === stage) && (span === undefined || f.span === span)
        )
        const { more, shown } = firstOf(frames, most ?? 100)
        return {
          passes: Array.map(shown, Answers.passRowOf),
          more,
          ...(boxes === true ? { frames: shown } : {})
        }
      }),
    show: ({ more, passes }) => Text.showPasses(passes, more)
  })
]

/**
 * A run's reproducer, made and not written: the zip's bytes (`Bundle.repro`, with the workbench's report and the
 * anomalies), the files it holds, and the name `repro` writes it under unless told (`repro-<run>.zip`).
 */
export const reproOf = Effect.fn("effect-diagram/dev/reproOf")(function*(source: string | undefined) {
  const bundle = yield* load(source)
  const extra = {
    "report.html": yield* Page.render(Report.make(bundle, { source: source ?? bundle.run })),
    "anomalies.md": `${Text.showAnomalies(Stats.anomalies(bundle))}\n`
  }
  return {
    name: `repro-${String.replace(bundle.run, /[^\w.-]+/g, "_")}.zip`,
    zip: yield* Bundle.repro(bundle, extra),
    files: Bundle.reproNames(extra)
  }
})

/** The questions whose answers are files: a trace for Perfetto, a flamegraph, a reproducer. */
const EXPORT_QUESTIONS: ReadonlyArray<Question> = [
  question({
    name: "perfetto",
    writes: "out",
    description: "The run as a Chrome trace for ui.perfetto.dev or chrome://tracing: spans on nesting lanes, span " +
      "links as flow arrows, kernel slices, pool counts, motion frames, drag cost and cache hit rates as counter " +
      "tracks, the rest as instants. Written to `out` when given; else the answer is the trace's JSON.",
    input: Schema.Struct({
      from,
      skip: Schema.optionalKey(
        Schema.Array(Tag).annotate({
          description: "The event cases to leave out (RuleEval unless given)."
        })
      ),
      out
    }),
    output: Written,
    run: ({ from: source, out: file, skip }) =>
      Effect.gen(function*() {
        const trace = Observe.toPerfetto(yield* load(source), skip === undefined ? undefined : { skip })
        return yield* written(file, yield* Effect.orDie(perfettoJson(trace)), trace.traceEvents.length)
      }),
    show: showWritten
  }),
  question({
    name: "flamegraph",
    writes: "out",
    description: "Where the run's time went, span by span: a flamegraph whose frames are span names, same-name " +
      "siblings merged along each stack. A tree by default; folded stacks, an SVG or a speedscope file when asked. " +
      "`diff` makes it differential, from this run to another. `cpuProfile` lays a V8 CPU profile over the spans " +
      "(each span's samples and the functions they were taken in); `heapProfile` says which functions allocated the " +
      "most of a sampling heap profile's bytes.",
    input: FlameInput,
    output: FlameAnswer,
    run: flameOf,
    show: showWritten
  }),
  question({
    name: "repro",
    writes: "always",
    description: "A reproducer of the run in one zip, to attach to an issue: the bundle as NDJSON, its Perfetto, " +
      "speedscope and Jaeger forms, the match-stats and cache tables as CSV, the anomalies, the workbench's report " +
      "as one HTML file, and a README.",
    input: Schema.Struct({
      from,
      out: Schema.optionalKey(Schema.String.annotate({ description: "The zip to write (repro-<run>.zip here)." }))
    }),
    output: Schema.Struct({ file: Schema.String, bytes: Schema.Int, files: Schema.Array(Schema.String) }),
    run: ({ from: source, out: file }) =>
      Effect.gen(function*() {
        const made = yield* reproOf(source)
        return { file: yield* writeTo(file ?? made.name, made.zip), bytes: made.zip.length, files: made.files }
      }),
    show: ({ bytes, file, files }) =>
      `wrote ${file}: ${ByteSize.format(ByteSize.bytes(bytes))}\n${Array.join(Array.map(files, (f) => `  ${f}`), "\n")}`
  })
]

/** Every question, in the order `help` lists them. */
export const QUESTIONS: ReadonlyArray<Question> = [...SPAN_QUESTIONS, ...EVENT_QUESTIONS, ...EXPORT_QUESTIONS]

/** A question by its name. */
export const questionNamed = (name: string): Question | undefined =>
  Option.getOrUndefined(Array.findFirst(QUESTIONS, (q) => q.name === name))

/** A question's names as MCP tools: `ed_obs_<name>` (dashes as underscores), and `ed_spans_<name>` for the six. */
export const toolNames = (q: Question): ReadonlyArray<string> => {
  const name = String.replaceAll(q.name, "-", "_")
  return q.legacy ? [`ed_obs_${name}`, `ed_spans_${name}`] : [`ed_obs_${name}`]
}

const TOOLS = Array.flatMap(QUESTIONS, (q) => Array.map(toolNames(q), (name) => ({ name, q })))

/**
 * The questions as MCP tools. Each takes its input unchecked (`Tool.dynamic` over the question's JSON Schema) and
 * reads it itself, so an input that does not read, or a source there is none of, is a tool error (`isError`) whose
 * text says why, which an agent can act on.
 */
const toolkit = Toolkit.make(
  ...Array.map(
    TOOLS,
    ({ name, q }) =>
      Tool.dynamic(name, {
        description: q.description,
        parameters: q.parameters,
        success: Schema.Unknown,
        failure: Unanswered
      })
        .annotate(Tool.Readonly, q.writes === "never")
        .annotate(Tool.Destructive, q.writes !== "never")
        .annotate(Tool.Idempotent, true)
        .annotate(Tool.OpenWorld, false)
  )
)

const handlers = toolkit.toLayer(
  Effect.map(Effect.context<Services>(), (context) =>
    Record.fromEntries(Array.map(TOOLS, ({ name, q }) =>
      [
        name,
        (input: unknown) =>
          q.answer(input).pipe(
            Effect.map((answer) => answer.json),
            Effect.provideContext(context)
          )
      ] as const)))
)

/** The questions' MCP registrations: what the stdio server serves, and what a test's `McpTest.makeClient` asks. */
export const registrations = Layer.provide(McpServer.toolkit(toolkit), handlers)

/** The MCP versions the server speaks, the latest first. */
export const PROTOCOLS = [McpProtocol.v2025_11_25, McpProtocol.v2025_06_18, McpProtocol.v2025_03_26] as const

/** What the server tells an agent on connecting. */
export const INSTRUCTIONS =
  "Questions about what an effect-diagram run did, answered from its trace bundle (ED_BUNDLE), " +
  "its span log (ED_SPAN_LOG) or Jaeger. Start with ed_obs_logs for the runs there are, then ed_obs_anomalies for " +
  "what is worth a look. Spans: ed_obs_laws, ed_obs_count, ed_obs_list, ed_obs_get, ed_obs_critical_path, " +
  "ed_obs_flamegraph; two runs: ed_obs_diff. Events: ed_obs_slice (why a mark is where it is), ed_obs_passes, " +
  "ed_obs_match_stats, ed_obs_fibers, ed_obs_wide. Files: ed_obs_perfetto, ed_obs_repro. The ed_spans_* tools are " +
  "the first six under their old names."

/** The MCP server over stdio: the questions as tools, until its client hangs up. */
export const mcp = Layer.launch(
  Layer.orDie(McpServer.layerStdio({
    name: "effect-diagram-devtools",
    version: "0.0.0",
    instructions: INSTRUCTIONS,
    protocols: PROTOCOLS,
    registrations
  }))
)
