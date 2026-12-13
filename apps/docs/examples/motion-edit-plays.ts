import * as Example from "../src/Example.ts"
import { code, data } from "../src/files.ts"
import reuse from "./flowchart-http-cache-reuse.ts"

/**
 * RFC 7234's §4, which RFC 9111 replaced: a request's own no-cache (the pragma or the directive) is a check of its
 * own, the stored response's no-cache directive is §5.2.2.2, and the URI and header fields have their older names.
 */
export const before = `flowchart TD
  req["A request arrives"] --> uri{"Effective request URI matches? §4"}
  uri -->|no| fwd["Forward the request"]
  uri -->|yes| method{"Method allows reuse? §4"}
  method -->|no| fwd
  method -->|yes| vary{"Selecting header fields match? §4.1"}
  vary -->|no| fwd
  vary -->|yes| asked{"Request says no-cache? §5.4, §5.2.1"}
  asked -->|yes| validate["Validate it with the origin §4.3"]
  asked -->|no| nocache{"no-cache directive? §5.2.2.2"}
  nocache -->|yes| validate
  nocache -->|no| fresh{"Fresh? §4.2"}
  fresh -->|yes| reuse["Reuse the stored response"]
  fresh -->|no| stale{"Allowed to serve stale? §4.2.4"}
  stale -->|yes| reuse
  stale -->|no| validate
  validate -->|"304 Not Modified"| reuse
  validate -->|"a new response"| store["Use the new response and store it"]`

export default Example.make({
  id: "motion-edit-plays",
  title: "An edit plays: moved, came, went",
  types: ["flowchart"],
  features: ["motion", "near"],
  level: 1,
  source: {
    from: "spec",
    cite: "RFC 7234 §4 (2014) and RFC 9111 §4 (2022), Constructing Responses from Caches",
    url: "https://www.rfc-editor.org/rfc/rfc7234#section-4",
    at: "2026-12-03"
  },
  story:
    "RFC 9111 dropped RFC 7234's check of the request's own no-cache. Drawn before and after, the two scenes pair their marks by id: the check and its edges go, the edge from the header-field check to the response's no-cache comes, and the rest move to their new places. Transition.between plays it.",
  format: "mermaid",
  text: before,
  data: [data("rfc7234-section4.txt")],
  also: [{ caption: "After: RFC 9111 §4, as flowchart-http-cache-reuse draws it", text: reuse.text }],
  code: code("motion-edit-plays.ts")
})
