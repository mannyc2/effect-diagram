import * as Example from "../src/Example.ts"

export default Example.make({
  id: "state-board-drag",
  title: "A drag on a board, from press to drop",
  types: ["state"],
  features: ["mermaid"],
  level: 1,
  source: {
    from: "own",
    cite:
      "packages/effect-diagram/src/internal/board.ts (handle, key, begin, end) and src/Drag.ts (Session.drop, cancel)",
    at: "aa14d6fb"
  },
  story:
    "A press holds a part that moves; past 3 px it drags, as Space or Enter does from the keyboard. A drop lands only on a new state that checks and that the page accepts; anything else, and Escape, puts the part back.",
  format: "mermaid",
  text: `stateDiagram-v2
  [*] --> Idle
  Idle --> Held : press a part that moves
  Held --> Idle : release within 3 px
  Held --> Dragging : move past 3 px
  Idle --> Dragging : Space or Enter on the selection
  Dragging --> Dragging : move, or an arrow key
  state drop <<choice>>
  Dragging --> drop : release, Space or Enter
  drop --> Dropped : a new state, checked and accepted
  drop --> PutBack : the start, or refused
  Dragging --> PutBack : Escape, or the pointer cancelled
  state "Put back" as PutBack
  Dropped --> Idle : the edit travels to its place
  PutBack --> Idle : the part travels home`
})
