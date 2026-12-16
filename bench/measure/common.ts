/**
 * What measure.ts's modules share: loose rows, rounding, a log's tail, a folder walked in name order, a package's
 * exports map, a command run for its output, and SHA-256 digests.
 */
import * as Array from "effect/Array"
import * as Digest from "effect/crypto/Digest"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import type * as Order from "effect/Order"
import * as Path from "effect/Path"
import type * as PlatformError from "effect/PlatformError"
import * as Record from "effect/Record"
import * as String from "effect/String"
import * as Proc from "../lib/proc.ts"

// A measure's rows, and the JSON files the yardstick reads (package.json, fixtures, a runner's result), field by
// field, as measure.ts has always written and read them.
export type Loose = any

/** A value rounded to `digits` decimals, as `toFixed` rounds it. */
export const round = (value: number, digits = 3): number => Number(value.toFixed(digits))

/** A log's last `lines` lines. */
export const tail = (text: string, lines = 30): string =>
  Array.join(Array.takeRight(String.split(text, "\n"), lines), "\n")

/** A count's lines as the loc rows show them. */
export const pickCounts = (c: Loose) => ({
  files: c.files,
  total: c.total,
  code: c.code,
  comment: c.comment,
  blank: c.blank
})

/** A package's `exports` as a map of subpaths: itself when it has `.` keys, else the one entry `.`. */
export const exportsMap = (exports: Loose): Loose =>
  typeof exports === "object" && exports !== null && Array.some(Record.keys(exports), String.startsWith("."))
    ? exports
    : { ".": exports }

/** Folder entries in the order `localeCompare` sorts their names. */
const byName: Order.Order<FileSystem.DirectoryEntry> = (a, b) => String.localeCompare(a.name, b.name)

/** A folder's entries in name order. */
export const entriesOf = Effect.fn("bench/measure/entriesOf")(function*(dir: string) {
  const fs = yield* FileSystem.FileSystem
  return Array.sort(yield* fs.readDirectoryEntries(dir), byName)
})

/** Names a walk passes by: node_modules, dist, and dot folders and files. */
const skipped = (name: string): boolean => name === "node_modules" || name === "dist" || String.startsWith(name, ".")

/**
 * Every file below `dir` whose full path `keep` takes, depth first with each folder in name order, past
 * node_modules, dist and dot names; nothing when `dir` is not there.
 */
export const walkSorted = Effect.fn("bench/measure/walkSorted")(
  function*(dir: string, keep: (file: string) => boolean) {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const under = (at: string): Effect.Effect<ReadonlyArray<string>, PlatformError.PlatformError> =>
      Effect.flatMap(fs.readDirectoryEntries(at), (found) =>
        Effect.map(
          Effect.forEach(
            Array.sort(found, byName),
            (entry): Effect.Effect<ReadonlyArray<string>, PlatformError.PlatformError> => {
              if (skipped(entry.name)) return Effect.succeed([])
              const full = path.join(at, entry.name)
              if (entry.type === "Directory") return under(full)
              return Effect.succeed(entry.type === "File" && keep(full) ? [full] : [])
            },
            { concurrency: 1 }
          ),
          Array.flatten
        ))
    return (yield* fs.exists(dir)) ? yield* under(dir) : Array.empty<string>()
  }
)

/** A command run in `cwd` to its end for its output: code -1 when it could not run. */
export const sh = (cmd: Array.NonEmptyReadonlyArray<string>, cwd: string) =>
  Effect.orElseSucceed(Proc.run(cmd, { cwd }), (): Proc.Ran => ({ code: -1, stdout: "", stderr: "" }))

/** Bytes' SHA-256, as hex. */
export const hexOf = Effect.fn("bench/measure/hexOf")(function*(bytes: Uint8Array) {
  const digest = yield* Digest.Digest
  return yield* digest.digestHex(Digest.sha256, bytes)
})

/** A file's SHA-256, its first 16 hex characters: how the result names the yardstick's files and the probe. */
export const shortHash = Effect.fn("bench/measure/shortHash")(function*(file: string) {
  const fs = yield* FileSystem.FileSystem
  return String.slice(yield* hexOf(yield* fs.readFile(file)), 0, 16)
})
