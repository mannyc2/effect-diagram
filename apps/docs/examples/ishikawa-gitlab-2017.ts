import * as Array from "effect/Array"
import * as Example from "../src/Example.ts"

// The postmortem's own root cause analysis, its "5 Whys" over two problems: each problem a bone, each answer a cause
// on it in the order the postmortem asks, in its words cut to a line.
const problems: ReadonlyArray<readonly [string, ReadonlyArray<string>]> = [
  ["Down for about 18 hours", [
    "The primary's database directory removed by accident, not the secondary's",
    "Replication stopped; rebuilding the secondary was manual and undocumented",
    "A load spike: the primary removed WAL segments before they replicated",
    "More spam while a process removed an employee and their data",
    "A troll's abuse report scheduled the employee for removal"
  ]],
  ["Restoring took over 18 hours", [
    "Restored from a staging copy on slower Azure VMs in another region",
    "Azure disk snapshots were not enabled",
    "pg_dump backups failed silently: 9.2 against PostgreSQL 9.6",
    "The failure emails were rejected: not signed with DMARC",
    "The secondary's data was wiped while restoring replication",
    "No one owned testing the backups"
  ]]
]

export default Example.make({
  id: "ishikawa-gitlab-2017",
  title: "GitLab.com's database outage of January 2017, by the postmortem's five whys",
  types: ["ishikawa"],
  features: ["mermaid", "room"],
  level: 2,
  source: {
    from: "docs",
    cite: "GitLab, \"Postmortem of database outage of January 31\" (10 February 2017), Root cause analysis",
    url: "https://about.gitlab.com/blog/2017/02/10/postmortem-of-database-outage-of-january-31/",
    at: "2026-12-04"
  },
  story:
    "Two bones, the two problems the postmortem breaks the outage into: why GitLab.com went down, and why restoring it took so long, each with the answers its five whys give.",
  format: "mermaid",
  text: Array.join([
    "ishikawa-beta",
    "  GitLab.com's outage, 31 January 2017",
    ...Array.flatMap(problems, ([problem, causes]) => [`  ${problem}`, ...Array.map(causes, (c) => `    ${c}`)])
  ], "\n")
})
