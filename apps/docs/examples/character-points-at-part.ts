import * as Example from "../src/Example.ts"
import tls from "./sequence-tls13-handshake.ts"

// The character points at a part by its anchor, `drawing#steps/s->c` (tours/e-character-points-at-part.json).
export default Example.make({
  id: "character-points-at-part",
  title: "It points at a part of a drawn diagram",
  types: ["sequence"],
  features: ["character", "pin"],
  level: 2,
  source: {
    from: "spec",
    cite: "RFC 8446 §2, Figure 1 (the text of sequence-tls13-handshake)",
    url: "https://www.rfc-editor.org/rfc/rfc8446#section-2"
  },
  story:
    "Its tour points at the ServerHello by the part's name, not a coordinate: the page's drawing marks every part it draws.",
  format: "mermaid",
  text: tls.text
})
