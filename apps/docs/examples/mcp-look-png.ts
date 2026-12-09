import * as Array from "effect/Array"
import * as Schema from "effect/Schema"
import * as Example from "../src/Example.ts"
import { code, dataJson } from "../src/files.ts"
import tls from "./sequence-tls13-handshake.ts"

const { data, value } = dataJson(
  "mcp-look-png.session.json",
  Schema.Struct({
    at: Schema.String,
    turns: Schema.Array(Schema.Struct({
      agent: Schema.String,
      answer: Schema.Struct({ words: Schema.String, png: Schema.Tuple([Schema.Finite, Schema.Finite]) })
    }))
  })
)
const sizes = Array.join(Array.map(value.turns, (t) => `${t.answer.png[0]}×${t.answer.png[1]}`), " and ")

export default Example.make({
  id: "mcp-look-png",
  title: "What look gives an agent",
  types: ["sequence"],
  features: ["mcp", "png"],
  level: 2,
  source: {
    ...tls.source,
    cite: `${tls.source.cite} (the handshake of sequence-tls13-handshake), drawn through the draw verb`
  },
  story:
    `The TLS 1.3 handshake drawn for an agent at 390 and at 1440 px of room: each answer a PNG (${sizes} pixels, two to a CSS pixel) beside the same drawing in words. The answers are recorded; the test replays them.`,
  format: tls.format,
  text: tls.text,
  data: [data],
  code: code("mcp-look-png.ts")
})
