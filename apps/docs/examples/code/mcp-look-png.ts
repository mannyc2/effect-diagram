// What an agent gets when it asks to see a diagram. The draw verb answers a PNG to look at (rasterized by resvg in
// WASM, the words set in the fonts the layout measured) and the drawing in words, at the room the agent names:
// the narrow form at 390 px, the wide one at 1440. The answers were recorded once; replaying must give the same.
import * as BunFileSystem from "@effect/platform-bun/BunFileSystem"
import * as BunPath from "@effect/platform-bun/BunPath"
import * as Agent from "effect-diagram/Agent"
import * as Diagram from "effect-diagram/Diagram"
import * as Png from "effect-diagram/Png"
import * as Text from "effect-diagram/Text"
import { mermaid } from "effect-diagram/types/sequence/mermaid"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Match from "effect/Match"
import tls from "../sequence-tls13-handshake.ts"

const host = Layer.mergeAll(
  Agent.refs(),
  Text.layerTables.pipe(Layer.provideMerge(Text.layerFontsBuiltin)),
  Png.layerWasm.pipe(Layer.provide(Layer.merge(BunFileSystem.layer, BunPath.layer))),
  Diagram.register([mermaid])
)

/** A PNG's width and height in pixels, from its IHDR chunk. */
const sizeOf = (png: Uint8Array): readonly [number, number] => {
  const view = new DataView(png.buffer, png.byteOffset)
  return [view.getUint32(16), view.getUint32(20)]
}

/** A drawing's size in pixels, where the draw verb answered a PNG. */
const pngSize = Match.type<Agent.DrawResult>().pipe(
  Match.tag("Png", (drawn) => sizeOf(drawn.png)),
  Match.orElse(() => undefined)
)

/** The agent's two looks: what each answered. */
export const session = Effect.forEach(
  [390, 1440],
  (width) =>
    Agent.draw({ diagram: tls.text, width }).pipe(
      Effect.map((drawn) => ({
        agent: `draw it at ${width} px`,
        answer: { words: drawn.words, png: pngSize(drawn) }
      }))
    ),
  { concurrency: 1 }
).pipe(Effect.provide(host))
