import * as Example from "../src/Example.ts"
import { code } from "../src/files.ts"
import pkce from "./sequence-oauth-pkce.ts"

export default Example.make({
  id: "effect-board-component",
  title: "A board inside an Effect UI component",
  types: ["sequence"],
  features: ["effect", "pin", "steps"],
  level: 1,
  source: { ...pkce.source, cite: `${pkce.source.cite} (the sequence of sequence-oauth-pkce)` },
  story:
    "PKCE's four messages on a board inside a page of its own. The page's model holds the pin and the step; its Back and Next buttons ask the board to pin a message, and the page hears every pin from the board's state, its own and the reader's alike: an arrow key on the board moves the page to the next message too.",
  format: pkce.format,
  text: pkce.text,
  code: code("effect-board-component.ts")
})
