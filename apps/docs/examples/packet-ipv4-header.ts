import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Example from "../src/Example.ts"
import { fields, packetLines } from "../src/figure.ts"
import { data } from "../src/files.ts"

// RFC 791's own figure, read field by field: each field as wide as the figure draws it, two characters a bit.
const figure = data("rfc791-figure4.txt")
const header = fields(figure.text)
const bits = Number.sumAll(Array.map(header, (f) => f.bits))

export default Example.make({
  id: "packet-ipv4-header",
  title: "The IPv4 header",
  types: ["packet"],
  features: ["mermaid"],
  level: 1,
  source: {
    from: "spec",
    cite: "RFC 791, Internet Protocol, §3.1, Figure 4",
    url: "https://www.rfc-editor.org/rfc/rfc791",
    at: "2026-12-04"
  },
  story: `The ${header.length} fields of RFC 791's figure, ${
    bits / 32
  } rows of 32 bits: version and header length share the first byte, and the options end padded to a whole row.`,
  format: "mermaid",
  data: [figure],
  text: Array.join(["packet", "  title The IPv4 header, RFC 791", ...packetLines(header)], "\n")
})
