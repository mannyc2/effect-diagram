/**
 * A platform of the tests' own for `Video`'s ffmpeg: programs that note how they were started and what they are piped,
 * and end as the test says; and the files they are said to have written.
 */
import * as Array from "effect/Array"
import * as ByteSize from "effect/ByteSize"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as PlatformError from "effect/PlatformError"
import * as ChildProcess from "effect/process/ChildProcess"
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner"
import * as Sink from "effect/Sink"
import * as Stream from "effect/Stream"

/** A program as it was started: its arguments, each chunk piped into it, and whether it was let go of. */
export interface Program {
  readonly command: string
  readonly args: ReadonlyArray<string>
  readonly stdio: readonly [unknown, unknown, unknown]
  readonly piped: Array<Uint8Array>
  closed: boolean
}

/** How a program behaves. */
export interface Behaviour {
  /** What it ends with (0). */
  readonly code?: number
  readonly stderr?: string
  /** How many chunks it takes before its input closes (all). */
  readonly takes?: number
  /** Why it doesn't start. */
  readonly refuses?: "NotFound" | "PermissionDenied"
  /** Whether it is lost instead of ending. */
  readonly lost?: boolean
}

const broken = (tag: "NotFound" | "PermissionDenied" | "BadResource", method: string) =>
  PlatformError.systemError({ _tag: tag, module: "ChildProcess", method })

/** The programs of a test, by name (an unnamed one ends with 0), and the sizes of the files they leave behind. */
export const platform = (
  files: Readonly<Record<string, number>>,
  behaviours: Readonly<Record<string, Behaviour>> = {}
) => {
  const programs: Array<Program> = []
  const spawner = ChildProcessSpawner.make((command) =>
    Effect.gen(function*() {
      if (!ChildProcess.isStandardCommand(command)) return yield* Effect.die("one program, not a pipe of them")
      const { code = 0, lost = false, refuses, stderr = "", takes = Infinity } = behaviours[command.command] ?? {}
      const { stderr: err, stdin, stdout } = command.options
      const program: Program = {
        command: command.command,
        args: Array.map(command.args, String),
        stdio: [stdin, stdout, err],
        piped: [],
        closed: false
      }
      programs.push(program)
      if (refuses !== undefined) return yield* broken(refuses, "spawn")
      yield* Effect.addFinalizer(() => Effect.sync(() => (program.closed = true)))
      const exit = lost
        ? Effect.fail(broken("BadResource", "exitCode"))
        : Effect.succeed(ChildProcessSpawner.ExitCode(code))
      return ChildProcessSpawner.makeHandle({
        pid: ChildProcessSpawner.ProcessId(1),
        exitCode: exit,
        exitStatus: Effect.map(exit, (c) => ({ _tag: "Exited", code: c }) as const),
        isRunning: Effect.succeed(false),
        kill: () => Effect.void,
        stdin: Sink.forEach((chunk: Uint8Array) =>
          program.piped.length < takes
            // A copy: what a frame holds is drawn over once it is given back.
            ? Effect.sync(() => void program.piped.push(Uint8Array.from(chunk)))
            : Effect.fail(broken("BadResource", "stdin"))
        ),
        stdout: Stream.empty,
        stderr: Stream.encodeText(Stream.make(stderr)),
        all: Stream.empty,
        getInputFd: () => Sink.drain,
        getOutputFd: () => Stream.empty,
        unref: Effect.succeed(Effect.void)
      })
    })
  )
  const layer = Layer.merge(
    Layer.succeed(ChildProcessSpawner.ChildProcessSpawner, spawner),
    FileSystem.layerNoop({
      stat: (path) => {
        const size = files[path]
        return size === undefined
          ? Effect.fail(
            PlatformError.systemError({
              _tag: "NotFound",
              module: "FileSystem",
              method: "stat",
              pathOrDescriptor: path
            })
          )
          : Effect.succeed({
            type: "File",
            mtime: Option.none(),
            atime: Option.none(),
            birthtime: Option.none(),
            dev: 0n,
            ino: Option.none(),
            mode: 0,
            nlink: Option.none(),
            uid: Option.none(),
            gid: Option.none(),
            rdev: Option.none(),
            size: ByteSize.bytes(size),
            blksize: Option.none(),
            blocks: Option.none()
          })
      }
    })
  )
  return { programs, layer }
}
