import * as Example from "../src/Example.ts"

export default Example.make({
  id: "sequence-oauth-pkce",
  title: "Where PKCE's code verifier travels",
  types: ["sequence"],
  features: ["mermaid"],
  level: 2,
  source: {
    from: "spec",
    cite: "RFC 7636 §1.1, Figure 2; RFC 6749 §4.1",
    url: "https://www.rfc-editor.org/rfc/rfc7636#section-1.1"
  },
  story:
    "The client sends a transform of its secret first and the secret itself only to the token endpoint, which compares them.",
  format: "mermaid",
  text: `sequenceDiagram
  participant client as Client
  box Authorization server
    participant authz as Authorization endpoint
    participant token as Token endpoint
  end
  Note over client: makes a code_verifier, a high-entropy random string
  client->>authz: (A) Authorization Request + t(code_verifier), t_m
  Note over authz: records t(code_verifier) and t_m
  authz-->>client: (B) Authorization Code
  client->>token: (C) Access Token Request + code_verifier
  Note over token: transforms code_verifier with t_m, compares it with t(code_verifier)
  token-->>client: (D) Access Token`
})
