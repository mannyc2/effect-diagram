/**
 * What the files of the code checks share. A concern's file (concerns.ts) names a check for each example with code
 * under its prefixes. A check is an Effect, run as the example's program runs for a reader: on Bun's files and
 * processes, with the live clock (an example that wants a TestClock provides its own).
 */
import * as BunServices from "@effect/platform-bun/BunServices"
import { describe, expect, layer } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Option from "effect/Option"
import type * as Path from "effect/Path"
import * as Record from "effect/Record"
import * as Schema from "effect/Schema"
import type * as Scope from "effect/Scope"
import * as String from "effect/String"
import type { Example } from "../../src/Example.ts"
import { dataJson, exampleFiles, type ExampleMisnamed, examplesOf } from "../../src/files.ts"
import { type Concern, concerns, isUnder } from "./concerns.ts"

/** The examples with these ids, loaded as the build loads them. */
export const examplesNamed = examplesOf

/** The example with this id, loaded as the build loads it. */
export const exampleOf = (id: string): Effect.Effect<Example, ExampleMisnamed, Path.Path> =>
  Effect.map(
    examplesOf([id]),
    (loaded) => Option.getOrThrowWith(Array.head(loaded), () => new Error(`no example ${id}`))
  )

/** The ids of the example files, in order. */
export const exampleIds = Effect.map(exampleFiles, Array.map((file) => String.slice(file, 0, -3)))

/** A folder of the check's own, removed with everything in it when the check ends. */
export const folder = FileSystem.FileSystem.use((fs) => fs.makeTempDirectoryScoped({ prefix: "docs-example-" }))

/** A recorded session's turns, as examples/data holds them. */
export const recorded = (file: string): unknown => dataJson(file, Schema.Struct({ turns: Schema.Unknown })).value.turns

/** What a check fails with: an error with a tag, as every error of an Effect program here has. */
export interface Tagged {
  readonly _tag: string
}

/** The PNG signature, the first eight bytes of every PNG. */
export const pngSignature = [137, 80, 78, 71, 13, 10, 26, 10]

/**
 * The concern's tests: that it has a check for every example with code under its prefixes, and each check, under
 * its example's id. A check is what the example's story says its code does, as an Effect on the platform that
 * fails with the tagged error the example's program fails with.
 */
export const register = (
  concern: Concern,
  checks: Record.ReadonlyRecord<string, Effect.Effect<void, Tagged, BunServices.BunServices | Scope.Scope>>
): void =>
  layer(BunServices.layer, { excludeTestServices: true })((it) => {
    describe("every example's code", () => {
      it.effect(`under ${Array.join(concerns[concern], ", ")} has its check here`, () =>
        Effect.gen(function*() {
          const under = Array.filter(yield* exampleIds, (id) => isUnder(concern, id))
          const withCode = Array.filter(yield* examplesOf(under), (e) => e.code !== undefined)
          expect(Array.sort(Record.keys(checks), String.Order)).toEqual(
            Array.sort(Array.map(withCode, (e) => e.id), String.Order)
          )
        }))
    })
    for (const [id, check] of Record.toEntries(checks)) {
      describe(id, () => it.effect("does what its story says", () => check))
    }
  })
