/**
 * Files in and out. A diagram file is read as a verb's input, in the form it is written back in (JSON, the line form
 * or Mermaid). Every file the command writes is written whole or not at all: staged in a folder beside it, given the
 * mode of what it replaces, then renamed over it, so a failed write never leaves half a file.
 */
import * as Agent from "@effect-diagram/agent/Agent"
import * as Diagram from "@effect-diagram/core/Diagram"
import * as Mermaid from "@effect-diagram/core/Mermaid"
import * as Data from "@effect-diagram/doc/Data"
import * as Problem from "@effect-diagram/doc/Problem"
import * as Skill from "effect/ai/Skill"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Formatter from "effect/Formatter"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as Path from "effect/Path"
import * as PlatformError from "effect/PlatformError"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import type { After, Read } from "./cliTypes.ts"
import { isBadArgument, wrong, wrongValue } from "./said.ts"

/** JSON text to a value. */
export const parse = /*#__PURE__*/ Schema.decodeUnknownEffect(/*#__PURE__*/ Schema.fromJsonString(Schema.Unknown))
/** A value as JSON text, two spaces deep. */
export const pretty = /*#__PURE__*/ Schema.encodeEffect(
  /*#__PURE__*/ Schema.fromJsonString(Schema.Unknown, { space: 2 })
)

/** How wide a line of a printed answer may be, its comma with it. */
const LINE = 110

/**
 * An answer's JSON to print: a value that fits its line stays on it, and a larger one opens, two spaces deep. A JSON
 * Schema so printed is a third shorter than one with a line for each name, and reads as it is written.
 */
export const folded = (value: unknown): string => {
  /** A value whose line starts `deep` spaces in, after a name of `before` characters. */
  const at = (v: unknown, deep: number, before: number): string => {
    const flat = Formatter.formatJson(v)
    if (!(Array.isArray(v) || Predicate.isObject(v)) || deep + before + flat.length < LINE) return flat
    const pad = String.repeat(" ", deep + 2)
    const inside = Array.isArray(v)
      ? Array.map(v, (item) => pad + at(item, deep + 2, 0))
      : Array.map(
        Array.filter(Record.toEntries(v), ([, item]) => item !== undefined),
        ([key, item]) => `${pad}${Formatter.formatJson(key)}: ${at(item, deep + 2, key.length + 4)}`
      )
    const [open, close] = Array.isArray(v) ? "[]" : "{}"
    return `${open}\n${Array.join(inside, ",\n")}\n${String.repeat(" ", deep)}${close}`
  }
  return at(value, 0, 0)
}

/** The keys in data that its Schema does not have, a warning at each: reading the data passes over them. */
export const strangeKeys = <M, E>(schema: Schema.Codec<M, E>, data: unknown): ReadonlyArray<Problem.Problem> =>
  Array.filter(Data.problems(schema, data).problems, (p) => p.code === "unknown-field")

/** Whether text is JSON rather than Mermaid or the line form. */
export const isJsonText = (text: string): boolean => /^\s*[[{]/.test(text)

/** Whether a problem is at a key of the model itself, not at one further in: its pointer has one name. */
const isAtTop = ({ at }: Problem.Problem): boolean => String.split(at, "/").length === 2

/**
 * The served type a bare model is written for, told by its keys and not by its faults: the type that knows the most of
 * the model's own keys, then of those further in. Of types that know the same, the one with the fewest errors, then the
 * fewest problems of any kind, and the first served on a tie.
 */
const bestFit = (served: ReadonlyArray<Diagram.Any>, json: unknown): string =>
  Option.match(
    Array.head(
      Array.sort(
        Array.map(served, (d) => {
          const problems = Diagram.problems(d, json)
          const unknown = Array.filter(problems, (p) => p.code === "unknown-field")
          return {
            d,
            top: Array.countBy(unknown, isAtTop),
            unknown: unknown.length,
            errors: Array.countBy(problems, Problem.isError),
            all: problems.length
          }
        }),
        Order.Struct({ top: Order.Number, unknown: Order.Number, errors: Order.Number, all: Order.Number })
      )
    ),
    { onNone: () => "", onSome: ({ d }) => d.name }
  )

/** A diagram file as a verb's input: Mermaid, the line form (when its type reads it), or JSON. */
export const readDiagram = /*#__PURE__*/ Effect.fn("effect-diagram/Cli/readDiagram")(function*(
  file: string,
  type: string | undefined
) {
  const text = yield* (yield* FileSystem.FileSystem).readFileString(file)
  if (!isJsonText(text)) return { file, input: text, form: (yield* Agent.classify(text)).form } satisfies Read
  const json = yield* parse(text)
  if (Predicate.isObject(json) && Predicate.isString(json["type"]) && "model" in json) {
    return { file, input: { type: json["type"], model: json["model"] }, form: "wrapped" } satisfies Read
  }
  return {
    file,
    input: { type: type ?? bestFit(Array.map(yield* Diagram.Types, Diagram.typeOf), json), model: json },
    form: "json"
  } satisfies Read
})

/**
 * A file beside `file`, of the same name with `ext`: `a.mmd` to `a.png`. A dotfile keeps its name, and a file that is
 * itself `ext` is never the answer: `a.png` gives `a.out.png`.
 */
export const beside = (path: Path.Path, file: string, ext: string): string => {
  const { dir, name, ext: own } = path.parse(file)
  return path.format({ dir, name: String.toLowerCase(own) === ext ? `${name}.out` : name, ext })
}

/** A failure to write anything for `target` is said as one about `target`, the file the user named. */
const about = (target: string) => (e: PlatformError.PlatformError): PlatformError.PlatformError =>
  isBadArgument(e.reason)
    ? e
    : PlatformError.systemError({
      _tag: e.reason._tag,
      module: "FileSystem",
      method: "writeFile",
      pathOrDescriptor: target,
      description: e.reason.description,
      cause: e
    })

/**
 * Writes `target` whole or not at all: `write` fills a path in a folder beside it, which takes the mode of what it
 * replaces and is renamed over it. A `folder` it replaces is moved aside first, since a folder can't be renamed over,
 * and goes with the staging folder, or comes back if the new one can't take its place; a file is never renamed over a
 * folder, or a folder over a file.
 */
export const writeAtomic = /*#__PURE__*/ Effect.fn("effect-diagram/Cli/writeAtomic")(
  function*<E, R>(target: string, write: (staged: string) => Effect.Effect<void, E, R>, folder = false) {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const staging = yield* fs.makeTempDirectoryScoped({ directory: path.dirname(target), prefix: ".effect-diagram-" })
    const staged = path.join(staging, path.basename(target))
    yield* write(staged)
    const old = yield* fs.stat(target).pipe(
      Effect.asSome,
      Effect.catchReason("PlatformError", "NotFound", () => Effect.succeedNone)
    )
    if (Option.isSome(old) && (old.value.type === "Directory") === folder) {
      yield* fs.chmod(staged, old.value.mode & 0o7777)
      if (folder) {
        const aside = path.join(staging, ".replaced")
        yield* fs.rename(target, aside)
        return yield* fs.rename(staged, target).pipe(Effect.tapError(() => Effect.ignore(fs.rename(aside, target))))
      }
    }
    yield* fs.rename(staged, target)
  },
  Effect.scoped,
  (effect, target) => Effect.mapError(effect, (e) => (PlatformError.isPlatformError(e) ? about(target)(e) : e))
)

/** Text or bytes written whole or not at all. */
export const writeFile = (target: string, data: string | Uint8Array) =>
  writeAtomic(target, (staged) =>
    Effect.flatMap(
      FileSystem.FileSystem,
      (fs) => (Predicate.isString(data) ? fs.writeFileString(staged, data) : fs.writeFile(staged, data))
    ))

const formatBack = /*#__PURE__*/ Effect.fnUntraced(function*(
  read: Read,
  d: Diagram.Any,
  type: string | undefined,
  model: unknown
) {
  if (read.form === "json" || read.form === "wrapped") {
    return { text: `${yield* pretty(read.form === "json" ? model : { type, model })}\n` }
  }
  if (read.form === "lines") return { text: Data.printLines(d)(model) }
  const codec = Array.findFirst(
    yield* Diagram.Types,
    (t) => (Diagram.isDiagram(t) || t.diagram !== d ? Option.none() : Option.some(t))
  )
  if (Option.isNone(codec)) return { form: "Mermaid", why: `no Mermaid writer for ${d.name} is served` }
  const decoded = Schema.decodeUnknownResult(d.schema)(model)
  if (Result.isFailure(decoded)) return { form: "Mermaid", why: decoded.failure.message }
  const written = Mermaid.write(codec.value)(decoded.success)
  const err = Array.findFirst(written.problems, Problem.isError)
  return Option.match(err, {
    onNone: () => ({ text: written.text }),
    onSome: (e) => ({ form: "Mermaid", why: e.message })
  })
})

/**
 * A diagram (its JSON form) written back to its file in the file's own form, never another: where Mermaid's writer or
 * the line form's printer can't hold it, nothing is written, and the refusal says which form and why, as an error.
 */
export const writeBack = /*#__PURE__*/ Effect.fn("effect-diagram/Cli/writeBack")(function*(
  read: Read,
  type: string | undefined,
  model: unknown,
  what: "fixed" | "edited"
) {
  const d = type === undefined ? Option.none() : Diagram.byName(yield* Diagram.Types, type)
  if (Option.isNone(d) || model === undefined) return {} satisfies After
  const out = yield* formatBack(read, d.value, type, model)
  if ("why" in out) {
    const message = `not written: the file is ${out.form}, which can't hold the ${what} diagram: ${out.why}`
    const problem = Problem.make("unsupported", "", message, { severity: "error" })
    return { refused: [problem], extraProblems: [problem] } satisfies After
  }
  yield* writeFile(read.file, out.text)
  return { wrote: read.file } satisfies After
})

/** A picture asked for and not drawn: the warning that says why, as an error. */
const undrawn = (problems: ReadonlyArray<Problem.Problem>) =>
  Array.map(problems, (p) => (p.code === "unsupported" ? { ...p, severity: "error" as const } : p))

/** A drawn picture written to the file a flag names: the SVG to `svg`, else the PNG to `png`. */
export const writePicture = /*#__PURE__*/ Effect.fn("effect-diagram/Cli/writePicture")(function*(
  answer: {
    readonly problems: ReadonlyArray<Problem.Problem>
    readonly png?: Uint8Array | undefined
    readonly svg?: string | undefined
  },
  svg: string | undefined,
  png: string | undefined
) {
  if (svg !== undefined && !String.hasNonWhitespace(svg)) {
    const p = wrongValue("--svg requires a non-empty file path")
    return { refused: [p], extraProblems: [p] } satisfies After
  }
  if (png !== undefined && !String.hasNonWhitespace(png)) {
    const p = wrongValue("--png requires a non-empty file path")
    return { refused: [p], extraProblems: [p] } satisfies After
  }
  if (svg !== undefined && answer.svg !== undefined) yield* writeFile(svg, answer.svg)
  else if (png !== undefined && answer.png !== undefined) yield* writeFile(png, answer.png)
  else {
    if (svg === undefined && png === undefined) return {} satisfies After
    const errs = undrawn(answer.problems)
    if (Array.some(errs, Problem.isError)) return { refused: errs } satisfies After
    const p = Problem.make("unsupported", "", `no ${svg !== undefined ? "SVG" : "PNG"} was produced`, {
      severity: "error"
    })
    return { refused: [p], extraProblems: [p] } satisfies After
  }
  return { wrote: svg ?? png } satisfies After
})

const UNSAFE_NAME = /[/\\]|\.\.|\0/

/**
 * An Agent Skill for the served types (`Agent.skill`'s, or `Agent.motionSkill`'s), SKILL.md and a file a type, written
 * into `dir`, never outside it; `flag` names where `dir` came from.
 */
export const writeSkill = /*#__PURE__*/ Effect.fn("effect-diagram/Cli/writeSkill")(function*(
  dir: string,
  served: ReadonlyArray<Diagram.Any>,
  skillOf: (served: ReadonlyArray<Diagram.Any>) => Skill.Skill,
  flag: string
) {
  if (!String.hasNonWhitespace(dir)) return yield* wrong(`${flag} requires a non-empty directory path`)
  const bad = Array.findFirst(
    served,
    (d) => d.name === "" || d.name === "." || d.name === ".." || UNSAFE_NAME.test(d.name)
  )
  if (Option.isSome(bad)) return yield* wrong(`unsafe diagram name for skill file: ${bad.value.name}`)
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const root = path.resolve(dir)
  for (const [name, content] of Record.toEntries(Skill.toFiles(skillOf(served)))) {
    const target = path.resolveWithin(root, name)
    if (Option.isNone(target)) return yield* wrong(`refusing to write outside skill directory: ${name}`)
    yield* fs.makeDirectory(path.dirname(target.value), { recursive: true })
    yield* writeFile(target.value, content)
  }
})
