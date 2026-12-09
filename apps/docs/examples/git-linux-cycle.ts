import * as Array from "effect/Array"
import * as Example from "../src/Example.ts"

// The kernel's own account of a cycle, its 5.4 table (all dates in 2019): 5.3 out on September 15, the merge window
// closed by 5.4-rc1 on September 30, an -rc each week to -rc8, and 5.4 on November 24. What the window merges was
// staged in the subsystem trees before it opened, so that branch starts during 5.3's own cycle.
const rcs = [
  ["Sep 30", "5.4-rc1"],
  ["Oct 6", "5.4-rc2"],
  ["Oct 13", "5.4-rc3"],
  ["Oct 20", "5.4-rc4"],
  ["Oct 27", "5.4-rc5"],
  ["Nov 3", "5.4-rc6"],
  ["Nov 10", "5.4-rc7"],
  ["Nov 17", "5.4-rc8"]
] as const

export default Example.make({
  id: "git-linux-cycle",
  title: "Linux 5.4's development cycle: the merge window, eight -rc releases, the release",
  types: ["gitgraph"],
  features: ["mermaid"],
  level: 2,
  source: {
    from: "docs",
    cite:
      "The Linux kernel documentation, \"How the development process works\", 2.1 The big picture: the 5.4 development cycle (all dates in 2019)",
    url: "https://www.kernel.org/doc/html/latest/process/2.Process.html",
    at: "2026-12-04"
  },
  story:
    "Two weeks after 5.3 the merge window takes in what the subsystem trees staged, -rc1 closes it, and only fixes follow, an -rc a week, until 5.4 ships ten weeks later.",
  format: "mermaid",
  text: Array.join([
    "---",
    "config:",
    "  gitGraph:",
    "    mainBranchName: mainline",
    "---",
    "gitGraph",
    "  commit id: \"5.3 cycle\"",
    "  branch subsystem-trees",
    "  commit id: \"staged for 5.4\"",
    "  checkout mainline",
    "  commit id: \"Sep 15\" tag: \"5.3\"",
    "  merge subsystem-trees id: \"merge window\"",
    ...Array.map(rcs, ([date, rc]) => `  commit id: "${date}" tag: "${rc}"`),
    "  commit id: \"Nov 24\" tag: \"5.4\""
  ], "\n")
})
