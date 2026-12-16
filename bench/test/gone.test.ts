import * as BunFileSystem from "@effect/platform-bun/BunFileSystem"
import { expect, layer } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import * as Path from "effect/Path"
import * as Schema from "effect/Schema"
import { ROOT } from "../lib/workspace.ts"

const Gone = Schema.fromJsonString(Schema.Struct({
  dirs: Schema.Array(Schema.String),
  files: Schema.Array(Schema.String)
}))
const decodeGone = Schema.decodeEffect(Gone)

// The paths step 1 removed (bench/gone.json) stay removed: the hard cutover, held by a test.
layer(Layer.mergeAll(BunFileSystem.layer, Path.layer))("today's removed paths", (it) => {
  it.effect("none comes back", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const gone = yield* decodeGone(yield* fs.readFileString(path.join(ROOT, "bench/gone.json")))
      const back = yield* Effect.filter([...gone.dirs, ...gone.files], (p) => fs.exists(path.join(ROOT, p)), {
        concurrency: 1
      })
      expect(back).toEqual(Array.empty())
    }))
})
