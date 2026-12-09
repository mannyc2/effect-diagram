import * as Array from "effect/Array"
import * as Example from "../src/Example.ts"

// The site's first figure on branching for release, commit by commit: trunk, the end of 1.0.x, 1.1.x and the start of
// 1.2.x, each release branch cut from trunk with its planned release (1.1, 1.2), and the two fixes made on trunk that
// are cherry-picked to a release branch for the unplanned ones (1.1.1, 1.2.1). Trunk's own commits are unnamed in the
// figure, so only the fixes carry an id.
const release = (version: string, planned: string) => [
  `  branch release-${version}.x`,
  `  commit tag: "${planned}"`,
  "  checkout trunk",
  "  commit"
]
const fix = (version: string, unplanned: string) => [
  `  commit id: "fix for ${version}"`,
  "  commit",
  `  checkout release-${version}.x`,
  `  cherry-pick id: "fix for ${version}" tag: "${unplanned}"`,
  "  checkout trunk"
]

export default Example.make({
  id: "git-trunk-based",
  title: "Trunk-based development: branch for release, fix on trunk",
  types: ["gitgraph"],
  features: ["mermaid"],
  level: 1,
  source: {
    from: "docs",
    cite:
      "trunkbaseddevelopment.com, \"Branch for release\": its first figure (trunk, two and a half release branches, five releases, two cherry-picks) and \"Fix production bugs on Trunk\"",
    url: "https://trunkbaseddevelopment.com/branch-for-release/",
    at: "2026-12-04"
  },
  story:
    "Everyone commits to trunk; a release branch is cut just before each planned release, and a bug is fixed on trunk first, then cherry-picked to the release branch for an unplanned release, never the other way.",
  format: "mermaid",
  text: Array.join([
    "---",
    "config:",
    "  gitGraph:",
    "    mainBranchName: trunk",
    "---",
    "gitGraph",
    "  commit",
    "  branch release-1.0.x",
    "  commit tag: \"1.0.1\"",
    "  checkout trunk",
    "  commit",
    ...release("1.1", "1.1"),
    ...fix("1.1", "1.1.1"),
    "  commit",
    ...release("1.2", "1.2"),
    ...fix("1.2", "1.2.1"),
    "  commit"
  ], "\n")
})
