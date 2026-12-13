/**
 * Files in and out. A diagram file is read as a verb's input, in the form it is written back in (JSON, the line form
 * or Mermaid). Every file the command writes is written whole or not at all: staged in a folder beside it, given the
 * mode of what it replaces, then renamed over it (shopify's `upsertAtomic`), so a failed write never leaves half a file.
 */
import * as Diagram from "@effect-diagram/core/Diagram"
import * as Mermaid from "@effect-diagram/core/Mermaid"
import * as Data from "@effect-diagram/doc/Data"
import * as Problem from "@effect-diagram/doc/Problem"
import * as Skill from "effect/ai/Skill"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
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
import { invalid, wrongValue } from "./said.ts"

/** JSON text to a value. */
export const parse = /*#__PURE__*/ Schema.decodeUnknownEffect(/*#__PURE__*/ Schema.fromJsonString(Schema.Unknown))
/** A value as JSON text, two spaces deep. */
export const pretty = /*#__PURE__*/ Schema.encodeEffect(
  /*#__PURE__*/ Schema.fromJsonString(Schema.Unknown, { space: 2 })
)

/** Whether text is JSON rather than Mermaid or the line form. */
export const isJsonText = (text: string): boolean => /^\s*[[{]/.test(text)

/** The type a line-form text names: the first word of its first line that is neither blank nor a `#` comment. */
const headOf = (text: string): Option.Option<string> =>
  Array.findFirst(String.split(text, /\r\n?|\n/), (raw) => {
    const line = String.trim(raw)
    return line === "" || String.startsWith(line, "#") ? Option.none() : Option.fromNullishOr(/^[\w-]+/.exec(line)?.[0])
  })

/** The served type a bare model fits best: the fewest errors, the first served on a tie. */
const bestFit = (served: ReadonlyArray<Diagram.Any>, json: unknown): string =>
  Option.match(
    Array.head(
      Array.sort(
        Array.map(served, (d) => ({ d, n: Array.countBy(Diagram.problems(d, json), Problem.isError) })),
        Order.mapInput(Order.Number, (x: { readonly n: number }) => x.n)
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
  const served = Array.map(yield* Diagram.Types, Diagram.typeOf)
  if (!isJsonText(text)) {
    const d = Option.flatMap(headOf(text), (name) => Array.findFirst(served, (t) => t.name === name))
    const lines = Option.isSome(d) && Result.isSuccess(Data.parse(d.value, "lines")(text))
    return { file, input: text, form: lines ? "lines" : "mermaid" } satisfies Read
  }
  const json = yield* parse(text)
  if (Predicate.isObject(json) && Predicate.isString(json["type"]) && "model" in json) {
    return { file, input: { type: json["type"], model: json["model"] }, form: "wrapped" } satisfies Read
  }
  return { file, input: { type: type ?? bestFit(served, json), model: json }, form: "json" } satisfies Read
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
  e.reason._tag === "BadArgument"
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
    const [fs, path] = [yield* FileSystem.FileSystem, yield* Path.Path]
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
  const d = Array.findFirst(Array.map(yield* Diagram.Types, Diagram.typeOf), (t) => t.name === type)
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
  if (!String.hasNonWhitespace(dir)) return yield* invalid([wrongValue(`${flag} requires a non-empty directory path`)])
  const bad = Array.findFirst(
    served,
    (d) => d.name === "" || d.name === "." || d.name === ".." || UNSAFE_NAME.test(d.name)
  )
  if (Option.isSome(bad)) return yield* invalid([wrongValue(`unsafe diagram name for skill file: ${bad.value.name}`)])
  const [fs, path] = [yield* FileSystem.FileSystem, yield* Path.Path]
  const root = path.resolve(dir)
  for (const [name, content] of Record.toEntries(Skill.toFiles(skillOf(served)))) {
    const target = path.resolveWithin(root, name)
    if (Option.isNone(target)) return yield* invalid([wrongValue(`refusing to write outside skill directory: ${name}`)])
    yield* fs.makeDirectory(path.dirname(target.value), { recursive: true })
    yield* writeFile(target.value, content)
  }
})
