#!/usr/bin/env bun
/**
 * The `effect-diagram` bin: the CLI (`effect-diagram/Cli`) on Bun, serving every type (`effect-diagram/Types`), with the default face
 * measured and embedded in its SVG files and PNGs, and PNGs through resvg in WASM. `--devtools[=url]` sends traces
 * to Effect DevTools (ws://localhost:34437 by default). An invalid invocation is one line on stderr, as every failure
 * is, and prints no help on stdout, where the answer goes.
 */
import * as BunRuntime from "@effect/platform-bun/BunRuntime"
import * as BunServices from "@effect/platform-bun/BunServices"
import * as Agent from "effect-diagram/Agent"
import * as Cli from "effect-diagram/Cli"
import * as Diagram from "effect-diagram/Diagram"
import * as Png from "effect-diagram/Png"
import * as Text from "effect-diagram/Text"
import * as Types from "effect-diagram/Types"
import * as CliOutput from "effect/cli/CliOutput"
import * as Command from "effect/cli/Command"
import * as Console from "effect/Console"
import * as DevTools from "effect/devtools/DevTools"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import pkg from "../package.json" with { type: "json" }

const argv = process.argv.slice(2)
const stop = argv.indexOf("--")
const head = stop < 0 ? argv.length : stop
const dtIndex = argv.findIndex((arg, i) => i < head && /^--devtools(=|$)/.test(arg))
const devtools = dtIndex < 0 ? undefined : argv[dtIndex]
const dtEq = devtools === undefined ? -1 : devtools.indexOf("=")
const dtUrl = devtools !== undefined && dtEq >= 0 ? devtools.slice(dtEq + 1) : undefined
const args = dtIndex < 0 ? argv : argv.filter((_, i) => i !== dtIndex)
const host = Layer.mergeAll(
  Agent.refs(),
  Text.layerTables.pipe(Layer.provideMerge(Text.layerFontsBuiltin)),
  Png.layerWasm,
  Diagram.types(Types.all)
).pipe(Layer.provideMerge(BunServices.layer))
const traced = devtools === undefined ? host : Layer.merge(host, DevTools.layer(dtUrl))
const presenter = CliOutput.layerPresenter({
  present: (event) =>
    event._tag === "InvalidInvocation"
      ? Console.error(
        `effect-diagram: ${event.errors.map((e) => e.message).join("; ")} (see ${event.commandPath.join(" ")} --help)`
      )
      : CliOutput.defaultPresenter.present(event)
})

Command.runWith(Cli.command, { version: pkg.version })(args).pipe(
  Effect.provide(Layer.merge(traced, presenter)),
  BunRuntime.runMain
)
