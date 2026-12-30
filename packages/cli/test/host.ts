/** The host the agent tests serve: the platform's files, the default face, resvg, and two types. */
import * as Agent from "@effect-diagram/agent/Agent"
import * as Diagram from "@effect-diagram/core/Diagram"
import * as Png from "@effect-diagram/render/Png"
import * as Text from "@effect-diagram/text/Text"
import { mermaid as flowchart } from "@effect-diagram/types/types/flowchart/mermaid"
import { mermaid as kanban } from "@effect-diagram/types/types/kanban/mermaid"
import { mermaid as pie } from "@effect-diagram/types/types/pie/mermaid"
import * as BunFileSystem from "@effect/platform-bun/BunFileSystem"
import * as Array from "effect/Array"
import * as Layer from "effect/Layer"
import * as Path from "effect/Path"

/** Files on the platform's file system (Bun's layer is Node's, so it serves the tests on either runtime). */
export const files = BunFileSystem.layer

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
  png !== undefined && Array.every([137, 80, 78, 71, 13, 10, 26, 10], (b, i) => png[i] === b)
