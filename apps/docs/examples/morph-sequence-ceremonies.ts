import * as Example from "../src/Example.ts"
import { code } from "../src/files.ts"
import ceremonies from "./sequence-webauthn-ceremonies.ts"

// sequence-webauthn-ceremonies's two boxes, each after the same four parties.
const lines = ceremonies.text.split("\n")
const parties = lines.findIndex((l) => l.trim().startsWith("rect"))
const close = lines.findIndex((l) => l.trim() === "end")
export const registration = [...lines.slice(0, close + 1)].join("\n")
export const authentication = [...lines.slice(0, parties), ...lines.slice(close + 1)].join("\n")

export default Example.make({
  id: "morph-sequence-ceremonies",
  title: "Registration becomes authentication",
  types: ["sequence"],
  features: ["morph"],
  level: 2,
  source: ceremonies.source,
  story:
    "The two WebAuthn ceremonies of sequence-webauthn-ceremonies, one becoming the other. The four parties hold their places; each message pairs with the one between the same two parties, so its words cross-fade, from creating a credential to asserting one; the notes only one ceremony has fade out or in.",
  format: "mermaid",
  text: registration,
  also: [{ caption: "Then authentication", text: authentication }],
  code: code("morph-sequence-ceremonies.ts")
})
