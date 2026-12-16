// Mermaid in, an edit to the model, Mermaid out. A type's Mermaid codec is a Schema from text to model: reading is a
// decode (which checks the model too), writing an encode. The edit names a state by its id, as code would.
import { mermaid } from "effect-diagram/types/state/mermaid"
import * as Array from "effect/Array"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import { text } from "../format-mermaid-roundtrip.ts"

export const model = Result.getOrThrow(Schema.decodeResult(mermaid.codec)(text))

// Figure 5 prints FINWAIT-2; the RFC's text calls the state FIN-WAIT-2.
export const edited = {
  ...model,
  states: Array.map(model.states, (s) => (s.id === "FINWAIT_2" ? { ...s, label: "FIN-WAIT-2" } : s))
}

export const after = Result.getOrThrow(Schema.encodeResult(mermaid.codec)(edited))

/** The lines that differ, before and after. */
export const changed = (before: string, later: string) => {
  const a = String.split(before, "\n")
  const b = String.split(later, "\n")
  return Array.flatMap(a, (line, i) => (line === b[i] ? [] : [{ before: line, after: b[i] }]))
}
