import * as Example from "../src/Example.ts"

export default Example.make({
  id: "sequence-tls13-handshake",
  title: "A full TLS 1.3 handshake",
  types: ["sequence"],
  features: ["mermaid"],
  level: 2,
  source: {
    from: "spec",
    cite: "RFC 8446 §2, Figure 1",
    url: "https://www.rfc-editor.org/rfc/rfc8446#section-2"
  },
  story:
    "ClientHello with its key share to Finished, in one round trip: braces mark messages under handshake keys, brackets application keys, a star an optional message.",
  format: "mermaid",
  text: `sequenceDiagram
  participant c as Client
  participant s as Server
  c->>s: ClientHello + key_share + signature_algorithms + psk_key_exchange_modes + pre_shared_key
  s->>c: ServerHello + key_share + pre_shared_key
  s->>c: {EncryptedExtensions}
  s->>c: {CertificateRequest*}
  s->>c: {Certificate*}
  s->>c: {CertificateVerify*}
  s->>c: {Finished}
  s->>c: [Application Data*]
  c->>s: {Certificate*}
  c->>s: {CertificateVerify*}
  c->>s: {Finished}
  c->>s: [Application Data]
  s->>c: [Application Data]`
})
