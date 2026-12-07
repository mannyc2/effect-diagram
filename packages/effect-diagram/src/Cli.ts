/**
 * The `effect-diagram` command, derived from the verbs' Schemas (flags read off the Schema AST), so the CLI, MCP
 * and the TypeScript API never drift. Platform runtimes appear only in the bin entry, the package
 * `effect-diagram-cli`; flags and files, never environment variables or Config, set every option.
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
import * as Path from "effect/Path"
import * as PlatformError from "effect/PlatformError"
import * as Result from "effect/Result"
import * as Runtime from "effect/Runtime"
import * as Schema from "effect/Schema"
import * as SchemaAST from "effect/SchemaAST"
import type * as Stdio from "effect/Stdio"
import * as Agent from "./Agent.ts"
import * as Diagram from "./Diagram.ts"
import * as Lines from "./internal/formats/lines.ts"
import * as Check from "./internal/model/check.ts"
import * as Keys from "./internal/model/keys.ts"
import * as PlainPatch from "./internal/model/patch.ts"
import * as Served from "./internal/run/served.ts"
import * as Look from "./Look.ts"
import * as Mermaid from "./Mermaid.ts"
import * as Problem from "./Problem.ts"

const parse = /*#__PURE__*/ Schema.decodeUnknownEffect(/*#__PURE__*/ Schema.fromJsonString(Schema.Unknown))
const pretty = /*#__PURE__*/ Schema.encodeSync(/*#__PURE__*/ Schema.fromJsonString(Schema.Unknown, { space: 2 }))
const emptyPng = /*#__PURE__*/ new Uint8Array(0)

const invalid = (problems: ReadonlyArray<Problem.Problem>): Problem.DiagramError => {
  const [first = Check.error("wrong-value", "", "invalid input"), ...rest] = problems
  return new Problem.DiagramError({ reason: new Problem.Invalid({ problems: [first, ...rest] }) })
}

/** A field's own schema: an optional field's is a union with `undefined`. */
const own = (ast: SchemaAST.AST): SchemaAST.AST =>
  SchemaAST.isUnion(ast) && ast.types.some(SchemaAST.isUndefined)
    ? ast.types.find((t) => !SchemaAST.isUndefined(t)) ?? ast
    : ast
const choices = (ast: SchemaAST.AST): ReadonlyArray<string> | undefined =>
  SchemaAST.isUnion(ast) && ast.types.every(SchemaAST.isLiteral) ? ast.types.map((t) => String(t.literal)) : undefined
const isJson = (ast: SchemaAST.AST): boolean =>
  !SchemaAST.isString(ast) && !SchemaAST.isNumber(ast) && choices(ast) === undefined
const isNumberArray = (ast: SchemaAST.AST): boolean =>
  SchemaAST.isArrays(ast) && ast.rest.length === 1 && ast.rest[0] !== undefined && SchemaAST.isNumber(ast.rest[0])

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

const FINITE_TOKEN = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/
const isNumberList = (text: string): boolean => {
  const parts = text.split(",").map((s) => s.trim())
  return parts.length > 0 && parts.every((s) => FINITE_TOKEN.test(s))
}
/** Whether a JSON flag's value is inline (`[...]`/`{...}`, or a number list when the flag is `number[]`). */
const isInline = (text: string, numArray: boolean): boolean => /^\s*[[{]/.test(text) || (numArray && isNumberList(text))
/** A JSON flag's value: inline JSON, a number list for numeric array flags, or a JSON file path. */
const jsonOf = (text: string, numArray: boolean) =>
  Effect.gen(function*() {
    if (!isInline(text, numArray)) return yield* parse(yield* (yield* FileSystem.FileSystem).readFileString(text))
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
      const header = Lines.headerName(text)
      const d = header === undefined ? undefined : served.find((t) => t.name === header)
      const lines = d !== undefined && Result.isSuccess(Lines.read(d.catalog, d.name)(text))
      return { file, input: text, form: lines ? "lines" : "mermaid" } satisfies Read
    }
    const json = yield* parse(text)
    if (Keys.isRec(json) && typeof json["type"] === "string" && "model" in json) {
      return { file, input: { type: json["type"], model: json["model"] }, form: "wrapped" } satisfies Read
    }
    const resolved = type ?? served
      .map((d) => ({ d, n: Diagram.problems(d)(json).filter(Problem.isError).length }))
      .sort((a, b) => a.n - b.n)[0]?.d.name ??
      ""
    return { file, input: { type: resolved, model: json }, form: "json" } satisfies Read
  })

/** Fails, so the command exits 1, when problems hold errors. */
const refuse = (problems: ReadonlyArray<Problem.Problem> | undefined) => {
  const errs = (problems ?? []).filter(Problem.isError)
  return errs.length === 0 ? Effect.void : Effect.fail(invalid(errs))
}
/** A picture asked for and not drawn: the warning that says why, as an error. */
const undrawn = (problems: ReadonlyArray<Problem.Problem>) =>
  problems.map((p) => (p.code === "unsupported" ? { ...p, severity: "error" as const } : p))

/** Where `draw` writes its PNG when no flag names a file: preserves dotfiles and never overwrites a `.png` input. */
const beside = (read: Read | undefined): string | undefined => {
  if (read === undefined) return undefined
  const file = read.file
  const slash = Math.max(file.lastIndexOf("/"), file.lastIndexOf("\\"))
  const [dir, base] = [file.slice(0, slash + 1), file.slice(slash + 1)]
  const dot = base.lastIndexOf(".")
  const stem = dot > 0 ? base.slice(0, dot) : base
  const ext = dot > 0 ? base.slice(dot).toLowerCase() : ""
  return `${dir}${ext === ".png" ? `${stem}.out` : stem}.png`
}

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
      const problem = Check.error("unsupported", "", message)
      return { refused: [problem], extraProblems: [problem] }
    }
    yield* (yield* FileSystem.FileSystem).writeFileString(read.file, out.text)
    return { wrote: read.file }
  })

/**
 * Applies one non-removal problem fix per round, recomputing problems and positions after each change until none
 * changes the model; salvage's removals are never written back.
 */
const fixed = (input: unknown) =>
  Effect.gen(function*() {
    if (!Schema.is(Agent.Input)(input)) return input
    const checked = yield* Agent.check({ diagram: input, reply: "none" })
    const kept = checked.ref === undefined ? undefined : (yield* Agent.Refs).get(checked.ref)
    const d = kept && (yield* Diagram.Types).map(Served.typeOf).find((t) => t.name === kept.type)
    if (kept === undefined || d === undefined) return input
    const colls = d.collections
    const fixes = (model: unknown) =>
      Diagram.problems(d)(model).flatMap((p) =>
        p.fix === undefined || (p.code === "dangling-ref" && p.fix.some((op) => op.op === "remove")) ? [] : [p.fix]
      )
    let [model, changed] = [kept.model, false]
    for (let step = 0; step < 200; step++) {
      let next: unknown
      for (const fix of fixes(model)) {
        const r = PlainPatch.apply(colls, model, fix)
        if ("doc" in r && !Keys.same(r.doc, model)) {
          next = r.doc
          break
        }
      }
      if (next === undefined) break
      model = next
      changed = true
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
  if (Schema.is(Problem.DiagramError)(e)) {
    const r = e.reason
    if (r._tag === "TooLarge") return `${where}${r.actual} ${r.limit}, past the budget of ${r.max}`
    const [first, n] = [r.problems[0], r.problems.length]
    return `${where}${n} ${n === 1 ? "error" : "errors"}, the first ${first.code} at ${
      first.at || "/"
    }: ${first.message}`
  }
  return where + (e instanceof Error ? e.message : String(e)).replace(/\s*\n\s*/g, "; ")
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
type FieldEntry = readonly [string, { readonly ast: SchemaAST.AST }]

const some = (value: unknown): string | undefined =>
  Option.isOption(value) && Option.isSome(value) ? String(value.value) : undefined

/** Reads diagram files and flag values for a verb invocation, updating `setAt` with the active file or flag. */
const collectArgs = (fields: ReadonlyArray<FieldEntry>, given: Given, setAt: (label: string | undefined) => void) =>
  Effect.gen(function*() {
    const [raw, reads]: [Record<string, unknown>, Array<Read>] = [{}, []]
    for (const [key, field] of fields) {
      const value = given[key]
      if (field === Agent.Input) {
        const file = String(value)
        setAt(file)
        const read = yield* readFile(file, some(given["type"]))
        reads.push(read)
        raw[key] = read.input
        continue
      }
      if (!Option.isOption(value) || !Option.isSome(value)) continue
      const ast = own(field.ast)
      const [text, json, numArray] = [String(value.value), isJson(ast), isNumberArray(ast)]
      setAt(json && !isInline(text, numArray) ? text : `--${key}`)
      raw[key] = json ? yield* jsonOf(text, numArray) : value.value
      // A look is read as a diagram is: one that doesn't decode, a field it doesn't know included, fails.
      if (key === "look") yield* Schema.decodeUnknownEffect(Look.override, { onExcessProperty: "error" })(raw[key])
    }
    setAt(undefined)
    return { raw, reads }
  })

/** Formats a verb's stdout JSON without base64-encoding a dropped PNG, merging any `writeBack` refusal problems. */
const formatAnswer = <A>(
  encode: (value: A) => unknown,
  answer: A,
  drop: ReadonlyArray<string>,
  wrote: string | undefined,
  extraProblems: ReadonlyArray<Problem.Problem> | undefined
): string => {
  const light = Keys.isRec(answer) && answer["png"] instanceof Uint8Array
    ? { ...answer, png: emptyPng }
    : answer
  const encoded = encode(light)
  const out = Keys.isRec(encoded)
    ? Object.fromEntries(Object.entries(encoded).filter(([k]) => !drop.includes(k)))
    : {}
  if (extraProblems !== undefined && extraProblems.length > 0) {
    const existing = Array.isArray(out["problems"]) ? out["problems"] : []
    out["problems"] = [...existing, ...extraProblems]
  }
  if (wrote !== undefined) out["wrote"] = wrote
  return pretty(out)
}

/** What a subcommand did once its verb answered: the file it wrote, and the problems whose errors exit 1. */
type After = {
  readonly wrote?: string | undefined
  readonly refused?: ReadonlyArray<Problem.Problem> | undefined
  readonly extraProblems?: ReadonlyArray<Problem.Problem> | undefined
}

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
  const fields: ReadonlyArray<FieldEntry> = Object.entries(params.fields)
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
    let at: string | undefined
    const body = Effect.gen(function*() {
      const { raw, reads } = yield* collectArgs(fields, given, (label) => {
        at = label
      })
      const sent = options.extra ? { ...raw, ...(yield* options.extra(given, raw)) } : raw
      const answer = yield* Effect.flatMap(decode(sent), run)
      at = reads[0]?.file
      const { wrote, refused, extraProblems } = options.after ? yield* options.after(answer, given, reads, sent) : {}
      const drop = ["png", ...(some(given["svg"]) === undefined ? [] : ["svg"])]
      yield* Console.log(formatAnswer(encode, answer, drop, wrote, extraProblems))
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
 * What the subcommands need beyond the verbs: files, path resolution, and stdio for `mcp`.
 * @stability unstable
 */
export type CliRequirements = Agent.Requirements | FileSystem.FileSystem | Path.Path | Stdio.Stdio

const writePicture = (
  answer: {
    readonly problems: ReadonlyArray<Problem.Problem>
    readonly png?: Uint8Array | undefined
    readonly svg?: string | undefined
  },
  svg: string | undefined,
  png: string | undefined
): Effect.Effect<After, PlatformError.PlatformError, FileSystem.FileSystem> =>
  Effect.gen(function*() {
    if (svg !== undefined && svg.trim() === "") {
      const p = Check.error("wrong-value", "", "--svg requires a non-empty file path")
      return { refused: [p], extraProblems: [p] }
    }
    if (png !== undefined && png.trim() === "") {
      const p = Check.error("wrong-value", "", "--png requires a non-empty file path")
      return { refused: [p], extraProblems: [p] }
    }
    const fs = yield* FileSystem.FileSystem
    if (svg !== undefined && answer.svg !== undefined) yield* fs.writeFileString(svg, answer.svg)
    else if (png !== undefined && answer.png !== undefined) yield* fs.writeFile(png, answer.png)
    else {
      if (svg === undefined && png === undefined) return {}
      const errs = undrawn(answer.problems)
      if (errs.some(Problem.isError)) return { refused: errs }
      const p = Check.error("unsupported", "", `no ${svg !== undefined ? "SVG" : "PNG"} was produced`)
      return { refused: [p], extraProblems: [p] }
    }
    return { wrote: svg ?? png }
  })

const parseVerbs = (raw: string): Effect.Effect<ReadonlyArray<Agent.Verb>, Problem.DiagramError> => {
  const names = raw.split(",").map((s) => s.trim()).filter((s) => s !== "")
  const bad = names.filter((x) => !Object.hasOwn(Agent.descriptions, x))
  if (names.length === 0 || bad.length > 0) {
    const allowed = Object.keys(Agent.descriptions).join(", ")
    const message = names.length === 0
      ? `--verbs cannot be empty; choose from: ${allowed}`
      : `unknown verb${bad.length === 1 ? "" : "s"}: ${bad.join(", ")}; choose from: ${allowed}`
    return Effect.fail(invalid([Check.error("wrong-value", "", message)]))
  }
  return Effect.succeed(names.filter((x): x is Agent.Verb => Object.hasOwn(Agent.descriptions, x)))
}

const UNSAFE_NAME = /[/\\]|\.\.|\0/

const writeSkill = (dir: string, served: ReadonlyArray<Diagram.Any>) =>
  Effect.gen(function*() {
    if (dir.trim() === "") {
      return yield* Effect.fail(
        invalid([Check.error("wrong-value", "", "--skill requires a non-empty directory path")])
      )
    }
    const bad = served.find((d) => d.name === "" || d.name === "." || d.name === ".." || UNSAFE_NAME.test(d.name))
    if (bad !== undefined) {
      return yield* Effect.fail(
        invalid([Check.error("wrong-value", "", `unsafe diagram name for skill file: ${bad.name}`)])
      )
    }
    const [fs, p] = [yield* FileSystem.FileSystem, yield* Path.Path]
    const root = p.resolve(dir)
    const prefix = root.endsWith(p.sep) ? root : `${root}${p.sep}`
    for (const [name, content] of Object.entries(Skill.toFiles(Agent.skill(served)))) {
      const target = p.resolve(root, name)
      if (!target.startsWith(prefix)) {
        return yield* Effect.fail(
          invalid([Check.error("wrong-value", "", `refusing to write outside skill directory: ${name}`)])
        )
      }
      yield* fs.makeDirectory(p.dirname(target), { recursive: true })
      yield* typeof content === "string" ? fs.writeFileString(target, content) : fs.writeFile(target, content)
    }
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
        ({ wrote, refused = [], extraProblems }) => ({
          wrote,
          extraProblems,
          refused: [...refused, ...answer.problems]
        })
      )
  })
  const draw = verb("draw", Agent.DrawParams, Agent.DrawResult, Agent.draw, {
    flags: {
      png: file("png", "Write the PNG to this file (by default, beside the diagram: a.mmd to a.png)"),
      svg: file("svg", "Write the SVG to this file, instead of a PNG")
    },
    extra: (given) =>
      Effect.succeed(
        some(given["svg"]) !== undefined ? { as: "svg" } : some(given["png"]) !== undefined ? { as: "png" } : {}
      ),
    after: (answer, given, [read], sent) => {
      const svg = some(given["svg"])
      const png = some(given["png"]) ??
        (svg === undefined && (sent["as"] ?? "png") === "png" ? beside(read) : undefined)
      const picture = {
        problems: answer.problems,
        png: answer._tag === "Png" ? answer.png : undefined,
        svg: answer._tag === "Svg" ? answer.svg : undefined
      }
      return writePicture(picture, svg, png)
    }
  })
  const edit = verb("edit", Agent.EditParams, Agent.EditResult, Agent.edit, {
    flags: { write: toggle("write", "Write the new diagram back to its file") },
    after: (answer, given, [read]) =>
      Effect.gen(function*() {
        if (!answer.ok) return { refused: answer.problems }
        const kept = (yield* Agent.Refs).get(answer.ref)
        return given["write"] === true && read !== undefined
          ? yield* writeBack(read, kept?.type, kept?.model, "edited")
          : {}
      })
  })
  const diff = verb("diff", Agent.DiffParams, Agent.DiffResult, Agent.diff, {
    flags: { png: file("png", "Write both sides, side by side, to this PNG file") },
    extra: (given) => Effect.succeed(some(given["png"]) !== undefined ? { as: "png" } : {}),
    after: (answer, given) => writePicture(answer, undefined, some(given["png"]))
  })
  const moves = verb("moves", Agent.MovesParams, Agent.MovesResult, Agent.moves)
  const mcp = Command.make(
    "mcp",
    { verbs: file("verbs", "The verbs to serve, comma-separated (default guide,check,draw,edit; diff and moves too)") },
    ({ verbs }) =>
      reported(Effect.gen(function*() {
        const chosen = Option.isSome(verbs) ? yield* parseVerbs(verbs.value) : undefined
        return yield* Layer.launch(Agent.mcpStdio({ verbs: chosen }))
      }))
  ).pipe(Command.withDescription("Serves the verbs over MCP on stdio, for an agent to add as a server."))
  const types = Command.make(
    "types",
    { skill: file("skill", "Write the Agent Skill (SKILL.md and a page per type) into this directory") },
    ({ skill }) =>
      reported(Effect.gen(function*() {
        const served = (yield* Diagram.Types).map(Served.typeOf)
        yield* Console.log(served.map((d) => `${d.name}: ${d.guide.use}`).join("\n"))
        if (Option.isSome(skill)) yield* writeSkill(skill.value, served)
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
