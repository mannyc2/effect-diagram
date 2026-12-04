import * as Example from "../src/Example.ts"
import { code } from "../src/files.ts"

export default Example.make({
  id: "testing-every-example",
  title: "Every example is a test",
  types: ["flowchart"],
  features: ["test"],
  level: 1,
  source: {
    from: "own",
    cite: "apps/docs/test/examples.test.ts, run for every file under apps/docs/examples",
    command: "bun run test --project docs apps/docs/test/examples.test.ts",
    at: "e4acdd59"
  },
  story:
    "What the docs' test does with every example, this one included: the file reads (its metadata decoded when it loads), reading, checking and drawing raise exactly the problems it declares, its drawing at 390 and 1440 px matches its snapshot, the scene's text with every colour token in light and in dark, and each scheme's SVG paints with that scheme's canvas and carries no script. The code below is that test for one example.",
  format: "mermaid",
  text: `flowchart TD
  file["An example's file"] --> decode["Its metadata decoded as it loads"]
  decode --> read["Read and checked"]
  read --> draw["Drawn at 390 and 1440 px"]
  draw --> problems{"Exactly the problems it declares?"}
  problems -->|yes| snapshot{"Each width matches its snapshot?"}
  snapshot -->|yes| svg{"Each scheme's SVG on its canvas, no script?"}
  svg -->|yes| passed(["The example passes"])
  problems -->|no| failed(["The test fails"])
  snapshot -->|no| failed
  svg -->|no| failed`,
  code: code("testing-every-example.ts")
})
