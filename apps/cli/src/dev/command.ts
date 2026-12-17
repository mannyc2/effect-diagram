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
 *   effect-diagram dev perfetto   [--from <source>] [--out trace.json]
 *   effect-diagram dev flamegraph [--from <source>] [--diff <source>] [--folded | --svg | --speedscope] [--out f]
 *   effect-diagram dev repro      [--from <source>] [--out repro.zip]
 *   effect-diagram dev viz    [--from <source>] [--against <source>] [--port 0] [--html report.html] [--otlp-proxy url]
 *   effect-diagram dev mcp                                 the same questions as MCP tools, over stdio
 *   effect-diagram dev profile run|vitest|top|open         CPU and heap profiles (`./profile.ts`)
 *
 * Each question (`./questions.ts`) is a subcommand whose flags are read off the question's Schema, as the verbs' are
 * (`@effect-diagram/cli`): a field is a flag of its name (`minMs` is `--min-ms`), a boolean a switch, a record
 * `key=value` given as often as needed (`--where type=packet --where law=fitSound`), a list comma-separated.
 * `--json` prints the answer as JSON in place of a table.
 */
import * as Array from "effect/Array"
import * as CliError from "effect/cli/CliError"
import * as Command from "effect/cli/Command"
import * as Flag from "effect/cli/Flag"
import * as Console from "effect/Console"
import * as Effect from "effect/Effect"
import * as FetchHttpClient from "effect/http/FetchHttpClient"
import * as Option from "effect/Option"
import * as Record from "effect/Record"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import * as Profile from "./profile.ts"
import * as Questions from "./questions.ts"
import * as Workbench from "./workbench.ts"

/** A flag by its field's kind: a number, one of some words, `key=value` pairs, a comma-separated list, or text. */
const typed = (name: string, field: Questions.Field): Flag.Flag<unknown> => {
  if (field.kind === "number") return Flag.Finite(name)
  if (field.choices !== undefined) return Flag.Literals(name, field.choices)
  if (field.kind === "record") return Flag.KeyValuePair(name)
  if (field.kind === "list") return Flag.map(Flag.String(name), String.split(","))
  return Flag.String(name)
}

/**
 * A question's field as a flag, none where the flag is not given: a boolean is a switch that is given or not, and a
 * field the Schema requires is a flag the command requires.
 */
const flagOf = (field: Questions.Field): Flag.Flag<Option.Option<unknown>> => {
  const name = String.kebabCase(field.key)
  if (field.kind === "boolean") {
    return Flag.map(
      Flag.withDefault(Flag.withDescription(Flag.Boolean(name), field.description), false),
      (on) => (on ? Option.some(true) : Option.none())
    )
  }
  const described = Flag.withDescription(typed(name, field), field.description)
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
      const answer = yield* Effect.mapError(q.answer(input), said)
      yield* Console.log(given["json"] === true ? yield* Effect.orDie(pretty(answer.json)) : answer.shown)
    })
  ).pipe(Command.withDescription(q.description))
}

const mcp = Command.make("mcp", {}, () => Questions.mcp).pipe(
  Command.withDescription(
    "The questions as MCP tools over stdio: ed_obs_<question>, and ed_spans_<question> for the first six."
  )
)

/** `effect-diagram dev`: the questions, their MCP server, the workbench and the profiler. */
export const command = Command.make("effect-diagram dev").pipe(
  Command.withDescription(
    "Dev tools, in the repository alone: questions about what a run did, asked of its trace bundle (written when the " +
      "run has ED_BUNDLE set), its span log (ED_SPAN_LOG) or Jaeger; the same questions over MCP and in a browser " +
      "(viz); and CPU and heap profiles."
  ),
  Command.withSubcommands([...Array.map(Questions.QUESTIONS, asked), Workbench.command, mcp, Profile.command]),
  Command.provide(FetchHttpClient.layer)
)
