/**
 * The `effect-diagram` command, derived from the verbs' Schemas (flags read off the Schema AST), so the CLI, MCP
 * and the TypeScript API never drift. Platform runtimes appear only in the bin entry; flags and files, never
 * environment variables or Config, set every option.
 *
 *   effect-diagram draw flow.mmd --png flow.png --width 390 --look brand.json
 *   effect-diagram check flow.json --fix
 *   effect-diagram edit flow.mmd --ops ops.json
 *   effect-diagram mcp
 *
 * A verb's subcommand takes its diagrams as files (JSON: `{type, model}`, or a model of `--type`, else of the type it
 * fits best; other text is Mermaid or the line form) and the rest of its Schema as flags: strings, numbers and choices
 * as they are, anything else JSON, inline or in a file (numbers may be listed as `300,600`). The answer is printed as
 * JSON. `--png` and `--svg` write the picture to a file; `check --fix` and `edit --write` write the diagram back in its
 * file's own form (JSON, the line form or Mermaid). A check with errors (unless --fix wrote the fix), a refused edit,
 * or a picture asked for and not drawn, exits 1.
 *
 * `effect/cli` is unstable in Effect 4, so the module and `command` are tagged unstable and the root barrel does
 * not re-export them.
 *
 * @stability unstable
 * @since 1.0.0
 */
import * as Skill from "effect/ai/Skill"
import * as Argument from "effect/cli/Argument"
import * as Command from "effect/cli/Command"
import * as Flag from "effect/cli/Flag"
import * as Console from "effect/Console"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import type * as PlatformError from "effect/PlatformError"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as SchemaAST from "effect/SchemaAST"
import type * as Stdio from "effect/Stdio"
import * as Agent from "./Agent.ts"
import * as Diagram from "./Diagram.ts"
import * as Keys from "./internal/keys.ts"
import * as Lines from "./internal/lines.ts"
import * as Mermaid from "./Mermaid.ts"
import * as Problem from "./Problem.ts"

const parse = /*#__PURE__*/ Schema.decodeUnknownEffect(/*#__PURE__*/ Schema.fromJsonString(Schema.Unknown))
const pretty = /*#__PURE__*/ Schema.encodeSync(/*#__PURE__*/ Schema.fromJsonString(Schema.Unknown, { space: 2 }))

/** A field's own schema: an optional field's is a union with `undefined`. */
const own = (ast: SchemaAST.AST): SchemaAST.AST =>
  SchemaAST.isUnion(ast) && ast.types.some(SchemaAST.isUndefined)
    ? ast.types.find((t) => !SchemaAST.isUndefined(t)) ?? ast
    : ast
const choices = (ast: SchemaAST.AST): ReadonlyArray<string> | undefined =>
  SchemaAST.isUnion(ast) && ast.types.every(SchemaAST.isLiteral) ? ast.types.map((t) => String(t.literal)) : undefined
const isJson = (ast: SchemaAST.AST): boolean =>
  !SchemaAST.isString(ast) && !SchemaAST.isNumber(ast) && choices(ast) === undefined

/** A Schema field as a flag: strings, numbers and choices as they are; anything else JSON, inline or in a file. */
const flagOf = (name: string, field: { readonly ast: SchemaAST.AST }): Flag.Flag<Option.Option<unknown>> => {
  const ast = own(field.ast)
  const literals = choices(ast)
  const flag: Flag.Flag<unknown> = SchemaAST.isNumber(ast)
    ? Flag.Finite(name)
    : literals !== undefined
    ? Flag.Literals(name, literals)
    : isJson(ast)
    ? Flag.withMetavar(Flag.String(name), "json")
    : Flag.String(name)
  const described = Flag.withDescription(
    flag,
    SchemaAST.resolveDescription(field.ast) ?? SchemaAST.resolveDescription(ast) ?? name
  )
  // A field the Schema requires is a flag the command requires.
  return SchemaAST.isOptional(field.ast) ? Flag.optional(described) : Flag.map(described, Option.some)
}

/** A JSON flag's value: inline JSON, a list of numbers, or a JSON file. */
const jsonOf = (text: string) =>
  Effect.gen(function*() {
    if (/^\s*[[{]/.test(text)) return yield* parse(text)
    if (/^[-\d.,\s]+$/.test(text)) return yield* parse(`[${text}]`)
    return yield* parse(yield* (yield* FileSystem.FileSystem).readFileString(text))
  })

// oxlint-disable-next-line typescript/no-explicit-any -- as `Diagram.Types`
const typeOf = (t: Diagram.Any | Mermaid.Codec<any>): Diagram.Any => (Diagram.isDiagram(t) ? t : t.diagram)

/** A diagram file: what the verb reads, and the form it is written back in. */
interface Read {
  readonly file: string
  readonly input: Agent.Input
  readonly form: "json" | "wrapped" | "lines" | "mermaid"
}

/** A diagram file as a verb's input. */
const readFile = (file: string, type: string | undefined) =>
  Effect.gen(function*() {
    const text = yield* (yield* FileSystem.FileSystem).readFileString(file)
    const served = (yield* Diagram.Types).map(typeOf)
    if (!/^\s*[[{]/.test(text)) {
      const d = served.find((t) => t.name === /^[\w-]+/.exec(text.trimStart())?.[0])
      const lines = d !== undefined && Result.isSuccess(Lines.read(d.catalog, d.name)(text))
      return { file, input: text, form: lines ? "lines" : "mermaid" } satisfies Read
    }
    const json = yield* parse(text)
    if (Keys.isRec(json) && typeof json["type"] === "string" && "model" in json) {
      return { file, input: { type: json["type"], model: json["model"] }, form: "wrapped" } satisfies Read
    }
    const errors = (d: Diagram.Any) => Diagram.problems(d)(json).filter(Problem.isError).length
    const fits = served.map((d) => ({ d, n: errors(d) })).sort((a, b) => a.n - b.n)[0]?.d.name ?? ""
    return { file, input: { type: type ?? fits, model: json }, form: "json" } satisfies Read
  })

/** Fails, so the command exits 1, when problems hold errors. */
const refuse = (problems: ReadonlyArray<Problem.Problem> | undefined) => {
  const [first, ...rest] = (problems ?? []).filter(Problem.isError)
  return first === undefined
    ? Effect.void
    : Effect.fail(new Problem.DiagramError({ reason: new Problem.Invalid({ problems: [first, ...rest] }) }))
}
/** A picture asked for and not drawn exits 1: the warning that says why becomes an error. */
const undrawn = (problems: ReadonlyArray<Problem.Problem>) =>
  refuse(problems.map((p) => (p.code === "unsupported" ? { ...p, severity: "error" as const } : p)))

/** A diagram (its JSON form) written back to its file in the file's own form. */
const writeBack = (read: Read, type: string | undefined, model: unknown) =>
  Effect.gen(function*() {
    const served = yield* Diagram.Types
    const d = served.map(typeOf).find((t) => t.name === type)
    if (d === undefined || model === undefined) return
    let text = Result.getOrElse(Lines.print(d.catalog, d.name)(model), () => "")
    if (read.form === "json" || read.form === "wrapped") {
      text = `${pretty(read.form === "json" ? model : { type, model })}\n`
    }
    for (const codec of served) {
      if (read.form !== "mermaid" || Diagram.isDiagram(codec) || codec.diagram !== d) continue
      const written = Mermaid.write(codec)(yield* Schema.decodeEffect(d)(model))
      yield* refuse(written.problems)
      text = written.text
    }
    yield* (yield* FileSystem.FileSystem).writeFileString(read.file, text)
  })

type Given = Readonly<Record<string, unknown>>
type Errors = Problem.DiagramError | Schema.SchemaError | PlatformError.PlatformError
const some = (value: unknown): string | undefined =>
  Option.isOption(value) && Option.isSome(value) ? String(value.value) : undefined

/** A verb as a subcommand: its Schema's fields as arguments and flags, plus the CLI's own flags. */
const verb = <P, A>(
  name: Agent.Verb,
  params: Schema.Codec<P, unknown> & { readonly fields: Schema.Struct.Fields },
  result: Schema.Codec<A, unknown>,
  run: (params: P) => Effect.Effect<A, never, Agent.Requirements>,
  flags: Readonly<Record<string, Flag.Flag<unknown>>> = {},
  extra: (given: Given) => Given = () => ({}),
  after: (answer: A, given: Given, reads: ReadonlyArray<Read>) => Effect.Effect<void, Errors, CliRequirements> = () =>
    Effect.void
) => {
  const fields = Object.entries(params.fields)
  const config: Record<string, Flag.Flag<unknown> | Argument.Argument<string>> = { ...flags }
  for (const [key, field] of fields) {
    config[key] = field === Agent.Input
      ? Argument.withDescription(Argument.String(key), "A diagram file: JSON, Mermaid or the line form")
      : flagOf(key, field)
  }
  if (fields.some(([, field]) => field === Agent.Input)) {
    config["type"] = Flag.optional(Flag.withDescription(Flag.String("type"), "A JSON model's type, when it names none"))
  }
  const decode = Schema.decodeUnknownEffect(Schema.toCodecJson(params))
  const encode = Schema.encodeSync(Schema.toCodecJson(result))
  const handler = (given: Given) =>
    Effect.gen(function*() {
      const [raw, reads]: [Record<string, unknown>, Array<Read>] = [{}, []]
      for (const [key, field] of fields) {
        const value = given[key]
        if (field === Agent.Input) {
          const read = yield* readFile(String(value), some(given["type"]))
          reads.push(read)
          raw[key] = read.input
        } else if (some(value) !== undefined && Option.isOption(value) && Option.isSome(value)) {
          raw[key] = isJson(own(field.ast)) ? yield* jsonOf(String(value.value)) : value.value
        }
      }
      const answer = yield* Effect.flatMap(decode({ ...raw, ...extra(given) }), run)
      // The PNG goes to --png's file, and the SVG to --svg's: neither is printed.
      const drop = ["png", ...(some(given["svg"]) === undefined ? [] : ["svg"])]
      const encoded = encode(answer)
      const shown = Keys.isRec(encoded) ? Object.entries(encoded).filter(([k]) => !drop.includes(k)) : []
      yield* Console.log(pretty(Object.fromEntries(shown)))
      yield* after(answer, given, reads)
    })
  return Command.make(name, config, handler).pipe(Command.withDescription(Agent.descriptions[name]))
}

const file = (name: string, description: string) => Flag.optional(Flag.withDescription(Flag.String(name), description))
const toggle = (name: string, description: string) =>
  Flag.withDefault(Flag.withDescription(Flag.Boolean(name), description), false)

/**
 * What the subcommands need beyond the verbs: files, and stdio for `mcp`.
 * @stability unstable
 */
export type CliRequirements = Agent.Requirements | FileSystem.FileSystem | Stdio.Stdio

/**
 * The root command with one subcommand per verb, plus `mcp` and `types`.
 * @stability unstable
 */
export const command: Command.Command<
  "effect-diagram",
  {},
  {},
  Problem.DiagramError | Schema.SchemaError | PlatformError.PlatformError,
  CliRequirements
> = /*#__PURE__*/ (() => {
  const guide = verb("guide", Agent.GuideParams, Agent.GuideResult, Agent.guide)
  const check = verb(
    "check",
    Agent.CheckParams,
    Agent.CheckResult,
    Agent.check,
    { fix: toggle("fix", "Write the fixed diagram back to its file") },
    (given) => (given["fix"] === true ? { reply: "json" } : {}),
    // What --fix wrote is the salvaged diagram, so the check passes; without it, errors exit 1.
    (answer, given, [read]) =>
      given["fix"] === true && read !== undefined
        ? writeBack(read, answer.type, answer.diagram)
        : refuse(answer.problems)
  )
  const draw = verb(
    "draw",
    Agent.DrawParams,
    Agent.DrawResult,
    Agent.draw,
    {
      png: file("png", "Write the PNG to this file"),
      svg: file("svg", "Write the SVG to this file, instead of a PNG")
    },
    (given) => (some(given["svg"]) ? { as: "svg" } : some(given["png"]) ? { as: "png" } : {}),
    (answer, given) =>
      Effect.gen(function*() {
        const [fs, svg, png] = [yield* FileSystem.FileSystem, some(given["svg"]), some(given["png"])]
        if (svg !== undefined && answer.svg !== undefined) yield* fs.writeFileString(svg, answer.svg)
        else if (png !== undefined && answer.png !== undefined) yield* fs.writeFile(png, answer.png)
        else if (svg !== undefined || png !== undefined) yield* undrawn(answer.problems)
      })
  )
  const edit = verb(
    "edit",
    Agent.EditParams,
    Agent.EditResult,
    Agent.edit,
    { write: toggle("write", "Write the new diagram back to its file") },
    (given) => (given["write"] === true ? { reply: "json" } : {}),
    (answer, given, [read]) =>
      Effect.gen(function*() {
        if (!answer.ok) return yield* refuse(answer.problems)
        const kept = (yield* Agent.Refs).get(answer.ref)
        if (given["write"] === true && read !== undefined) yield* writeBack(read, kept?.type, answer.diagram)
      })
  )
  const diff = verb(
    "diff",
    Agent.DiffParams,
    Agent.DiffResult,
    Agent.diff,
    {
      png: file("png", "Write both sides, side by side, to this PNG file")
    },
    (given) => (some(given["png"]) ? { as: "png" } : {}),
    (answer, given) =>
      Effect.gen(function*() {
        const png = some(given["png"])
        if (png !== undefined && answer.png !== undefined) {
          yield* (yield* FileSystem.FileSystem).writeFile(png, answer.png)
        } else if (png !== undefined) yield* undrawn(answer.problems)
      })
  )
  const moves = verb("moves", Agent.MovesParams, Agent.MovesResult, Agent.moves)
  const mcp = Command.make(
    "mcp",
    { verbs: file("verbs", "The verbs to serve, comma-separated (default guide,check,draw,edit; diff and moves too)") },
    ({ verbs }) =>
      Layer.launch(Agent.mcpStdio({
        verbs: Option.getOrUndefined(
          Option.map(verbs, (v) => v.split(",").filter((x): x is Agent.Verb => x in Agent.descriptions))
        )
      }))
  ).pipe(Command.withDescription("Serves the verbs over MCP on stdio, for an agent to add as a server."))
  const types = Command.make(
    "types",
    { skill: file("skill", "Write the Agent Skill (SKILL.md and a page per type) into this directory") },
    ({ skill }) =>
      Effect.gen(function*() {
        const served = (yield* Diagram.Types).map(typeOf)
        yield* Console.log(served.map((d) => `${d.name}: ${d.guide.use}`).join("\n"))
        if (Option.isNone(skill)) return
        const fs = yield* FileSystem.FileSystem
        for (const [name, content] of Object.entries(Skill.toFiles(Agent.skill(served)))) {
          const path = `${skill.value}/${name}`
          yield* fs.makeDirectory(path.slice(0, path.lastIndexOf("/")), { recursive: true })
          yield* typeof content === "string" ? fs.writeFileString(path, content) : fs.writeFile(path, content)
        }
      })
  ).pipe(Command.withDescription("Lists the types served, and writes the Agent Skill for them."))
  return Command.make("effect-diagram").pipe(
    Command.withDescription(
      "Diagrams as data: guide, check, draw, edit and diff them, list a part's moves, or serve the verbs over MCP. " +
        "The bin also takes " +
        "--devtools[=url] to send traces to Effect DevTools."
    ),
    Command.withSubcommands([guide, check, draw, edit, diff, moves, mcp, types])
  )
})()
