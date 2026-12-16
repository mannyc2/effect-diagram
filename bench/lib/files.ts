/** Folders walked for the bench scripts. */
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Path from "effect/Path"
import type * as PlatformError from "effect/PlatformError"

/**
 * Every entry below a folder that is not a folder itself and whose name `keep` takes, in no set order; nothing when
 * the folder is not there.
 */
export const walk = Effect.fn("bench/files/walk")(function*(dir: string, keep: (name: string) => boolean) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const under = (at: string): Effect.Effect<ReadonlyArray<string>, PlatformError.PlatformError> =>
    Effect.flatMap(fs.readDirectoryEntries(at), (found) =>
      Effect.map(
        Effect.forEach(found, (entry) => {
          const full = path.join(at, entry.name)
          if (entry.type === "Directory") return under(full)
          return Effect.succeed(keep(entry.name) ? [full] : [])
        }, { concurrency: 1 }),
        Array.flatten
      ))
  return (yield* fs.exists(dir)) ? yield* under(dir) : Array.empty<string>()
})
