// Mermaid in, an edit to the model, Mermaid out. A type's Mermaid codec is a Schema from text to model: reading is a
// decode (which checks the model too), writing an encode. The edit names a state by its id, as code would.
import { mermaid } from "effect-diagram/types/state/mermaid"
import * as Schema from "effect/Schema"
import { text } from "../format-mermaid-roundtrip.ts"

const read = Schema.decodeSync(mermaid.codec)
const write = Schema.encodeSync(mermaid.codec)

export const model = read(text)

// Figure 5 prints FINWAIT-2; the RFC's text calls the state FIN-WAIT-2.
export const edited = {
  ...model,
  states: model.states.map((s) => (s.id === "FINWAIT_2" ? { ...s, label: "FIN-WAIT-2" } : s))
}

export const after = write(edited)

/** The lines that differ, before and after. */
export const changed = (before: string, later: string) => {
  const [a, b] = [before.split("\n"), later.split("\n")]
  return a.flatMap((line, i) => (line === b[i] ? [] : [{ before: line, after: b[i] }]))
}
