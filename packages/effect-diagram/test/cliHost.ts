/**
 * What the command's tests run it on: real files, a terminal 100 columns wide, no program to spawn, the modules the
 * test hands in by URL, and the command's own output layer; and `run`, which catches what it prints.
 */
import * as BunFileSystem from "@effect/platform-bun/BunFileSystem"
import * as Cli from "effect-diagram/Cli"
import * as CliOutput from "effect/cli/CliOutput"
import * as Command from "effect/cli/Command"
import type * as HelpDoc from "effect/cli/HelpDoc"
import * as Console from "effect/Console"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Path from "effect/Path"
import * as PlatformError from "effect/PlatformError"
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner"
import * as Stdio from "effect/Stdio"
import * as Terminal from "effect/Terminal"
import * as TestConsole from "effect/testing/TestConsole"
import * as fs from "node:fs"
import { pathToFileURL } from "node:url"

const terminal = Terminal.make({
  columns: Effect.succeed(100),
  rows: Effect.succeed(40),
  size: Effect.die("unused"),
  readInput: Effect.die("unused"),
  readLine: Effect.die("unused"),
  display: () => Effect.void
})

/** Modules for the command's import, by the URL of their file, which is written for `--config` to find. */
export const modules = () => {
  const served = new Map<string, () => Promise<unknown>>()
  return {
    importer: (url: string): Promise<unknown> =>
      served.get(url)?.() ?? Promise.reject(new Error(`no module at ${url}`)),
    add: (file: string, mod: () => Promise<unknown>): string => {
      fs.writeFileSync(file, "export default {}\n")
      served.set(pathToFileURL(file).href, mod)
      return file
    }
  }
}

/** A spawner on a PATH with no programs: every spawn fails as a missing program does. */
export const nothingOnPath = ChildProcessSpawner.make(() =>
  Effect.fail(PlatformError.systemError({ _tag: "NotFound", module: "ChildProcess", method: "spawn" }))
)

/** The command's environment, less the agent's services (the tests' `host`). */
export const environment = (importer: (url: string) => Promise<unknown>) =>
  Layer.mergeAll(
    BunFileSystem.layer,
    Path.layer,
    Stdio.layerTest({}),
    Layer.succeed(Terminal.Terminal, terminal),
    Layer.succeed(ChildProcessSpawner.ChildProcessSpawner, nothingOnPath),
    Layer.succeed(Cli.ConfigImport, importer),
    Cli.layerOutput
  )

/** Runs the command: its exit, the answer it printed on stdout, and the lines it said on stderr. */
export const run = (...argv: ReadonlyArray<string>) =>
  Effect.gen(function*() {
    const exit = yield* Effect.exit(Command.runWith(Cli.command, { version: "0" })(argv))
    return { exit, printed: (yield* TestConsole.logLines).join("\n"), said: yield* TestConsole.errorLines }
  }).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))

/** A subcommand's help, as the presenter is handed it. */
export const helpOf = (...argv: ReadonlyArray<string>) =>
  Effect.gen(function*() {
    const docs: Array<HelpDoc.HelpDoc> = []
    const presenter = {
      present: (e: CliOutput.Presenter.Event) => Effect.sync(() => e._tag === "Help" && docs.push(e.helpDoc))
    }
    yield* Effect.exit(
      Command.runWith(Cli.command, { version: "0" })([...argv, "--help"]).pipe(
        Effect.provide(CliOutput.layerPresenter(presenter))
      )
    )
    return docs[0]
  })
