import * as Array from "effect/Array"
import * as Example from "../src/Example.ts"

// The rule that lets a bundler drop what a page does not use, as a requirement: bench/lib/pure.ts states it, the
// package's src satisfies it, and bench/gates/pure.ts verifies it in every run of `bun run ready`.
export default Example.make({
  id: "requirement-bundle-budgets",
  title: "A bundling rule as a requirement",
  types: ["requirement"],
  features: ["mermaid", "test"],
  level: 1,
  source: {
    from: "own",
    cite: "bench/lib/pure.ts (the PURE-mark rule) and bench/gates/pure.ts (bun run ready's pure stage)"
  },
  story:
    "Every call that runs when a module loads carries a PURE mark, so a bundler can drop what a page does not use: the package's src satisfies the rule, and the pure gate verifies it on every run of bun run ready.",
  format: "mermaid",
  text: Array.join([
    "requirementDiagram",
    "  requirement pure {",
    "    id: \"PURE\"",
    "    text: \"a call that runs when a module loads carries a PURE mark\"",
    "    verifymethod: test",
    "  }",
    "  element src {",
    "    type: \"packages/effect-diagram/src\"",
    "  }",
    "  element gate {",
    "    type: \"bun bench/gates/pure.ts\"",
    "  }",
    "  src - satisfies -> pure",
    "  gate - verifies -> pure"
  ], "\n")
})
