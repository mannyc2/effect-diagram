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
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Path from "effect/Path"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import { collect, type FieldEntry, flagOf, printed, some } from "./args.ts"
import { capabilities, rows } from "./capabilities.ts"
import type { After, CliRequirements, Errors, Given, Read } from "./cliTypes.ts"
import { beside, writeBack, writePicture, writeSkill } from "./files.ts"
import { drawCached } from "./renderCache.ts"
import { refuse, said, sayAt, wrong } from "./said.ts"

interface VerbOptions<P, A> {
  readonly flags?: Readonly<Record<string, Flag.Flag<unknown>>>
  readonly extra?: (given: Given, raw: Given) => Effect.Effect<Given, never, Agent.Requirements>
  /** What answers the request in the verb's place: `draw`, through the host's kept pictures. */
  readonly run?: (params: P, given: Given) => Effect.Effect<A, never, Agent.Requirements>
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
const sayAll = ([first, ...rest]: Array.NonEmptyReadonlyArray<CliError.UserError>): CliError.UserError => {
  if (rest.length === 0) return first
  const userMessage = Array.join(Array.map([first, ...rest], (e) => said(e, undefined)), "; ")
  return new CliError.UserError({ cause: first.cause, userMessage })
}

/** A diagram file as an argument, or several. */
const diagramAt = (key: string, several: boolean): Argument.Argument<string | ReadonlyArray<string>> => {
  const file = Argument.withDescription(Argument.String(key), "A diagram file: JSON, Mermaid or the line form")
  return several ? Argument.variadic(file, { min: 1 }) : file
}

/** A verb as a subcommand: its request's fields as arguments and flags, plus the CLI's own flags. */
const verb = <
  P extends Agent.Request,
  A extends Schema.Codec<unknown, unknown>,
  R extends Agent.Requirements
>(
  self: Agent.VerbOf<Agent.Verb, P, A, R>,
  { after, extra, flags, run = self, together }: VerbOptions<P["Type"], A["Type"]> = {}
) => {
  const fields: ReadonlyArray<FieldEntry> = Record.toEntries(self.params.fields)
  const takesDiagram = Array.some(fields, ([, field]) => field === Agent.Input)
  const config = {
    ...flags,
    ...Record.fromEntries(
      Array.map(
        fields,
        ([key, field]) =>
          [key, field === Agent.Input ? diagramAt(key, together !== undefined) : flagOf(key, field)] as const
      )
    ),
    ...(takesDiagram && { type: file("type", "A JSON model's type, when it names none") })
  }
  const decode = Schema.decodeUnknownEffect(Schema.toCodecJson(self.params))
  /** One request answered: the text to print, and whether the command then fails. */
  const one = Effect.fnUntraced(function*(given: Given) {
    const { raw, reads } = yield* collect(fields, given)
    const sent = extra ? { ...raw, ...(yield* extra(given, raw)) } : raw
    const answer = yield* Effect.flatMap(decode(sent), (params) => run(params, given)).pipe(sayAt(undefined))
    const at = reads[0]?.file
    const done: After = after ? yield* after(answer, given, reads, sent).pipe(sayAt(at)) : {}
    const { json } = yield* Effect.fromResult(self.sent(answer)).pipe(sayAt(at))
    // The SVG a flag sends to a file is not printed too.
    const text = yield* printed(some(given["svg"]) === undefined ? json : Record.remove(json, "svg"), done).pipe(
      sayAt(at)
    )
    return { text, ended: refuse(done.refused).pipe(sayAt(at)) }
  })
  const handler = Effect.fn(`effect-diagram/Cli/${self.verb}`)(function*(given: Given) {
    const files = given["diagram"]
    const several = together !== undefined && isFiles(files)
    if (several) yield* together(files, given).pipe(sayAt(undefined))
    const asked = several ? Array.map(files, (diagram) => ({ ...given, diagram })) : [given]
    const answers = yield* Effect.forEach(asked, (request) => Effect.result(one(request)), { concurrency: AT_ONCE })
    // Each answer is printed in its turn, whatever the others came to.
    yield* Effect.validate(
      answers,
      (answer) =>
        Effect.flatMap(Effect.fromResult(answer), ({ ended, text }) => Effect.andThen(Console.log(text), ended)),
      {
        discard: true
      }
    ).pipe(Effect.mapError(sayAll))
  })
  return Command.make(self.verb, config, handler).pipe(Command.withDescription(self.description))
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
  const read = yield* Effect.option(Agent.read(input))
  if (Option.isNone(read)) return input
  const { diagram } = read.value
  const applyTo = Patch.applyUnchecked(diagram)
  /** The model after the first fix that changes it. */
  const step = (model: unknown) =>
    Array.findFirst(
      Diagram.problems(diagram, model),
      ({ code, fix }) =>
        fix === undefined || (code === "dangling-ref" && Array.some(fix, (op) => op.op === "remove"))
          ? Option.none()
          : Option.filter(Result.getSuccess(applyTo(model, fix)), (next) => !Patch.same(next, model))
    )
  let { model } = read.value
  for (let round = 0; round < ROUNDS; round++) {
    const next = step(model)
    if (Option.isNone(next)) break
    model = next.value
  }
  return model === read.value.model ? input : { type: diagram.name, model }
})

const check = () =>
  verb(Agent.check, {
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

/** `Agent.draw`, through the host's kept pictures as `--cache-dir` and `--no-cache` say. */
const drawn = (params: Agent.DrawParams, given: Given) =>
  drawCached({ params, dir: Option.fromUndefinedOr(some(given["cacheDir"])) }, given["cache"] !== false)

/** Several diagrams drawn together each write a file of their own: no flag names it, and no two share one. */
const drawnTogether = /*#__PURE__*/ Effect.fnUntraced(function*(files: ReadonlyArray<string>, given: Given) {
  if (files.length === 1) return
  const flag = Array.findFirst(["svg", "png"], (name) => some(given[name]) !== undefined)
  if (Option.isSome(flag)) {
    const why = `--${flag.value} names one file, and ${files.length} diagrams are given`
    return yield* wrong(`${why}: leave it out to write each PNG beside its diagram`)
  }
  if ((some(given["as"]) ?? "png") !== "png") return
  const path = yield* Path.Path
  const taken = new Map<string, string>()
  for (const file of files) {
    const png = path.resolve(beside(path, file, ".png"))
    const other = taken.get(png)
    if (other !== undefined) return yield* wrong(`${other} and ${file} would both write ${png}`)
    taken.set(png, file)
  }
})

const draw = () =>
  verb(Agent.draw, {
    run: drawn,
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
        return yield* writePicture(answer, svg, png)
      })
  })

const edit = () =>
  verb(Agent.edit, {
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
  verb(Agent.diff, {
    flags: { png: file("png", "Write both sides, side by side, to this PNG file") },
    extra: (given) => Effect.succeed(some(given["png"]) !== undefined ? { as: "png" } : {}),
    after: (answer, given) => writePicture(answer, undefined, some(given["png"]))
  })

/** One subcommand a verb, in the order the help lists them. */
export const verbs = () => [
  verb(Agent.guide),
  check(),
  draw(),
  edit(),
  diff(),
  verb(Agent.moves)
]

const names = /*#__PURE__*/ Record.keys(Agent.descriptions)
const isVerb = (name: string): name is Agent.Verb => Array.some(names, (verb) => verb === name)

const parseVerbs = (raw: string): Effect.Effect<ReadonlyArray<Agent.Verb>, Problem.DiagramError> => {
  const asked = Array.filter(Array.map(String.split(raw, ","), String.trim), String.isNonEmpty)
  const bad = Array.filter(asked, (name) => !isVerb(name))
  if (asked.length === 0 || bad.length > 0) {
    const allowed = Array.join(names, ", ")
    const message = asked.length === 0
      ? `--verbs cannot be empty; choose from: ${allowed}`
      : `unknown verb${bad.length === 1 ? "" : "s"}: ${Array.join(bad, ", ")}; choose from: ${allowed}`
    return Effect.fail(wrong(message))
  }
  return Effect.succeed(Array.filter(asked, isVerb))
}

/** `mcp`: the verbs over MCP on stdio. */
export const mcp = () =>
  Command.make(
    "mcp",
    {
      verbs: file(
        "verbs",
        `The verbs to serve, comma-separated (default ${Array.join(Agent.mcpVerbs, ",")}; ` +
          `${Array.join(Array.difference(names, Agent.mcpVerbs), ", ")} too)`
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
