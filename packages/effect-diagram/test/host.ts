/** The host the agent tests serve: files through node, the default face, resvg, and two types. */
import * as Agent from "effect-diagram/Agent"
import * as Diagram from "effect-diagram/Diagram"
import * as Png from "effect-diagram/Png"
import * as Text from "effect-diagram/Text"
import { mermaid as flowchart } from "effect-diagram/types/flowchart/mermaid"
import { mermaid as kanban } from "effect-diagram/types/kanban/mermaid"
import { mermaid as pie } from "effect-diagram/types/pie/mermaid"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import * as Path from "effect/Path"
import * as fs from "node:fs"

export const files = FileSystem.layerNoop({
  readFile: (file) => Effect.sync(() => new Uint8Array(fs.readFileSync(file))),
  readFileString: (file) => Effect.sync(() => fs.readFileSync(file, "utf8")),
  writeFile: (file, data) => Effect.sync(() => fs.writeFileSync(file, data)),
  writeFileString: (file, data) => Effect.sync(() => fs.writeFileSync(file, data)),
  makeDirectory: (dir) => Effect.sync(() => void fs.mkdirSync(dir, { recursive: true }))
})

export const rasterizer = Png.layerWasm.pipe(Layer.provide(Layer.merge(files, Path.layer)))

export const host = Layer.mergeAll(
  Agent.refs(),
  Text.layerTables.pipe(Layer.provideMerge(Text.layerFontsBuiltin)),
  rasterizer,
  Diagram.register([flowchart, pie])
)

/** The same host without a rasterizer, which is optional (PAT-03). */
export const noPng = Layer.mergeAll(
  Agent.refs(),
  Text.layerTables.pipe(Layer.provideMerge(Text.layerFontsBuiltin)),
  Diagram.register([flowchart, pie])
)

/** The host serving a type with drags: flowchart and kanban. */
export const boards = Layer.merge(host, Diagram.register([flowchart, kanban]))

/** A PNG's size, from its IHDR chunk. */
export const sizeOf = (png: Uint8Array | undefined): readonly [number, number] => {
  const v = new DataView((png ?? new Uint8Array(24)).buffer, png?.byteOffset ?? 0)
  return [v.getUint32(16), v.getUint32(20)]
}
export const isPng = (png: Uint8Array | undefined): boolean =>
  png !== undefined && [137, 80, 78, 71, 13, 10, 26, 10].every((b, i) => png[i] === b)
