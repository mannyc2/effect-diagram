/**
 * Shared in-process runner for `effect-diagram`'s CLI (`Commands.run`), subprocess runner (`spawnCommand`/`runBin`),
 * and scoped temp folders, using Effect's `FileSystem`, `Path`, `Stdio`, `Terminal`, `ChildProcess`, `CliOutput` and `TestConsole`.
 */
import { BunServices } from "@effect/platform-bun"
import { Effect, Exit, FileSystem, Layer, Path, Stdio, Stream, Terminal } from "effect"
import { CliOutput } from "effect/cli"
import { ChildProcess, ChildProcessSpawner } from "effect/process"
import { TestConsole } from "effect/testing"
import * as Commands from "effect-diagram/cli"

export const PACKAGE = new URL("../..", import.meta.url).pathname
export const CLI_MAIN = new URL("../../src/cli/main.ts", import.meta.url).pathname
export const MCP_MAIN = new URL("../../src/cli/mcp/main.ts", import.meta.url).pathname

export type CliResult = Readonly<{ out: string; code: number }>
export type SpawnResult = Readonly<{ stdout: string; stderr: string; out: string; code: number }>

export const Platform = BunServices.layer

/** Runs a subprocess through Effect's `ChildProcessSpawner`, returning stdout, stderr, combined output, and exit code. */
export const spawnCommand = (
  cmd: string,
  args: ReadonlyArray<string>,
  options?: Readonly<{ cwd?: string | undefined; stdin?: string | undefined }>
): Effect.Effect<SpawnResult> =>
  Effect.scoped(Effect.gen(function*() {
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
    const stdin = options?.stdin === undefined ? undefined : Stream.make(new TextEncoder().encode(options.stdin))
    const handle = yield* spawner.spawn(ChildProcess.make(cmd, [...args], {
      ...(options?.cwd === undefined ? {} : { cwd: options.cwd }),
      ...(stdin === undefined ? {} : { stdin })
    }))
    const [stdout, stderr, exitCode] = yield* Effect.all([
      Stream.mkString(Stream.decodeText(handle.stdout)),
      Stream.mkString(Stream.decodeText(handle.stderr)),
      handle.exitCode
    ], { concurrency: "unbounded" })
    return { stdout, stderr, out: `${stdout}${stderr}`, code: Number(exitCode) }
  })).pipe(Effect.orDie, Effect.provide(Platform))

/** Runs `Commands.run(args)` in-process, capturing Terminal display + Console log/error output and exit code. */
export const runCli = (...args: ReadonlyArray<string>): Effect.Effect<CliResult> =>
  Effect.gen(function*() {
    let displayed = ""
    const terminal = Layer.succeed(Terminal.Terminal, Terminal.make({
      columns: Effect.succeed(80),
      rows: Effect.succeed(24),
      size: Effect.die("unused"),
      readInput: Effect.die("unused"),
      readLine: Effect.die("unused"),
      display: (text) => Effect.sync(() => { displayed += text })
    }))
    const env = Layer.mergeAll(
      Platform,
      Stdio.layerTest({}),
      TestConsole.layer,
      CliOutput.layer(CliOutput.defaultFormatter({ colors: false })),
      terminal
    )
    return yield* Effect.gen(function*() {
      const exit = yield* Effect.exit(Commands.run(args))
      const logs = yield* TestConsole.logLines
      const errs = yield* TestConsole.errorLines
      const extra = [...logs, ...errs].map((line) => `${String(line)}\n`).join("")
      return { out: `${displayed}${extra}`, code: Exit.isSuccess(exit) ? 0 : 1 }
    }).pipe(Effect.provide(env))
  })

/** Runs the real Bun CLI binary through `ChildProcessSpawner` (for `.ts` module dynamic import and binary smoke checks). */
export const runBin = (...args: ReadonlyArray<string>): Effect.Effect<CliResult> =>
  Effect.map(spawnCommand("bun", ["--conditions=@effect-diagram/source", CLI_MAIN, ...args], { cwd: PACKAGE }), ({ out, code }) => ({ out, code }))

/** Runs an Effect inside a scoped temporary directory pre-populated with `files`, cleaned up automatically. */
export const withDir = <A, E, R>(
  files: Readonly<Record<string, string>>,
  use: (dir: string, fs: FileSystem.FileSystem, path: Path.Path) => Effect.Effect<A, E, R>
): Effect.Effect<A, E, Exclude<R, FileSystem.FileSystem | Path.Path>> =>
  Effect.scoped(
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const dir = yield* fs.makeTempDirectoryScoped({ prefix: "effect-diagram-cli-" })
      for (const [name, content] of Object.entries(files)) yield* fs.writeFileString(path.join(dir, name), content)
      return yield* use(dir, fs, path)
    }).pipe(Effect.orDie)
  ).pipe(Effect.provide(Platform)) as Effect.Effect<A, E, Exclude<R, FileSystem.FileSystem | Path.Path>>
