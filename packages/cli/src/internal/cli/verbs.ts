/**
 * The verbs as subcommands: a verb's Schema as arguments and flags, its answer as JSON on stdout, and what the CLI
 * adds (`check --fix`, `draw --png`, `edit --write`, `diff --png`); then `mcp` and `types`, which says on stderr what
 * the command can do here. A subcommand's failure is said in one line at its edge (`sayAt`).
 */
import * as Agent from "@effect-diagram/agent/Agent"
import * as Diagram from "@effect-diagram/core/Diagram"
import * as Patch from "@effect-diagram/doc/Patch"
import type * as Problem from "@effect-diagram/doc/Problem"
import * as Array from "effect/Array"
import * as Argument from "effect/cli/Argument"
import * as CliError from "effect/cli/CliError"
import * as Command from "effect/cli/Command"
import * as Flag from "effect/cli/Flag"
import * as Console from "effect/Console"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Path from "effect/Path"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import { collect, type FieldEntry, flagOf, formatAnswer, some } from "./args.ts"
import { capabilities, rows } from "./capabilities.ts"
import type { After, CliRequirements, Errors, Given, Read } from "./cliTypes.ts"
import { beside, writeBack, writePicture, writeSkill } from "./files.ts"
import { drawCached } from "./renderCache.ts"
import { invalid, refuse, said, sayAt, wrongValue } from "./said.ts"

interface VerbOptions<A> {
  readonly flags?: Readonly<Record<string, Flag.Flag<unknown>>>
  readonly extra?: (given: Given, raw: Given) => Effect.Effect<Given, never, Agent.Requirements>
  readonly after?: (
    answer: A,
    given: Given,
    reads: ReadonlyArray<Read>,
    sent: Given
  ) => Effect.Effect<After, Errors, CliRequirements>
  /** For a verb that takes several diagrams, each answered on its own: refuses files it cannot take together. */
  readonly together?: (
    files: ReadonlyArray<string>,
    given: Given
  ) => Effect.Effect<void, Problem.DiagramError, Path.Path>
}

/** The most diagrams drawn at once: each holds its drawing in memory. */
const AT_ONCE = 4

const isFiles = /*#__PURE__*/ Schema.is(/*#__PURE__*/ Schema.NonEmptyArray(Schema.String))

/** Several diagrams' failures as the one line the command says; one alone as it is. */
const sayAll = (failures: ReadonlyArray<CliError.UserError>): Effect.Effect<void, CliError.UserError> => {
  const [first, ...rest] = failures
  if (first === undefined) return Effect.void
  if (rest.length === 0) return Effect.fail(first)
  const userMessage = Array.join(Array.map(failures, (e) => said(e, undefined)), "; ")
  return Effect.fail(new CliError.UserError({ cause: first.cause, userMessage }))
}

/** A verb as a subcommand: its Schema's fields as arguments and flags, plus the CLI's own flags. */
const verb = <P, A>(
  name: Agent.Verb,
  params: Schema.Codec<P, unknown> & { readonly fields: Schema.Struct.Fields },
  result: Schema.Codec<A, unknown>,
  run: (params: P, given: Given) => Effect.Effect<A, never, Agent.Requirements>,
  options: VerbOptions<A> = {}
) => {
  const fields: ReadonlyArray<FieldEntry> = Record.toEntries(params.fields)
  const config: Record<string, Flag.Flag<unknown> | Argument.Argument<string | ReadonlyArray<string>>> = {
    ...options.flags
  }
  for (const [key, field] of fields) {
    const input = Argument.withDescription(Argument.String(key), "A diagram file: JSON, Mermaid or the line form")
    config[key] = field !== Agent.Input
      ? flagOf(key, field)
      : options.together === undefined
      ? input
      : Argument.variadic(input, { min: 1 })
  }
  if (Array.some(fields, ([, field]) => field === Agent.Input)) {
    config["type"] = Flag.optional(Flag.withDescription(Flag.String("type"), "A JSON model's type, when it names none"))
  }
  const decode = Schema.decodeUnknownEffect(Schema.toCodecJson(params))
  const encode = Schema.encodeEffect(Schema.toCodecJson(result))
  /** One diagram answered: the text to print, and whether the command then fails. */
  const one = Effect.fnUntraced(function*(given: Given) {
    const { raw, reads } = yield* collect(fields, given)
    const sent = options.extra ? { ...raw, ...(yield* options.extra(given, raw)) } : raw
    const answer = yield* Effect.flatMap(decode(sent), (params) => run(params, given)).pipe(sayAt(undefined))
    const at = reads[0]?.file
    const { wrote, refused, extraProblems } = options.after
      ? yield* options.after(answer, given, reads, sent).pipe(sayAt(at))
      : {}
    const drop = ["png", ...(some(given["svg"]) === undefined ? [] : ["svg"])]
    const text = yield* formatAnswer(encode, answer, drop, wrote, extraProblems).pipe(sayAt(at))
    return { text, ended: refuse(refused).pipe(sayAt(at)) }
  })
  const handler = Effect.fn(`effect-diagram/Cli/${name}`)(function*(given: Given) {
    const files = given["diagram"]
    if (options.together === undefined || !isFiles(files)) {
      const { text, ended } = yield* one(given)
      yield* Console.log(text)
      return yield* ended
    }
    yield* options.together(files, given).pipe(sayAt(undefined))
    const answers = yield* Effect.forEach(files, (diagram) => Effect.result(one({ ...given, diagram })), {
      concurrency: AT_ONCE
    })
    const failures: Array<CliError.UserError> = []
    for (const answer of answers) {
      if (Result.isFailure(answer)) {
        failures.push(answer.failure)
        continue
      }
      yield* Console.log(answer.success.text)
      const ended = yield* Effect.result(answer.success.ended)
      if (Result.isFailure(ended)) failures.push(ended.failure)
    }
    yield* sayAll(failures)
  })
  return Command.make(name, config, handler).pipe(Command.withDescription(Agent.descriptions[name]))
}

const file = (name: string, description: string) => Flag.optional(Flag.withDescription(Flag.String(name), description))
const toggle = (name: string, description: string) =>
  Flag.withDefault(Flag.withDescription(Flag.Boolean(name), description), false)

/** The most rounds `check --fix` applies fixes in: each round recomputes the problems after one change. */
const ROUNDS = 200

const isInput = /*#__PURE__*/ Schema.is(Agent.Input)

/**
 * Applies one non-removal problem fix per round, recomputing problems and positions after each change until none
 * changes the model; salvage's removals are never written back.
 */
const fixed = /*#__PURE__*/ Effect.fnUntraced(function*(input: unknown) {
  if (!isInput(input)) return input
  const checked = yield* Agent.check({ diagram: input, reply: "none" })
  const kept = checked.ref === undefined ? undefined : yield* (yield* Agent.Refs).get(checked.ref)
  if (kept === undefined) return input
  const d = Diagram.byName(yield* Diagram.Types, kept.type)
  if (Option.isNone(d)) return input
  const applyTo = Patch.applyUnchecked(d.value)
  const fixes = (model: unknown) =>
    Array.flatMap(
      Diagram.problems(d.value, model),
      (p) =>
        p.fix === undefined || (p.code === "dangling-ref" && Array.some(p.fix, (op) => op.op === "remove"))
          ? []
          : [p.fix]
    )
  let model = kept.model
  let changed = false
  for (let step = 0; step < ROUNDS; step++) {
    let next: unknown
    for (const fix of fixes(model)) {
      const r = applyTo(model, fix)
      if (Result.isSuccess(r) && !Patch.same(r.success, model)) {
        next = r.success
        break
      }
    }
    if (next === undefined) break
    model = next
    changed = true
  }
  return changed ? { type: kept.type, model } : input
})

const check = () =>
  verb("check", Agent.CheckParams, Agent.CheckResult, Agent.check, {
    flags: { fix: toggle("fix", "Apply each problem's fix and write the diagram back to its file") },
    // The fixed diagram is what is checked: the reply lists what no fix changed, with the salvage agents draw.
    extra: (given, raw) =>
      given["fix"] === true ? Effect.map(fixed(raw["diagram"]), (diagram) => ({ diagram })) : Effect.succeed({}),
    after: (answer, given, [read], { diagram }) =>
      Effect.map(
        given["fix"] === true && read !== undefined && diagram !== read.input && Predicate.isObject(diagram)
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

/** `Agent.draw`'s answers, told apart by tag. */
const { $is: isDrawn } = /*#__PURE__*/ Data.taggedEnum<Agent.DrawResult>()
/** Whether a drawing was answered as PNG bytes. */
const isPng = /*#__PURE__*/ isDrawn("Png")
/** Whether a drawing was answered as SVG text. */
const isSvg = /*#__PURE__*/ isDrawn("Svg")

/** `Agent.draw`, through the host's kept pictures as `--cache-dir` and `--no-cache` say. */
const drawn = (params: Agent.DrawParams, given: Given) =>
  drawCached({ params, dir: Option.fromUndefinedOr(some(given["cacheDir"])) }, given["cache"] !== false)

/** Several diagrams drawn together each write a file of their own: no flag names it, and no two share one. */
const drawnTogether = /*#__PURE__*/ Effect.fnUntraced(function*(files: ReadonlyArray<string>, given: Given) {
  if (files.length === 1) return
  const flag = Array.findFirst(["svg", "png"], (name) => some(given[name]) !== undefined)
  if (Option.isSome(flag)) {
    const why = `--${flag.value} names one file, and ${files.length} diagrams are given`
    return yield* invalid([wrongValue(`${why}: leave it out to write each PNG beside its diagram`)])
  }
  if ((some(given["as"]) ?? "png") !== "png") return
  const path = yield* Path.Path
  const taken = new Map<string, string>()
  for (const file of files) {
    const png = path.resolve(beside(path, file, ".png"))
    const other = taken.get(png)
    if (other !== undefined) return yield* invalid([wrongValue(`${other} and ${file} would both write ${png}`)])
    taken.set(png, file)
  }
})

const draw = () =>
  verb("draw", Agent.DrawParams, Agent.DrawResult, drawn, {
    together: drawnTogether,
    flags: {
      cacheDir: Flag.optional(Flag.withDescription(
        Flag.Directory("cache-dir"),
        "Keep each picture in this folder, and answer from it when nothing it is drawn from changed (none by " +
          "default, or ED_CACHE_DIR's; never under a config file that fills a slot)"
      )),
      cache: Flag.withDefault(
        Flag.withDescription(Flag.Boolean("cache"), "Use the folder of kept pictures; --no-cache draws afresh"),
        true
      ),
      png: file("png", "Write the PNG to this file (by default, beside the diagram: a.mmd to a.png)"),
      svg: file("svg", "Write the SVG to this file, instead of a PNG")
    },
    extra: (given) =>
      Effect.succeed(
        some(given["svg"]) !== undefined ? { as: "svg" } : some(given["png"]) !== undefined ? { as: "png" } : {}
      ),
    after: (answer, given, [read], sent) =>
      Effect.gen(function*() {
        const svg = some(given["svg"])
        const png = some(given["png"]) ?? (svg === undefined && (sent["as"] ?? "png") === "png" && read !== undefined
          ? beside(yield* Path.Path, read.file, ".png")
          : undefined)
        const picture = {
          problems: answer.problems,
          png: isPng(answer) ? answer.png : undefined,
          svg: isSvg(answer) ? answer.svg : undefined
        }
        return yield* writePicture(picture, svg, png)
      })
  })

const edit = () =>
  verb("edit", Agent.EditParams, Agent.EditResult, Agent.edit, {
    flags: { write: toggle("write", "Write the new diagram back to its file") },
    after: (answer, given, [read]) =>
      Effect.gen(function*() {
        if (!answer.ok) return { refused: answer.problems }
        const kept = yield* (yield* Agent.Refs).get(answer.ref)
        return given["write"] === true && read !== undefined
          ? yield* writeBack(read, kept?.type, kept?.model, "edited")
          : {}
      })
  })

const diff = () =>
  verb("diff", Agent.DiffParams, Agent.DiffResult, Agent.diff, {
    flags: { png: file("png", "Write both sides, side by side, to this PNG file") },
    extra: (given) => Effect.succeed(some(given["png"]) !== undefined ? { as: "png" } : {}),
    after: (answer, given) => writePicture(answer, undefined, some(given["png"]))
  })

/** One subcommand a verb, in the order the help lists them. */
export const verbs = () => [
  verb("guide", Agent.GuideParams, Agent.GuideResult, Agent.guide),
  check(),
  draw(),
  edit(),
  diff(),
  verb("moves", Agent.MovesParams, Agent.MovesResult, Agent.moves)
]

const isVerb = (name: string): name is Agent.Verb =>
  Array.some(Record.keys(Agent.descriptions), (verb) => verb === name)

const parseVerbs = (raw: string): Effect.Effect<ReadonlyArray<Agent.Verb>, Problem.DiagramError> => {
  const names = Array.filter(Array.map(String.split(raw, ","), String.trim), String.isNonEmpty)
  const bad = Array.filter(names, (name) => !isVerb(name))
  if (names.length === 0 || bad.length > 0) {
    const allowed = Array.join(Record.keys(Agent.descriptions), ", ")
    const message = names.length === 0
      ? `--verbs cannot be empty; choose from: ${allowed}`
      : `unknown verb${bad.length === 1 ? "" : "s"}: ${Array.join(bad, ", ")}; choose from: ${allowed}`
    return Effect.fail(invalid([wrongValue(message)]))
  }
  return Effect.succeed(Array.filter(names, isVerb))
}

/** `mcp`: the verbs over MCP on stdio. */
export const mcp = () =>
  Command.make(
    "mcp",
    {
      verbs: file(
        "verbs",
        "The verbs to serve, comma-separated (default guide,check,draw,edit; diff, moves, cast, film_plan, " +
          "film_sheet and animate too)"
      )
    },
    Effect.fn("effect-diagram/Cli/mcp")(function*({ verbs }) {
      const chosen = Option.getOrUndefined(yield* Effect.transposeOption(Option.map(verbs, parseVerbs)))
      return yield* Layer.launch(Agent.mcpStdio({ verbs: chosen }))
    }, sayAt(undefined))
  ).pipe(Command.withDescription("Serves the verbs over MCP on stdio, for an agent to add as a server."))

/**
 * `types`: the types served on stdout, a line each, and the Agent Skills for them, the one for diagrams and the one for
 * films; then, on stderr, what the command can do here, so the list stays the answer a script reads.
 */
export const types = () =>
  Command.make(
    "types",
    {
      skill: file("skill", "Write the Agent Skill (SKILL.md and a page per type) into this directory"),
      motion: file(
        "motion-skill",
        "Write the motion skill (SKILL.md, the film's JSON Schema and a page per character) into this directory"
      )
    },
    Effect.fn("effect-diagram/Cli/types")(function*({ skill, motion }) {
      const served = Array.map(yield* Diagram.Types, Diagram.typeOf)
      yield* Console.log(Array.join(Array.map(served, (d) => `${d.name}: ${d.guide.use}`), "\n"))
      if (Option.isSome(skill)) yield* writeSkill(skill.value, served, Agent.skill, "--skill")
      if (Option.isSome(motion)) yield* writeSkill(motion.value, served, Agent.motionSkill, "--motion-skill")
      yield* Console.error(`\n${Array.join(rows(yield* capabilities), "\n")}`)
    }, sayAt(undefined))
  ).pipe(
    Command.withDescription(
      "Lists the types served, and writes the Agent Skills for them; then says on stderr what the command can do here."
    )
  )
