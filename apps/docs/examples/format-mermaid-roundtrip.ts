import { mermaid } from "effect-diagram/types/state/mermaid"
import * as Array from "effect/Array"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import * as Example from "../src/Example.ts"
import { code, data } from "../src/files.ts"

const figure = data("rfc9293-figure5.txt")

// Figure 5's states, by the names the figure prints, and its twenty transitions: the event, then the action ("x" in
// the figure is no action). Each name must be in the figure as committed, or the example throws.
const states = [
  ["CLOSED", "CLOSED"],
  ["LISTEN", "LISTEN"],
  ["SYN_RCVD", "SYN RCVD"],
  ["SYN_SENT", "SYN SENT"],
  ["ESTAB", "ESTAB"],
  ["FIN_WAIT_1", "FIN WAIT-1"],
  ["CLOSE_WAIT", "CLOSE WAIT"],
  ["FINWAIT_2", "FINWAIT-2"],
  ["CLOSING", "CLOSING"],
  ["LAST_ACK", "LAST-ACK"],
  ["TIME_WAIT", "TIME-WAIT"]
] as const
const flat = String.replace(figure.text, /\s+/g, " ")
for (const [, name] of states) {
  const shown = Array.every(String.split(name, " "), (word) => String.includes(flat, word))
  if (!shown) throw new Error(`rfc9293-figure5.txt does not print the state ${name}`)
}
const transitions: ReadonlyArray<readonly [string, string, string]> = [
  ["CLOSED", "LISTEN", "passive OPEN / create TCB"],
  ["CLOSED", "SYN_SENT", "active OPEN / create TCB, snd SYN"],
  ["LISTEN", "CLOSED", "CLOSE / delete TCB"],
  ["LISTEN", "SYN_RCVD", "rcv SYN / snd SYN,ACK"],
  ["LISTEN", "SYN_SENT", "SEND / snd SYN"],
  ["SYN_SENT", "CLOSED", "CLOSE / delete TCB"],
  ["SYN_SENT", "SYN_RCVD", "rcv SYN / snd SYN,ACK"],
  ["SYN_RCVD", "LISTEN", "rcv RST (note 1)"],
  ["SYN_RCVD", "ESTAB", "rcv ACK of SYN"],
  ["SYN_SENT", "ESTAB", "rcv SYN,ACK / snd ACK"],
  ["SYN_RCVD", "FIN_WAIT_1", "CLOSE / snd FIN"],
  ["ESTAB", "FIN_WAIT_1", "CLOSE / snd FIN"],
  ["ESTAB", "CLOSE_WAIT", "rcv FIN / snd ACK"],
  ["FIN_WAIT_1", "FINWAIT_2", "rcv ACK of FIN"],
  ["FIN_WAIT_1", "CLOSING", "rcv FIN / snd ACK"],
  ["CLOSE_WAIT", "LAST_ACK", "CLOSE / snd FIN"],
  ["FINWAIT_2", "TIME_WAIT", "rcv FIN / snd ACK"],
  ["CLOSING", "TIME_WAIT", "rcv ACK of FIN"],
  ["LAST_ACK", "CLOSED", "rcv ACK of FIN"],
  ["TIME_WAIT", "CLOSED", "Timeout=2MSL / delete TCB"]
]
for (const [, , label] of transitions) {
  for (const word of String.split(String.replace(label, / \/ /g, " "), " ")) {
    if (!String.includes(flat, String.replace(word, /,$/, ""))) {
      throw new Error(`rfc9293-figure5.txt does not print ${word}`)
    }
  }
}

/** The text as the state codec writes it: what reading and writing back give unchanged. */
export const text = Result.getOrThrow(
  Schema.encodeResult(mermaid.codec)({
    title: "TCP connection states (RFC 9293, Figure 5)",
    states: Array.map(states, ([id, name]) => (id === name ? { id } : { id, label: name })),
    transitions: Array.map(transitions, ([from, to, label]) => ({ from, to, label }))
  })
)

export default Example.make({
  id: "format-mermaid-roundtrip",
  title: "Mermaid in, edit the model, Mermaid out",
  types: ["state"],
  features: ["mermaid", "check"],
  level: 1,
  source: {
    from: "spec",
    cite: "RFC 9293 §3.3.2, Figure 5: TCP Connection State Diagram",
    url: "https://www.rfc-editor.org/rfc/rfc9293",
    at: "2026-12-03"
  },
  story:
    "TCP's eleven states read from Mermaid, one state renamed in the model to the name the RFC's text uses, and written back: the text changes on one line.",
  format: "mermaid",
  text,
  data: [figure],
  code: code("format-mermaid-roundtrip.ts")
})
