/**
 * What the command's tests run it on: real files, a terminal 100 columns wide, no program to spawn, the modules the
 * test hands in by URL, and the command's own output layer; and `run`, which catches what it prints.
 */
import * as Cli from "@effect-diagram/cli/Cli"
import * as BunFileSystem from "@effect/platform-bun/BunFileSystem"
import * as Array from "effect/Array"
import * as CliOutput from "effect/cli/CliOutput"
import * as Command from "effect/cli/Command"
import type * as HelpDoc from "effect/cli/HelpDoc"
import * as Console from "effect/Console"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import * as Path from "effect/Path"
import * as PlatformError from "effect/PlatformError"
import * as ChildProcess from "effect/process/ChildProcess"
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner"
import * as Schema from "effect/Schema"
import * as Sink from "effect/Sink"
import * as Stdio from "effect/Stdio"
import * as Stream from "effect/Stream"
import * as String from "effect/String"
import * as Terminal from "effect/Terminal"
import * as TestConsole from "effect/testing/TestConsole"

const terminal = Terminal.make({
  columns: Effect.succeed(100),
  rows: Effect.succeed(40),
  size: Effect.die("unused"),
  readInput: Effect.die("unused"),
  readLine: Effect.die("unused"),
  display: () => Effect.void
})

/**
 * A folder of the test's own, by its real path, removed when the test's scope closes: `at` names a file in it, `put`
 * writes one and names it, and `staged` lists the staging folders atomic writes leave behind, none whether a write went
 * through or not.
 */
export const folder = (prefix: string) =>
  Effect.gen(function*() {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const dir = yield* fs.realPath(yield* fs.makeTempDirectoryScoped({ prefix }))
    const at = (...names: ReadonlyArray<string>) => path.join(dir, ...names)
    return {
      dir,
      at,
      put: (name: string, text: string) => Effect.as(fs.writeFileString(at(name), text), at(name)),
      staged: Effect.map(fs.readDirectory(dir), Array.filter((name) => String.startsWith(name, ".effect-diagram-")))
    }
  })

/** Modules for the command's import, by the URL of their file, which is written for `--config` to find. */
export const modules = () => {
  const served = new Map<string, () => Promise<unknown>>()
  return {
    importer: (url: string): Promise<unknown> =>
      served.get(url)?.() ?? Promise.reject(new Error(`no module at ${url}`)),
    add: (file: string, mod: () => Promise<unknown>) =>
      Effect.gen(function*() {
        const fs = yield* FileSystem.FileSystem
        const path = yield* Path.Path
        yield* fs.writeFileString(file, "export default {}\n")
        served.set((yield* path.toFileUrl(path.resolve(file))).href, mod)
        return file
      })
  }
}

/** A spawner on a PATH with no programs: every spawn fails as a missing program does. */
export const nothingOnPath = ChildProcessSpawner.make(() =>
  Effect.fail(PlatformError.systemError({ _tag: "NotFound", module: "ChildProcess", method: "spawn" }))
)

/** What a fake ffmpeg was asked to run, and the bytes piped into it. */
export interface Spawned {
  readonly command: string
  readonly args: ReadonlyArray<string>
  bytes: number
}

/** ffmpeg as a fake: it counts what it is piped, then exits with `code`, writing its output file only on a 0. */
export const ffmpeg = (spawned: Array<Spawned>, code = 0, stderr = "") =>
  Effect.map(Effect.service(FileSystem.FileSystem), (fs) =>
    ChildProcessSpawner.make((command) =>
      Effect.sync(() => {
        const standard = ChildProcess.isStandardCommand(command)
        const args = standard ? Array.map(command.args, globalThis.String) : []
        const call: Spawned = { command: standard ? command.command : "", args, bytes: 0 }
        spawned.push(call)
        const exited = Effect.as(
          code === 0 ? fs.writeFileString(args.at(-1) ?? "", "a video") : Effect.void,
          ChildProcessSpawner.ExitCode(code)
        )
        return ChildProcessSpawner.makeHandle({
          pid: ChildProcessSpawner.ProcessId(1),
          exitCode: exited,
          exitStatus: Effect.map(exited, (c) => ({ _tag: "Exited", code: c }) as const),
          isRunning: Effect.succeed(false),
          kill: () => Effect.void,
          stdin: Sink.forEach((chunk: Uint8Array) => Effect.sync(() => void (call.bytes += chunk.length))),
          stdout: Stream.empty,
          stderr: Stream.encodeText(Stream.make(stderr)),
          all: Stream.empty,
          getInputFd: () => Sink.drain,
          getOutputFd: () => Stream.empty,
          unref: Effect.succeed(Effect.void)
        })
      })
    ))

/** The command run with a fake ffmpeg on PATH. */
export const withFfmpeg = (spawned: Array<Spawned>, code?: number, stderr?: string) =>
  Effect.provideServiceEffect(ChildProcessSpawner.ChildProcessSpawner, ffmpeg(spawned, code, stderr))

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

/** What `Console` was handed, as text: the command logs strings. */
const asText = (lines: ReadonlyArray<unknown>) => Array.map(lines, (line) => globalThis.String(line))

/** Runs the command: its exit, the answer it printed on stdout, and the lines it said on stderr. */
export const run = (...argv: ReadonlyArray<string>) =>
  Effect.gen(function*() {
    const exit = yield* Effect.exit(Command.runWith(Cli.command, { version: "0" })(argv))
    return {
      exit,
      printed: Array.join(asText(yield* TestConsole.logLines), "\n"),
      said: asText(yield* TestConsole.errorLines)
    }
  }).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))

/** JSON the command answered with, or a file holds, read field by field as a client reads it. */
export const answer = Schema.decodeEffect(Schema.fromJsonString(Schema.Any))

/** A value as the JSON a file or a flag holds. */
export const toJson = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown))

/** The presenter handed a command's help. */
const isHelp = /*#__PURE__*/ Data.taggedEnum<CliOutput.Presenter.Event>().$is("Help")

/** A subcommand's help, as the presenter is handed it. */
export const helpOf = (...argv: ReadonlyArray<string>) =>
  Effect.gen(function*() {
    const docs: Array<HelpDoc.HelpDoc> = []
    const presenter = {
      present: (e: CliOutput.Presenter.Event) => Effect.sync(() => isHelp(e) && docs.push(e.helpDoc))
    }
    yield* Effect.exit(
      Command.runWith(Cli.command, { version: "0" })([...argv, "--help"]).pipe(
        Effect.provide(CliOutput.layerPresenter(presenter))
      )
    )
    return docs[0]
  })
