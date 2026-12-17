/**
 * The dev tools' questions about what a run did, asked of its span log (`ED_SPAN_LOG`, `./telemetry.ts`) or of the
 * traces Jaeger holds, by a person at a terminal or an agent over MCP. Each question is one entry of `QUESTIONS` (its
 * name, what it answers, the Schema of what it takes and gives, and the function that answers it); the subcommands
 * (`./command.ts`, their flags read off the Schema) and the MCP tools here are both made from that list, so they
 * cannot differ.
 *
 * A source is a span log's file, a folder of them (the latest run's unless given: `logs` lists them),
 * `jaeger:<service>` for a service's latest traces in Jaeger (`ED_JAEGER_URL`, gpu's unless set), or `trace:<id>` for
 * one trace.
 */
import * as McpProtocol from "effect/ai/McpProtocol"
import * as McpServer from "effect/ai/McpServer"
import * as Tool from "effect/ai/Tool"
import * as Toolkit from "effect/ai/Toolkit"
import * as Array from "effect/Array"
import * as ByteSize from "effect/ByteSize"
import * as Config from "effect/Config"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import type * as HttpClient from "effect/http/HttpClient"
import type * as JsonSchema from "effect/JsonSchema"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as Path from "effect/Path"
import * as Record from "effect/Record"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import * as Spans from "./spans.ts"
import { SPAN_LOGS } from "./telemetry.ts"

/** A table as Markdown: the first column to the left and the rest to the right, unless `align` says. */
const table = (
  head: ReadonlyArray<string>,
  rows: ReadonlyArray<ReadonlyArray<string>>,
  align: ReadonlyArray<"l" | "r"> = []
): string =>
  Array.join(
    [
      `| ${Array.join(head, " | ")} |`,
      `|${Array.join(Array.map(head, (_, i) => ((align[i] ?? (i === 0 ? "l" : "r")) === "l" ? "---" : "---:")), "|")}|`,
      ...Array.map(rows, (r) => `| ${Array.join(r, " | ")} |`)
    ],
    "\n"
  )

/** Where a question's spans come from. */
const Source = Schema.String.annotate({
  description:
    "A span log's file, a folder of them (default: the latest run's), `jaeger:<service>[?limit=20&lookback=1h]` for " +
    "a service's latest traces in Jaeger, or `trace:<id>` for one trace."
})
const log = Schema.optionalKey(Source)
const limit = Schema.optionalKey(Schema.Int.annotate({ description: "The most rows to answer with." }))
const by = Schema.optionalKey(
  Schema.Array(Schema.String).annotate({
    description: "The fields to total by: `name`, or any attribute (`type`, `law`, `width`, `seed`, `run`, `file`)."
  })
)

/** A question could not be answered: why, in words for whoever asked. */
export class Unanswered
  extends Schema.TaggedError<Unanswered, { readonly "~effect-diagram/dev/Unanswered": unique symbol }>()(
    "Unanswered",
    { message: Schema.String }
  )
{}

const jaeger = Config.withDefault(Config.String("ED_JAEGER_URL"), Spans.JAEGER_URL)

/** The log a question names, the latest run's under `.cache/telemetry` unless it names one. */
const logOf = Effect.fn("effect-diagram/dev/logOf")(function*(source: string | undefined) {
  const url = yield* Effect.orDie(jaeger)
  const named = source ?? Option.getOrUndefined(Array.head(yield* Effect.orDie(runsIn(SPAN_LOGS))))?.folder
  if (named === undefined) {
    return yield* new Unanswered({
      message: `no span logs under ${SPAN_LOGS}: run with ED_SPAN_LOG=1 to write one, or name a source with \`log\``
    })
  }
  const spans = yield* Effect.mapError(
    Spans.read(named, url),
    (error) => new Unanswered({ message: `no spans to read at ${named}: ${error.message}` })
  )
  if (spans.length === 0) return yield* new Unanswered({ message: `no spans at ${named}` })
  return spans
})

/** What answering a question needs: files, and a client for Jaeger. */
export type Services = FileSystem.FileSystem | Path.Path | HttpClient.HttpClient

/** A question's answer: as JSON, and as a person reads it. */
export interface Answer {
  readonly json: unknown
  readonly shown: string
}

/** One question, as the command line and the MCP server both ask it: with input neither has checked yet. */
export interface Question {
  readonly name: string
  readonly description: string
  /** The fields of what it takes, which the command reads its flags off. */
  readonly fields: Schema.Struct.Fields
  /** The JSON Schema of what it takes. */
  readonly parameters: JsonSchema.JsonSchema
  /** Reads the input by the question's Schema and answers; an input that does not read is `Unanswered` too. */
  readonly answer: (input: unknown) => Effect.Effect<Answer, Unanswered, Services>
}

/**
 * A question: what it is called, what it answers, the Schema of what it takes and gives, how it is answered (`run`)
 * and how a person reads the answer (`show`).
 */
const question = <
  I extends Schema.Codec<unknown, unknown> & { readonly fields: Schema.Struct.Fields },
  O extends Schema.Codec<unknown, unknown>
>(q: {
  readonly name: string
  readonly description: string
  readonly input: I
  readonly output: O
  readonly run: (input: I["Type"]) => Effect.Effect<O["Type"], Unanswered, Services>
  readonly show: (output: O["Type"]) => string
}): Question => {
  const decode = Schema.decodeUnknownEffect(Schema.toCodecJson(q.input))
  const encode = Schema.encodeUnknownEffect(Schema.toCodecJson(q.output))
  const doc = Schema.toJsonSchemaDocument(q.input)
  return {
    name: q.name,
    description: q.description,
    fields: q.input.fields,
    parameters: Record.isEmptyRecord(doc.definitions) ? doc.schema : { ...doc.schema, $defs: doc.definitions },
    answer: (input) =>
      Effect.gen(function*() {
        const read = yield* Effect.mapError(
          decode(input),
          (error) => new Unanswered({ message: `${q.name}: ${error.message}` })
        )
        const output = yield* q.run(read)
        return { json: yield* Effect.orDie(encode(output)), shown: q.show(output) }
      })
  }
}

const ms = (n: number): string => n.toFixed(n < 10 ? 3 : 1)
const keyHead = (rows: ReadonlyArray<{ readonly key: Readonly<Record<string, string>> }>): ReadonlyArray<string> =>
  Record.keys(rows[0]?.key ?? {})

const ListInput = Schema.Struct({
  log,
  ...Spans.Filter.fields,
  limit,
  fromEnd: Schema.optionalKey(Schema.Boolean.annotate({ description: "The last spans to end, not the first." })),
  sort: Schema.optionalKey(Spans.Sort.annotate({ description: "`slowest` for the slowest first." }))
})

/** A span's attributes on one line. */
const attrsOf = (attrs: Readonly<Record<string, unknown>>): string =>
  Array.join(Array.map(Record.toEntries(attrs), ([key, value]) => `${key}=${globalThis.String(value)}`), " ")

const showTree = (tree: Spans.Tree, depth = 0): ReadonlyArray<string> => [
  `${String.repeat(depth)("  ")}#${tree.index} ${tree.name} ${ms(tree.ms)} ms${tree.ok ? "" : " FAILED"}  ${
    attrsOf(tree.attrs)
  }${tree.under === 0 ? "" : `  (${tree.under} under)`}`,
  ...Array.map(
    tree.events ?? [],
    (e) => `${String.repeat(depth + 1)("  ")}! ${ms(e.ms)} ms ${e.attrs["effect.logLevel"] ?? "event"}: ${e.name}`
  ),
  ...Array.flatMap(tree.children, (child) => showTree(child, depth + 1)),
  ...(tree.more > 0 && tree.children.length > 0
    ? [`${String.repeat(depth + 1)("  ")}... ${tree.more} more children`]
    : [])
]

/** A run's span logs: the folder they are in, how many files and bytes, and when the last was written. */
const Run = Schema.Struct({ folder: Schema.String, files: Schema.Int, bytes: Schema.Finite, written: Schema.String })

/** The runs with span logs under `folder`, each the folder its files are in, the latest written first. */
const runsIn = Effect.fn("effect-diagram/dev/runsIn")(function*(folder: string) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  if (!(yield* fs.exists(folder))) return []
  const names = yield* fs.readDirectory(folder, { recursive: true })
  const found = yield* Effect.forEach(
    Array.filter(names, String.endsWith(".jsonl")),
    (name) =>
      Effect.map(fs.stat(path.join(folder, name)), (info) => ({
        folder: path.dirname(path.join(folder, name)),
        bytes: globalThis.Number(info.size),
        written: Option.match(info.mtime, { onNone: () => "", onSome: (at) => at.toISOString() })
      })),
    { concurrency: 8 }
  )
  const runs = Array.map(Record.values(Array.groupBy(found, (f) => f.folder)), (files): typeof Run.Type => ({
    folder: files[0].folder,
    files: files.length,
    bytes: Array.reduce(files, 0, (n, f) => n + f.bytes),
    written: Array.reduce(files, "", (latest, f) => (f.written > latest ? f.written : latest))
  }))
  return Array.sort(runs, Order.flip(Order.mapInput(Order.String, (r: typeof Run.Type) => r.written)))
})

/** Every question, in the order `help` lists them. */
export const QUESTIONS: ReadonlyArray<Question> = [
  question({
    name: "logs",
    description:
      "The runs there are span logs of under a folder (.cache/telemetry unless given), the latest first: each run's " +
      "folder, which the other questions take as `log`. A run writes one when ED_SPAN_LOG is set; a question that " +
      "names no log is asked of the latest.",
    input: Schema.Struct({ folder: Schema.optionalKey(Schema.String) }),
    output: Schema.Struct({ runs: Schema.Array(Run) }),
    run: ({ folder }) => Effect.map(Effect.orDie(runsIn(folder ?? SPAN_LOGS)), (runs) => ({ runs })),
    show: ({ runs }) =>
      runs.length === 0
        ? "no span logs: run with ED_SPAN_LOG=1"
        : table(
          ["folder", "files", "size", "written"],
          Array.map(runs, (r) => [r.folder, `${r.files}`, ByteSize.format(ByteSize.bytes(r.bytes)), r.written])
        )
  }),
  question({
    name: "laws",
    description:
      "What each law cost on each diagram type, the costliest first: the models it checked, the draws those made " +
      "(in all and for each model), one draw's mean, median, p95 and longest time, the mean marks of a scene, and a " +
      "draw's time by stage (check, measure, layout, engine, paint). Says whether a slow law is many draws or slow " +
      "draws.",
    input: Schema.Struct({ log, ...Spans.Filter.fields, limit }),
    output: Schema.Struct({ laws: Schema.Array(Spans.LawCost), more: Schema.Int }),
    run: ({ limit: most, log: source, ...filter }) =>
      Effect.map(logOf(source), (spans) => {
        const all = Spans.laws(spans, filter)
        return { laws: Array.take(all, most ?? 40), more: Math.max(0, all.length - (most ?? 40)) }
      }),
    show: ({ laws, more }) =>
      table(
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
          ms(c.ms),
          `${c.models}`,
          ms(c.msPerModel),
          `${c.draws}`,
          c.drawsPerModel.toFixed(1),
          ms(c.msPerDraw),
          ms(c.p50),
          ms(c.p95),
          ms(c.max),
          c.marks.toFixed(0),
          ms(c.stages["layout"] ?? 0),
          ms(c.stages["paint"] ?? 0),
          ms(c.stages["measure"] ?? 0),
          ms(Math.max(0, c.ms - c.drawMs))
        ]),
        ["l", "l"]
      ) + (more === 0 ? "" : `\n... ${more} more`)
  }),
  question({
    name: "count",
    description:
      "The spans a filter picks, totalled by fields (`name` unless given; any attribute too): how many, their time " +
      "in all, and one's mean, median, p95 and longest. The groups that took the most time first.",
    input: Schema.Struct({ log, ...Spans.Filter.fields, by, limit }),
    output: Spans.Totals,
    run: ({ log: source, ...options }) => Effect.map(logOf(source), (spans) => Spans.count(spans, options)),
    show: ({ groups, matched, more, total }) =>
      table(
        [...keyHead(groups), "count", "ms", "mean", "p50", "p95", "max"],
        Array.map(
          groups,
          (g) => [...Record.values(g.key), `${g.count}`, ms(g.ms), ms(g.mean), ms(g.p50), ms(g.p95), ms(g.max)]
        ),
        Array.map(keyHead(groups), () => "l" as const)
      ) + `\n${matched} of ${total} spans${more === 0 ? "" : `, ${more} more groups`}`
  }),
  question({
    name: "list",
    description: "The spans a filter picks, a page of them: the first to end, the last (`fromEnd`), or the slowest " +
      "(`sort: slowest`). Each has its index, which `get` takes.",
    input: ListInput,
    output: Spans.Page,
    run: ({ log: source, ...options }) => Effect.map(logOf(source), (spans) => Spans.list(spans, options)),
    show: ({ matched, spans, total }) =>
      table(
        ["index", "name", "ms", "ok", "attributes", "trace"],
        Array.map(spans, (s) => [`${s.index}`, s.name, ms(s.ms), s.ok ? "" : "FAILED", attrsOf(s.attrs), s.trace]),
        ["r", "l", "r", "l", "l", "l"]
      ) + `\n${spans.length} of ${matched} matching, of ${total} spans`
  }),
  question({
    name: "get",
    description:
      "One span by its index, with the spans under it `depth` levels deep (2): the slowest 20 children of each, in " +
      "the order they began, and how many spans are under each in all.",
    input: Schema.Struct({
      log,
      index: Schema.Int.annotate({ description: "The span's index, as `list` gives it." }),
      depth: Schema.optionalKey(Schema.Int)
    }),
    output: Spans.Tree,
    run: ({ depth, index, log: source }) =>
      Effect.flatMap(logOf(source), (spans) =>
        Effect.mapError(
          Effect.fromOption(Spans.get(spans, index, depth)),
          () => new Unanswered({ message: `no span ${index}: the log has ${spans.length}` })
        )),
    show: (tree) => Array.join(showTree(tree), "\n")
  }),
  question({
    name: "diff",
    description:
      "Two logs' totals side by side, by fields (`name` unless given): each group's count and time before and " +
      "after, the change, and the ratio. The groups whose time changed the most first. For a before and an after " +
      "of a fix.",
    input: Schema.Struct({ before: Source, after: Source, ...Spans.Filter.fields, by, limit }),
    output: Spans.Changes,
    run: ({ after, before, ...options }) =>
      Effect.map(
        Effect.all([logOf(before), logOf(after)], { concurrency: 2 }),
        ([from, to]) => Spans.diff(from, to, options)
      ),
    show: ({ changes, more }) =>
      table(
        [...keyHead(changes), "count before", "after", "ms before", "after", "change", "ratio"],
        Array.map(changes, (c) => [
          ...Record.values(c.key),
          `${c.before.count}`,
          `${c.after.count}`,
          ms(c.before.ms),
          ms(c.after.ms),
          `${c.ms > 0 ? "+" : ""}${ms(c.ms)}`,
          c.ratio === 0 ? "" : `${c.ratio.toFixed(2)}x`
        ]),
        Array.map(keyHead(changes), () => "l" as const)
      ) + (more === 0 ? "" : `\n... ${more} more groups`)
  })
]

/** A question's name as an MCP tool's. */
const toolName = (q: Question): string => `ed_spans_${q.name}`

/**
 * The questions as MCP tools. Each takes its input unchecked (`Tool.dynamic` over the question's JSON Schema) and
 * reads it itself, so an input that does not read, or a log there is none of, is an answer that says why
 * (`{ "error": ... }`), which an agent can act on.
 */
const toolkit = Toolkit.make(
  ...Array.map(
    QUESTIONS,
    (q) =>
      Tool.dynamic(toolName(q), { description: q.description, parameters: q.parameters, success: Schema.Unknown })
        .annotate(Tool.Readonly, true)
        .annotate(Tool.Destructive, false)
        .annotate(Tool.Idempotent, true)
        .annotate(Tool.OpenWorld, false)
  )
)

const handlers = toolkit.toLayer(
  Effect.map(Effect.context<Services>(), (context) =>
    Record.fromEntries(Array.map(QUESTIONS, (q) =>
      [
        toolName(q),
        (input: unknown) =>
          q.answer(input).pipe(
            Effect.map((answer) => answer.json),
            Effect.catchTag("Unanswered", (e) => Effect.succeed({ error: e.message })),
            Effect.provideContext(context)
          )
      ] as const)))
)

const PROTOCOLS = [McpProtocol.v2025_11_25, McpProtocol.v2025_06_18, McpProtocol.v2025_03_26] as const

/** The MCP server over stdio: the questions as tools, until its client hangs up. */
export const mcp = Layer.launch(
  Layer.orDie(McpServer.layerStdio({
    name: "effect-diagram-devtools",
    version: "0.0.0",
    instructions:
      "Questions about what an effect-diagram run did, answered from its span log (written when the run has " +
      "ED_SPAN_LOG set) or from Jaeger. Start with ed_spans_logs, then ed_spans_laws or ed_spans_count; " +
      "ed_spans_list and ed_spans_get read single spans, ed_spans_diff sets two runs side by side.",
    protocols: PROTOCOLS,
    registrations: Layer.provide(McpServer.toolkit(toolkit), handlers)
  }))
)
