/**
 * The data formats' one constructor. A language that writes plain data, keys and values in lists and records,
 * reads any type through the type's own Schema, at no cost per type. So a data format comes down to what is its
 * language's own: how a text becomes a value, where each key is written, and how a value is written back. The
 * rest is the same for every language, and it is here once: decoding through the Schema, a problem at the key it
 * names, finding the type, and writing back through the Schema.
 *
 * Nothing in this file names a language, and each language is a module of its own that imports only its own
 * parser, so a page that reads JSON loads no YAML. `test/formats.test.ts` holds both. A data language from
 * outside the library is the same call to `make`.
 *
 * A data format reads with the `Types` its caller provides, so the types a page reads are the page's to choose,
 * every one or only its own, and a format holds no table.
 *
 * A diagram written as data may carry a look beside its model's own keys, under `look`: what a figure adds to its
 * type, decoded strictly by the type's `Figure.lookOf`, so a misspelt key fails with the names listed. Its diagram's
 * type is then the figure's, `Figure.toType`, so `Format.render` draws it as `Figure.make(module, look)` draws it,
 * and its reader writes the model back beside the look as the text wrote it.
 *
 * @since 0.1.0
 */
import { Effect, Option, Predicate, Result, Schema, SchemaIssue } from "effect"
import * as Figure from "../draw/Figure.ts"
import type * as Format from "../draw/Format.ts"
import type * as Type from "../draw/Type.ts"
import type * as Look from "../model/Look.ts"
import * as Problem from "../model/Problem.ts"
import * as Reader from "../internal/model/Reader.ts"
import { Types } from "../types/Types.ts"
import type * as Locate from "../internal/formats/Locate.ts"

/**
 * What a language that writes plain data gives: the only parts of a data format that differ between languages.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Language<Name extends string = string> = Readonly<{
  /** The format's name, as a source, a file or a fence names it. */
  name: Name
  /** The language's name in a sentence, for its problems. */
  title: string
  /** The extensions that name a file in it, the first the one a file is given. */
  extensions: ReadonlyArray<string>
  /** Whether a text that names no format is in this language. */
  recognizes: (text: string) => boolean
  /** The text as a plain value, or the parser's message, which may end "at line 3, column 7". */
  parse: (text: string) => Result.Result<unknown, string>
  /** For one text, the offset where a path, or the nearest part of it the text holds, is written. */
  locate: (text: string) => (path: Locate.Path) => number | undefined
  /** A plain value as a text in the language, or why the language can't hold it. */
  write: (value: unknown) => Result.Result<string, string>
}>

/**
 * A data format: its language, a `Format.Format` that reads with the caller's `Types`, and a typed reader for a
 * caller that knows the type. It reads a text as the type a caller names, or a fence's first word names, or the
 * only type read here, or the one type whose Schema the value fits.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Data<Name extends string = string> = Language<Name> & Format.Format<Types> & Readonly<{
  /** The typed way in: `Yaml.reader("pie", Pie.Model).decode(text)`. */
  reader: <Model>(type: string, model: Schema.Codec<Model, unknown, never, never>) => Reader.Reader<Model>
}>

/**
 * Whether a value is a model the Schema decodes, holding nothing the Schema doesn't name. A type whose fields are
 * all optional decodes any object, so a value read without a type named fits only the types that know each key.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const fitsExactly = (schema: Schema.Codec<unknown, unknown, never, never>, value: unknown): boolean =>
  Result.isSuccess(Schema.decodeUnknownResult(schema)(value, { onExcessProperty: "error" }))

/** Where a parser's message says it stopped: "at line 3, column 7", or "at line 3". */
const atOfMessage = (text: string, message: string): Problem.At | undefined => {
  const match = /at line (\d+)(?:, column (\d+))?/.exec(message)
  if (match === null) return undefined
  const line = Number(match[1])
  const source = text.replace(/\r\n?/g, "\n").split("\n")[line - 1] ?? ""
  const column = match[2] === undefined ? source.length - source.trimStart().length + 1 : Number(match[2])
  return { line, column, source }
}

/** Where a model that doesn't fit is compared. */
const compare = (type: string): string => `Compare it with the ${type}'s schema, which the MCP server's \`schema\` tool gives`

const failed = (problems: ReadonlyArray<Problem.Problem>): Format.Found => ({ entries: [], problems })

/** The key a diagram written as data writes its look under, beside its model's own: no type's model names it. */
const LOOK = "look"

/** A value as the model it writes and the look it writes beside it, where it is a record with a key `look`. */
const split = (value: unknown): readonly [model: unknown, look: unknown] => {
  if (!Predicate.isObject(value) || !Object.hasOwn(value, LOOK)) return [value, undefined]
  const { [LOOK]: look, ...model } = value
  return [model, look]
}

/** Strictly, so a misspelt key is a problem with the keys listed and not a key dropped, and every problem at once. */
const STRICT = { errors: "all", onExcessProperty: "error" } as const

/** One text read as a type: its model, and the look it wrote beside it, as written and as decoded, where it wrote one. */
type Figured<Model> = Readonly<{ model: Model; written?: unknown; look?: Look.Look | undefined }>

/**
 * A data format from what its language gives.
 *
 * @stability stable
 * @category constructors
 * @since 0.1.0
 */
export const make = <const Name extends string>(language: Language<Name>): Data<Name> => {
  const { title } = language

  /** For one text, where each path into its value is written, found the first time a problem asks. */
  const locator = (text: string) => {
    const plain = text.replace(/\r\n?/g, "\n")
    let where: ((path: Locate.Path) => number | undefined) | undefined
    return (path: Locate.Path): Problem.At | undefined => {
      where ??= language.locate(plain)
      const offset = where(path)
      return offset === undefined ? undefined : Problem.atOffset(plain, offset)
    }
  }

  /**
   * For one text of a type, its model, and where the type's look is given, the look written beside the model under
   * `look`: each decoded strictly, with every problem of both, each at its place in the text.
   */
  const figured = <Model>(type: string, model: Schema.Codec<Model, unknown, never, never>, look?: () => Schema.Codec<Look.Look, Look.Encoded>) => {
    const decodeModel = Schema.decodeUnknownResult(model)
    return (text: string): Result.Result<Figured<Model>, Problem.InvalidDiagram> => {
      const parsed = language.parse(text)
      if (Result.isFailure(parsed)) {
        const message = parsed.failure
        const at = atOfMessage(text, message)
        return Reader.fail(Problem.make({
          code: "parse",
          what: `The text isn't ${title}: ${message.replace(/ at line \d+(?:, column \d+)?$/, "").replace(/^(?:SyntaxError: )?/, "")}`,
          why: `The text can't be read as a ${type} until it's ${title}`,
          fix: at === undefined ? `Correct the ${title} so it parses` : `Correct the ${title} at line ${at.line}, column ${at.column}`,
          ...(at === undefined ? {} : { at })
        }))
      }
      const [value, written] = look === undefined ? [parsed.success] : split(parsed.success)
      const decoded = decodeModel(value, STRICT)
      const looked = look === undefined || written === undefined ? undefined : Schema.decodeUnknownResult(look())(written, STRICT)
      const at = locator(text)
      const problems = [
        ...(Result.isFailure(decoded) ? Problem.fromIssue(decoded.failure.issue, { why: `The ${type} doesn't match its schema, so it can't be drawn`, fix: compare(type), at }) : []),
        ...(looked !== undefined && Result.isFailure(looked)
          ? Problem.fromIssue(new SchemaIssue.Pointer([LOOK], looked.failure.issue), {
            why: `The ${type}'s look doesn't match its schema, so it can't be drawn`,
            fix: `Compare it with the ${type}'s look: layout, rules, guides, selections and sort`,
            at
          })
          : [])
      ]
      if (Result.isFailure(decoded) || problems.length > 0) return Result.fail(Problem.InvalidDiagram.make({ problems }))
      return Result.succeed(looked === undefined || Result.isFailure(looked) ? { model: decoded.success } : { model: decoded.success, written, look: looked.success })
    }
  }

  /**
   * A type's reader: of its model alone, or, where the type's look is given, of a model with a look beside it, which
   * it writes back beside the look as its text wrote it, `written`.
   */
  const readerOf = <Model>(type: string, model: Schema.Codec<Model, unknown, never, never>, look?: () => Schema.Codec<Look.Look, Look.Encoded>, written?: unknown): Reader.Reader<Model> => {
    const decode = figured(type, model, look)
    const encodeModel = Schema.encodeUnknownResult(model)
    return Reader.make({
      format: language.name,
      decode: (text) => Result.map(decode(text), (read) => read.model),
      encode: (decoded) =>
        Result.flatMap(
          Result.mapError(encodeModel(decoded), (failure) => Reader.unwritten({ what: failure.message, fix: compare(type) })),
          (value) =>
            Result.mapError(
              language.write(written === undefined || !Predicate.isObject(value) ? value : { ...value, [LOOK]: written }),
              (what) => Reader.unwritten({ what, fix: `Change the value it says, or write the ${type} in another format` })
            )
        )
    })
  }

  const reader = <Model>(type: string, model: Schema.Codec<Model, unknown, never, never>): Reader.Reader<Model> => readerOf(type, model)

  /** The types whose Schema a value fits, exactly, of those read here. */
  const fitting = (types: Types["Service"], value: unknown): Effect.Effect<ReadonlyArray<string>, Format.LoadError> =>
    Effect.map(
      Effect.forEach(types.names, (name) => Effect.map(types.get(name), (module) => (Option.exists(module, (each) => fitsExactly(each.Model, value)) ? [name] : [])), { concurrency: "unbounded" }),
      (each) => each.flat()
    )

  const read = Effect.fnUntraced(function*(text: string, reading: Format.Reading): Effect.fn.Return<Format.Found, Format.LoadError, Types> {
    const types = yield* Types
    const { names } = types
    // A fence's first word names the type where it is one read here, as in ```yaml pie, and the words after it
    // are passed on. Any other word leaves the block a sample, as ```json title="x" is in a README.
    const fenced = reading.type === undefined && reading.words[0] !== undefined && names.includes(reading.words[0]) ? reading.words[0] : undefined
    const words = fenced === undefined ? reading.words : reading.words.slice(1)
    let chosen = reading.type ?? fenced
    if (chosen === undefined) {
      // Inside a text that holds others, a data block that names no type is a sample, not a diagram.
      if (!reading.guess) return failed([])
      if (names.length === 1) chosen = names[0]
      else {
        const parsed = language.parse(text)
        const fits = Result.isSuccess(parsed) ? yield* fitting(types, split(parsed.success)[0]) : []
        if (fits.length !== 1) {
          return failed([Problem.make({
            code: "which-type",
            what: fits.length === 0 ? "The text fits no type of diagram read here" : `The text fits ${fits.length} types: ${fits.join(", ")}`,
            why: Reader.UNREAD,
            fix: `Name the type: ${names.join(", ")}`
          })])
        }
        chosen = fits[0]
      }
    }
    const module = chosen === undefined ? Option.none<Type.AnyModule>() : yield* types.get(chosen)
    if (chosen === undefined || Option.isNone(module)) {
      return failed([Problem.make({ code: "unknown-type", what: `No type of diagram called "${chosen}" is read here`, why: Reader.UNREAD, fix: `Name one of ${names.join(", ")}` })])
    }
    const { Model, type } = module.value
    // The look Schema is built the first time a text of the type writes a look, and kept for its reader.
    let schema: Schema.Codec<Look.Look, Look.Encoded> | undefined
    const look = () => (schema ??= Figure.lookOf(module.value))
    return Result.match(figured(chosen, Model, look)(text), {
      onSuccess: ({ model, written, look: own }): Format.Found => ({
        entries: [{
          type: own === undefined ? type : Figure.toType(Figure.make(module.value, own)),
          model,
          line: 1,
          reader: readerOf(chosen, Model, look, written),
          locate: locator(text),
          words
        }],
        problems: []
      }),
      onFailure: (error) => failed(error.problems)
    })
  })

  return { ...language, read, reader }
}
