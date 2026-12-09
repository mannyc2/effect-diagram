import * as Array from "effect/Array"
import * as String from "effect/String"
import * as Example from "../src/Example.ts"
import { packetLines } from "../src/figure.ts"
import { data } from "../src/files.ts"

// RFC 9000's Figure 13 in its own notation (§1.3): `Name (A)` is A bits, `Name (A..B)` from A to B, `(..)` any
// length. A field of a range is drawn at its longest, and the payload, which has no length, is left out.
const figure = data("rfc9000-figure13.txt")
const header = Array.flatMap(String.split(figure.text, "\n"), (line) => {
  const m = /^\s+(.+?) \((\d+)(?:\.\.(\d+))?\)(?: = \d+)?,$/.exec(line)
  return m === null ? [] : [{ label: m[1] ?? "", bits: Number(m[3] ?? m[2]), ranged: m[3] !== undefined }]
})
const longest = Array.filter(header, (f) => f.ranged)
if (header.length !== 9 || longest.length !== 2) throw new Error("Figure 13 no longer reads as nine fields")

export default Example.make({
  id: "packet-quic-long-header",
  title: "A QUIC long header, its connection IDs at their longest",
  types: ["packet"],
  features: ["mermaid", "room"],
  level: 2,
  source: {
    from: "spec",
    cite: "RFC 9000, QUIC: A UDP-Based Multiplexed and Secure Transport, §17.2, Figure 13",
    url: "https://www.rfc-editor.org/rfc/rfc9000",
    at: "2026-12-04"
  },
  story: `The long header with each connection ID at ${
    longest[0]?.bits
  } bits, the most RFC 9000 allows: a field longer than the rest of its row runs on into the next, across five rows on a desktop and down the list on a phone.`,
  format: "mermaid",
  data: [figure],
  text: Array.join(["packet", "  title A QUIC long header, RFC 9000", ...packetLines(header)], "\n")
})
