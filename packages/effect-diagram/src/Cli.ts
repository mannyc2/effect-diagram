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
 * JSON on stdout, with `wrote` naming the file a command wrote. `draw` writes its PNG beside the diagram (`a.mmd` to
 * `a.png`), or the picture to `--png`'s or `--svg`'s file. `check --fix` applies each problem's fix, checks again
 * until no fix changes anything, and writes the diagram back in its file's own form (JSON, the line form or Mermaid),
 * so salvage's removals never reach the file; `edit --write` writes its new diagram back the same way. Neither turns
 * a file into another form: where its own can't hold the diagram, nothing is written. A check with errors left, a
 * refused edit, a diagram its file's form can't hold, a picture asked for and not drawn, or a file that can't be read
 * or written exits 1, with one line on stderr that says why.
 *
 * `effect/cli` is unstable in Effect 4, so the module and `command` are tagged unstable and the root barrel does
 * not re-export them.
 *
 * @stability unstable
 * @since 1.0.0
 */
import * as Skill from "effect/ai/Skill"
import * as Cause from "effect/Cause"
import * as Argument from "effect/cli/Argument"
import * as Command from "effect/cli/Command"
import * as Flag from "effect/cli/Flag"
import * as Console from "effect/Console"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as PlatformError from "effect/PlatformError"
import * as Result from "effect/Result"
import * as Runtime from "effect/Runtime"
import * as Schema from "effect/Schema"
import * as SchemaAST from "effect/SchemaAST"
import type * as Stdio from "effect/Stdio"
import * as Agent from "./Agent.ts"
import * as Diagram from "./Diagram.ts"
import * as Keys from "./internal/keys.ts"
import * as Lines from "./internal/lines.ts"
import * as PlainPatch from "./internal/patch.ts"
import * as Served from "./internal/served.ts"
import * as Look from "./Look.ts"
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

/** Whether a JSON flag's value is inline, JSON or a list of numbers, rather than a file. */
const inline = (text: string) => /^\s*[[{]|^[-\d.,\s]+$/.test(text)
/** A JSON flag's value: inline JSON, a list of numbers, or a JSON file. */
const jsonOf = (text: string) =>
  Effect.gen(function*() {
    if (!inline(text)) return yield* parse(yield* (yield* FileSystem.FileSystem).readFileString(text))
    return yield* parse(/^\s*[[{]/.test(text) ? text : `[${text}]`)
  })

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
    const served = (yield* Diagram.Types).map(Served.typeOf)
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
/** A picture asked for and not drawn: the warning that says why, as an error. */
const undrawn = (problems: ReadonlyArray<Problem.Problem>) =>
  problems.map((p) => (p.code === "unsupported" ? { ...p, severity: "error" as const } : p))
/** Where `draw` writes its PNG when no flag names a file: beside the diagram, `a.mmd` to `a.png`. */
const beside = (read: Read | undefined) => read && read.file.replace(/(\.[^./\\]*)?$/, ".png")

const formatBack = (
  form: Read["form"],
  d: Diagram.Any,
  codec: Served.AnyCodec | undefined,
  type: string | undefined,
  model: unknown
): { readonly text: string } | { readonly form: string; readonly why: string } => {
  if (form === "json" || form === "wrapped") return { text: `${pretty(form === "json" ? model : { type, model })}\n` }
  if (form === "lines") {
    const text = Result.getOrUndefined(Lines.print(d.catalog, d.name)(model))
    return text === undefined ? { form: "the line form", why: "its printer fails" } : { text }
  }
  if (codec === undefined) return { form: "Mermaid", why: `no Mermaid writer for ${d.name} is served` }
  const decoded = Schema.decodeUnknownResult(d)(model)
  if (Result.isFailure(decoded)) return { form: "Mermaid", why: decoded.failure.message }
  const written = Mermaid.write(codec)(decoded.success)
  const err = written.problems.find(Problem.isError)?.message
  return err === undefined ? { text: written.text } : { form: "Mermaid", why: err }
}

/**
 * A diagram (its JSON form) written back to its file in the file's own form, never another: where Mermaid's writer or
 * the line form's printer can't hold it, nothing is written, and the refusal says which form and why, as an error.
 */
const writeBack = (read: Read, type: string | undefined, model: unknown, what: "fixed" | "edited") =>
  Effect.gen(function*() {
    const served = yield* Diagram.Types
    const d = served.map(Served.typeOf).find((t) => t.name === type)
    if (d === undefined || model === undefined) return {}
    const codec = served.find((c): c is Served.AnyCodec => Served.isCodec(c) && c.diagram === d)
    const out = formatBack(read.form, d, codec, type, model)
    if ("why" in out) {
      const message = `not written: the file is ${out.form}, which can't hold the ${what} diagram: ${out.why}`
      return { refused: [{ code: "unsupported", severity: "error", at: "", message } satisfies Problem.Problem] }
    }
    yield* (yield* FileSystem.FileSystem).writeFileString(read.file, out.text)
    return { wrote: read.file }
  })

/**
 * Each problem's fix applied to a diagram's JSON form, checked again until no fix changes it: what `check --fix`
 * writes. A problem with no fix stays, and so does a dangling reference with no near id: its fix is salvage's
 * removal, and salvage's removals are never written back.
 */
const fixed = (input: unknown) =>
  Effect.gen(function*() {
    if (!Schema.is(Agent.Input)(input)) return input
    const kept = (yield* Agent.Refs).get((yield* Agent.check({ diagram: input, reply: "none" })).ref)
    const d = kept && (yield* Diagram.Types).map(Served.typeOf).find((t) => t.name === kept.type)
    if (kept === undefined || d === undefined) return input
    const fixes = (model: unknown) =>
      Diagram.problems(d)(model).flatMap((p) =>
        p.fix === undefined || (p.code === "dangling-ref" && p.fix.some((op) => op.op === "remove")) ? [] : [p.fix]
      )
    let [model, changed] = [kept.model, false]
    for (let round = 0, again = true; again && round < 20; round++) {
      again = false
      for (const fix of fixes(model)) {
        const r = PlainPatch.apply(Keys.collsOf(d.catalog), model, fix)
        if ("doc" in r && !Keys.same(r.doc, model)) [model, changed, again] = [r.doc, true, true]
      }
    }
    return changed ? { type: kept.type, model } : input
  })

const WHY: Partial<Record<string, string>> = {
  NotFound: "no such file or folder",
  PermissionDenied: "permission denied"
}

/** A failure as one line: what can't be read or written and why, else the file in hand and what went wrong. */
const said = (e: unknown, at: string | undefined): string => {
  if (PlatformError.isPlatformError(e)) {
    const r = e.reason
    if (r._tag === "BadArgument" || r.pathOrDescriptor === undefined) return r.message
    return `cannot ${r.method.startsWith("read") ? "read" : "write"} ${r.pathOrDescriptor}: ${
      WHY[r._tag] ?? r.description ?? r._tag
    }`
  }
  const where = at === undefined ? "" : `${at}: `
  if (!Schema.is(Problem.DiagramError)(e) || e.reason._tag !== "Invalid") {
    return where + (e instanceof Error ? e.message : String(e)).replace(/\s*\n\s*/g, "; ")
  }
  const [first, n] = [e.reason.problems[0], e.reason.problems.length]
  return `${where}${n} ${n === 1 ? "error" : "errors"}, the first ${first.code} at ${first.at || "/"}: ${first.message}`
}

/** A command whose failure is said in one line on stderr, in place of the stack the runtime logs; it exits 1. */
const reported = <A, E, R>(effect: Effect.Effect<A, E, R>, at: () => string | undefined = () => undefined) =>
  Effect.tapCause(effect, (cause) => {
    const e = Cause.squash(cause)
    if (Cause.hasInterruptsOnly(cause)) return Effect.void
    if (typeof e === "object" && e !== null) Reflect.set(e, Runtime.errorReported, false)
    return Console.error(`effect-diagram: ${said(e, at())}`)
  })

type Given = Readonly<Record<string, unknown>>
type Errors = Problem.DiagramError | Schema.SchemaError | PlatformError.PlatformError
const some = (value: unknown): string | undefined =>
  Option.isOption(value) && Option.isSome(value) ? String(value.value) : undefined

/** What a subcommand did once its verb answered: the file it wrote, and the problems whose errors exit 1. */
type After = { readonly wrote?: string | undefined; readonly refused?: ReadonlyArray<Problem.Problem> | undefined }

interface VerbOptions<A> {
  readonly flags?: Readonly<Record<string, Flag.Flag<unknown>>>
  readonly extra?: (given: Given, raw: Given) => Effect.Effect<Given, never, Agent.Requirements>
  readonly after?: (answer: A, given: Given, reads: ReadonlyArray<Read>, sent: Given) => Effect.Effect<
    After,
    Errors,
    CliRequirements
  >
}

/** A verb as a subcommand: its Schema's fields as arguments and flags, plus the CLI's own flags. */
const verb = <P, A>(
  name: Agent.Verb,
  params: Schema.Codec<P, unknown> & { readonly fields: Schema.Struct.Fields },
  result: Schema.Codec<A, unknown>,
  run: (params: P) => Effect.Effect<A, never, Agent.Requirements>,
  options: VerbOptions<A> = {}
) => {
  const fields = Object.entries(params.fields)
  const config: Record<string, Flag.Flag<unknown> | Argument.Argument<string>> = { ...options.flags }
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
  const handler = (given: Given) => {
    // The file or flag in hand, which a failure's line names.
    let at: string | undefined
    const body = Effect.gen(function*() {
      const [raw, reads]: [Record<string, unknown>, Array<Read>] = [{}, []]
      for (const [key, field] of fields) {
        const value = given[key]
        if (field === Agent.Input) {
          const read = yield* readFile(at = String(value), some(given["type"]))
          reads.push(read)
          raw[key] = read.input
        } else if (Option.isOption(value) && Option.isSome(value)) {
          const [text, json] = [String(value.value), isJson(own(field.ast))]
          at = json && !inline(text) ? text : `--${key}`
          raw[key] = json ? yield* jsonOf(text) : value.value
          // A look is read as a diagram is: one that doesn't decode, a field it doesn't know included, fails.
          if (key === "look") yield* Schema.decodeUnknownEffect(Look.override, { onExcessProperty: "error" })(raw[key])
        }
      }
      at = undefined
      const sent = options.extra ? { ...raw, ...(yield* options.extra(given, raw)) } : raw
      const answer = yield* Effect.flatMap(decode(sent), run)
      at = reads[0]?.file
      const { wrote, refused } = options.after ? yield* options.after(answer, given, reads, sent) : {}
      // A PNG is written, never printed, and so is the SVG --svg names.
      const drop = ["png", ...(some(given["svg"]) === undefined ? [] : ["svg"])]
      const encoded = encode(answer)
      const shown = Keys.isRec(encoded) ? Object.entries(encoded).filter(([k]) => !drop.includes(k)) : []
      yield* Console.log(pretty({ ...Object.fromEntries(shown), ...(wrote === undefined ? {} : { wrote }) }))
      yield* refuse(refused)
    })
    return reported(body, () => at)
  }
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

const writePicture = (
  answer: {
    readonly problems: ReadonlyArray<Problem.Problem>
    readonly png?: Uint8Array | undefined
    readonly svg?: string | undefined
  },
  svg: string | undefined,
  png: string | undefined
) =>
  Effect.gen(function*() {
    const fs = yield* FileSystem.FileSystem
    if (svg !== undefined && answer.svg !== undefined) yield* fs.writeFileString(svg, answer.svg)
    else if (png !== undefined && answer.png !== undefined) yield* fs.writeFile(png, answer.png)
    else return { refused: svg === undefined && png === undefined ? undefined : undrawn(answer.problems) }
    return { wrote: svg ?? png }
  })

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
  const check = verb("check", Agent.CheckParams, Agent.CheckResult, Agent.check, {
    flags: { fix: toggle("fix", "Apply each problem's fix and write the diagram back to its file") },
    // The fixed diagram is what is checked: the reply lists what no fix changed, with the salvage agents draw.
    extra: (given, raw) =>
      given["fix"] === true ? Effect.map(fixed(raw["diagram"]), (diagram) => ({ diagram })) : Effect.succeed({}),
    after: (answer, given, [read], { diagram }) =>
      Effect.map(
        given["fix"] === true && read !== undefined && diagram !== read.input && Keys.isRec(diagram)
          ? writeBack(read, answer.type, diagram["model"], "fixed")
          : Effect.succeed<After>({}),
        // A file its form can't hold is said first: the one line on stderr names it.
        ({ wrote, refused = [] }) => ({ wrote, refused: [...refused, ...answer.problems] })
      )
  })
  const draw = verb("draw", Agent.DrawParams, Agent.DrawResult, Agent.draw, {
    flags: {
      png: file("png", "Write the PNG to this file (by default, beside the diagram: a.mmd to a.png)"),
      svg: file("svg", "Write the SVG to this file, instead of a PNG")
    },
    extra: (given) => Effect.succeed(some(given["svg"]) ? { as: "svg" } : some(given["png"]) ? { as: "png" } : {}),
    after: (answer, given, [read], sent) => {
      const svg = some(given["svg"])
      const png = some(given["png"]) ??
        (svg === undefined && (sent["as"] ?? "png") === "png" ? beside(read) : undefined)
      return writePicture(answer, svg, png)
    }
  })
  const edit = verb("edit", Agent.EditParams, Agent.EditResult, Agent.edit, {
    flags: { write: toggle("write", "Write the new diagram back to its file") },
    extra: (given) => Effect.succeed(given["write"] === true ? { reply: "json" } : {}),
    after: (answer, given, [read]) =>
      Effect.gen(function*() {
        if (!answer.ok) return { refused: answer.problems }
        const kept = (yield* Agent.Refs).get(answer.ref)
        return given["write"] === true && read !== undefined
          ? yield* writeBack(read, kept?.type, answer.diagram, "edited")
          : {}
      })
  })
  const diff = verb("diff", Agent.DiffParams, Agent.DiffResult, Agent.diff, {
    flags: { png: file("png", "Write both sides, side by side, to this PNG file") },
    extra: (given) => Effect.succeed(some(given["png"]) ? { as: "png" } : {}),
    after: (answer, given) => writePicture(answer, undefined, some(given["png"]))
  })
  const moves = verb("moves", Agent.MovesParams, Agent.MovesResult, Agent.moves)
  const mcp = Command.make(
    "mcp",
    { verbs: file("verbs", "The verbs to serve, comma-separated (default guide,check,draw,edit; diff and moves too)") },
    ({ verbs }) =>
      reported(Layer.launch(Agent.mcpStdio({
        verbs: Option.getOrUndefined(
          Option.map(verbs, (v) => v.split(",").filter((x): x is Agent.Verb => x in Agent.descriptions))
        )
      })))
  ).pipe(Command.withDescription("Serves the verbs over MCP on stdio, for an agent to add as a server."))
  const types = Command.make(
    "types",
    { skill: file("skill", "Write the Agent Skill (SKILL.md and a page per type) into this directory") },
    ({ skill }) =>
      reported(Effect.gen(function*() {
        const served = (yield* Diagram.Types).map(Served.typeOf)
        yield* Console.log(served.map((d) => `${d.name}: ${d.guide.use}`).join("\n"))
        if (Option.isNone(skill)) return
        const fs = yield* FileSystem.FileSystem
        for (const [name, content] of Object.entries(Skill.toFiles(Agent.skill(served)))) {
          const path = `${skill.value}/${name}`
          yield* fs.makeDirectory(path.slice(0, path.lastIndexOf("/")), { recursive: true })
          yield* typeof content === "string" ? fs.writeFileString(path, content) : fs.writeFile(path, content)
        }
      }))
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
