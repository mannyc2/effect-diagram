import * as Problem from "effect-diagram/Problem"
import * as Array from "effect/Array"
import * as Example from "../src/Example.ts"

// Placed by rule, not judgement: a code whose fix salvage applies is clear; a code with a fix to choose is
// complicated; a picture check, which needs looking, is complex; a text that does not read is chaotic.
const fixed = new Set(["duplicate-id", "dangling-ref"])
const domain = (c: Problem.CodeInfo): "clear" | "complicated" | "complex" | "chaotic" | undefined =>
  c.code === "syntax" || c.code === "too-large"
    ? "chaotic"
    : fixed.has(c.code)
    ? "clear"
    : c.fix !== undefined
    ? "complicated"
    : ["overlap", "low-contrast", "series-too-close"].includes(c.code)
    ? "complex"
    : undefined
const placed = (d: string) => Array.map(Array.filter(Problem.codes, (c) => domain(c) === d), (c) => `    "${c.code}"`)

export default Example.make({
  id: "cynefin-library-problems",
  title: "The library's problems, by how they are solved",
  types: ["cynefin"],
  features: ["mermaid", "check"],
  level: 1,
  source: {
    from: "own",
    cite: "packages/effect-diagram/src/Problem.ts (codes and their fixes); src/Diagram.ts (what salvage fixes)",
    at: "7501d5c2"
  },
  story:
    "Codes placed by a stated rule: salvage fixes the clear ones, a fix to choose makes one complicated, a picture check needs looking, a text that does not read is chaos.",
  format: "mermaid",
  text: Array.join([
    "cynefin-beta",
    "  clear",
    ...placed("clear"),
    "  complicated",
    ...placed("complicated"),
    "  complex",
    ...placed("complex"),
    "  chaotic",
    ...placed("chaotic")
  ], "\n")
})
