import * as Example from "../src/Example.ts"

// The catalog's four lanes: the author posts the draft, the working group recommends it (§6.1.1), the IESG calls for
// comments and decides (§6.1.2), the RFC Editor publishes (§6.1.3). Each lane is as wide as its words need.
export default Example.make({
  id: "swimlane-rfc-publication",
  title: "How an RFC is published",
  types: ["swimlane"],
  features: ["mermaid", "look"],
  level: 2,
  source: {
    from: "spec",
    cite:
      "RFC 2026, The Internet Standards Process, Revision 3 (BCP 9): §6.1.1 Initiation of Action, §6.1.2 IESG Review and Approval, §6.1.3 Publication",
    url: "https://www.rfc-editor.org/rfc/rfc2026#section-6.1",
    at: "2026-12-03"
  },
  story:
    "RFC 2026's path onto the standards track: the author's Internet-Draft, posted for two weeks at least; its working group's recommendation to its Area Director; the IESG's Last-Call of two weeks or more and its decision, told to the IETF; then the RFC Editor's publication. A look rule in the front matter marks the end.",
  format: "mermaid",
  text: `---
look:
  rules:
    - when: { ids: [published] }
      set: { stroke: success, strokeWidth: emphasis }
---
swimlane-beta
  draft["Posts an Internet-Draft"]
  recommend["Recommends it to its Area Director"]
  lastcall["Sends a Last-Call"]
  approve["Approves it"]
  published["Publishes it as an RFC"]
  subgraph author ["Author"]
    draft
  end
  subgraph wg ["Working group"]
    recommend
  end
  subgraph iesg ["IESG"]
    lastcall
    approve
  end
  subgraph editor ["RFC Editor"]
    published
  end
  draft -- "two weeks or more" --> recommend
  recommend --> lastcall
  lastcall -- "two weeks or more" --> approve
  approve -- "tells the IETF" --> published`
})
