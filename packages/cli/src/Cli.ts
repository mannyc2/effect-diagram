/**
 * The `effect-diagram` command, derived from the verbs' Schemas (flags read off the Schema AST), so the CLI, MCP
 * and the TypeScript API never drift. Platform runtimes appear only in the bin entry, the package
 * `effect-diagram-cli`; flags and files, never environment variables or Config, set every option.
 *
 *   effect-diagram draw flow.mmd --png flow.png --width 390 --look brand.json
 *   effect-diagram check flow.json --fix
 *   effect-diagram edit flow.mmd --ops ops.json
 *   effect-diagram render flow.mmd --to mp4
 *   effect-diagram render story.json --to mp4
 *   effect-diagram film hero.json --to mp4
 *   effect-diagram mcp
 *   effect-diagram doctor
 *
 * A verb's subcommand takes its diagrams as files (JSON: `{type, model}`, or a model of `--type`, else of the type it
 * fits best; other text is Mermaid or the line form) and the rest of its Schema as flags: strings, numbers and choices
 * as they are, anything else JSON, inline or in a file (numbers may be listed as `300,600`). The answer is printed as
 * JSON on stdout, with `wrote` naming the file a command wrote. `draw` writes its PNG beside the diagram (`a.mmd` to
 * `a.png`), or the picture to `--png`'s or `--svg`'s file; given several diagrams it draws a few at once, large and
 * small by turns, and prints an answer for each in their order. `check --fix` applies each problem's fix, checks again
 * until no fix changes anything, and writes the diagram back in its file's own form (JSON, the line form or Mermaid),
 * so salvage's removals never reach the file; `edit --write` writes its new diagram back the same way. Neither turns
 * a file into another form: where its own can't hold the diagram, nothing is written. Every file is written whole or
 * not at all: staged beside its place, then renamed over it.
 *
 * `render` films a diagram's build, a story's entries played in order (a JSON file as `Story.SpecSchema` writes a
 * story), or a module's `Frames.Seekable`: PNG frames into a folder (the default), raw RGBA on stdout (`--to rgba`), or
 * a video through ffmpeg on PATH (`--to mp4|webm|mov`), which is never a dependency.
 * `film` records a film on a page of its own (DESIGN-3 §15's recorded page): a film written as JSON, the film the
 * agent's `film_plan` tool plans (a cast of the types served, each with a script, on a page), or a module's film. Its
 * frames go where render's go, or as SVG into a folder (`--to svg`), which takes no rasterizer.
 *
 * What the command can do depends on its host (PAT-03): a rasterizer (PNG), pictures by address (assets), faces beyond
 * the default face (fonts) and ffmpeg on PATH are each optional, and none is asked of the host. `capabilities` lists
 * them, each found or not. `types` says them on stderr after its list; `doctor` says them with the types served and
 * the config file read, after trying a rasterizer on one pixel, and exits 0. Without a rasterizer, draw and diff write
 * no PNG, and render and film fail (`NoRasterizer`), unless film writes SVG.
 *
 * `--config <file>`, on any subcommand, loads a file of layers (by default `./effect-diagram.config.ts`, when there is
 * one): its default export is a record of slots, `{ fonts, assets, rasterizer, engines, types }`, each one layer
 * (`Config`), built in that order, each checked against what it promises, and provided over the host's own. A slot
 * that registers a type or an engine under a name the host already serves fails, unless `override` names it.
 *
 * A check with errors left, a refused edit, a diagram its file's form can't hold, a picture asked for and not drawn, a
 * file that can't be read or written, or a config that fails exits 1, with one line on stderr that says why
 * (`layerOutput`).
 *
 * `effect/cli` is unstable in Effect 4, so the module and `command` are tagged unstable and the root barrel does
 * not re-export them.
 *
 * @stability unstable
 * @since 1.0.0
 */
import * as Array from "effect/Array"
import type * as CliError from "effect/cli/CliError"
import * as CliOutput from "effect/cli/CliOutput"
import * as Command from "effect/cli/Command"
import * as Flag from "effect/cli/Flag"
import * as Console from "effect/Console"
import * as Data from "effect/Data"
import * as Layer from "effect/Layer"
import type * as Option from "effect/Option"
import * as Capabilities from "./internal/cli/capabilities.ts"
import type { CliRequirements, ConfigFileError } from "./internal/cli/cliTypes.ts"
import * as Loader from "./internal/cli/config.ts"
import * as Film from "./internal/cli/film.ts"
import * as Render from "./internal/cli/render.ts"
import * as Verbs from "./internal/cli/verbs.ts"

export {
  /**
   * The command's optional capabilities, each found or not here: `png` and `assets` as `Agent.capabilities` reads them,
   * `fonts` (faces beyond the bundled default face) and `ffmpeg` (`ffmpeg -version` run on PATH through the host's
   * spawner, absent unless it exits 0 within two seconds). What `types` and `doctor` say, and what a host's test
   * checks against what the host promises.
   * @stability unstable
   */
  capabilities
} from "./internal/cli/capabilities.ts"
export {
  /**
   * A config slot's layer failed as it was built.
   * @stability unstable
   */
  BuildFailed,
  /**
   * A registry slot registers names the host already serves, which the config's `override` does not name.
   * @stability unstable
   */
  Clash,
  /**
   * The config file failed: its message names the file and the slot.
   * @stability unstable
   */
  ConfigFileError,
  /**
   * A module imported by its file URL, handed in by the host (the bin's is `(url) => import(url)`).
   * @stability unstable
   */
  ConfigImport,
  /**
   * The encoder exited with a code other than 0.
   * @stability unstable
   */
  /**
   * A config slot built, but holds nothing of what it promises.
   * @stability unstable
   */
  Missing,
  /**
   * The encoder is not on PATH.
   * @stability unstable
   */
  NoEncoder,
  /**
   * The animation gave no frame.
   * @stability unstable
   */
  NoFrames,
  /**
   * No rasterizer is provided, and the frames asked for need one: the message names the layers that provide one.
   * @stability unstable
   */
  NoRasterizer,
  /**
   * The config module's default export is not a record of slots.
   * @stability unstable
   */
  NotAConfig,
  /**
   * A module's default export is not what the command films (render's `Frames.Seekable`, film's film), or the module
   * did not import.
   * @stability unstable
   */
  NotAnimation,
  /**
   * The config module did not import.
   * @stability unstable
   */
  NotLoaded,
  /**
   * Where frames were to go is taken.
   * @stability unstable
   */
  OutTaken,
  /**
   * Rendering or filming failed.
   * @stability unstable
   */
  RenderError,
  /**
   * Raw frames asked for on a stdout that is a terminal.
   * @stability unstable
   */
  ToTerminal,
  /**
   * The host's `Video.Encoder` could not write the video, and said why.
   * @stability unstable
   */
  VideoFailed
} from "./internal/cli/cliTypes.ts"
export type {
  /**
   * One of the command's optional capabilities, and whether it is active here: `png`, `assets`, `fonts` or `ffmpeg`.
   * @stability unstable
   */
  Capability,
  /**
   * What the subcommands need from their host. A rasterizer is not among them: it is optional (PAT-03).
   * @stability unstable
   */
  CliRequirements,
  /**
   * The default export of `effect-diagram.config.ts`: a record of slots, each one layer.
   * @stability unstable
   */
  Config,
  /**
   * One of a config's slots: `fonts`, `assets`, `rasterizer`, `engines` or `types`, built in that order.
   * @stability unstable
   */
  Slot
} from "./internal/cli/cliTypes.ts"

/**
 * Effect's formatter, but for a failure: one line, `effect-diagram: <why>`. Whether to colour is read off the terminal
 * as it formats help or the version, and never before: on Bun, reading `process.stdout` early makes `console.log` drop
 * what it writes past a full pipe (64 KiB), the tail of a long answer.
 */
const formatter: CliOutput.Formatter = {
  formatHelpDoc: (doc) => CliOutput.defaultFormatter().formatHelpDoc(doc),
  formatCliError: (error) => CliOutput.defaultFormatter().formatCliError(error),
  formatError: (error) => `effect-diagram: ${error.message}`,
  formatVersion: (name, version) => CliOutput.defaultFormatter().formatVersion(name, version),
  formatErrors: (errors) => CliOutput.defaultFormatter().formatErrors(errors)
}

/** Whether the command was asked for wrongly: a flag or argument it can't take. */
const isInvalidInvocation = /*#__PURE__*/ Data.taggedEnum<CliOutput.Presenter.Event>().$is("InvalidInvocation")

/**
 * How the command speaks: a failure is one line on stderr, `effect-diagram: <why>`, as is an invalid invocation, with
 * the help to read; help and the version as Effect's CLI writes them, coloured where the terminal can.
 * @stability unstable
 */
export const layerOutput: Layer.Layer<never> = /*#__PURE__*/ Layer.mergeAll(
  /*#__PURE__*/ Layer.succeed(CliOutput.Formatter, formatter),
  /*#__PURE__*/ CliOutput.layerPresenter({
    present: (event) =>
      isInvalidInvocation(event)
        ? Console.error(
          `effect-diagram: ${Array.join(Array.map(event.errors, (e) => e.message), "; ")} (see ${
            Array.join(event.commandPath, " ")
          } --help)`
        )
        : CliOutput.defaultPresenter.present(event)
  })
)

/**
 * The config's layers as `--config` finds them, for a host that keeps them built (`--watch`): the command loads none.
 * @stability unstable
 */
export const layerConfig = Loader.layer

/**
 * The root command: one subcommand per verb, `render`, `film`, `mcp`, `types` and `doctor`, with `--config` shared by
 * all of them.
 * @stability unstable
 */
export const command: Command.Command<
  "effect-diagram",
  { readonly config: Option.Option<string> },
  { readonly config: Option.Option<string> },
  CliError.UserError | ConfigFileError,
  CliRequirements
> = /*#__PURE__*/ (() =>
  Command.make("effect-diagram").pipe(
    Command.withDescription(
      "Diagrams as data: guide, check, draw, edit and diff them, list a part's moves, film their builds, their " +
        "stories or a film they act in, or serve the verbs over MCP; doctor says what this host can do. --config " +
        "loads a file of layers; the bin also takes --watch to run the command again when a file it read changes, " +
        "--devtools[=url] to send traces to Effect DevTools, and --otlp[=url] to send traces, metrics and logs to " +
        "an OpenTelemetry collector."
    ),
    Command.withSharedFlags({
      config: Flag.optional(
        Flag.withDescription(
          Flag.File("config", { mustExist: true }),
          "A file of layers to serve (by default ./effect-diagram.config.ts, when there is one)"
        )
      )
    }),
    Command.withSubcommands([
      ...Verbs.verbs(),
      Render.command(),
      Film.command(),
      Verbs.mcp(),
      Verbs.types(),
      Capabilities.doctor()
    ]),
    Command.provide(({ config }) => Loader.layer(config))
  ))()
