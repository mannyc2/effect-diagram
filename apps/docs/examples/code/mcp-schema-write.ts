// An agent writes a model from the Schema, through the verbs `effect-diagram mcp` serves. No model is called: the
// agent's side is written down. It asks `guide` for the gantt's JSON Schema and writes YAML in the fields the Schema
// names (here gantt-python-versions's cycles, so the dates are the source's). The verbs take JSON, Mermaid or the
// line form, not YAML, so its tool reads the YAML with `Data.codec` and sends the model; then it checks and draws it.
import * as BunFileSystem from "@effect/platform-bun/BunFileSystem"
import * as BunPath from "@effect/platform-bun/BunPath"
import * as Agent from "effect-diagram/Agent"
import * as Data from "effect-diagram/Data"
import * as Diagram from "effect-diagram/Diagram"
import * as Png from "effect-diagram/Png"
import * as Text from "effect-diagram/Text"
import { Gantt } from "effect-diagram/types/gantt"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Match from "effect/Match"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import versions from "../gantt-python-versions.ts"

/** What the agent writes: the model in YAML, in the Schema's fields. */
export const yaml = Schema.decodeResult(Data.codec(Gantt, "json"))(versions.text).pipe(
  Result.flatMap(Schema.encodeResult(Data.codec(Gantt, "yaml"))),
  Result.getOrThrow
)

// The host: refs, measuring and fonts, PNGs through resvg (draw's other forms, which read resvg's WASM through Bun's
// FileSystem and Path), and the type.
const host = Layer.mergeAll(
  Agent.refs(),
  Text.layerBuiltin,
  Text.layerFontsBuiltin,
  Png.layerWasm.pipe(Layer.provide(Layer.merge(BunFileSystem.layer, BunPath.layer))),
  Diagram.register([Gantt])
)

const decodeGanttYaml = Schema.decodeEffect(Data.codec(Gantt, "yaml"))

/** The JSON Schema a type's guide gives; none where guide ranked types instead. */
const schemaOf = Match.type<Agent.GuideResult>().pipe(
  Match.tag("Type", (guide) => guide.schema),
  Match.orElse(() => undefined)
)

/** The session: the Schema asked for, the YAML read and sent, checked, and drawn in words at 390 px. */
export const session = Effect.gen(function*() {
  const guide = yield* Agent.guide({ type: "gantt" })
  const asText = yield* Agent.check({ diagram: yaml, reply: "none" })
  const model = yield* decodeGanttYaml(yaml)
  const checked = yield* Agent.check({ diagram: { type: "gantt", model }, reply: "none" })
  const drawn = checked.ok
    ? yield* Agent.draw({ diagram: { ref: checked.ref }, as: "words", width: 390 })
    : undefined
  return {
    schema: schemaOf(guide),
    asText: asText.summary,
    checked: checked.summary,
    words: drawn?.words ?? ""
  }
}).pipe(Effect.provide(host))
