import * as Example from "../src/Example.ts"

export default Example.make({
  id: "sequence-dns-recursive",
  title: "A resolver finds www.example.com",
  types: ["sequence"],
  features: ["mermaid"],
  level: 2,
  source: {
    from: "spec",
    cite: "RFC 1034 §5.3.3, the resolver algorithm",
    url: "https://www.rfc-editor.org/rfc/rfc1034#section-5.3.3"
  },
  story:
    "The four steps of RFC 1034's resolver, walked from an empty cache: two referrals, then the answer, cached on the way back.",
  format: "mermaid",
  text: `sequenceDiagram
  participant stub as Stub resolver
  participant rr as Recursive resolver
  participant root as Root server
  participant tld as com server
  participant auth as example.com server
  stub->>rr: www.example.com A?
  Note over rr: Step 1: not in the cache. Step 2: the best servers known are the root's
  rr->>root: www.example.com A?
  root-->>rr: A referral to the com servers
  Note over rr: Step 4b: cache the delegation, back to step 2
  rr->>tld: www.example.com A?
  tld-->>rr: A referral to the example.com servers
  rr->>auth: www.example.com A?
  auth-->>rr: The answer: an A record
  Note over rr: Step 4a: cache the answer and return it
  rr-->>stub: The answer: an A record`
})
