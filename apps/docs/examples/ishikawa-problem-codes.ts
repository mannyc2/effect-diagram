import * as Problem from "effect-diagram/Problem"
import * as Array from "effect/Array"
import * as Example from "../src/Example.ts"

// The library's own codes in the groups Problem.ts declares them in (its CodeSchema, one line a group).
const groups: ReadonlyArray<readonly [string, ReadonlyArray<string>]> = [
  ["The model", [
    "duplicate-id",
    "dangling-ref",
    "wrong-value",
    "missing-field",
    "unknown-field",
    "cycle",
    "too-large"
  ]],
  ["The text", ["syntax", "unsupported", "lossy"]],
  ["Layout rules", ["unhonored", "unmet", "clash", "pin-against-flow", "unknown-engine"]],
  [
    "Fitting the width",
    [
      "form-changed",
      "wrapped",
      "too-narrow",
      "text-floor",
      "scrolls",
      "omitted",
      "overflow",
      "moved-label",
      "thinned-ticks"
    ]
  ],
  ["The picture", [
    "low-contrast",
    "small-text",
    "series-too-close",
    "unknown-shape",
    "unknown-marker",
    "overlap",
    "small-target",
    "split-group",
    "outside-safe-area",
    "missing-image",
    "unknown-effect"
  ]],
  ["The timeline", ["unknown-preset"]]
]
const grouped = Array.flatMap(groups, ([, codes]) => codes)
const missing = Array.filter(Problem.codes, (c) => !grouped.includes(c.code))
if (missing.length > 0) {
  throw new Error(`codes the fishbone does not place: ${Array.join(Array.map(missing, (c) => c.code), ", ")}`)
}

export default Example.make({
  id: "ishikawa-problem-codes",
  title: "Every way a diagram can go wrong",
  types: ["ishikawa"],
  features: ["mermaid", "check"],
  level: 1,
  source: {
    from: "own",
    cite: "packages/effect-diagram/src/Problem.ts (codes, and CodeSchema's declared grouping)",
    at: "7501d5c2"
  },
  story:
    `The library's ${Problem.codes.length} problem codes as causes of one effect, in the six groups its source declares.`,
  format: "mermaid",
  text: Array.join([
    "ishikawa-beta",
    "  A problem",
    ...Array.flatMap(groups, ([group, codes]) => [`  ${group}`, ...Array.map(codes, (c) => `    ${c}`)])
  ], "\n")
})
