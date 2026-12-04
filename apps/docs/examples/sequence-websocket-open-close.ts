import * as Example from "../src/Example.ts"

export default Example.make({
  id: "sequence-websocket-open-close",
  title: "A WebSocket opens, talks and closes",
  types: ["sequence"],
  features: ["mermaid"],
  level: 1,
  source: {
    from: "spec",
    cite: "RFC 6455 §1.3, §1.4, §5.2",
    url: "https://www.rfc-editor.org/rfc/rfc6455"
  },
  story: "The HTTP Upgrade, 101 Switching Protocols, a frame each way, then the closing handshake.",
  format: "mermaid",
  text: `sequenceDiagram
  participant c as Client
  participant s as Server
  c->>s: GET /chat, Upgrade: websocket, Sec-WebSocket-Key
  s-->>c: 101 Switching Protocols, Sec-WebSocket-Accept
  c->>s: Text frame, opcode 0x1, masked
  s-->>c: Text frame, opcode 0x1
  c->>s: Close frame, opcode 0x8
  s-->>c: Close frame, opcode 0x8
  Note over c,s: The server closes the TCP connection first`
})
