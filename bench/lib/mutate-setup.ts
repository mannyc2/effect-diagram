/**
 * The clean run's setup file (bench/lib/mutate-vitest.ts): each test file starts with no hits, and when it ends, writes
 * the statements it ran (bench/lib/mutate-cover.ts) to the run's folder of hits, one JSON file a test file.
 */
import * as BunFileSystem from "@effect/platform-bun/BunFileSystem"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Path from "effect/Path"
import * as Record from "effect/Record"
import * as String from "effect/String"
import { afterAll, expect, inject } from "vitest"
import * as Json from "./json.ts"
import { HITS } from "./mutate-cover.ts"

declare module "vitest" {
  export interface ProvidedContext {
    /** The clean run's folder of hits. */
    readonly mutateHits: string
  }
}

/** The hits kept so far: module path (from the root) to the starts of the statements run. */
type Hits = Map<string, Set<number>>

const store = globalThis as unknown as { [HITS]?: Hits }
store[HITS] = new Map()

/** One test file's hits, written as `{ test, hits: { module: [start, ...] } }`. */
const written = Effect.fn("bench/mutate-setup/written")(function*(test: string) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const hits = Record.fromEntries(
    Array.map(
      Array.fromIterable(store[HITS] ?? new Map<string, Set<number>>()),
      ([module, starts]) => [module, Array.fromIterable(starts)] as const
    )
  )
  const name = `${String.replaceAll(test, "/", "_")}.json`
  yield* fs.writeFileString(path.join(inject("mutateHits"), name), yield* Json.line({ test, hits }))
})

afterAll(() =>
  Effect.runPromise(
    written(expect.getState().testPath ?? "unknown").pipe(
      Effect.provide([BunFileSystem.layer, Path.layer])
    )
  )
)
