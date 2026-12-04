import * as Example from "../src/Example.ts"

export default Example.make({
  id: "swimlane-release",
  title: "How a release of effect-diagram runs",
  types: ["swimlane"],
  features: ["mermaid"],
  level: 1,
  source: {
    from: "own",
    cite: "RELEASING.md and .github/workflows/publish.yml",
    at: "7501d5c2"
  },
  story:
    "The maintainer tags and dispatches the workflow; it checks and packs, and publishes only after the maintainer approves the npm environment.",
  format: "mermaid",
  text: `swimlane-beta
  version["Set the version"]
  tag["Tag v<version> on main, dispatch"]
  approve["Approve the npm environment"]
  ready["Check the tag, bun run ready"]
  pack["bun pm pack, check the archive"]
  publish["npm publish, provenance signed"]
  subgraph maintainer ["Maintainer"]
    version
    tag
    approve
  end
  subgraph workflow ["publish.yml"]
    ready
    pack
    publish
  end
  version --> tag
  tag --> ready
  ready --> pack
  pack --> approve
  approve --> publish`
})
