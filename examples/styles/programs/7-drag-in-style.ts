/** A board whose cards a reader drags: it is given a look, and every frame of a drag is painted in it. */
import * as Board from "effect-diagram/Board"
import * as BoardView from "effect-diagram/BoardView"
import { Kanban } from "effect-diagram/types/kanban"
import * as Effect from "effect/Effect"
import { riso } from "../src/looks.ts"

const week: Kanban = {
  columns: [{ id: "todo", name: "To do" }, { id: "done", name: "Done" }],
  cards: [
    { id: "ink", name: "Mix the ink", column: "todo" },
    { id: "paper", name: "Cut the paper", column: "todo" },
    { id: "plates", name: "Burn the plates", column: "done" }
  ]
}

/** The board's view, for a page to place with its own `h`. */
export const view = Effect.map(
  Board.make(Kanban, week, { look: riso }),
  // @effect-diagnostics-next-line experimentalApiUsage:off -- the board's view is built on Effect UI, which still is
  (board) => BoardView.make(board, { label: "This week" })
)
