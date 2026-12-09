// One model, five texts. A type's Mermaid codec reads and writes Mermaid; `Data.codec` gives the same type a codec
// per data language from its Schema alone, so YAML, JSON, JSON5 and TOML need no code of the type's own. Each is a
// Schema codec: decode reads a text into the model, encode writes it.
import * as Data from "effect-diagram/Data"
import { ErDiagram } from "effect-diagram/types/er"
import { mermaid } from "effect-diagram/types/er/mermaid"
import * as Record from "effect/Record"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import osm from "../er-osm-elements.ts"

export const codecs = {
  mermaid: mermaid.codec,
  yaml: Data.codec(ErDiagram, "yaml"),
  json: Data.codec(ErDiagram, "json"),
  json5: Data.codec(ErDiagram, "json5"),
  toml: Data.codec(ErDiagram, "toml")
}

export const model = Result.getOrThrow(Schema.decodeResult(codecs.mermaid)(osm.text))

/** The model written in each language. */
export const texts = Record.map(codecs, (codec) => Result.getOrThrow(Schema.encodeResult(codec)(model)))

/** Each text read back by its own codec. */
export const readBack = Record.map(
  codecs,
  (codec, language) => Result.getOrThrow(Schema.decodeResult(codec)(texts[language]))
)
