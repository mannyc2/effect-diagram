#!/usr/bin/env bun
/**
 * The `effect-diagram` bin: the CLI (`effect-diagram/Cli`) on its host (`../src/host.ts`). `--devtools[=url]` sends
 * traces to Effect DevTools (ws://localhost:34437 by default). A failure is one line on stderr, as is an invalid
 * invocation, which prints no help on stdout, where the answer goes; a defect is logged on stderr too.
 */
import * as Cli from "@effect-diagram/cli/Cli"
import * as BunRuntime from "@effect/platform-bun/BunRuntime"
import * as Command from "effect/cli/Command"
import * as DevTools from "effect/devtools/DevTools"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import pkg from "../package.json" with { type: "json" }
import * as Host from "../src/host.ts"

const { args, devtools } = Host.devtools(process.argv.slice(2))

Command.runWith(Cli.command, { version: pkg.version })(args).pipe(
  Effect.tapCause(Host.logUnreported),
  Effect.provide(Option.match(devtools, {
    onNone: () => Host.layer,
    onSome: (url) => Layer.merge(Host.layer, DevTools.layer(url))
  })),
  BunRuntime.runMain({ disableErrorReporting: true })
)
