/**
 * What the scripts that read this repository share (it runs nothing itself): the repository's folder, a command's
 * output, the commit a script reads, a JSON file decoded with the Schema of the fields a script reads, and a file of
 * examples/data written as they all are: the commit first, two spaces deep, a newline at the end, its name printed.
 */
import * as Array from "effect/Array"
import * as Console from "effect/Console"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Path from "effect/Path"
import * as ChildProcess from "effect/process/ChildProcess"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import * as String from "effect/String"
import { ROOT } from "../../../bench/lib/workspace.ts"

/** The repository's folder, which a script reads from wherever it is run. */
export const root: string = ROOT

/** A command that exited with a code other than 0. */
export class CommandFailed
  extends Schema.TaggedError<CommandFailed, { readonly "~effect-diagram/docs/CommandFailed": unique symbol }>()(
    "CommandFailed",
    {
      command: Schema.String,
      code: Schema.Finite
    }
  )
{
  override get message(): string {
    return `${this.command} exited with ${this.code}`
  }
}

/** What a script reads is not what it expects (a file without the line it looks for, a failed bundle): it stops. */
export class Unexpected
  extends Schema.TaggedError<Unexpected, { readonly "~effect-diagram/docs/Unexpected": unique symbol }>()(
    "Unexpected",
    {
      message: Schema.String
    }
  )
{}

/**
 * What a command prints, trimmed. It runs in the repository with no input, its stderr on the script's, and the
 * script's environment with `env` over it; any exit code but 0 is a failure.
 */
export const run = Effect.fn("docs/scripts/repo/run")(function*(
  command: string,
  args: ReadonlyArray<string>,
  env: Readonly<Record<string, string>> = {}
) {
  const child = yield* ChildProcess.make(command, args, {
    cwd: root,
    env,
    extendEnv: true,
    stdin: "ignore",
    stderr: "inherit"
  })
  const text = yield* Stream.mkString(Stream.decodeText(child.stdout))
  const code = yield* child.exitCode
  if (code !== 0) return yield* new CommandFailed({ command: Array.join([command, ...args], " "), code })
  return String.trim(text)
}, Effect.scoped)

/** What git prints, trimmed, run in the repository. */
export const git = Effect.fn("docs/scripts/repo/git")(function*(...args: ReadonlyArray<string>) {
  return yield* run("git", args)
})

/** The commit a script reads, as each file it writes records it: `git rev-parse --short=8 HEAD`. */
export const commit = git("rev-parse", "--short=8", "HEAD")

/** JSON text, decoded with the Schema of the fields a script reads (the others are left out). */
export const decode = <S extends Schema.Decoder<unknown>>(
  schema: S
): (text: string) => Effect.Effect<S["Type"], Schema.SchemaError, S["DecodingServices"]> =>
  Schema.decodeEffect(Schema.fromJsonString(schema))

/** A JSON file of the repository (a path from its folder, or an absolute one), decoded as `decode` decodes. */
export const readJson = Effect.fn("docs/scripts/repo/readJson")(function*<
  S extends Schema.Decoder<unknown>
>(file: string, schema: S) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  return yield* decode(schema)(yield* fs.readFileString(path.resolve(root, file)))
})

const json = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown, { space: 2 }))

/** A value as a data file holds it: JSON two spaces deep, with a newline at the end. */
export const text = Effect.fn("docs/scripts/repo/text")(function*(value: unknown) {
  return `${yield* json(value)}\n`
})

/** `apps/docs/examples/data/<file>`: the commit it read at, then what it holds. It prints the file's name. */
export const write = Effect.fn("docs/scripts/repo/write")(function*(
  at: string,
  file: string,
  value: object
) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  yield* fs.writeFileString(path.join(root, "apps/docs/examples/data", file), yield* text({ at, ...value }))
  yield* Console.log(`examples/data/${file}`)
})
