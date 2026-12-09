/**
 * What a test file loads before its tests are made (the examples it makes a test of, the tours it plays), read
 * through the platform's `FileSystem` and `Path` as the build reads them.
 */
import * as BunServices from "@effect/platform-bun/BunServices"
import * as Effect from "effect/Effect"
import type * as FileSystem from "effect/FileSystem"
import type * as Path from "effect/Path"

/** Runs an effect on the platform's files as the test file loads: `const all = await load(examples)`. */
export const load = <A, E>(effect: Effect.Effect<A, E, FileSystem.FileSystem | Path.Path>): Promise<A> =>
  Effect.runPromise(Effect.provide(effect, BunServices.layer))
