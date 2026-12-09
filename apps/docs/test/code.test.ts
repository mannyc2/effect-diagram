/**
 * The code an example shows (`examples/code`): the sheet shows each file whole, and each runs in its concern's
 * checks, `test/code/<concern>.test.ts`, which check it does what the example's story says (test/code/concerns.ts
 * says which examples each holds). An example with code adds its check to its concern's file.
 */
import * as BunServices from "@effect/platform-bun/BunServices"
import { describe, expect, it, layer } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Option from "effect/Option"
import * as Path from "effect/Path"
import * as Record from "effect/Record"
import * as String from "effect/String"
import { appDir, examples, read } from "../src/files.ts"
import { concernOf, concerns } from "./code/concerns.ts"
import { load } from "./load.ts"

const withCode = Array.flatMap(await load(examples), (e) => (e.code === undefined ? [] : [{ id: e.id, code: e.code }]))

describe("every example's code", () => {
  it("falls under a concern, whose file checks it", () => {
    expect(Array.map(Array.filter(withCode, (e) => Option.isNone(concernOf(e.id))), (e) => e.id)).toEqual([])
  })

  it("is shown whole: the sheet's text is the file", () => {
    for (const { code, id } of withCode) expect(code.text, id).toBe(read(`examples/code/${code.file}`))
  })
})

layer(BunServices.layer)("every concern", (it) => {
  it.effect("has its own file in test/code, which registers its checks", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const dir = path.join(appDir, "test", "code")
      // A file for each concern and no other: a concern without its file would check none of its examples.
      const files = Array.filter(yield* fs.readDirectory(dir), String.endsWith(".test.ts"))
      const named = Array.map(Record.keys(concerns), (concern) => `${concern}.test.ts`)
      expect(Array.sort(files, String.Order)).toEqual(Array.sort(named, String.Order))
      for (const concern of Record.keys(concerns)) {
        const text = yield* fs.readFileString(path.join(dir, `${concern}.test.ts`))
        expect(text, concern).toContain(`register("${concern}", {`)
      }
    }))
})
