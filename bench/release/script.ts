/**
 * Running a stage's script: its output shown as it comes, each line indented, and kept in the run's <stage>.log; and
 * reading the JSON it leaves, in a file or on a line of its output.
 */
import * as Array from "effect/Array"
import * as Console from "effect/Console"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Option from "effect/Option"
import * as Path from "effect/Path"
import type * as PlatformError from "effect/PlatformError"
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner"
import * as Record from "effect/Record"
import * as Ref from "effect/Ref"
import * as Stream from "effect/Stream"
import * as String from "effect/String"
import * as Json from "../lib/json.ts"
import * as Proc from "../lib/proc.ts"
import { plain, ROOT } from "../lib/workspace.ts"
import type { Options } from "./options.ts"
import type { Row } from "./rows.ts"

/** A script a stage ran: the command as shown, its exit code, its seconds, and its output without colours. */
export interface Ran {
  readonly cmd: string
  readonly code: number
  readonly seconds: number
  readonly text: string
}

/** What a stage found: its rows and the scripts it ran. */
export interface Result {
  readonly rows: ReadonlyArray<Row>
  readonly runs: ReadonlyArray<Ran>
  /** A failure that is not a row's: a script that crashed, wrote nothing, or exited 1 on its own verdict. */
  readonly failed?: string | undefined
  readonly note?: string | undefined
  readonly artifacts?: ReadonlyArray<string> | undefined
}

/** A command as the log and the report show it: its variables first, this Bun as `bun`, the workspace's paths relative. */
const shown = (options: Options, cmd: ReadonlyArray<string>, env: Readonly<Record<string, string>>): string =>
  Array.join(
    Array.map(
      [
        ...Array.map(Record.toEntries(env), ([k, v]) => `${k}=${v}`),
        ...Array.map(cmd, (c) => c === options.bun ? "bun" : c)
      ],
      (part) => String.startsWith(part, `${ROOT}/`) ? options.rel(part) : part
    ),
    " "
  )

/**
 * A script run in this worktree, with NO_COLOR and FORCE_COLOR=0 besides this process's environment: its output kept
 * in <dir>/<log>.log and shown as it comes, each line indented.
 */
export const spawn = Effect.fn("bench/release/spawn")(function*(
  options: Options,
  log: string,
  cmd: Array.NonEmptyReadonlyArray<string>,
  env: Readonly<Record<string, string>> = {}
) {
  const [fs, path, spawner] = [
    yield* FileSystem.FileSystem,
    yield* Path.Path,
    yield* ChildProcessSpawner.ChildProcessSpawner
  ]
  const cmdShown = shown(options, cmd, env)
  const file = path.join(options.dir, `${log}.log`)
  const keep = (text: string) => fs.writeFileString(file, text, { flag: "a" })
  yield* keep(`$ ${cmdShown}\n`)
  yield* Console.log(`  $ ${cmdShown}`)
  const text = yield* Ref.make("")
  const pump = (bytes: Stream.Stream<Uint8Array, PlatformError.PlatformError>) =>
    Stream.runForEach(
      Stream.splitLines(
        Stream.tap(Stream.decodeText(bytes), (chunk) => Effect.andThen(Ref.update(text, (t) => t + chunk), keep(chunk)))
      ),
      (line) => Console.log(`    | ${plain(line)}`)
    )
  const [took, code] = yield* Effect.timed(Effect.scoped(Effect.gen(function*() {
    const child = yield* spawner.spawn(
      Proc.command(cmd, { cwd: ROOT, env: { NO_COLOR: "1", FORCE_COLOR: "0", ...env } })
    )
    yield* Effect.all([pump(child.stdout), pump(child.stderr)], { concurrency: 2, discard: true })
    return Proc.codeOf(yield* child.exitStatus)
  })))
  return { cmd: cmdShown, code, seconds: Duration.toSeconds(took), text: plain(yield* Ref.get(text)) } satisfies Ran
})

/** A JSON file a script wrote, read field by field, or undefined when it wrote none. */
export const readJson = Effect.fn("bench/release/readJson")(function*(file: string) {
  const found: Option.Option<any> = yield* Json.readIf(file)
  return Option.getOrUndefined(found)
})

/** The first line of a script's output that is a JSON object, read field by field, or undefined when it printed none. */
export const jsonLine = Effect.fn("bench/release/jsonLine")(function*(text: string) {
  const found = Array.findFirst(String.split(text, "\n"), String.startsWith("{"))
  if (Option.isNone(found)) return undefined
  const value: any = yield* Json.parse(found.value)
  return value
})

/** The first element of a JSON array that `take` takes, or undefined (also when there is no array). */
export const first = (xs: ReadonlyArray<any> | null | undefined, take: (x: any) => boolean): any =>
  Option.getOrUndefined(Array.findFirst(xs ?? [], take))
