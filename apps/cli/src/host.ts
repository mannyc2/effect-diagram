/**
 * The bin's host: the command (`effect-diagram/Cli`) on Bun, serving every type (`effect-diagram/Types`), with the
 * default face measured and embedded in its SVG files and PNGs, PNGs through resvg in WASM, modules imported by Bun,
 * and every log line on stderr, so a warning never lands in an answer on stdout or in the MCP stream.
 *
 * Of the command's optional capabilities (`Cli.capabilities`, which `effect-diagram doctor` says), it promises `png`:
 * the rasterizer, which reads `@resvg/resvg-wasm`, an optional peer dependency, on the first PNG. It holds no assets and
 * no faces beyond the default face, which a config file adds, and finds ffmpeg where PATH has it.
 */
import * as Agent from "@effect-diagram/agent/Agent"
import * as Cli from "@effect-diagram/cli/Cli"
import * as Png from "@effect-diagram/render/Png"
import * as Text from "@effect-diagram/text/Text"
import * as Types from "@effect-diagram/types/Types"
import * as BunServices from "@effect/platform-bun/BunServices"
import * as Array from "effect/Array"
import * as Cause from "effect/Cause"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Logger from "effect/Logger"
import * as Option from "effect/Option"
import * as Runtime from "effect/Runtime"
import * as String from "effect/String"

/**
 * What the command runs on: the verbs' services, a rasterizer, the platform's, the import, the output, and logs on
 * stderr.
 */
export const layer: Layer.Layer<
  Cli.CliRequirements | Png.Rasterizer | BunServices.BunServices,
  Png.PngError
> = /*#__PURE__*/ Layer
  .mergeAll(
    /*#__PURE__*/ Agent.refs(),
    /*#__PURE__*/ Text.layerTables.pipe(/*#__PURE__*/ Layer.provideMerge(Text.layerFontsBuiltin)),
    Png.layerWasm,
    Types.layer,
    /*#__PURE__*/ Layer.succeed(Cli.ConfigImport, (url: string) => import(url)),
    /*#__PURE__*/ Layer.succeed(Logger.LogToStderr, true),
    Cli.layerOutput
  ).pipe(/*#__PURE__*/ Layer.provideMerge(BunServices.layer))

/**
 * What `runMain` reports on its own, logged where this host logs: a failure nothing said yet (a defect), on stderr.
 * The bin runs `runMain` with its reporting off, since it logs outside the host's services, on stdout.
 */
export const logUnreported = (cause: Cause.Cause<unknown>): Effect.Effect<void> =>
  Cause.hasInterruptsOnly(cause) || !Runtime.getErrorReported(Cause.squash(cause))
    ? Effect.void
    : Effect.logError(cause)

/**
 * `--devtools[=url]` taken out of the arguments, when it comes before any `--`: the arguments left, and the DevTools
 * URL, `undefined` for the default one (ws://localhost:34437).
 */
export const devtools = (argv: ReadonlyArray<string>): {
  readonly args: ReadonlyArray<string>
  readonly devtools: Option.Option<string | undefined>
} => {
  const head = Option.getOrElse(Array.findFirstIndex(argv, (arg) => arg === "--"), () => argv.length)
  const at = Array.findFirstIndex(argv, (arg, i) => i < head && /^--devtools(?:=|$)/.test(arg))
  if (Option.isNone(at)) return { args: argv, devtools: Option.none() }
  const flag = argv[at.value] ?? ""
  const url = Option.map(String.indexOf(flag, "="), (eq) => String.slice(flag, eq + 1))
  return { args: Array.remove(argv, at.value), devtools: Option.some(Option.getOrUndefined(url)) }
}
