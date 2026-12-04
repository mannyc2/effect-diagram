import * as Example from "../src/Example.ts"

export default Example.make({
  id: "flowchart-http-cache-reuse",
  title: "May a cache reuse this response?",
  types: ["flowchart"],
  features: ["mermaid"],
  level: 2,
  source: {
    from: "spec",
    cite: "RFC 9111 §4, Constructing Responses from Caches",
    url: "https://www.rfc-editor.org/rfc/rfc9111#section-4"
  },
  story: "The checks a cache makes before it reuses a stored response, each decision citing its section.",
  format: "mermaid",
  text: `flowchart TD
  req["A request arrives"] --> uri{"Target URI matches? §4"}
  uri -->|no| fwd["Forward the request"]
  uri -->|yes| method{"Method allows reuse? §4"}
  method -->|no| fwd
  method -->|yes| vary{"Nominated header fields match? §4.1"}
  vary -->|no| fwd
  vary -->|yes| nocache{"no-cache directive? §5.2.2.4"}
  nocache -->|yes| validate["Validate it with the origin §4.3"]
  nocache -->|no| fresh{"Fresh? §4.2"}
  fresh -->|yes| reuse["Reuse the stored response"]
  fresh -->|no| stale{"Allowed to serve stale? §4.2.4"}
  stale -->|yes| reuse
  stale -->|no| validate
  validate -->|"304 Not Modified"| reuse
  validate -->|"a new response"| store["Use the new response and store it"]`
})
