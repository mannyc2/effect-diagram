// An agent writes a model from the Schema, through the verbs `effect-diagram mcp` serves. No model is called: the
// agent's side is written down. It asks `guide` for the gantt's JSON Schema and writes YAML in the fields the Schema
// names (here gantt-python-versions's cycles, so the dates are the source's). The verbs take JSON, Mermaid or the
// line form, not YAML, so its tool reads the YAML with `Data.codec` and sends the model; then it checks and draws it.
import * as Agent from "effect-diagram/Agent"
import * as Data from "effect-diagram/Data"
import * as Diagram from "effect-diagram/Diagram"
import * as Png from "effect-diagram/Png"
import * as Text from "effect-diagram/Text"
import { Gantt } from "effect-diagram/types/gantt"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import * as Path from "effect/Path"
import * as Schema from "effect/Schema"
import * as fs from "node:fs"
import versions from "../gantt-python-versions.ts"

/** What the agent writes: the model in YAML, in the Schema's fields. */
export const yaml = Schema.encodeSync(Data.codec(Gantt, "yaml"))(
  Schema.decodeSync(Data.codec(Gantt, "json"))(versions.text)
)

// The host: refs, measuring and fonts, PNGs through resvg (draw's other forms), and the type.
const files = FileSystem.layerNoop({ readFile: (file) => Effect.sync(() => new Uint8Array(fs.readFileSync(file))) })
const host = Layer.mergeAll(
  Agent.refs(),
  Text.layerBuiltin,
  Text.layerFontsBuiltin,
  Png.layerWasm.pipe(Layer.provide(Layer.merge(files, Path.layer))),
  Diagram.register([Gantt])
)

/** The session: the Schema asked for, the YAML read and sent, checked, and drawn in words at 390 px. */
export const session = Effect.gen(function*() {
  const guide = yield* Agent.guide({ type: "gantt" })
  const asText = yield* Agent.check({ diagram: yaml, reply: "none" })
  const model = Schema.decodeSync(Data.codec(Gantt, "yaml"))(yaml)
  const checked = yield* Agent.check({ diagram: { type: "gantt", model }, reply: "none" })
  const drawn = checked.ok
    ? yield* Agent.draw({ diagram: { ref: checked.ref }, as: "words", width: 390 })
    : undefined
  return {
    schema: guide._tag === "Type" ? guide.schema : undefined,
    asText: asText.summary,
    checked: checked.summary,
    words: drawn?.words ?? ""
  }
}).pipe(Effect.provide(host))
