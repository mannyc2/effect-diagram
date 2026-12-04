import * as Example from "../src/Example.ts"

export default Example.make({
  id: "usecase-library-actors",
  title: "Who uses effect-diagram, and for what",
  types: ["usecase"],
  features: ["mermaid"],
  level: 1,
  source: {
    from: "own",
    cite: "README.md; packages/effect-diagram/src/Agent.ts (the verbs); src/Board.ts (drags)",
    at: "7501d5c2"
  },
  story: "An author draws, an agent checks and applies fixes, a reader drags a part on a page.",
  format: "mermaid",
  text: `usecase-beta
  actor Author
  actor Agent
  actor Reader
  systemBoundary lib["effect-diagram"]
    draw("Draw")
    check("Check")
    fix("Fix")
    drag("Drag a part")
  end
  Author --> draw
  Agent --> check
  Agent --> fix
  Reader --> drag`
})
