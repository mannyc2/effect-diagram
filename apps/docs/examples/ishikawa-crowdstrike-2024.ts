import * as Array from "effect/Array"
import * as Example from "../src/Example.ts"

// The report's six findings as bones, in its order and its words cut to a line, each with the fault its Findings
// paragraph names.
const findings: ReadonlyArray<readonly [string, string]> = [
  ["1. Field count not validated at compile time", "The sensor supplied 20 inputs; the definition expected 21"],
  ["2. No runtime bounds check on the inputs", "A non-wildcard 21st criterion read past the 20"],
  ["3. Tests covered too few matching criteria", "All 12 test cases had a wildcard in the 21st field"],
  ["4. A logic error in the Content Validator", "It assessed the new instances against 21 inputs"],
  ["5. Instances not tested in the Content Interpreter", "The stress-tested instance never showed the crash"],
  ["6. No staged deployment of Template Instances", "Each instance should roll out in stages"]
]

export default Example.make({
  id: "ishikawa-crowdstrike-2024",
  title: "CrowdStrike's Channel File 291 crash, by the root cause analysis's six findings",
  types: ["ishikawa"],
  features: ["yaml"],
  level: 2,
  source: {
    from: "docs",
    cite:
      "CrowdStrike, External Technical Root Cause Analysis — Channel File 291 (2024-08-06): Findings and Mitigations",
    url:
      "https://www.crowdstrike.com/wp-content/uploads/2024/08/Channel-File-291-Incident-Root-Cause-Analysis-08.06.2024.pdf",
    at: "2026-12-04"
  },
  story:
    "The six findings of the published analysis as bones, each with the fault it names: 20 inputs where 21 were expected, read past by content no test or check had tried, sent to every host at once on 19 July 2024.",
  format: "yaml",
  text: Array.join([
    "effect: \"Windows hosts crash, 19 July 2024\"",
    "causes:",
    ...Array.flatMap(findings, ([finding, fault], i) => [
      `  - id: f${i + 1}`,
      `    label: "${finding}"`,
      `  - id: c${i + 1}`,
      `    label: "${fault}"`,
      `    parent: f${i + 1}`
    ])
  ], "\n")
})
