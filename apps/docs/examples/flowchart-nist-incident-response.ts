import * as Example from "../src/Example.ts"

export default Example.make({
  id: "flowchart-nist-incident-response",
  title: "The incident response life cycle",
  types: ["flowchart"],
  features: ["mermaid"],
  level: 2,
  source: {
    from: "spec",
    cite: "NIST SP 800-61 Rev. 2, §3, Figure 3-1",
    url: "https://nvlpubs.nist.gov/nistpubs/SpecialPublications/NIST.SP.800-61r2.pdf"
  },
  story:
    "The four phases the publication recommends, with containment looping back to analysis and lessons back to preparation.",
  format: "mermaid",
  text: `flowchart LR
  prep["Preparation"] --> detect["Detection & Analysis"]
  detect --> contain["Containment, Eradication & Recovery"]
  contain --> detect
  contain --> post["Post-Incident Activity"]
  post --> prep`
})
