import * as Example from "../src/Example.ts"
import { code } from "../src/files.ts"
import tls from "./sequence-tls13-handshake.ts"

export default Example.make({
  id: "testing-picture-bounds",
  title: "Bounds and overlaps with TestPicture",
  types: ["sequence"],
  features: ["test"],
  level: 2,
  source: { ...tls.source, cite: `${tls.source.cite} (the drawing of sequence-tls13-handshake)` },
  story:
    "The TLS 1.3 handshake at 390 and 1440 px, checked as a picture: Scene.lint finds no words over words or lines and nothing outside the room, and Testing.geometry puts every message's label inside the room and clear of the others. Push the client's label off the edge and lint says so.",
  format: tls.format,
  text: tls.text,
  code: code("testing-picture-bounds.ts")
})
