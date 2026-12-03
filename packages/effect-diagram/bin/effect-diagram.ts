#!/usr/bin/env bun
/**
 * The `effect-diagram` bin: the CLI (`effect-diagram/Cli`) on Bun, serving every type, with the default face
 * measured and embedded in its SVG files and PNGs, and PNGs through resvg in WASM. `--devtools[=url]` sends traces
 * to Effect DevTools (ws://localhost:34437 by default).
 */
import * as BunRuntime from "@effect/platform-bun/BunRuntime"
import * as BunServices from "@effect/platform-bun/BunServices"
import * as Agent from "effect-diagram/Agent"
import * as Cli from "effect-diagram/Cli"
import * as Diagram from "effect-diagram/Diagram"
import * as Png from "effect-diagram/Png"
import * as Text from "effect-diagram/Text"
import * as Command from "effect/cli/Command"
import * as DevTools from "effect/devtools/DevTools"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import pkg from "../package.json" with { type: "json" }
import { types } from "./types.ts"

const argv = process.argv.slice(2)
const devtools = argv.find((arg) => /^--devtools(=|$)/.test(arg))
const host = Layer.mergeAll(
  Agent.refs(),
  Text.layerTables.pipe(Layer.provideMerge(Text.layerFontsBuiltin)),
  Png.layerWasm,
  Diagram.types(types)
).pipe(Layer.provideMerge(BunServices.layer))
const traced = devtools === undefined ? host : Layer.merge(host, DevTools.layer(devtools.split("=")[1]))

Command.runWith(Cli.command, { version: pkg.version })(argv.filter((arg) => arg !== devtools)).pipe(
  Effect.provide(traced),
  BunRuntime.runMain
)
