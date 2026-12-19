/** Child processes for the bench scripts: one run to its end, with its exit code and its output as text. */
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Match from "effect/Match"
import * as ChildProcess from "effect/process/ChildProcess"
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner"
import * as Stream from "effect/Stream"

/** A finished run: its exit code (1 when a signal ended it), its stdout and its stderr. */
export interface Ran {
  readonly code: number
  readonly stdout: string
  readonly stderr: string
}

/** Where a command runs, and the variables it gets besides this process's environment. */
export interface Options {
  readonly cwd?: string | undefined
  readonly env?: Readonly<Record<string, string>> | undefined
}

/** A command, the program first, with nothing on its stdin. */
export const command = (cmd: Array.NonEmptyReadonlyArray<string>, options: Options = {}): ChildProcess.Command =>
  ChildProcess.make(Array.headNonEmpty(cmd), Array.tailNonEmpty(cmd), {
    cwd: options.cwd,
    env: options.env,
    extendEnv: true,
    stdin: "ignore"
  })

/** A stream of bytes as one string. */
export const text = <E, R>(bytes: Stream.Stream<Uint8Array, E, R>): Effect.Effect<string, E, R> =>
  Stream.mkString(Stream.decodeText(bytes))

/** The code a run exited with: 1 when a signal ended it. */
export const codeOf = /*#__PURE__*/ Match.typeTags<ChildProcessSpawner.ExitStatus, number>()({
  Exited: (status) => status.code,
  Signaled: () => 1
})

/** Runs a command to its end: its exit code, and its stdout and stderr, read side by side. */
export const run = Effect.fn("bench/proc/run")(function*(cmd: Array.NonEmptyReadonlyArray<string>, options?: Options) {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
  const child = yield* spawner.spawn(command(cmd, options))
  const [stdout, stderr] = yield* Effect.all([text(child.stdout), text(child.stderr)], { concurrency: 2 })
  const code = codeOf(yield* child.exitStatus)
  return { code, stdout, stderr } satisfies Ran
}, Effect.scoped)
