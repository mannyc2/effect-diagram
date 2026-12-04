// What an agent gets when it asks to see a diagram. The draw verb answers a PNG to look at (rasterized by resvg in
// WASM, the words set in the fonts the layout measured) and the drawing in words, at the room the agent names:
// the narrow form at 390 px, the wide one at 1440. The answers were recorded once; replaying must give the same.
import * as Agent from "effect-diagram/Agent"
import * as Diagram from "effect-diagram/Diagram"
import * as Png from "effect-diagram/Png"
import * as Text from "effect-diagram/Text"
import { mermaid } from "effect-diagram/types/sequence/mermaid"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import * as Path from "effect/Path"
import * as fs from "node:fs"
import tls from "../sequence-tls13-handshake.ts"

const files = FileSystem.layerNoop({ readFile: (file) => Effect.sync(() => new Uint8Array(fs.readFileSync(file))) })
const host = Layer.mergeAll(
  Agent.refs(),
  Text.layerTables.pipe(Layer.provideMerge(Text.layerFontsBuiltin)),
  Png.layerWasm.pipe(Layer.provide(Layer.merge(files, Path.layer))),
  Diagram.types([mermaid])
)

/** A PNG's width and height in pixels, from its IHDR chunk. */
const sizeOf = (png: Uint8Array): readonly [number, number] => {
  const view = new DataView(png.buffer, png.byteOffset)
  return [view.getUint32(16), view.getUint32(20)]
}

/** The agent's two looks: what each answered. */
export const session = Effect.forEach(
  [390, 1440],
  (width) =>
    Agent.draw({ diagram: tls.text, width }).pipe(
      Effect.map((drawn) => ({
        agent: `draw it at ${width} px`,
        answer: { words: drawn.words, png: drawn.png === undefined ? undefined : sizeOf(drawn.png) }
      }))
    ),
  { concurrency: 1 }
).pipe(Effect.provide(host))
