import * as Example from "../src/Example.ts"
import { code } from "../src/files.ts"

export default Example.make({
  id: "cli-check-in-ci",
  title: "Check every diagram in a repo, in CI",
  types: ["flowchart"],
  features: ["cli", "check"],
  level: 1,
  source: {
    from: "own",
    cite: ".github/workflows/ci.yml (when the job runs), the CLI's check (src/Cli.ts), and this site's flowcharts",
    at: "251d5841"
  },
  story:
    "A CI step runs effect-diagram check on each diagram file; a file with an error exits 1 and fails the job. Run over this site's own flowcharts, every one passes but check-misspelt-node, whose edge to lasw is an error.",
  format: "mermaid",
  text: `flowchart TD
  event["A pull request, or a push to main or rewrite"] --> install["bun install --frozen-lockfile"]
  install --> each["Each diagram file: Mermaid, JSON or the line form"]
  each --> check{"effect-diagram check file"}
  check -->|"exit 0: no errors"| next["The next file"]
  next --> each
  check -->|"exit 1: an error, with its path and fix"| fail["The job fails"]`,
  code: code("cli-check-in-ci.ts")
})
