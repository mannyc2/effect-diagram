/**
 * `effect-diagram <request> <file>`: the library at the command line, so an agent can check what it wrote, see what
 * it drew, see what an edit changed, pick among the states a part can take, read it back in words and take the
 * fixes, with no browser. It's the contract's other projection, beside the MCP server (`src/rpc/Diagrams.ts`): a
 * command for each request, by its tag, listed by its title, its flags decoded by the payload's own Schemas, and
 * each diagram answered with the handlers' own functions (`src/internal/rpc/Answers.ts`). What it adds is a terminal's: it
 * reads files and folders, writes what it draws beside them, writes a fix back, and prints problems with a caret
 * under their column. It's an edge of the library, on Effect's platform (its cli, FileSystem, Path and Terminal),
 * and the core imports none of it. Every command measures words in the font `--font` names, a face a flag, and sets
 * a PNG's words in it, or in Geist's where it names none.
 *
 *   effect-diagram types                                   the types of diagram and the formats, as JSON
 *   effect-diagram check examples notes                    every diagram in them, failing on an error
 *   effect-diagram draw flow.mmd -o flow.png               the drawing, as SVG or PNG
 *   effect-diagram look flow.mmd                           the drawing as a PNG beside the file
 *   effect-diagram marks flow.mmd                          each mark's id, role, box and words, as JSON beside the file
 *   effect-diagram sheet flow.mmd --room 390 --room 768    the drawing at each width and each step, as one
 *   effect-diagram sheet pie.mmd --forms                   the drawing in each form its type takes by room
 *   effect-diagram diff was.mmd flow.mmd                   what came, went and moved, in words and as one picture
 *   effect-diagram choices flow.mmd node:queue             each state the part can take, as one sheet; --pick 2 makes one
 *   effect-diagram describe links.yaml                     the diagram in words, as Markdown
 *   effect-diagram fix links.yaml                          each problem's change made, and the file written back
 *   effect-diagram schema flowchart                        a type's JSON Schema
 *   effect-diagram --font regular=Inter.ttf look flow.mmd  in Inter, measured and drawn
 */
import { Array as Arr, Effect, FileSystem, Layer, Match, Option, Path, Result, Runtime, Schema, Terminal } from "effect"
import { Argument, CliError, Command, Flag } from "effect/cli"
import { FontFile, Fonts, layer as pngLayer, Png } from "effect-diagram/png"
import { Diff, Drawer, Mark, Paint, Picture as PictureNs, Problem, Svg, type Type, View } from "effect-diagram"
import { Drag } from "effect-diagram/drag"
import * as Types from "effect-diagram/types"
import * as Answers from "./internal/rpc/Answers.ts"
import * as Diagrams from "./rpc/Diagrams.ts"
import * as Handled from "./internal/rpc/Handlers.ts"
import * as Inputs from "./internal/cli/Inputs.ts"

type Room = Type.Room
type Picture = Mark.Picture
const { Box } = Diagrams
const { listed } = PictureNs
const { messageOf } = Problem

// ---------------------------------------------------------------- pure parts

/**
 * What `fix` does with a file's one diagram: the text to write over the file, the problems to show and the
 * words that sum it up, each change held to the Schema of the diagram's type as the caller's types give it. There
 * is no text where no change was made, and none where the changed diagram can't be written back. The file is then
 * as it was, and the problems shown say why: where the type didn't load, that it didn't.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const mended = (entry: Inputs.Entry): Effect.Effect<Readonly<{ text: string | undefined; left: ReadonlyArray<Problem.Problem>; summary: string }>, never, Types.Types> =>
  Effect.zipWith(Handled.moduleOf(entry.type.name), Drawer.make, (module, drawer) => {
    if (Result.isFailure(module)) return { text: undefined, left: [module.failure], summary: `${Answers.counted(0, "change")} made, ${Answers.counted(1, "problem")} left` }
    const result = Answers.fixed(drawer, module.success, entry)
    const made = { text: undefined, left: result.left, summary: `${Answers.counted(result.made, "change")} made, ${Answers.counted(result.left.length, "problem")} left` }
    if (result.made === 0) return made
    return Result.match(Answers.written(entry, result.model), {
      onFailure: (why) => ({ text: undefined, left: why, summary: `${Answers.counted(result.made, "change")} not made, and the file is as it was` }),
      onSuccess: (text) => ({ ...made, text })
    })
  })

/**
 * A command that has said what is wrong. `runMain` ends the run with exit code 1 for it and reports nothing
 * more, since the command's own words are on the terminal.
 *
 * @stability stable
 * @category errors
 * @since 0.1.0
 */
export class Failed extends Schema.TaggedError<Failed>()("Failed", {}) {
  override readonly [Runtime.errorExitCode] = 1
  override readonly [Runtime.errorReported] = false
}

// ---------------------------------------------------------------- reading files

// Each flag that is a field of a request's payload is decoded by that field's Schema, so the command line refuses
// what the MCP server refuses, in the words of the same problems.

/**
 * A flag's or an argument's value decoded by the contract's Schema for it, as the server decodes its payload, and
 * refused with the problems `Problem.fromIssue` finds in it, each at its path within the value where it has one.
 */
const decodedBy = <A, I>(schema: Schema.Codec<A, I>, option: string, kind: "flag" | "argument") => (value: I, text = String(value)) =>
  Effect.mapError(Schema.decodeEffect(schema)(value, { errors: "all" }), (error) =>
    CliError.InvalidValue.make({
      option,
      value: text,
      expected: Problem.fromIssue(error.issue).map((problem) => (problem.path === "" ? problem.what : `${problem.what}, at ${problem.path}`)).join("; "),
      kind
    }))

const typeFlag = Flag.String("type").pipe(
  Flag.mapEffect(decodedBy(Diagrams.TypeName, "type", "flag")),
  Flag.withDescription("The type of diagram a JSON, JSON5, YAML or TOML file holds, such as flowchart. The one whose Schema it fits when left out"),
  Flag.optional
)

const formatFlag = Flag.Literals("format", Diagrams.NAMES).pipe(
  Flag.withDescription("What the file is written in, where its extension doesn't say"),
  Flag.optional
)

/**
 * A room as the command line writes it, a width such as 390 or a width and a height such as 1920x1080, decoded by the
 * contract's `Area`, so its bounds are the server's, refused in its words and by the text given.
 */
const roomFlag = (description: string) =>
  Flag.String("room").pipe(
    Flag.mapEffect((text) => {
      const invalid = (expected: string) => CliError.InvalidValue.make({ option: "room", value: text, expected, kind: "flag" })
      const [, width, height] = /^(\d+)(?:x(\d+))?$/.exec(text.trim()) ?? []
      if (width === undefined) return Effect.fail(invalid("a width, such as 390, or a width and a height, such as 1920x1080"))
      const room: Room = height === undefined ? Number(width) : { width: Number(width), height: Number(height) }
      return decodedBy(Diagrams.Area, "room", "flag")(room, text)
    }),
    Flag.withDescription(description),
    Flag.optional
  )

const themeFlag = (description: string) => Flag.Literals("theme", Diagrams.Theme.literals).pipe(Flag.withDescription(description), Flag.optional)

const stepFlag = Flag.Int("step").pipe(Flag.mapEffect(decodedBy(Diagrams.Step, "step", "flag")), Flag.withDescription("The step to show, counted from 1, faded as the board fades the rest"), Flag.optional)

const pinFlag = Flag.String("pin").pipe(
  Flag.mapEffect(decodedBy(Diagrams.Pin, "pin", "flag")),
  Flag.withDescription("A mark to show pinned, by its id, such as node:queue, with what has no tie to it faded"),
  Flag.optional
)

const scaleFlag = Flag.Int("scale").pipe(Flag.withDescription("A PNG's pixels per CSS pixel"), Flag.withDefault(2))

/** Where a command writes what it draws: `-o`, or beside the file with the extension given. */
const outFlag = (description: string) => Flag.String("out").pipe(Flag.withAlias("o"), Flag.withDescription(description), Flag.optional)

/** The file's name with its extension swapped for another. */
const beside = (file: string, extension: string): string => `${file.replace(/\.[A-Za-z0-9]+$/, "")}${extension}`

/** A command listed by its request's title, as the MCP server titles its tool. */
const titled = (tag: Diagrams.Tag) => Command.withShortDescription(Diagrams.titleOf(tag))

type ReadOptions = Readonly<{ type: Option.Option<string>; format: Option.Option<string> }>

/** What a thrown error says, as words for a refusal. */

const display = /* @__PURE__ */ Effect.fnUntraced(function*(text: string) {
  const terminal = yield* Terminal.Terminal
  yield* terminal.display(`${text}\n`)
})

/** A file as the terminal names it: from the working directory where it's under it, as given where it isn't. */
const nameOf = (path: Path.Path, file: string): string => {
  const relative = path.relative(path.resolve(), path.resolve(file))
  return relative === "" || relative.startsWith("..") ? file : relative
}

/** One file read as the diagrams it holds. */
const readFile = /* @__PURE__ */ Effect.fnUntraced(function*(file: string, options: ReadOptions) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const name = nameOf(path, file)
  if (Inputs.isModule(file)) {
    const { href } = yield* path.toFileUrl(path.resolve(file))
    // A module that throws as it's imported is refused as a file that doesn't read is, in the error's words.
    const loaded = yield* Effect.result(Effect.tryPromise({ try: (): Promise<Readonly<Record<string, unknown>>> => import(href), catch: (cause) => messageOf(cause) }))
    if (Result.isFailure(loaded)) {
      return {
        entries: [],
        problems: [{
          name,
          problem: Problem.make({
            code: "not-imported",
            what: `The module can't be imported: ${loaded.failure}`,
            why: "A module's diagrams are what it exports, and only importing it gives them",
            fix: "Mend what the error names, so the module imports"
          })
        }]
      } satisfies Inputs.Found
    }
    return yield* Inputs.readModule(name, loaded.success)
  }
  const text = yield* Effect.result(fs.readFileString(file))
  if (Result.isFailure(text)) {
    return {
      entries: [],
      problems: [{
        name,
        problem: Problem.make({
          code: "not-read",
          what: `The file can't be read: ${messageOf(text.failure.reason.cause ?? text.failure)}`,
          why: "A diagram is read from its file's text",
          fix: "Name a file the command can read"
        })
      }]
    } satisfies Inputs.Found
  }
  return yield* Inputs.read(name, { text: text.success, name: file, format: Option.getOrUndefined(options.format), type: Option.getOrUndefined(options.type) })
})

/** Every file a path names: the file itself, or each file of a directory, all the way down, that a format's or a module's extension names. */
const filesOf = /* @__PURE__ */ Effect.fnUntraced(function*(target: string) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const info = yield* fs.stat(target)
  if (info.type !== "Directory") return [target]
  const names = yield* fs.readDirectory(target, { recursive: true })
  return names
    .filter((name) => !name.split(path.sep).some((part) => part === "node_modules" || part.startsWith(".")))
    .filter((name) => Inputs.isRead(name) && !/\.(test|d)\.[mc]?[jt]s$/.test(name))
    .sort()
    .map((name) => path.join(target, name))
})

const readAll = /* @__PURE__ */ Effect.fnUntraced(function*(targets: ReadonlyArray<string>, options: ReadOptions) {
  const files = (yield* Effect.forEach(targets, (target) => filesOf(target))).flat()
  const reads = yield* Effect.forEach(files, (file) => readFile(file, options))
  return { entries: reads.flatMap((read) => read.entries), problems: reads.flatMap((read) => read.problems) }
})

/** A problem shown by the name of the diagram it's in, failing the command. */
const refused = /* @__PURE__ */ Effect.fnUntraced(function*(name: string, problem: Problem.Problem) {
  yield* display(Answers.formatted(name, problem))
  return yield* Failed.make()
})

/** A diagram's answer, as the contract's handlers give it: every problem found, and its picture where none is an error. */
type Answered = Readonly<{ entry: Inputs.Entry; problems: ReadonlyArray<Problem.Problem>; picture?: Picture | undefined }>

/**
 * Each diagram's problems shown by its name, and each with its picture, or a failure where one has none: the MCP
 * server draws nothing for a diagram with an error, nor where a step or a pin names nothing, and neither does this.
 */
const pictured = /* @__PURE__ */ Effect.fnUntraced(function*(answers: ReadonlyArray<Answered>) {
  const lines = answers.flatMap(({ entry, problems }) => problems.map((problem) => Answers.formatted(entry.name, problem)))
  yield* Effect.forEach(lines, (line) => display(line), { discard: true })
  const drawn = answers.flatMap(({ entry, picture }) => (picture === undefined ? [] : [{ name: entry.name, entry, picture }]))
  if (drawn.length < answers.length) return yield* Failed.make()
  return drawn
})

/** The diagrams one file holds, at least one. What kept any of it from being read is shown, and a file that holds none fails the command. */
const one = /* @__PURE__ */ Effect.fnUntraced(function*(file: string, options: ReadOptions) {
  const read = yield* readFile(file, options)
  yield* Effect.forEach(read.problems, ({ name, problem }) => display(Answers.formatted(name, problem)), { discard: true })
  if (Arr.isReadonlyArrayNonEmpty(read.entries)) return read.entries
  if (read.problems.length === 0) yield* display(`${file}: holds no diagram`)
  return yield* Failed.make()
})

// ---------------------------------------------------------------- the commands

const check = Command.make(
  "check",
  {
    files: Argument.String("files").pipe(Argument.withDescription("Files or directories to check"), Argument.variadic({ min: 1 })),
    type: typeFlag,
    format: formatFlag,
    room: roomFlag("The room each diagram is checked in, in pixels, as draw's: what its drawing shows there"),
    strict: Flag.Boolean("strict").pipe(Flag.withDescription("Fail on a warning too"), Flag.withDefault(false))
  },
  Effect.fn("effect-diagram/cli.check")(function*(options) {
    const [read, drawer] = yield* Effect.zip(readAll(options.files, options), Drawer.make)
    const all = [
      ...read.problems,
      ...read.entries.flatMap((entry) => Answers.problemsOf(drawer, entry, Option.getOrUndefined(options.room)).map((problem) => ({ name: entry.name, problem })))
    ]
    yield* Effect.forEach(all, ({ name, problem }) => display(Answers.formatted(name, problem)), { discard: true })
    const problems = all.map(({ problem }) => problem)
    const errors = Problem.errors(problems).length
    const warnings = Problem.warnings(problems).length
    yield* display(`${Answers.counted(read.entries.length, "diagram")} checked: ${Answers.counted(errors, "error")}, ${Answers.counted(warnings, "warning")}`)
    if (errors > 0 || (options.strict && warnings > 0)) return yield* Failed.make()
  })
).pipe(Command.withDescription("Check every diagram in the files: what it says, its layout and its drawing. Fails on an error"), titled("check"))

/** What `draw` writes to a .json: the picture's title, where it has one, and size, and its marks as data. */
const Listing = Schema.fromJsonString(
  Schema.Struct({
    title: Schema.optionalKey(Schema.String),
    width: Schema.Finite,
    height: Schema.Finite,
    view: Schema.optionalKey(Box.annotate({ description: "The box of the drawing `--around` cut it to, in the drawing's pixels" })),
    marks: Schema.Array(Diagrams.Listed)
  }),
  { space: 2 }
)

/** Where and how `draw`, `sheet` and `diff` write a picture, as their flags say. */
type Out = Readonly<{
  file: string
  out: Option.Option<string>
  theme: Option.Option<"auto" | "light" | "dark" | "none">
  scale: number
  size?: Readonly<{ width?: number | undefined; height?: number | undefined }>
  /** The marks to draw alone, by their ids: what is outside the box around them and their parts is cut off. */
  around?: ReadonlyArray<string>
}>

/**
 * Each entry's picture written where `-o` says, or beside the file as an SVG, numbered where the file holds
 * several: its marks as data to a .json, a PNG to a .png, and an SVG otherwise. Where one can't be drawn, it
 * says why and writes nothing.
 */
const drawnTo = /* @__PURE__ */ Effect.fnUntraced(function*<A extends Readonly<{ name: string }>>(entries: ReadonlyArray<A>, pictureOf: (entry: A) => Result.Result<Picture | ReturnType<typeof Paint.walk>, Problem.Problem>, options: Out) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const base = Option.getOrElse(options.out, () => `${options.file.replace(/\.[A-Za-z0-9]+$/, "")}.svg`)
  const asPng = base.toLowerCase().endsWith(".png")
  const asData = base.toLowerCase().endsWith(".json")
  const size = options.size ?? {}
  const around = options.around ?? []
  const pictures: Array<Readonly<{ entry: A; steps: ReturnType<typeof Paint.walk>; picture: Picture; view: View.View | undefined }>> = []
  const failed: Array<Readonly<{ entry: A; problem: Problem.Problem }>> = []
  for (const entry of entries) {
    const drawn = pictureOf(entry)
    if (Result.isFailure(drawn)) {
      failed.push({ entry, problem: drawn.failure })
      continue
    }
    // A walk's steps are written as one SVG that plays them, and as its last step otherwise.
    const steps = "marks" in drawn.success ? [drawn.success] as const : drawn.success
    const picture = steps[steps.length - 1] ?? steps[0]
    const missing = around.find((id) => View.around(picture, [id]) === undefined)
    if (missing === undefined) pictures.push({ entry, steps, picture, view: around.length === 0 ? undefined : View.around(picture, around) })
    else failed.push({ entry, problem: Answers.noMark(missing, picture, "--around names the marks to draw alone, and none is drawn by that id", "Name") })
  }
  const kind = asData ? "json" as const : asPng ? "png" as const : "svg" as const
  yield* Effect.forEach(failed, ({ entry, problem }) => display(Answers.formatted(entry.name, problem)), { discard: true })
  if (failed.length > 0) return yield* Failed.make()
  yield* Effect.forEach(
    pictures,
    Effect.fnUntraced(function*({ entry, steps, picture, view }, index) {
      const out = entries.length === 1 ? base : base.replace(/(\.[A-Za-z0-9]+)$/, `.${index + 1}$1`)
      const theme = Option.getOrElse(options.theme, () => (asPng ? "light" as const : "auto" as const))
      const svg = () => Svg.walk(steps, { theme: asPng && theme !== "dark" ? "light" : theme, padding: 8, size, view })
      // The size of what is written: the drawing's own as data, a PNG's in pixels, and an SVG's, padding taken in.
      const written = yield* Match.value(kind).pipe(
        Match.when("json", Effect.fnUntraced(function*() {
          // Cut to a view, the marks are those whose box meets it, each where it is in the whole drawing.
          const seen = view === undefined ? listed(picture) : listed(picture).filter(({ box }) => box.x <= view.x + view.width && view.x <= box.x + box.width && box.y <= view.y + view.height && view.y <= box.y + box.height)
          const json = yield* Schema.encodeEffect(Listing)({ ...(picture.title === undefined ? {} : { title: picture.title }), width: picture.width, height: picture.height, ...(view === undefined ? {} : { view }), marks: seen })
          yield* fs.writeFileString(out, `${json}\n`)
          return view ?? picture
        })),
        Match.when("png", Effect.fnUntraced(function*() {
          // The PNG is the writer's the command builds, resvg's, and where it can't be made the PNG is refused.
          const writer = yield* Png
          const made = yield* Effect.result(writer.png(svg(), { scale: options.scale, ...size, background: theme === "dark" ? "#0b0b0c" : "#ffffff" }))
          if (Result.isFailure(made)) {
            yield* display(`${entry.name}: the PNG couldn't be made: ${made.failure.message}. Install @resvg/resvg-js, or write an SVG`)
            return yield* Failed.make()
          }
          const bytes = made.success
          yield* fs.writeFile(out, bytes)
          // A PNG's width and height are the first two numbers of its header, after its own 8 bytes and the header's 8.
          const header = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
          return { width: header.getUint32(16), height: header.getUint32(20) }
        })),
        Match.when("svg", Effect.fnUntraced(function*() {
          const markup = svg()
          yield* fs.writeFileString(out, markup)
          // The first width and height in the markup are its root's.
          const [, width = "", height = ""] = /^<svg [^>]*? width="([^"]+)" height="([^"]+)"/.exec(markup) ?? []
          return { width: Number(width), height: Number(height) }
        })),
        Match.exhaustive
      )
      yield* display(`${entry.name}: drew ${nameOf(path, out)} (${Mark.r(written.width)} by ${Mark.r(written.height)})`)
    }),
    { discard: true }
  )
})

/** What `draw`, `look` and `marks` take: the diagram, where and how to write it, and how it's drawn and lit. */
type Drawing = Readonly<{
  file: string
  out: Option.Option<string>
  theme: Option.Option<"auto" | "light" | "dark" | "none">
  room: Option.Option<Room>
  scale: number
  width: Option.Option<number>
  height: Option.Option<number>
  step: Option.Option<number>
  pin: Option.Option<string>
  walk: boolean
  around: ReadonlyArray<string>
  type: Option.Option<string>
  format: Option.Option<string>
}>

/**
 * Each diagram of the file drawn as the server's `draw`, `look` and `marks` draw it, lit at its step and with its
 * pin, or played as a walk, and written as `drawnTo` writes it: the three commands differ in what they write by
 * default.
 */
const drawing = /* @__PURE__ */ Effect.fnUntraced(function*(options: Drawing) {
  const entries = yield* one(options.file, options)
  const room = Option.getOrUndefined(options.room)
  // A walk lights each step itself, so it takes the drawing unlit.
  const at = options.walk ? { room } : { room, step: Option.getOrUndefined(options.step), pin: Option.getOrUndefined(options.pin) }
  const size = { width: Option.getOrUndefined(options.width), height: Option.getOrUndefined(options.height) }
  const [flag, value] = Object.entries(size).find(([, side]) => side !== undefined && side < 1) ?? []
  const small: Problem.Problem | undefined = flag === undefined ? undefined : Problem.make({
    code: "too-small",
    what: `--${flag} is ${value}`,
    why: "A drawing is a pixel or more each way",
    fix: "Give a width and a height of 1 or more, or leave them out for the drawing's own size"
  })
  const drawer = yield* Drawer.make
  const drawn = yield* pictured(entries.map((entry) => ({ entry, ...Answers.drawn(drawer, entry, at) })))
  yield* drawnTo(drawn, ({ entry, picture }) => (small !== undefined ? Result.fail(small) : Result.succeed(options.walk ? Paint.walk(picture, Answers.stepsOf(entry)) : picture)), { ...options, size })
})

/**
 * The contract's handlers, which `types` and `schema` ask, with the formats and types they and every command read
 * with: what the command builds once its flags are read.
 *
 * @stability stable
 * @category layers
 * @since 0.1.0
 */
export const Handlers = Handled.layer.pipe(Layer.provideMerge(Inputs.READS))

/** A value as JSON, two spaces in, as `draw` writes a drawing's marks. */
const Pretty = Schema.fromJsonString(Schema.Unknown, { space: 2 })

const types = Command.make("types", {}, Effect.fn("effect-diagram/cli.types")(function*() {
  const handlers = yield* Handled.make
  const reply = yield* handlers.types()
  yield* display(yield* Schema.encodeEffect(Pretty)(reply))
})).pipe(
    Command.withDescription("Write the types of diagram the command reads and the formats a file can be written in, as JSON, as the server's types answers"),
    titled("types")
  )

const draw = Command.make(
  "draw",
  {
    file: Argument.String("file").pipe(Argument.withDescription("The diagram to draw")),
    out: outFlag("Where to write it: a .svg, a .png, or a .json of each mark's id, role, box and words. Beside the file, as .svg, when left out"),
    theme: themeFlag("The SVG's colours: auto follows the reader's light or dark, light and dark are fixed, and none leaves them to the page. A PNG is light unless dark is asked"),
    room: roomFlag("The room the drawing has, in pixels: a width, or a width and a height such as 1920x1080, which a flowchart fits"),
    scale: scaleFlag,
    width: Flag.Int("width").pipe(
      Flag.withDescription("The drawing's width in pixels, its height following its shape, or with --height its box, the drawing centred in it. A PNG is that many pixels, whatever --scale says"),
      Flag.optional
    ),
    height: Flag.Int("height").pipe(Flag.withDescription("The drawing's height in pixels, its width following its shape unless --width is given too"), Flag.optional),
    step: stepFlag,
    pin: pinFlag,
    walk: Flag.Boolean("walk").pipe(
      Flag.withDescription("The diagram's steps played one after another as one animated SVG, for a page that can't run a board, in place of --step and --pin. A PNG or a JSON is its last step, and a diagram with no steps is as it's drawn"),
      Flag.withDefault(false)
    ),
    around: Flag.String("around").pipe(
      Flag.withDescription("A mark to draw alone, by its id, such as node:queue, with its parts and 16 pixels around them; the rest is cut off. Repeat it to draw several"),
      Flag.atLeast(0)
    ),
    type: typeFlag,
    format: formatFlag
  },
  Effect.fn("effect-diagram/cli.draw")(function*(options) {
    return yield* drawing(options)
  })
).pipe(Command.withDescription("Draw the diagram as an SVG, a PNG for an agent to look at, or its marks as JSON"), titled("draw"))

const look = Command.make(
  "look",
  {
    file: Argument.String("file").pipe(Argument.withDescription("The diagram to look at")),
    out: outFlag("Where to write it, as draw writes it. Beside the file, as .png, when left out"),
    theme: themeFlag("The PNG's colours: light unless dark is asked"),
    room: roomFlag("The room the drawing has, in pixels, as draw's"),
    scale: scaleFlag,
    step: stepFlag,
    pin: pinFlag,
    type: typeFlag,
    format: formatFlag
  },
  Effect.fn("effect-diagram/cli.look")(function*(options) {
    return yield* drawing({ ...options, out: Option.orElse(options.out, () => Option.some(beside(options.file, ".png"))), width: Option.none(), height: Option.none(), walk: false, around: [] })
  })
).pipe(Command.withDescription("Draw the diagram as a PNG beside the file, the image an agent looks at, as the server's look gives it"), titled("look"))

const marks = Command.make(
  "marks",
  {
    file: Argument.String("file").pipe(Argument.withDescription("The diagram whose marks to write")),
    out: outFlag("Where to write them, as draw writes a .json. Beside the file, as .marks.json, when left out"),
    room: roomFlag("The room the drawing has, in pixels, as draw's"),
    step: stepFlag,
    pin: pinFlag,
    type: typeFlag,
    format: formatFlag
  },
  Effect.fn("effect-diagram/cli.marks")(function*(options) {
    return yield* drawing({ ...options, out: Option.orElse(options.out, () => Option.some(beside(options.file, ".marks.json"))), theme: Option.none(), scale: 2, width: Option.none(), height: Option.none(), walk: false, around: [] })
  })
).pipe(Command.withDescription("Write the drawing's marks as JSON beside the file: each one's id, role, box and words, and how much of it a step or a pin shows"), titled("marks"))

const sheet = Command.make(
  "sheet",
  {
    file: Argument.String("file").pipe(Argument.withDescription("The diagram to draw a sheet of")),
    out: outFlag("Where to write it: a .svg, a .png or a .json, as draw writes them. Beside the file, as .sheet.svg, when left out"),
    theme: themeFlag("The sheet's colours, as draw's. A sheet is one document in one theme, so both themes take two sheets"),
    room: Flag.Int("room").pipe(
      Flag.atLeast(0),
      Flag.mapEffect(decodedBy(Diagrams.Rooms, "room", "flag")),
      Flag.withDescription("A width to draw it at, in pixels, a row of the sheet each, six at most. Its own width when left out")
    ),
    forms: Flag.Boolean("forms").pipe(
      Flag.withDescription("Each of its type's forms by room in place of its steps, a cell each, named with the widths it's the first to hold in; a type with none gives one cell"),
      Flag.withDefault(false)
    ),
    scale: scaleFlag,
    type: typeFlag,
    format: formatFlag
  },
  Effect.fn("effect-diagram/cli.sheet")(function*(options) {
    const [entries, drawer] = yield* Effect.zip(one(options.file, options), Drawer.make)
    const drawn = yield* pictured(entries.map((entry) => ({ entry, ...Answers.checked(drawer, entry) })))
    yield* drawnTo(drawn, ({ entry }) => Result.succeed(Answers.sheetOf(drawer, entry, options.room, options.forms)), { ...options, out: Option.orElse(options.out, () => Option.some(beside(options.file, ".sheet.svg"))) })
  })
).pipe(Command.withDescription("Draw the diagram at several widths and at each step, as one picture to look at once"), titled("sheet"))

const diff = Command.make(
  "diff",
  {
    before: Argument.String("before").pipe(Argument.withDescription("The diagram as it was")),
    after: Argument.String("after").pipe(Argument.withDescription("The diagram as it is")),
    out: outFlag("Where to write both drawings as one: a .svg, a .png or a .json, as draw writes them. Beside the second file, as .diff.svg, when left out"),
    theme: themeFlag("The picture's colours, as draw's"),
    room: roomFlag("The room both drawings have, in pixels, as draw's"),
    scale: scaleFlag,
    type: typeFlag,
    format: formatFlag
  },
  Effect.fn("effect-diagram/cli.diff")(function*(options) {
    const [before, after] = yield* Effect.zip(one(options.before, options), one(options.after, options))
    if (before.length !== after.length) {
      yield* display(`${options.before} holds ${Answers.counted(before.length, "diagram")} and ${options.after} ${after.length}: a diff pairs them in order, so each needs as many`)
      return yield* Failed.make()
    }
    const room = Option.getOrUndefined(options.room)
    const drawer = yield* Drawer.make
    // Both files' problems are shown, and neither is drawn while either has an error, as the server's diff answers.
    const drawn = yield* pictured([...before, ...after].map((entry) => ({ entry, ...Answers.drawn(drawer, entry, { room }) })))
    const plans = Arr.zip(drawn.slice(0, before.length), drawn.slice(before.length)).map(([was, is]) => ({ name: is.name, plan: Diff.plan(was.picture, is.picture) }))
    yield* drawnTo(plans, ({ plan }) => Result.succeed(Diff.picture(plan)), { ...options, file: options.after, out: Option.orElse(options.out, () => Option.some(beside(options.after, ".diff.svg"))) })
    const lines = plans.flatMap(({ name, plan }) => Diff.words(plan).split("\n").map((line) => `${name}: ${line}`))
    yield* Effect.forEach(lines, (line) => display(line), { discard: true })
  })
).pipe(Command.withDescription("Say what changed from one drawing to the next, what came, went and moved and how far, and draw both as one"), titled("diff"))

/** A number a drag slides, in words: its path in the model and the range it slides in. */
const slideWords = (slide: Drag.Slide): string => {
  const where = Problem.pathOf(slide.path)
  return Match.value(slide).pipe(
    Match.when({ least: Match.number, most: Match.number }, ({ least, most }) => `${where} from ${least} to ${most}`),
    Match.when({ least: Match.number }, ({ least }) => `${where} from ${least} up`),
    Match.when({ most: Match.number }, ({ most }) => `${where} up to ${most}`),
    Match.orElse(() => `${where} to any number`)
  )
}

/** Each in a list of words, the last after "and". */
const anded = (words: ReadonlyArray<string>): string => (words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`)

const choices = Command.make(
  "choices",
  {
    file: Argument.String("file").pipe(Argument.withDescription("The diagram whose part takes another state")),
    part: Argument.String("part").pipe(
      Argument.mapEffect(decodedBy(Diagrams.Part, "part", "argument")),
      Argument.withDescription("The part, by its mark's id as marks lists them: a flowchart's node as node:queue, a line as edge:site>usps, a pie's slice as slice:Dogs")
    ),
    pick: Flag.Int("pick").pipe(Flag.mapEffect(decodedBy(Diagrams.Pick, "pick", "flag")), Flag.withDescription("The choice to make, by its number on the sheet: the file is written back with it"), Flag.optional),
    out: outFlag("Where to write the sheet: a .svg, a .png or a .json, as draw writes them. Beside the file, as .choices.svg, when left out"),
    theme: themeFlag("The sheet's colours, as draw's"),
    room: roomFlag("The room each drawing has, in pixels, as draw's"),
    scale: scaleFlag,
    type: typeFlag,
    format: formatFlag
  },
  Effect.fn("effect-diagram/cli.choices")(function*(options) {
    const { fs, entries: [entry], drawer } = yield* Effect.all({ fs: FileSystem.FileSystem, entries: one(options.file, options), drawer: Drawer.make })
    const room = Option.getOrUndefined(options.room)
    // Each step is the server's: the diagram checked, then its type, the part and the pick, each refused as a problem.
    const found = Answers.checked(drawer, entry, room)
    yield* Effect.forEach(found.problems, (problem) => display(Answers.formatted(entry.name, problem)), { discard: true })
    if (found.picture === undefined) return yield* Failed.make()
    const module = Result.flatMap(yield* Handled.moduleOf(entry.type.name), (each) => Result.fromOption(each, () => Answers.noType(entry.type.name)))
    if (Result.isFailure(module)) return yield* refused(entry.name, module.failure)
    const chosen = Answers.choicesOf(drawer, module.success, entry, found.picture, options.part, room)
    if (Result.isFailure(chosen)) return yield* refused(entry.name, chosen.failure)
    const listing = chosen.success
    if (Option.isSome(options.pick)) {
      const choice = listing.choices[options.pick.value - 1]
      if (choice === undefined) return yield* refused(entry.name, Answers.noChoice(options.part, listing.choices.length, options.pick.value))
      const text = Answers.written(entry, choice.state)
      if (Result.isFailure(text)) {
        yield* Effect.forEach(text.failure, (problem) => display(Answers.formatted(entry.name, problem)), { discard: true })
        return yield* Failed.make()
      }
      yield* fs.writeFileString(options.file, text.success)
      return yield* display(`${entry.name}: made choice ${options.pick.value}, ${choice.label}`)
    }
    const slides = listing.slides.length === 0 ? undefined : `${entry.name}: ${options.part} slides ${anded(listing.slides.map(slideWords))}, more states than a sheet lists: write the ${listing.slides.length === 1 ? "number" : "numbers"} in the text`
    if (listing.choices.length === 0) return yield* display(slides ?? `${entry.name}: ${options.part} takes no other state that draws otherwise`)
    yield* drawnTo([entry], () => Result.succeed(Drag.sheet(listing.picture, listing.choices)), { ...options, out: Option.orElse(options.out, () => Option.some(beside(options.file, ".choices.svg"))) })
    yield* Effect.forEach(listing.choices, (choice, index) => display(`${entry.name}: ${index + 1}. ${choice.label}. ${choice.changes.split("\n").join(" ")}`), { discard: true })
    if (listing.left > 0) yield* display(`${entry.name}: ${listing.left} more ${listing.left === 1 ? "state wasn't" : "states weren't"} drawn, past the first ${Drag.MOST.choices} choices or ${Drag.MOST.tries} states`)
    if (slides !== undefined) yield* display(slides)
  })
).pipe(Command.withDescription("Draw each state one drag of a part can leave, on a diagram of any type, as one sheet, say what each moves, and make one with --pick"), titled("choices"))

const describe = Command.make(
  "describe",
  {
    file: Argument.String("file").pipe(Argument.withDescription("The diagram to say in words")),
    out: outFlag("A Markdown file to write. The terminal when left out"),
    type: typeFlag,
    format: formatFlag
  },
  Effect.fn("effect-diagram/cli.describe")(function*(options) {
    const [fs, entries] = yield* Effect.zip(FileSystem.FileSystem, one(options.file, options))
    const text = entries.map((entry) => entry.type.describe(entry.model)).join("\n\n")
    yield* Option.match(options.out, { onSome: (file) => fs.writeFileString(file, `${text}\n`), onNone: () => display(text) })
  })
).pipe(Command.withDescription("Say the diagram in words, as Markdown"), titled("describe"))

const fix = Command.make(
  "fix",
  {
    file: Argument.String("file").pipe(Argument.withDescription("The diagram to fix: Mermaid, JSON, JSON5, YAML or TOML")),
    type: typeFlag,
    format: formatFlag
  },
  Effect.fn("effect-diagram/cli.fix")(function*(options) {
    const [fs, [entry]] = yield* Effect.zip(FileSystem.FileSystem, one(options.file, options))
    if (entry.reader?.encode === undefined) {
      yield* display(
        entry.module
          ? `${options.file}: a module's diagrams are fixed in the editor, with the effect-diagram/check-make lint rule and oxlint --fix`
          : `${options.file}: fix writes back one diagram in a text format; give it a .mmd, .json, .json5, .yaml or .toml file`
      )
      return yield* Failed.make()
    }
    const { text, left, summary } = yield* mended(entry)
    if (text !== undefined) yield* fs.writeFileString(options.file, text)
    yield* Effect.forEach(left, (problem) => display(Answers.formatted(entry.name, problem)), { discard: true })
    yield* display(`${entry.name}: ${summary}`)
    if (left.some((problem) => problem.severity === "error")) return yield* Failed.make()
  })
).pipe(Command.withDescription("Make each problem's change, where its fix is one obvious edit, and write the file back"), titled("fix"))

const schema = Command.make(
  "schema",
  { type: Argument.String("type").pipe(Argument.mapEffect(decodedBy(Diagrams.TypeName, "type", "argument")), Argument.withDescription("The type of diagram, such as flowchart or sequence")) },
  Effect.fn("effect-diagram/cli.schema")(function*({ type }) {
    const handlers = yield* Handled.make
    const reply = yield* handlers.schema({ type })
    yield* Effect.forEach(reply.problems, (problem) => display(Answers.formatted(type, problem)), { discard: true })
    if (!("schema" in reply) || reply.schema === undefined) return yield* Failed.make()
    yield* display(yield* Schema.encodeEffect(Pretty)(reply.schema))
  })
).pipe(Command.withDescription("Write a type's JSON Schema, to write a diagram as JSON, JSON5, YAML or TOML against, as the server's schema gives it"), titled("schema"))

/**
 * A command for each of the contract's requests, by its tag, in the contract's order: a request with no command, or a
 * command with no request, doesn't compile.
 */
const COMMANDS = { types, check, draw, look, marks, sheet, diff, choices, describe, fix, schema } satisfies Record<Diagrams.Tag, unknown>

/**
 * A face of the font every command measures words in and sets a PNG's in, as `role=path[@weight]`, given once for each
 * face, before the command or after it. A flag that names no face is refused at the flag, in the words of what a face is.
 */
const fontFlag = Flag.String("font").pipe(
  Flag.mapEffect((text) =>
    Effect.fromResult(FontFile.faceOf(text)).pipe(
      Effect.mapError((expected) => CliError.InvalidValue.make({ option: "font", value: text, expected, kind: "flag" }))
    )
  ),
  Flag.withDescription("A face of the font to measure the words in and set a PNG's in, as role=path[@weight], its role regular, bold or mono, such as regular=Inter.ttf or bold=Inter.ttf@600. Repeat it for each face. Geist when left out"),
  Flag.atLeast(0)
)

/**
 * The font the `--font` flags name, provided as `Font.Current`, or the command failed where its files can't be read,
 * with why on the terminal.
 */
const fontOf = (faces: ReadonlyArray<FontFile.Face>) =>
  Fonts.fromFiles(faces).pipe(Layer.catchTag("FontFailed", (failed) => Layer.effectDiscard(Effect.andThen(display(`--font: ${failed.message}`), Failed.make()))))

/**
 * The `effect-diagram` command: a subcommand for each of the contract's requests, which answers it on files as the MCP
 * server answers it. Its handlers, the PNG writer and the font are built once its flags are read, the font from
 * `--font`, so every command measures and draws in it.
 *
 * @stability stable
 * @category instances
 * @since 0.1.0
 */
export const command = Command.make("effect-diagram").pipe(
  Command.withDescription("Check, draw, describe and fix diagrams written as Mermaid, JSON, JSON5, YAML, TOML or TypeScript: the contract's requests, as the MCP server answers them, on files"),
  Command.withSharedFlags({ font: fontFlag }),
  Command.withSubcommands(Object.values(COMMANDS)),
  Command.provide(({ font }) => Layer.mergeAll(Handlers, pngLayer).pipe(Layer.provideMerge(fontOf(font))))
)

/**
 * The command run on the arguments given, for a test or a host that brings its own platform: the command provides its
 * handlers, its PNG writer and its font itself.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const run = (args: ReadonlyArray<string>) => Command.runWith(command, { version: "0.1.0-beta.0" })(args)
