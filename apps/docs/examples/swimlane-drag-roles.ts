import * as Example from "../src/Example.ts"

export default Example.make({
  id: "swimlane-drag-roles",
  title: "Who does what in a drag: the board holds the part, the page keeps the drop",
  types: ["swimlane"],
  features: ["mermaid"],
  level: 1,
  source: {
    from: "own",
    cite:
      "packages/effect-diagram/src/Board.ts (the 3 px slop, make's accept option, the Edited and Refused events) and src/internal/board.ts (land, end)",
    at: "aa05223d"
  },
  story:
    "The board holds the part pressed and, past 3 px, shows where a drop would land. On release it checks the new state and asks the page's accept: yes lands it as an Edited event, no tells Refused and the part goes home, as a state failing its check does, and as Escape does.",
  format: "mermaid",
  text: `swimlane-beta
  hold["Holds the part pressed"]
  show["Draws the state a drop lands on"]
  check["Checks the new state"]
  accept{"accept?"}
  land["Lands: Edited"]
  home["Goes home"]
  subgraph board ["Board"]
    hold
    show
    check
    land
    home
  end
  subgraph page ["Page"]
    accept
  end
  hold -- "moved past 3 px" --> show
  show -- released --> check
  check -- "it checks" --> accept
  accept -- yes --> land
  accept -- no --> home
  show -- Escape --> home`
})
