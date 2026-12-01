/**
 * A text read into the diagrams it holds, through the formats a caller provides, and drawn: the root's `Format`. A
 * format is a way of writing diagrams as text, and each one is a value of the `Format` interface here. This module
 * names none and branches on none, and `test/read.test.ts` holds it to that. A caller provides its formats through
 * `R`, as Effect selects any implementation, its limits through `Limits.Current`, and its font through
 * `Font.Current`, which `render` draws with. A format's way between a
 * text and one type's model, which a diagram read keeps as its `reader`, is a `Reader`.
 *
 * `read` takes the format the source names. Failing that, it takes the one its file's extension names, then the
 * first that recognizes its text, then the caller's default. It caps the text's length before a format reads it,
 * counts the nodes and edges of every model a format gives, and reports a stack run out by deep nesting as a
 * problem, so the limits hold whatever the format. A format whose text holds others, as Markdown holds fenced
 * blocks, reads each part through `Reading.read`, and the cap on length then holds for each part, not the whole.
 * `render` reads one diagram and draws it, within the limits on its marks and its SVG too.
 *
 * @since 0.1.0
 */
import { Array as Arr, Cache, Context, Duration, Effect, Exit, Layer, Option, Result, Schema } from "effect"
import * as Host from "../internal/draw/Host.ts"
import type * as Reader from "../internal/model/Reader.ts"
import type { Of, Picture } from "../model/Mark.ts"
import * as Problem from "../model/Problem.ts"
import * as Svg from "../picture/Svg.ts"
import * as Limits from "./Limits.ts"
import * as Type from "./Type.ts"

export type { Reader } from "../internal/model/Reader.ts"

/**
 * One diagram a text holds: its type, its model, and the line of the text it starts on.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Entry = Readonly<{
  type: Type.Any
  model: unknown
  /** The line of the text it starts on, counting from 1. */
  line: number
  /** Its name among the diagrams of a text that holds several, such as a Markdown block's number. */
  key?: string | undefined
  /**
   * The reader that read it, which writes the model back where its format can hold it. A diagram that is a part
   * of a larger text has none, since its reader would write the part alone.
   */
  reader?: Reader.Any | undefined
  /** Where in the text a part of the model is written, by the part's path, where its format can find it. */
  locate?: ((path: Of) => Problem.At | undefined) | undefined
  /** Words beside the diagram that no format read, such as `drag` in a fence's info string, for the page to take or leave. */
  words?: ReadonlyArray<string> | undefined
  /**
   * What its reader left out of it, each a warning, which the text's `Found.problems` holds too, among every other
   * diagram's. A diagram drawn or answered alone is answered with its own.
   */
  notes?: ReadonlyArray<Problem.Problem> | undefined
}>

/**
 * The diagrams a text holds, and the problems its reading found: an error for what kept any of it from being read,
 * and a warning for each part a reader left out of a diagram it read.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Found = Readonly<{ entries: ReadonlyArray<Entry>; problems: ReadonlyArray<Problem.Problem> }>

/**
 * A chunk of code that wouldn't load: a type, or a format's part for one kind, named by `what`, with what the
 * loader threw as its cause. Its message says what didn't load, and `Problem.notLoaded` is the problem it is.
 *
 * @stability stable
 * @category errors
 * @since 0.1.0
 */
export class LoadError extends Schema.TaggedError<LoadError>()("LoadError", { what: Schema.String, cause: Schema.Defect() }) {
  /** What didn't load, as a sentence: `Mermaid's pie didn't load`. */
  override get message(): string {
    return `${this.what} didn't load`
  }
}

/**
 * Each name's loader as a lookup through Effect's `Cache`: run the first time the name is asked for, and its value
 * kept. A name asked for again while it loads waits on the same load, and a load that fails is a `LoadError` saying
 * `what` didn't load, kept for no time, so it loads again the next time. A name with no loader is none. A format's
 * parts and a table's types load through one, each the first time a text needs it.
 *
 * @stability stable
 * @category constructors
 * @since 0.1.0
 */
export const loads = <A>(
  loaders: Readonly<Record<string, () => Promise<A>>>,
  what: (name: string) => string
): Effect.Effect<(name: string) => Effect.Effect<Option.Option<A>, LoadError>> => {
  const load = (name: string): Effect.Effect<Option.Option<A>, LoadError> => {
    const loader = loaders[name]
    return loader === undefined ? Effect.succeedNone : Effect.asSome(Effect.tryPromise({ try: loader, catch: (cause) => LoadError.make({ what: what(name), cause }) }))
  }
  const kept = (exit: Exit.Exit<unknown, LoadError>) => (Exit.isSuccess(exit) ? Duration.infinity : Duration.zero)
  return Effect.map(
    Cache.makeWith(load, { capacity: Object.keys(loaders).length, timeToLive: kept }),
    (cache) => (name) => (Object.hasOwn(loaders, name) ? Cache.get(cache, name) : Effect.succeedNone)
  )
}

/**
 * A text held in another, as a fence holds one in Markdown: its own text, the format it names, and the words beside
 * that name.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Embedded = Readonly<{ text: string; format: string; words: ReadonlyArray<string> }>

/**
 * What `read` tells a format beside the text.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Reading = Readonly<{
  /** The type a caller named, for a text that doesn't name its own. */
  type?: string | undefined
  /** Words beside the text, such as those of a fence's info string after the format's name. A format passes on what it doesn't read. */
  words: ReadonlyArray<string>
  /** Whether a format may take the type whose Schema the text fits, where no one named one. */
  guess: boolean
  limits: Limits.Limits
  /** A text held in this one, read as `read` reads a source, in the format it names. One in a format not read here holds nothing. */
  read: (embedded: Embedded) => Effect.Effect<Found, LoadError>
}>

/**
 * A way of writing diagrams as text, and `R`, what it reads with, such as a table of types.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export interface Format<R = never> {
  readonly name: string
  /** The file extensions, without the dot, that say a file is in this format. */
  readonly extensions: ReadonlyArray<string>
  /** Whether a text that names no format is in this one. */
  readonly recognizes: (text: string) => boolean
  /** Whether its text holds diagrams written in other formats, each read through `Reading.read`. */
  readonly holds?: boolean | undefined
  readonly read: (text: string, reading: Reading) => Effect.Effect<Found, LoadError, R>
}

/**
 * The formats a caller reads, and `R`, what they read with. The `Formats` service holds them with it provided.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Installed<R = never> = Readonly<{
  /** In the order a text that names no format tries them. */
  formats: ReadonlyArray<Format<R>>
  /** The caller's default: the format for a text that names none and that no format recognizes. */
  otherwise?: Format<R> | undefined
}>

/**
 * The formats a caller reads with, as a service: `read` and `render` take a text's format from it, and `Formats.layer` makes it.
 *
 * @stability stable
 * @category services
 * @since 0.1.0
 */
export class Formats extends Context.Service<Formats, Installed>()("effect-diagram/draw/Format/Formats") {
  /**
   * The formats given, tried in that order, with the caller's default for a text none of them recognizes. What the
   * formats read with, the layer takes from where it's built, so which table of types a format reads through is its
   * caller's to provide, as any service is.
   */
  static readonly layer = <R = never>(formats: ReadonlyArray<Format<R>>, options: Readonly<{ otherwise?: Format<R> | undefined }> = {}): Layer.Layer<Formats, never, R> =>
    Layer.effect(Formats)(
      Effect.map(Effect.context<R>(), (context): Installed => {
        const provided = (format: Format<R>): Format => ({ ...format, read: (text, reading) => Effect.provideContext(format.read(text, reading), context) })
        return { formats: formats.map(provided), otherwise: options.otherwise === undefined ? undefined : provided(options.otherwise) }
      })
    )
}

/**
 * A text to read, and what its caller knows of it.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Source = Readonly<{
  text: string
  /** The format's name, where the caller knows it. */
  format?: string | undefined
  /** Where the text came from. A file's extension names its format. */
  name?: string | undefined
  /** The type of diagram, for a text that doesn't name its own. */
  type?: string | undefined
}>

const extensionOf = (name: string | undefined): string | undefined =>
  name === undefined ? undefined : /\.([A-Za-z0-9]+)$/.exec(name)?.[1]?.toLowerCase()

/**
 * The format a source is in: the one it names, the one its file's extension names, the first that recognizes its
 * text, or the caller's default, and none where it names a format none of them is, or none of those finds one.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const formatOf = <R>(installed: Installed<R>, source: Source): Option.Option<Format<R>> => {
  const { formats } = installed
  if (source.format !== undefined) return Arr.findFirst(formats, (format) => format.name === source.format)
  const extension = extensionOf(source.name)
  const named = extension === undefined ? Option.none<Format<R>>() : Arr.findFirst(formats, (format) => format.extensions.includes(extension))
  return named.pipe(
    Option.orElse(() => Arr.findFirst(formats, (format) => format.recognizes(source.text))),
    Option.orElse(() => Option.fromUndefinedOr(installed.otherwise))
  )
}

/** The problem where no format read here takes the text, in words made from the formats that are. */
const unknownFormat = (installed: Installed, source: Source): Problem.Problem => {
  const names = installed.formats.map((format) => format.name).join(", ")
  const extensions = installed.formats.flatMap((format) => format.extensions.map((extension) => `.${extension}`)).join(", ")
  const near = source.format === undefined ? Option.none() : Problem.closest(source.format, installed.formats.map((format) => format.name))
  return Problem.make({
    code: "unknown-format",
    what: source.format !== undefined
      ? `No format called "${source.format}" is read here`
      : source.name === undefined
      ? "No format read here recognizes the text"
      : "No format read here recognizes the text, and its name's extension names none",
    why: "A text is read by the format it's written in, and nothing says which that is",
    fix: Option.match(near, {
      onNone: () => (source.name === undefined ? `Name its format: ${names}` : `Name its format, ${names}, or give it one of their extensions: ${extensions}`),
      onSome: (name) => `Name "${name}"`
    })
  })
}

const failed = (problems: ReadonlyArray<Problem.Problem>): Found => ({ entries: [], problems })

const none: Found = failed([])

/** The entries a format found, less those past the limits on nodes and edges, each of which is a problem instead. */
const counted = (found: Found, limits: Limits.Limits): Found => {
  const over = found.entries.map((entry) => Limits.size(entry.type, entry.model, limits))
  if (over.every((problem) => problem === undefined)) return found
  return {
    entries: found.entries.filter((_, index) => over[index] === undefined),
    problems: [...found.problems, ...over.filter((problem) => problem !== undefined)]
  }
}

/** A text read in the format given, within the limits: the cap on its length first, its models' size after. */
const readIn = (
  installed: Installed,
  limits: Limits.Limits,
  format: Format,
  text: string,
  reading: Readonly<{ type?: string | undefined; words: ReadonlyArray<string>; guess: boolean }>
): Effect.Effect<Found, LoadError> => {
  const long = format.holds === true ? undefined : Limits.source(text, limits)
  if (long !== undefined) return Effect.succeed(failed([long]))
  const embedded = (held: Embedded): Effect.Effect<Found, LoadError> => {
    const named = installed.formats.find((each) => each.name === held.format)
    return named === undefined ? Effect.succeed(none) : readIn(installed, limits, named, held.text, { words: held.words, guess: false })
  }
  return format.read(text, { ...reading, limits, read: embedded }).pipe(
    Effect.map((found) => counted(found, limits)),
    // Deep nesting runs a parser or a Schema out of stack, which is the text's problem, not the reader's.
    Effect.catchDefect((defect) => (defect instanceof RangeError ? Effect.succeed(failed([Limits.TOO_DEEP])) : Effect.die(defect)))
  )
}

/**
 * Every diagram a text holds, in whichever of the caller's formats it's written, within the caller's limits.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const read = /* @__PURE__ */ Effect.fnUntraced(function*(source: Source): Effect.fn.Return<Found, LoadError, Formats> {
  const installed = yield* Formats
  const limits = yield* Limits.Current
  const format = formatOf(installed, source)
  if (Option.isNone(format)) return failed([unknownFormat(installed, source)])
  return yield* readIn(installed, limits, format.value, source.text, { type: source.type, words: [], guess: true })
})

/**
 * What `render` takes beside the source: how to draw and write the SVG, and which of a text's diagrams, counting from 0.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type RenderOptions = Svg.Options & Type.At & Readonly<{ index?: number | undefined }>

/**
 * A diagram drawn: its SVG, its picture, its type and model, and what doesn't keep it from being drawn: what its
 * reader left out of it, and the warnings its type's check found.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Rendered = Readonly<{ svg: string; picture: Picture; type: Type.Any; model: unknown; warnings: ReadonlyArray<Problem.Problem> }>

const invalid = (problems: ReadonlyArray<Problem.Problem>): Problem.InvalidDiagram => Problem.InvalidDiagram.make({ problems })

/** The problem where a text holds no diagram by the number asked for. */
const noDiagram = (count: number, index: number): Problem.Problem =>
  Problem.make({
    code: "no-diagram",
    what: count === 0 ? "The text holds no diagram" : `The text holds ${count} diagrams, and none is number ${index}`,
    why: "There is nothing to check or draw",
    fix: count === 0 ? "Write a diagram in one of the formats read here" : `Give a number from 0 to ${count - 1}`
  })

/**
 * The diagram a text holds by the number asked for, or the problems that say why it holds none: what kept the text
 * from being read, or, where nothing did, `no-diagram` after the warnings its reading found, since a warning keeps
 * nothing from being read.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const entryAt = (found: Found, index: number): Result.Result<Entry, ReadonlyArray<Problem.Problem>> => {
  const entry = found.entries[index]
  if (entry !== undefined) return Result.succeed(entry)
  return Result.fail(Problem.errors(found.problems).length > 0 ? found.problems : [...found.problems, noDiagram(found.entries.length, index)])
}

/** A step of drawing that fails with `too-deep` where it would run out of stack. */
const guarded = <A>(run: () => A): Effect.Effect<A, Problem.InvalidDiagram> =>
  Effect.sync(run).pipe(Effect.catchDefect((defect) => (defect instanceof RangeError ? Effect.fail(invalid([Limits.TOO_DEEP])) : Effect.die(defect))))

const within = (problem: Problem.Problem | undefined): Effect.Effect<void, Problem.InvalidDiagram> => (problem === undefined ? Effect.void : Effect.fail(invalid([problem])))

/**
 * One diagram a text holds, read, checked by its type and drawn as an SVG, as a still draws it in the room given
 * (`Type.still`), with the host's choices the context holds, such as its font, within the caller's limits, with the
 * warnings its reader and its type's check found, or the problems that keep it from being drawn: what kept the text
 * from being read, or its type's errors.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const render = /* @__PURE__ */ Effect.fn("effect-diagram.render")(function*(source: Source, options: RenderOptions = {}): Effect.fn.Return<Rendered, Problem.InvalidDiagram | LoadError, Formats> {
  const limits = yield* Limits.Current
  // NOTE: the host's choices are read here, not through a drawer, so a page that renders text loads no figure and no
  // stages. A `Drawing` is an `At`, so `Type.still` hands them to the type's draw.
  const hostOf = Host.read(yield* Effect.context())
  const found = yield* read(source)
  const at = entryAt(found, options.index ?? 0)
  if (Result.isFailure(at)) return yield* invalid(at.failure)
  const entry = at.success
  const checked = yield* guarded(() => entry.type.check(entry.model))
  const wrong = Problem.errors(checked)
  if (wrong.length > 0) return yield* invalid(wrong)
  const picture = yield* guarded((): Picture => Type.still(entry.type, entry.model, Host.drawing(options, hostOf(entry.type.name))))
  yield* within(Limits.marks(picture, limits))
  const svg = yield* guarded(() => Svg.render(picture, options))
  yield* within(Limits.output(svg, limits))
  return { svg, picture, type: entry.type, model: entry.model, warnings: [...(entry.notes ?? []), ...Problem.warnings(checked)] }
})
