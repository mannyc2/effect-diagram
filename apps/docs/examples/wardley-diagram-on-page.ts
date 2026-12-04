import * as Example from "../src/Example.ts"

// Placed by rule, not judgement. Visibility: 0.95 for the user, less 0.15 for each step down the chain of needs.
// Evolution: 0.5 for the user; a 0.x release 0.3; a 1.0 or later release 0.6; a W3C standard 0.85.
export default Example.make({
  id: "wardley-diagram-on-page",
  title: "A diagram on a docs page, mapped by rule",
  types: ["wardley"],
  features: ["mermaid"],
  level: 1,
  source: {
    from: "own",
    cite: "packages/effect-diagram/package.json (0.1.0-beta.0); effect 4.2.0; SVG 1.1, a W3C Recommendation",
    at: "7501d5c2"
  },
  story:
    "A reader, the page, the library, and what the library stands on, each placed by a stated rule: visibility by steps from the reader, evolution by release.",
  format: "mermaid",
  text: `wardley-beta
  title A diagram on a docs page
  anchor Reader [0.95, 0.5]
  component Docs page [0.8, 0.3]
  component effect-diagram [0.65, 0.3]
  component Effect [0.5, 0.6]
  component SVG [0.5, 0.85]
  Reader -> Docs page
  Docs page -> effect-diagram
  effect-diagram -> Effect
  effect-diagram -> SVG`
})
