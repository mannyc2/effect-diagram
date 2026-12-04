import * as Example from "../src/Example.ts"
import { code } from "../src/files.ts"
import tls from "./sequence-tls13-handshake.ts"

export default Example.make({
  id: "check-overlapping-words",
  title: "Words that collide at phone width",
  types: ["sequence"],
  features: ["check", "room"],
  level: 2,
  source: tls.source,
  story:
    `The TLS 1.3 handshake at 390 px: the ClientHello's words, five fields long, would run past the server's lane. They never collide: the narrow form wraps them over their arrow and the drawing says which and where, \`wrapped\` at /steps/c->s/text ("the message c->s wraps to 2 lines to fit 390 px"), with \`form-changed\` at /layout. At 1440 px nothing wraps. Pinned to the form as written (\`layout: { forms: ["as-written"] }\`), the words keep one line and the drawing scrolls instead: \`scrolls\` (it needs 771 px), \`text-floor\`, and \`too-narrow\` naming /layout/forms as the cause.`,
  format: "mermaid",
  text: tls.text,
  code: code("check-overlapping-words.ts")
})
