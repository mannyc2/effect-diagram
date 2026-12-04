import * as Example from "../src/Example.ts"
import { code } from "../src/files.ts"
import pkce from "./sequence-oauth-pkce.ts"

export default Example.make({
  id: "cli-describe",
  title: "What a screen reader hears",
  types: ["sequence"],
  features: ["cli", "a11y"],
  level: 1,
  source: pkce.source,
  story:
    "effect-diagram draw pkce.mmd --as words answers with the words a screen reader is given for the drawing, the description the SVG carries: how many messages pass between whom, and the first three in order. Every draw answer carries them, beside the problems drawing found.",
  format: "mermaid",
  text: pkce.text,
  code: code("cli-describe.ts")
})
