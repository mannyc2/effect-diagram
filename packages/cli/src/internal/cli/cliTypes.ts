/**
 * What `Cli` shares with its implementation: what the command needs from its host, the import the host hands in, the
 * config file's slots, the command's one failure, the capabilities it lists, and the shapes the subcommands pass
 * between them. `Cli` re-exports the public ones.
 */
import type * as Agent from "@effect-diagram/agent/Agent"
import type * as Problem from "@effect-diagram/doc/Problem"
import type * as Text from "@effect-diagram/text/Text"
import * as CliError from "effect/cli/CliError"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import type * as FileSystem from "effect/FileSystem"
import * as Formatter from "effect/Formatter"
import type * as HttpClient from "effect/http/HttpClient"
import * as Layer from "effect/Layer"
import type * as Option from "effect/Option"
import * as Path from "effect/Path"
import type * as PlatformError from "effect/PlatformError"
import * as Predicate from "effect/Predicate"
import type * as ChildProcessSpawner from "effect/process/ChildProcessSpawner"
import * as Schema from "effect/Schema"
import type * as Stdio from "effect/Stdio"
import * as String from "effect/String"

/**
 * A module imported by its file URL, handed in by the host: the bin's is `(url) => import(url)`. The library never
 * imports by a computed path (PAT-02), and a test hands in modules of its own.
 */
export class ConfigImport extends /*#__PURE__*/ Context.Service<ConfigImport, (url: string) => Promise<unknown>>()(
  "effect-diagram/Cli/ConfigImport"
) {}

/**
 * What the subcommands need: the verbs', files, paths, stdio, a process spawner for ffmpeg, and the import. A
 * rasterizer is optional (PAT-03): draw and diff find one, and render and film fail without one (`no-rasterizer`),
 * unless film writes SVG.
 */
export type CliRequirements =
  | Agent.Requirements
  | Text.Fonts
  | Text.TextMetrics
  | FileSystem.FileSystem
  | Path.Path
  | Stdio.Stdio
  | ChildProcessSpawner.ChildProcessSpawner
  | ConfigImport

/**
 * One of the command's optional capabilities, and whether it is active here: `png`, a rasterizer (`Png.Rasterizer`);
 * `assets`, pictures by address (`Assets.Assets`); `fonts`, faces beyond the bundled default face (a `Text.Fonts` other
 * than `Text.fontsBuiltin`); `ffmpeg`, the program on PATH, which only `render` and `film` run, for
 * `--to mp4|webm|mov`.
 */
export interface Capability {
  /** Which capability: `png`, `assets`, `fonts` or `ffmpeg`. */
  readonly id: "png" | "assets" | "fonts" | "ffmpeg"
  /** Whether the host has it here: the service provided, or the program found on PATH. */
  readonly active: boolean
}

/** A config's slots, in the order they are built: each slot is built with the ones before it provided. */
export const slots = ["fonts", "assets", "rasterizer", "engines", "types"] as const
/** One of a config's slots: `fonts`, `assets`, `rasterizer`, `engines` or `types`. */
export type Slot = (typeof slots)[number]

/** The config file the command loaded, and the slots it fills in the order they are built: what `doctor` says. */
export class Loaded extends /*#__PURE__*/ Context.Service<Loaded, {
  readonly file: Option.Option<string>
  readonly slots: ReadonlyArray<Slot>
}>()("effect-diagram/Cli/Loaded") {}

/** The registries among the slots: a name the host already serves in one is replaced only when the config says so. */
export type Registry = "types" | "engines"

/**
 * One slot: a layer, built with the host's services and the slots before it. Besides what the command needs, a slot
 * may take the host's `HttpClient` (`Assets.layerHttp`'s): the bin serves one; under a host that serves none, the slot
 * gets a client that refuses every request, unsent.
 */
export type SlotLayer = Layer.Layer<never, unknown, CliRequirements | HttpClient.HttpClient>

const Slotted = /*#__PURE__*/ Schema.optional(
  /*#__PURE__*/ Schema.declare((u: unknown): u is SlotLayer => Layer.isLayer(u), { expected: "a Layer" })
)
const Names = /*#__PURE__*/ Schema.Union([
  /*#__PURE__*/ Schema.Literal(true),
  /*#__PURE__*/ Schema.Array(Schema.String)
])

/**
 * The default export of `effect-diagram.config.ts`: a record of slots, each one layer, so the loader can check each
 * against what it promises (PAT-02). `override` names what a registry slot may replace: names the host already serves
 * (a built-in type, or an engine a served type ships), per registry, or `true` for all of them.
 */
export const ConfigSchema = /*#__PURE__*/ Schema.Struct({
  /** The faces text is measured with and embedded in: holds `Text.Fonts` (its `Text.TextMetrics` read from them). */
  fonts: Slotted,
  /** Where images come from: holds `Assets.Assets`. */
  assets: Slotted,
  /** What makes PNGs: holds `Png.Rasterizer`. */
  rasterizer: Slotted,
  /** Layout engines offered by name: registers in `Layout.Engines` (`Layout.register`). */
  engines: Slotted,
  /** The types served: registers in `Diagram.Types` (`Diagram.register`). */
  types: Slotted,
  /** What a registry slot may replace of what the host serves: names, per registry, or `true` for all. */
  override: /*#__PURE__*/ Schema.optional(/*#__PURE__*/ Schema.Union([
    /*#__PURE__*/ Schema.Literal(true),
    /*#__PURE__*/ Schema.Struct({
      types: /*#__PURE__*/ Schema.optional(Names),
      engines: /*#__PURE__*/ Schema.optional(Names)
    })
  ]))
})
/** A config file's default export, as `ConfigSchema` reads it. */
export type Config = typeof ConfigSchema.Type

/** A thrown value or a failure as text: its message, else its reason (a host's own error may say no more), else itself. */
export const messageOf = (u: unknown): string =>
  Predicate.isString(u)
    ? u
    : Predicate.hasProperty(u, "message") && Predicate.isString(u.message) && u.message !== ""
    ? u.message
    : Predicate.hasProperty(u, "reason") && Predicate.isString(u.reason)
    ? u.reason
    : Formatter.format(u)

/** A message as the one line the command says: its line breaks, and the space around them, as "; ". */
export const oneLine = (text: string): string => String.replace(String.trim(text), /\s*\n\s*/g, "; ")

/** Why the command stopped: `code` tells the reasons apart, and `message` is the one line the command says. */
export class CliFailure extends /*#__PURE__*/ Schema.TaggedError<
  CliFailure,
  { readonly "~effect-diagram/cli/CliFailure": unique symbol }
>()("CliFailure", {
  code: /*#__PURE__*/ Schema.Literals([
    // The config file: it did not import, is no record of slots, or a slot failed, held nothing or took a name.
    "not-loaded",
    "not-a-config",
    "build-failed",
    "missing",
    "clash",
    // Filming: nothing to rasterize, encode or film with, nothing to film, or nowhere to write.
    "no-rasterizer",
    "no-encoder",
    "video-failed",
    "no-frames",
    "not-animation",
    "to-terminal",
    "out-taken"
  ]),
  message: Schema.String,
  cause: /*#__PURE__*/ Schema.optional(/*#__PURE__*/ Schema.Defect())
}) {
  override get [CliError.userMessage](): string {
    return this.message
  }
}

/** A failure of the command, its message on one line. */
export const failure = (code: CliFailure["code"], message: string, cause?: unknown): CliFailure =>
  new CliFailure({ code, message: oneLine(message), cause })

/** Why a module was not imported, said of its file. */
export const notImported = (file: string, code: CliFailure["code"]) => (cause: unknown): CliFailure =>
  failure(code, `${file}: cannot import it: ${messageOf(cause)}`, cause)

/** A module's exports, imported by its file's URL through the host's `ConfigImport`. */
export const importFile = /*#__PURE__*/ Effect.fnUntraced(function*(file: string, code: CliFailure["code"]) {
  const path = yield* Path.Path
  const importer = yield* ConfigImport
  const failed = notImported(file, code)
  const url = yield* Effect.mapError(path.toFileUrl(path.resolve(file)), failed)
  return yield* Effect.tryPromise({ try: () => importer(url.href), catch: failed })
})

/** A diagram file: what the verb reads, and the form it is written back in. */
export interface Read {
  readonly file: string
  readonly input: Agent.Input
  readonly form: "json" | "wrapped" | "lines" | "mermaid"
}

/** A subcommand's parsed arguments and flags. */
export type Given = Readonly<Record<string, unknown>>

/** What a subcommand did once its verb answered: the file it wrote, and the problems whose errors exit 1. */
export interface After {
  readonly wrote?: string | undefined
  readonly refused?: ReadonlyArray<Problem.Problem> | undefined
  readonly extraProblems?: ReadonlyArray<Problem.Problem> | undefined
}

/** What a verb's reading and writing may fail with, before the command says it in one line. */
export type Errors = Problem.DiagramError | Schema.SchemaError | PlatformError.PlatformError
