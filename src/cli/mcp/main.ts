#!/usr/bin/env bun
/**
 * `effect-diagram-mcp`: the library's MCP server over stdin and stdout, for an agent that launches it, with Bun's
 * platform and resvg's PNG writer, measuring its words in the font `--fonts` names and setting a PNG's in it, or in
 * Geist where it names none. stdout carries the protocol, so nothing else may write to it: logs go to stderr, and so
 * does why a font can't be read, which ends the server before it reads a request.
 *
 *   effect-diagram-mcp --fonts regular=Inter.ttf,bold=Inter.ttf@600,mono=JetBrainsMono.ttf
 */
import { BunRuntime, BunServices } from "@effect/platform-bun"
import { Effect, Layer, Logger, Result } from "effect"
import { CliError, Command, Flag } from "effect/cli"
import * as Png from "effect-diagram/png"
import { layerStdio } from "./Tools.ts"

const { FontFile, Fonts } = Png

/** The font's faces, apart by commas, each `role=path[@weight]`, as one of an MCP client's `args`. */
const fonts = Flag.String("fonts").pipe(
  Flag.mapEffect((text) =>
    Effect.fromResult(Result.all(text.split(",").map((face) => FontFile.faceOf(face)))).pipe(
      Effect.mapError((expected) => CliError.InvalidValue.make({ option: "fonts", value: text, expected, kind: "flag" }))
    )
  ),
  Flag.withDescription("The font to measure the words in and set the PNGs' in: its faces apart by commas, each role=path[@weight], its role regular, bold or mono, such as regular=Inter.ttf,bold=Inter.ttf@600. Geist when left out"),
  Flag.withDefault([])
)

/**
 * The server, its handlers and its PNG writer built under the font its flag names. A font that can't be read is the
 * command's failure in the reader's words, which the runner writes to stderr, where a logged error would reach stdout.
 */
const server = Command.make("effect-diagram-mcp", { fonts }, ({ fonts }) =>
  Layer.launch(layerStdio.pipe(Layer.provide(Png.layer), Layer.provide(Fonts.fromFiles(fonts)))).pipe(
    Effect.catchTag("FontFailed", (failed) => Effect.fail(CliError.UserError.make({ cause: failed, userMessage: `--fonts: ${failed.message}` })))
  ))

Command.run(server, { version: "0.1.0-beta.0" }).pipe(Effect.provideService(Logger.LogToStderr, true), Effect.provide(BunServices.layer), BunRuntime.runMain)
