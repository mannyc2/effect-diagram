/** What a run of vitest left out (bench/lib/tests.ts), so a project that takes none of its files is no pass. */
import * as BunServices from "@effect/platform-bun/BunServices"
import { expect, layer } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Path from "effect/Path"
import * as String from "effect/String"
import { leftOut } from "../lib/tests.ts"
import { git } from "../lib/workspace.ts"

/** The files of a small checkout: `a`'s tests run, `b`'s are in a folder that no project takes. */
const COMMITTED = [
  ".gitignore",
  "packages/a/dist/built.test.ts",
  "packages/a/test/deleted.test.ts",
  "packages/a/test/ran.test.ts",
  "packages/a/test/kit.ts",
  "packages/b/test/committed.test.ts",
  "bench/soak/shard-00.test.ts"
]

layer(BunServices.layer)("the test files a run left out", (it) => {
  it.effect("are those committed and those new, without the deleted, the ignored and the soak's", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "ed-tests-" })
      const write = Effect.fnUntraced(function*(file: string) {
        yield* fs.makeDirectory(path.dirname(path.join(root, file)), { recursive: true })
        yield* fs.writeFileString(path.join(root, file), file === ".gitignore" ? "dist/\n" : "")
      })
      yield* Effect.forEach(COMMITTED, write, { concurrency: 1, discard: true })
      yield* git(["init", "--quiet"], root)
      yield* git(["add", "--all"], root)
      yield* fs.remove(path.join(root, "packages/a/test/deleted.test.ts"))
      yield* write("packages/b/test/deep/new.test.ts")
      const named = yield* leftOut(["packages/a/test/ran.test.ts"], root)
      expect(Array.sort(named, String.Order)).toEqual([
        "packages/b/test/committed.test.ts",
        "packages/b/test/deep/new.test.ts"
      ])
    }))
})
