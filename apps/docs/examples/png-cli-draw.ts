import * as Example from "../src/Example.ts"
import { code, data } from "../src/files.ts"
import { text } from "./format-mermaid-roundtrip.ts"

export default Example.make({
  id: "png-cli-draw",
  title: "A PNG from the command line",
  types: ["state"],
  features: ["cli", "png"],
  level: 1,
  source: {
    from: "spec",
    cite: "RFC 9293 §3.3.2, Figure 5: TCP Connection State Diagram",
    url: "https://www.rfc-editor.org/rfc/rfc9293",
    at: "2026-12-03"
  },
  story:
    "effect-diagram draw tcp.mmd --png tcp.png: TCP's states as a PNG at a phone's width, its words set in the font files the layout measured, with no font installed.",
  format: "mermaid",
  text,
  data: [data("rfc9293-figure5.txt")],
  code: code("png-cli-draw.ts")
})
