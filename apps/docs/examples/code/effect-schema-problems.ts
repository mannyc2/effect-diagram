// A Schema decode issue, as a problem an editor can act on. Decoding the model with its Schema alone stops at the
// first issue; `Diagram.problems` walks the whole input against the same Schema and the type's catalog, and says
// each issue at its JSON pointer, with a fix when one is certain. `Patch.applyUnknown` applies a fix and checks.
import * as Data from "effect-diagram/Data"
import * as Diagram from "effect-diagram/Diagram"
import * as Patch from "effect-diagram/Patch"
import { ErDiagram } from "effect-diagram/types/er"
import { mermaid } from "effect-diagram/types/er/mermaid"
import * as Array from "effect/Array"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import osm from "../er-osm-elements.ts"

const json = Schema.decodeResult(mermaid.codec)(osm.text).pipe(
  Result.flatMap(Schema.encodeResult(Data.codec(ErDiagram, "json"))),
  Result.getOrThrow
)
const field = `"name": "lat"`
if (!String.includes(json, field)) throw new Error(`er-osm-elements no longer has ${field}`)

/** The model as JSON, lat's name misspelt: the example's text. */
export const text = String.replace(json, field, `"nmae": "lat"`)
const input: unknown = Result.getOrThrow(Schema.decodeResult(Schema.fromJsonString(Schema.Unknown))(text))

/** What the Schema alone says: one error, its path in the message. */
export const decoded = Schema.decodeUnknownResult(ErDiagram.schema)(input)

/** What `Diagram.problems` says: every issue at its pointer, with its fix. */
export const problems = Diagram.problems(ErDiagram, input)

/** The input with every fix applied, checked again. */
export const fixed = Patch.applyUnknown(ErDiagram)(input, Array.flatMap(problems, (p) => p.fix ?? []))
