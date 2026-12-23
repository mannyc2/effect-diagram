/** A view's props over a board, whose adapter keeps each input the view gives the board, which takes it too. */
import type * as Board from "effect-diagram/Board"
import * as Effect from "effect/Effect"
import type { BoardViewProps } from "../../../board/src/ui/board/definition.ts"

export const inputsOf = <M>(board: Board.Board<M>, plugins: (typeof BoardViewProps.Type)["plugins"] = []) => {
  const given: Array<Board.Input> = []
  const { viewAdapter } = board
  const adapter: Board.ViewAdapter<M> = {
    ...viewAdapter,
    dispatch: (input) => Effect.andThen(Effect.sync(() => given.push(input)), viewAdapter.dispatch(input))
  }
  const props: typeof BoardViewProps.Type = { adapter, plugins }
  return { adapter, props, given }
}
