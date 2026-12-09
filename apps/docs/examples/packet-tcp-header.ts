import * as Array from "effect/Array"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import * as Example from "../src/Example.ts"
import { fields } from "../src/figure.ts"
import { data } from "../src/files.ts"

// RFC 9293's Figure 1, read field by field (the flags written down a column become one word each), up to the data,
// which has no fixed length. Each field's id is its name in lower case.
const figure = data("rfc9293-figure1.txt")
const header = fields(figure.text)
const flags = Array.filter(header, (f) => f.bits === 1)
// A label as a quoted YAML scalar (JSON's string syntax is YAML's double-quoted one).
const encodeString = Schema.encodeResult(Schema.fromJsonString(Schema.String))
const quoted = (label: string) => Result.getOrThrow(encodeString(label))
const id = (label: string) => {
  const dashed = String.replace(String.toLowerCase(label), /[^a-z0-9]+/g, "-")
  return String.replace(dashed, /^-|-$/g, "")
}

export default Example.make({
  id: "packet-tcp-header",
  title: "The TCP header",
  types: ["packet"],
  features: ["yaml"],
  level: 1,
  source: {
    from: "spec",
    cite: "RFC 9293, Transmission Control Protocol (TCP), §3.1, Figure 1",
    url: "https://www.rfc-editor.org/rfc/rfc9293",
    at: "2026-12-04"
  },
  story: `Ports, the sequence and acknowledgment numbers, then the ${flags.length} one-bit flags (${
    Array.join(Array.map(flags, (f) => f.label), ", ")
  }) beside the window, the checksum and the urgent pointer: RFC 9293's figure as a model in YAML.`,
  format: "yaml",
  data: [figure],
  text: Array.join([
    "title: The TCP header, RFC 9293",
    "fields:",
    ...Array.map(header, (f) => `  - { id: ${id(f.label)}, label: ${quoted(f.label)}, bits: ${f.bits} }`)
  ], "\n")
})
