/**
 * What `Cli` shares with its implementation: what the command needs from its host, the import the host hands in, the
 * config file's slots and their error, the error of render and film, the capabilities it lists, and the shapes the
 * subcommands pass between them. `Cli` re-exports the public ones.
 */
import type * as Agent from "@effect-diagram/agent/Agent"
import type * as Problem from "@effect-diagram/doc/Problem"
import type * as Text from "@effect-diagram/text/Text"
import * as Array from "effect/Array"
import * as CliError from "effect/cli/CliError"
import * as Context from "effect/Context"
import type * as FileSystem from "effect/FileSystem"
import * as Formatter from "effect/Formatter"
import type * as HttpClient from "effect/http/HttpClient"
import type * as Layer from "effect/Layer"
import type * as Option from "effect/Option"
import type * as Path from "effect/Path"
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
 * rasterizer is optional (PAT-03): draw and diff find one, and render and film fail without one (`NoRasterizer`),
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

/**
 * The default export of `effect-diagram.config.ts`: a record of slots, each one layer, so the loader can check each
 * against what it promises (PAT-02). `override` names what a registry slot may replace: names the host already serves
 * (a built-in type, or an engine a served type ships), per registry, or `true` for all of them.
 */
export interface Config {
  /** The faces text is measured with and embedded in: holds `Text.Fonts` (its `Text.TextMetrics` read from them). */
  readonly fonts?: SlotLayer | undefined
  /** Where images come from: holds `Assets.Assets`. */
  readonly assets?: SlotLayer | undefined
  /** What makes PNGs: holds `Png.Rasterizer`. */
  readonly rasterizer?: SlotLayer | undefined
  /** Layout engines offered by name: registers in `Layout.Engines` (`Layout.register`). */
  readonly engines?: SlotLayer | undefined
  /** The types served: registers in `Diagram.Types` (`Diagram.register`). */
  readonly types?: SlotLayer | undefined
  /** What a registry slot may replace of what the host serves: names, per registry, or `true` for all. */
  readonly override?:
    | true
    | {
      readonly types?: true | ReadonlyArray<string> | undefined
      readonly engines?: true | ReadonlyArray<string> | undefined
    }
    | undefined
}

/** A thrown value or a failure as text: its message, else its reason (`PngError`, `FontError`), else itself. */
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

const SlotName = /*#__PURE__*/ Schema.Literals(slots)

/** The module did not import: it is missing, or it threw. */
export class NotLoaded
  extends /*#__PURE__*/ Schema.TaggedClass<NotLoaded, { readonly "~effect-diagram/cli/NotLoaded": unique symbol }>()(
    "NotLoaded",
    {
      cause: /*#__PURE__*/ Schema.Defect()
    }
  )
{}

/** The module's default export is not a record of slots. */
export class NotAConfig
  extends /*#__PURE__*/ Schema.TaggedClass<NotAConfig, { readonly "~effect-diagram/cli/NotAConfig": unique symbol }>()(
    "NotAConfig",
    {
      message: Schema.String
    }
  )
{}

/** A slot's layer failed as it was built. */
export class BuildFailed extends /*#__PURE__*/ Schema.TaggedClass<
  BuildFailed,
  { readonly "~effect-diagram/cli/BuildFailed": unique symbol }
>()("BuildFailed", {
  slot: SlotName,
  cause: /*#__PURE__*/ Schema.Defect()
}) {}

/** A slot's layer built, but holds no `service`, what the slot promises. */
export class Missing
  extends /*#__PURE__*/ Schema.TaggedClass<Missing, { readonly "~effect-diagram/cli/Missing": unique symbol }>()(
    "Missing",
    {
      slot: SlotName,
      service: Schema.String
    }
  )
{}

/** A registry slot registers names the host already serves, which the config's `override` does not name. */
export class Clash
  extends /*#__PURE__*/ Schema.TaggedClass<Clash, { readonly "~effect-diagram/cli/Clash": unique symbol }>()("Clash", {
    slot: /*#__PURE__*/ Schema.Literals(["types", "engines"]),
    names: /*#__PURE__*/ Schema.Array(Schema.String)
  })
{}

const quoted = (names: ReadonlyArray<string>): string => Array.join(Array.map(names, (n) => `"${n}"`), ", ")

const configSaid = (file: string, r: NotLoaded | NotAConfig | BuildFailed | Missing | Clash): string => {
  switch (r._tag) {
    case "NotLoaded":
      return `${file}: cannot import it: ${messageOf(r.cause)}`
    case "NotAConfig":
      return `${file}: not a config: ${r.message}`
    case "BuildFailed":
      return `${file}: the ${r.slot} slot failed: ${messageOf(r.cause)}`
    case "Missing":
      return `${file}: the ${r.slot} slot provides no ${r.service}`
    case "Clash":
      return `${file}: the ${r.slot} slot registers ${Array.join(r.names, ", ")}, which the host already serves; ` +
        `to replace ${r.names.length === 1 ? "it" : "them"}, add override: { ${r.slot}: [${quoted(r.names)}] }`
  }
}

/**
 * The config file failed: it did not import, is not a record of slots, or a slot failed to build, broke its promise
 * or took a name the host serves. Its message names the file and the slot, and is the one line the command says.
 */
export class ConfigFileError extends /*#__PURE__*/ Schema.TaggedError<
  ConfigFileError,
  { readonly "~effect-diagram/cli/ConfigFileError": unique symbol }
>()("ConfigFileError", {
  file: Schema.String,
  reason: /*#__PURE__*/ Schema.Union([NotLoaded, NotAConfig, BuildFailed, Missing, Clash])
}) {
  override get message(): string {
    return oneLine(configSaid(this.file, this.reason))
  }
  override get [CliError.userMessage](): string {
    return this.message
  }
}

/** The encoder is not on PATH. */
export class NoEncoder
  extends /*#__PURE__*/ Schema.TaggedClass<NoEncoder, { readonly "~effect-diagram/cli/NoEncoder": unique symbol }>()(
    "NoEncoder",
    {
      program: Schema.String
    }
  )
{}

/** The encoder exited with a code other than 0, and said why on its stderr. */
export class EncoderFailed extends /*#__PURE__*/ Schema.TaggedClass<
  EncoderFailed,
  { readonly "~effect-diagram/cli/EncoderFailed": unique symbol }
>()("EncoderFailed", {
  program: Schema.String,
  code: Schema.Int,
  stderr: Schema.String
}) {}

/** The host's `Video.Encoder` could not write the video, and said why. */
export class VideoFailed extends /*#__PURE__*/ Schema.TaggedClass<
  VideoFailed,
  { readonly "~effect-diagram/cli/VideoFailed": unique symbol }
>()("VideoFailed", {
  reason: Schema.String
}) {}

/** The animation gave no frame. */
export class NoFrames
  extends /*#__PURE__*/ Schema.TaggedClass<NoFrames, { readonly "~effect-diagram/cli/NoFrames": unique symbol }>()(
    "NoFrames",
    {}
  )
{}

/**
 * A module's default export is not what the command films (render's `Frames.Seekable`, film's film), or the module did
 * not import.
 */
export class NotAnimation extends /*#__PURE__*/ Schema.TaggedClass<
  NotAnimation,
  { readonly "~effect-diagram/cli/NotAnimation": unique symbol }
>()("NotAnimation", {
  file: Schema.String,
  why: Schema.String
}) {}

/** Raw frames asked for on a stdout that is a terminal. */
export class ToTerminal
  extends /*#__PURE__*/ Schema.TaggedClass<ToTerminal, { readonly "~effect-diagram/cli/ToTerminal": unique symbol }>()(
    "ToTerminal",
    {}
  )
{}

/** Where frames were to go is a file, or a folder holding more than the command's frames: it replaces neither. */
export class OutTaken
  extends /*#__PURE__*/ Schema.TaggedClass<OutTaken, { readonly "~effect-diagram/cli/OutTaken": unique symbol }>()(
    "OutTaken",
    {
      path: Schema.String,
      why: Schema.String
    }
  )
{}

/** No rasterizer is provided, and the frames asked for need one: the message names the layers that provide one. */
export class NoRasterizer extends /*#__PURE__*/ Schema.TaggedClass<
  NoRasterizer,
  { readonly "~effect-diagram/cli/NoRasterizer": unique symbol }
>()("NoRasterizer", {}) {}

const renderSaid = (
  r: NoEncoder | EncoderFailed | VideoFailed | NoFrames | NotAnimation | ToTerminal | OutTaken | NoRasterizer
): string => {
  switch (r._tag) {
    case "NoEncoder":
      return `${r.program} is not on PATH: install ${r.program}, or write PNG frames with --to png`
    case "EncoderFailed": {
      const stderr = String.trim(r.stderr)
      return `${r.program} exited with code ${r.code}${stderr === "" ? "" : `: ${stderr}`}`
    }
    case "VideoFailed":
      return `the video was not written: ${r.reason}`
    case "NoFrames":
      return "the animation has no frames"
    case "NotAnimation":
      return `${r.file}: ${r.why}`
    case "ToTerminal":
      return "--to rgba writes raw frames for a pipe, and stdout is a terminal: pipe it into a program, or use --to png"
    case "OutTaken":
      return `${r.path} ${r.why}`
    case "NoRasterizer":
      return "no rasterizer to film frames with: provide Png.layerWasm, Png.layerWasmPool or Png.layerNative " +
        "(a config's rasterizer slot holds one)"
  }
}

/**
 * Rendering or filming failed: no rasterizer, no encoder, the encoder failed, no frames, nothing to film in a module,
 * or nowhere to write.
 */
export class RenderError extends /*#__PURE__*/ Schema.TaggedError<
  RenderError,
  { readonly "~effect-diagram/cli/RenderError": unique symbol }
>()("RenderError", {
  reason: /*#__PURE__*/ Schema.Union([
    NoEncoder,
    EncoderFailed,
    VideoFailed,
    NoFrames,
    NotAnimation,
    ToTerminal,
    OutTaken,
    NoRasterizer
  ])
}) {
  override get message(): string {
    return oneLine(renderSaid(this.reason))
  }
  override get [CliError.userMessage](): string {
    return this.message
  }
}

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
