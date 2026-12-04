import * as Example from "../src/Example.ts"

// The catalog's author lane is the working group's here, as RFC 2026 §6.1.1 has the working group recommend;
// a fourth lane is too wide for 390 px. The <br> breaks keep each lane narrow enough for it.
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
    "RFC 2026's path onto the standards track: a draft posted for two weeks at least, its working group's recommendation, the IESG's Last-Call of two weeks or more and its decision, told to the IETF, then the RFC Editor's publication. A look rule in the front matter marks the end.",
  format: "mermaid",
  text: `---
look:
  rules:
    - when: { ids: [published] }
      set: { stroke: success, strokeWidth: emphasis }
---
swimlane-beta
  draft["Posts an<br>Internet-Draft"]
  recommend["Recommends it<br>to its Area<br>Director"]
  lastcall["Sends a<br>Last-Call"]
  approve["Approves<br>it"]
  published["Publishes<br>it as<br>an RFC"]
  subgraph wg ["Working group"]
    draft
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
