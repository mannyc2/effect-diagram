import * as BunFileSystem from "@effect/platform-bun/BunFileSystem"
import { expect, layer } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Path from "effect/Path"
import * as String from "effect/String"
import { pets } from "../fixtures/first-drawing.ts"
import { ROOT } from "../lib/workspace.ts"

/** A file of the workspace, as text. */
const read = (file: string) =>
  Effect.gen(function*() {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    return yield* fs.readFileString(path.join(ROOT, file))
  })

/** The README's first drawing: the code block after its marker, trimmed. */
const block = (readme: string) =>
  Effect.map(read(readme), (text) =>
    Option.map(
      Option.flatMap(
        String.match(text, /<!-- first drawing: bench\/fixtures\/first-drawing\.ts -->\s*```ts\n([\s\S]*?)```/),
        (found) => Option.fromNullishOr(found[1])
      ),
      String.trim
    ))

// The READMEs' first drawing is bench/fixtures/first-drawing.ts, word for word, and it draws.
layer(Layer.mergeAll(BunFileSystem.layer, Path.layer))("the READMEs' first drawing", (it) => {
  Array.forEach(
    ["README.md", "packages/effect-diagram/README.md"],
    (readme) =>
      it.effect(`${readme} shows bench/fixtures/first-drawing.ts`, () =>
        Effect.gen(function*() {
          const fixture = String.trim(yield* read("bench/fixtures/first-drawing.ts"))
          expect(yield* block(readme)).toEqual(Option.some(fixture))
        }))
  )
  it.effect("draws a pie with no error", () =>
    Effect.gen(function*() {
      const { problems, svg } = yield* pets
      expect(Array.filter(problems, (p) => p.severity === "error")).toEqual([])
      expect(String.startsWith(svg, "<svg")).toBe(true)
      expect(svg).toContain("Dogs")
    }))
})
