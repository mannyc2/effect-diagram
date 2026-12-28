/**
 * Which test files a run of vitest left out. Vitest fails when it finds no file at all, not when one of its projects
 * does: a project whose `include` takes nothing, or a test in a folder that no project takes, is dropped with no word.
 */
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Path from "effect/Path"
import * as String from "effect/String"
import { git, ROOT } from "./workspace.ts"

/** The soak's shards, which only `bun run soak` runs. */
const SOAK = "bench/soak/"

/**
 * The test files of a checkout, committed or new, that are not among those a run told of (`ran`): each by its path
 * from the root, without the soak's.
 */
export const leftOut = Effect.fn("bench/tests/leftOut")(function*(ran: ReadonlyArray<string>, root: string = ROOT) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const listed = yield* git(["ls-files", "--cached", "--others", "--exclude-standard", "--", "*.test.ts"], root)
  const files = Array.filter(String.split(listed, "\n"), (file) => file !== "" && !String.startsWith(file, SOAK))
  // The index names a file until its removal is staged.
  return yield* Effect.filter(Array.difference(files, ran), (file) => fs.exists(path.join(root, file)), {
    concurrency: 1
  })
})
