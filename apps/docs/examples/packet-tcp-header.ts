import * as Schema from "effect/Schema"
import * as Example from "../src/Example.ts"
import { fields } from "../src/figure.ts"
import { data } from "../src/files.ts"

// RFC 9293's Figure 1, read field by field (the flags written down a column become one word each), up to the data,
// which has no fixed length. Each field's id is its name in lower case.
const figure = data("rfc9293-figure1.txt")
const header = fields(figure.text)
const flags = header.filter((f) => f.bits === 1)
// A label as a quoted YAML scalar (JSON's string syntax is YAML's double-quoted one).
const quoted = Schema.encodeSync(Schema.fromJsonString(Schema.String))
const id = (label: string) => label.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")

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
    flags.map((f) => f.label).join(", ")
  }) beside the window, the checksum and the urgent pointer: RFC 9293's figure as a model in YAML.`,
  format: "yaml",
  data: [figure],
  text: [
    "title: The TCP header, RFC 9293",
    "fields:",
    ...header.map((f) => `  - { id: ${id(f.label)}, label: ${quoted(f.label)}, bits: ${f.bits} }`)
  ].join("\n")
})
