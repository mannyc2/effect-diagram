import * as Array from "effect/Array"
import * as Example from "../src/Example.ts"

// RFC 9293's Figure 5, a transition per arrow: the event over the line, then the action under it ("x" is none). The
// states are named as §3.3.2 lists them; the figure shortens three to fit its boxes (SYN-RCVD, ESTAB, FINWAIT-2).
const states = [
  ["CLOSED", "CLOSED"],
  ["LISTEN", "LISTEN"],
  ["SYN_SENT", "SYN-SENT"],
  ["SYN_RCVD", "SYN-RECEIVED"],
  ["ESTAB", "ESTABLISHED"],
  ["FIN_WAIT_1", "FIN-WAIT-1"],
  ["FIN_WAIT_2", "FIN-WAIT-2"],
  ["CLOSE_WAIT", "CLOSE-WAIT"],
  ["CLOSING", "CLOSING"],
  ["LAST_ACK", "LAST-ACK"],
  ["TIME_WAIT", "TIME-WAIT"]
] as const
const arrows: ReadonlyArray<readonly [string, string, string, string]> = [
  ["CLOSED", "LISTEN", "passive OPEN", "create TCB"],
  ["CLOSED", "SYN_SENT", "active OPEN", "create TCB, snd SYN"],
  ["LISTEN", "CLOSED", "CLOSE", "delete TCB"],
  ["LISTEN", "SYN_RCVD", "rcv SYN", "snd SYN,ACK"],
  ["LISTEN", "SYN_SENT", "SEND", "snd SYN"],
  ["SYN_RCVD", "LISTEN", "rcv RST (note 1)", "x"],
  ["SYN_SENT", "SYN_RCVD", "rcv SYN", "snd SYN,ACK"],
  ["SYN_SENT", "CLOSED", "CLOSE", "delete TCB"],
  ["SYN_RCVD", "ESTAB", "rcv ACK of SYN", "x"],
  ["SYN_SENT", "ESTAB", "rcv SYN,ACK", "snd ACK"],
  ["SYN_RCVD", "FIN_WAIT_1", "CLOSE", "snd FIN"],
  ["ESTAB", "FIN_WAIT_1", "CLOSE", "snd FIN"],
  ["ESTAB", "CLOSE_WAIT", "rcv FIN", "snd ACK"],
  ["FIN_WAIT_1", "FIN_WAIT_2", "rcv ACK of FIN", "x"],
  ["FIN_WAIT_1", "CLOSING", "rcv FIN", "snd ACK"],
  ["CLOSE_WAIT", "LAST_ACK", "CLOSE", "snd FIN"],
  ["FIN_WAIT_2", "TIME_WAIT", "rcv FIN", "snd ACK"],
  ["CLOSING", "TIME_WAIT", "rcv ACK of FIN", "x"],
  ["LAST_ACK", "CLOSED", "rcv ACK of FIN", "x"],
  ["TIME_WAIT", "CLOSED", "Timeout=2MSL", "delete TCB"]
]
const ids = new Set<string>(Array.map(states, ([id]) => id))
for (const [from, to] of arrows) if (!ids.has(from) || !ids.has(to)) throw new Error(`no state ${from} or ${to}`)

export default Example.make({
  id: "state-tcp-connection",
  title: "TCP's connection states, as RFC 9293 draws them",
  types: ["state"],
  features: ["mermaid", "room"],
  level: 2,
  source: {
    from: "spec",
    cite: "RFC 9293, Transmission Control Protocol, §3.3.2, Figure 5: TCP Connection State Diagram",
    url: "https://www.rfc-editor.org/rfc/rfc9293#section-3.3.2",
    at: "2026-12-03"
  },
  story:
    "The eleven states from CLOSED to TIME-WAIT and the twenty arrows of Figure 5, each labelled with its event and, after the slash, what TCP sends or does. At 390 px the labels become numbered notes.",
  format: "mermaid",
  text: Array.join([
    "stateDiagram-v2",
    // Every state in the figure's order, CLOSED first, so the drawing starts where a connection does.
    ...Array.map(states, ([id, name]) => (id === name ? `  ${id}` : `  state "${name}" as ${id}`)),
    ...Array.map(
      arrows,
      ([from, to, event, action]) => `  ${from} --> ${to} : ${action === "x" ? event : `${event} / ${action}`}`
    )
  ], "\n")
})
