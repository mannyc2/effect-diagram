/**
 * The dev tools as the command's own subcommands, `effect-diagram dev ...`, here in the repository alone: this folder
 * is not in the package's `files`, and the bin (`../../bin/effect-diagram.ts`) runs `dev` only where the folder is.
 *
 *   effect-diagram dev logs                                the span logs and bundles there are
 *   effect-diagram dev laws   [--from <source>] [filters]  each law's cost: models, draws for each, ms a draw
 *   effect-diagram dev count  [--from <source>] [--by name,type] [filters]
 *   effect-diagram dev list   [--from <source>] [filters] [--sort slowest] [--limit 50] [--from-end]
 *   effect-diagram dev get    [--from <source>] --index <n> [--depth 2]
 *   effect-diagram dev diff   --before <source> --after <source> [--by name,type] [filters] [--alpha 0.05]
 *   effect-diagram dev slice  [--from <source>] --target <mark id | /part/pointer>
 *   effect-diagram dev match-stats | critical-path | fibers | wide | anomalies | passes   [--from <source>] ...
 *   effect-diagram dev geometry-diff --before <source> --after <source> [--stage draw/paint] [--nth <n>] [--patch]
 *   effect-diagram dev store  [--folder .cache/telemetry] [--trace <id>] [--seed <n>] [--failed] [--kind lint]
 *                             [--where type=packet] which runs hold what, by an index of their bundles (`./store.ts`)
 *   effect-diagram dev perfetto   [--from <source>] [--out trace.json]
 *   effect-diagram dev flamegraph [--from <source>] [--diff <source>] [--folded | --svg | --speedscope] [--out f]
 *                             [--cpu-profile f | --heap-profile f] [--stitch]   a profile over the spans
 *   effect-diagram dev repro      [--from <source>] [--out repro.zip]
 *   effect-diagram dev repro-run  [--from <source | repro.zip>] [--out fresh.ndjson]   run again, and compared
 *   effect-diagram dev viz    [--from <source>] [--against <source>] [--port 0] [--html report.html] [--otlp-proxy url]
 *   effect-diagram dev mcp                                 the same questions as MCP tools, over stdio
 *   effect-diagram dev profile run|vitest|top|open         CPU and heap profiles (`./profile.ts`)
 *
 * Each question (`./questions.ts`) is a subcommand whose flags are read off the question's Schema, as the verbs' are
 * (`@effect-diagram/cli`): a field is a flag of its name (`minMs` is `--min-ms`), a whole number `Flag.Int`, a boolean
 * a switch that `--no-<flag>` turns off (`--no-failed`: only spans that did not fail), a record `key=value` given as
 * often as needed (`--where type=packet --where law=fitSound`), a list comma-separated (`--by type,law`; `--by ""`
 * names none, as leaving it out does). `--json` prints the answer as JSON in place of a table. `ED_SCHEMA_JIT=1`
 * compiles the bundle codecs before the first read (`Bundle.enableJit`).
 */
import * as Array from "effect/Array"
import * as CliError from "effect/cli/CliError"
import * as Command from "effect/cli/Command"
import * as Flag from "effect/cli/Flag"
import * as Config from "effect/Config"
import * as Console from "effect/Console"
import * as Effect from "effect/Effect"
import * as FetchHttpClient from "effect/http/FetchHttpClient"
import * as Option from "effect/Option"
import * as Record from "effect/Record"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import * as Bundle from "./bundle.ts"
import * as Profile from "./profile.ts"
import * as Questions from "./questions.ts"
import * as Store from "./store.ts"
import * as Workbench from "./workbench.ts"

/** A list as a flag gives it, comma-separated, the names it holds: none for `""`, as the workbench's query reads one. */
const listOf = (text: string): ReadonlyArray<string> => Array.filter(String.split(text, ","), String.isNonEmpty)

/**
 * A flag by its field's kind: a whole number or any, one of some words, a switch, `key=value` pairs, a comma-separated
 * list, or text.
 */
const typed = (name: string, field: Questions.Field): Flag.Flag<unknown> => {
  if (field.kind === "number") return field.integer ? Flag.Int(name) : Flag.Finite(name)
  if (field.kind === "boolean") return Flag.Boolean(name)
  if (field.choices !== undefined) return Flag.Literals(name, field.choices)
  if (field.kind === "record") return Flag.KeyValuePair(name)
  if (field.kind === "list") return Flag.map(Flag.String(name), listOf)
  return Flag.String(name)
}

/**
 * A question's field as a flag, none where the flag is not given: a boolean is a switch, `--<flag>` true and
 * `--no-<flag>` false, and a field the Schema requires is a flag the command requires.
 */
const flagOf = (field: Questions.Field): Flag.Flag<Option.Option<unknown>> => {
  const described = Flag.withDescription(typed(String.kebabCase(field.key), field), field.description)
  return field.optional ? Flag.optional(described) : Flag.map(described, Option.some)
}

const pretty = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown, { space: 2 }))

/** A question that could not be answered, as the line the command says on stderr before it exits 1. */
const said = (e: Questions.Unanswered): CliError.UserError =>
  new CliError.UserError({ cause: e, userMessage: e.message })

/** A question as a subcommand: its flags as its input, its answer as a table or, under `--json`, JSON. */
const asked = (q: Questions.Question) => {
  const flags = Record.fromEntries(Array.map(Questions.fieldsOf(q), (field) => [field.key, flagOf(field)] as const))
  const json = Flag.withDefault(Flag.withDescription(Flag.Boolean("json"), "The answer as JSON, not a table."), false)
  return Command.make(
    q.name,
    { ...flags, json },
    Effect.fn(`effect-diagram/dev/${q.name}`)(function*(given: Readonly<Record<string, unknown>>) {
      // A flag that was not given is a field left out.
      const input = Record.fromEntries(Array.flatMap(
        Record.toEntries(Record.remove(given, "json")),
        ([key, value]) => (Option.isOption(value) ? Array.map(Option.toArray(value), (v) => [key, v] as const) : [])
      ))
      // The command may keep the store's index beside the bundles; the workbench and the MCP server write none.
      const answer = yield* Effect.mapError(q.answer(input), said).pipe(Effect.provideService(Store.Persist, true))
      yield* Console.log(given["json"] === true ? yield* Effect.orDie(pretty(answer.json)) : answer.shown)
    })
  ).pipe(Command.withDescription(q.description))
}

const mcp = Command.make("mcp", {}, () => Questions.mcp).pipe(
  Command.withDescription(
    "The questions as MCP tools over stdio: ed_obs_<question>, and ed_spans_<question> for the first six."
  )
)

/**
 * `ED_SCHEMA_JIT=1`: the bundle codecs compiled before the first read (`Bundle.enableJit`), as the dev runtimes' knob
 * does; a value that is no boolean is said, and the command exits 1.
 */
const schemaJit = Config.withDefault(Config.Boolean("ED_SCHEMA_JIT"), false).pipe(
  Effect.mapError((error) =>
    new CliError.UserError({
      cause: error,
      userMessage: `ED_SCHEMA_JIT: ${String.replace(error.message, /\s*\n\s*/g, " ")}`
    })
  ),
  Effect.map((on) => {
    if (on) Bundle.enableJit()
  })
)

/** `effect-diagram dev`: the questions, their MCP server, the workbench and the profiler. */
export const command = Command.make("effect-diagram dev").pipe(
  Command.withDescription(
    "Dev tools, in the repository alone: questions about what a run did, asked of its trace bundle (written when the " +
      "run has ED_BUNDLE set), its span log (ED_SPAN_LOG) or Jaeger; the same questions over MCP and in a browser " +
      "(viz); and CPU and heap profiles."
  ),
  Command.withSubcommands([...Array.map(Questions.QUESTIONS, asked), Workbench.command, mcp, Profile.command]),
  Command.provideEffectDiscard(schemaJit),
  Command.provide(FetchHttpClient.layer)
)
