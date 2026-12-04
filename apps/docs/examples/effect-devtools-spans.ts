import * as Example from "../src/Example.ts"
import { code } from "../src/files.ts"
import pkce from "./sequence-oauth-pkce.ts"

export default Example.make({
  id: "effect-devtools-spans",
  title: "Layout and drawing in Effect devtools",
  types: ["sequence"],
  features: ["effect", "perf"],
  level: 2,
  source: {
    from: "docs",
    cite: "Effect devtools; the drawing is sequence-oauth-pkce's",
    url: "https://effect.website/docs/v4/getting-started/devtools",
    at: "2026-12-04"
  },
  story:
    "The PKCE flow of sequence-oauth-pkce read, checked and drawn at 390 px as one program, with DevTools.layer() sending its spans to Effect's devtools. The drawing's spans are the library's own: effect-diagram/draw, and inside it measuring, the layout and the paint. Reading and checking are plain functions, so the program gives them spans of its own, read and check. In the test a tracer keeps each span's name and its parent's, the tree the devtools show.",
  format: "mermaid",
  text: pkce.text,
  code: code("effect-devtools-spans.ts")
})
