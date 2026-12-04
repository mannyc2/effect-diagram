import * as Example from "../src/Example.ts"

export default Example.make({
  id: "eventmodeling-board-drag",
  title: "A drag on a board, as events",
  types: ["eventmodeling"],
  features: ["mermaid", "drag"],
  level: 1,
  source: {
    from: "own",
    cite: "packages/effect-diagram/src/Board.ts (Input, Event, State) and src/ui/BoardView.ts",
    at: "7501d5c2"
  },
  story:
    "The view sends a pointer down and up as input, the board records the drop as Edited and draws it, and the next view reads the new state.",
  format: "mermaid",
  text: `eventmodeling
tf 01 ui BoardView
tf 02 cmd Board.input.Down
tf 03 cmd Board.input.Up
tf 04 evt Board.Edited
tf 05 evt Board.Drawn
tf 06 rmo Board.State ->> 04
tf 07 ui BoardView.next`
})
