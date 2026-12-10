// Render every diagram in a repository from an Effect program. The files are the Mermaid corpus this repository
// keeps (packages/effect-diagram/test/corpus: each `<type>-docs.json` holds Mermaid's own documentation examples for
// one type). FileSystem and Path come from @effect/platform-bun; each text is read, drawn at 960 px and written as a
// PNG, as `effect-diagram draw <file> --png <file>` does for one file, and a text that fails is kept as a typed
// failure, so one bad diagram stops nothing.
import * as BunFileSystem from "@effect/platform-bun/BunFileSystem"
import * as BunPath from "@effect/platform-bun/BunPath"
import * as Diagram from "effect-diagram/Diagram"
import * as Mermaid from "effect-diagram/Mermaid"
import * as Png from "effect-diagram/Png"
import * as Text from "effect-diagram/Text"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Path from "effect/Path"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import { all } from "../../src/types.ts"

const Texts = Schema.fromJsonString(Schema.Array(Schema.String))

/** One text: read, drawn and written, or the typed reason it was not. */
const one = Effect.fnUntraced(function*(text: string, file: string) {
  const read = Mermaid.read(all)(text)
  if (Result.isFailure(read)) return yield* read.failure
  const codec = Array.findFirst(all, (c) => c.diagram.name === read.success.type)
  if (Option.isNone(codec)) return yield* Effect.die(new Error(`no codec for ${read.success.type}`))
  const { scene } = yield* Diagram.drawUnknown(codec.value.diagram)(read.success.model, { width: 960 })
  yield* (yield* FileSystem.FileSystem).writeFile(file, yield* Png.write(scene))
  return file
})

const decodeTexts = Schema.decodeEffect(Texts)

/** Every text of every corpus file named (all of them when none are), each a PNG in `out` or a failure. */
export const render = Effect.fn("docs/effect-render-repo/render")(
  function*(corpus: string, out: string, only?: ReadonlyArray<string>) {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const names = only ??
      Array.sort(Array.filter(yield* fs.readDirectory(corpus), String.endsWith("-docs.json")), String.Order)
    const done: Array<{ readonly file: string; readonly failed: string | undefined }> = []
    for (const name of names) {
      const texts = yield* decodeTexts(yield* fs.readFileString(path.join(corpus, name)))
      for (const [i, text] of texts.entries()) {
        const file = path.join(out, `${String.replace(name, /-docs\.json$/, "")}-${i + 1}.png`)
        const result = yield* Effect.result(one(text, file))
        done.push({ file, failed: Result.isFailure(result) ? result.failure._tag : undefined })
      }
    }
    return done
  }
)

/** What the program runs on: Bun's file system and paths, the bundled text tables and fonts, and resvg's PNGs. */
export const platform = Layer.mergeAll(
  Text.layerBuiltin,
  Text.layerFontsBuiltin,
  Png.layerWasm.pipe(Layer.provide(Layer.merge(BunFileSystem.layer, BunPath.layer)))
).pipe(Layer.provideMerge(Layer.merge(BunFileSystem.layer, BunPath.layer)))
