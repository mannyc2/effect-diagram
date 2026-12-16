/**
 * The library runs no Effect to its end in a plain function, but where a plain door stands over Effect's own code
 * (specs/01-effect-conventions.md §2.4, FINISH M6 Phase 0): `Effect.runSync` and `Effect.runSyncExit` are called in
 * the two modules named here and in no other under any package's `src/`.
 *
 * - `packages/doc/src/Data.ts`: `Data.csv` is plain and Effect's CSV reader is a channel; the run is one string
 *   through a pure channel and cannot wait.
 * - `packages/board/src/ui/figure.ts`: the deprecated form of `Figure` that takes a model and draws on the read. The
 *   form that takes the forms its host drew runs none; this entry goes with the deprecated form.
 *
 * A call is read off the code's own lines: a line of a comment (`//`, `/*`, ` *`) is not one.
 */
import * as BunFileSystem from "@effect/platform-bun/BunFileSystem"
import { describe, expect, layer } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import * as Path from "effect/Path"
import type * as PlatformError from "effect/PlatformError"
import * as String from "effect/String"

/** By hand: the two modules above, by their paths from `packages/`. */
const ALLOWED: ReadonlyArray<string> = ["board/src/ui/figure.ts", "doc/src/Data.ts"]

const RUNS = /\bEffect\.runSync(Exit)?\b/
const isComment = (line: string): boolean => /^\s*(\/\/|\/\*|\*)/.test(line)

/** Every TypeScript module under a folder, but dependencies and build output. */
const walk = (
  dir: string
): Effect.Effect<ReadonlyArray<string>, PlatformError.PlatformError, FileSystem.FileSystem | Path.Path> =>
  Effect.gen(function*() {
    const [fs, path] = [yield* FileSystem.FileSystem, yield* Path.Path]
    const found = yield* Effect.forEach(
      yield* fs.readDirectoryEntries(dir),
      (e) =>
        e.name === "node_modules" || e.name === "dist"
          ? Effect.succeed(Array.empty<string>())
          : e.type === "Directory"
          ? walk(path.join(dir, e.name))
          : Effect.succeed(/\.tsx?$/.test(e.name) ? Array.of(path.join(dir, e.name)) : Array.empty<string>()),
      { concurrency: 1 }
    )
    return Array.flatten(found)
  })

describe("Effect.runSync under packages/*/src", () => {
  layer(Layer.merge(BunFileSystem.layer, Path.layer))((it) => {
    it.effect("is called in Data.ts (CSV) and figure.ts (the deprecated form), and nowhere else", () =>
      Effect.gen(function*() {
        const [fs, path] = [yield* FileSystem.FileSystem, yield* Path.Path]
        const packages = path.resolve(import.meta.dirname, "../../..")
        const sources = Array.map(
          Array.filter(yield* fs.readDirectoryEntries(packages), (e) => e.type === "Directory"),
          (e) => path.join(packages, e.name, "src")
        )
        const present = yield* Effect.filter(sources, (dir) => fs.exists(dir), { concurrency: 1 })
        const files = Array.flatten(yield* Effect.forEach(present, walk, { concurrency: 1 }))
        // Every package's sources are read: 17 packages, each with a `src/`, and far more than a handful of modules.
        expect(present.length).toBe(17)
        expect(files.length).toBeGreaterThan(300)
        const running = yield* Effect.filter(
          files,
          (file) =>
            Effect.map(
              fs.readFileString(file),
              (text) => Array.some(String.split(text, "\n"), (line) => !isComment(line) && RUNS.test(line))
            ),
          { concurrency: 8 }
        )
        const named = Array.sort(Array.map(running, (file) => path.relative(packages, file)), String.Order)
        expect(named).toEqual(ALLOWED)
      }))
  })
})
