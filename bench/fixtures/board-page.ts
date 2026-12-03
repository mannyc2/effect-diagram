// A page with a board on a flowchart, before its view: the type (its Schema checks each drop and edit), the headless
// session (veto, undo, redo, restyle, the drag behind the pointer) with the built-in text metrics, and the SVG writer
// for each frame. Step 12 adds BoardView, its tables and hydration.
import * as Board from "effect-diagram/Board"
import * as Svg from "effect-diagram/Svg"
import * as Text from "effect-diagram/Text"
import { Flowchart } from "effect-diagram/types/flowchart"
import type { Model_ } from "effect-diagram/types/flowchart"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as Stream from "effect/Stream"

/** Opens a board on the model, writing each frame as SVG to `show`; the page sends its pointer and keys to `input`. */
export const open = (model: Model_, show: (svg: string) => void, width?: number) => {
  const inputs: Array<Board.Input> = []
  let send: ((input: Board.Input) => void) | undefined
  const fiber = Effect.runFork(
    Effect.scoped(Effect.gen(function*() {
      const board = yield* Board.make(Flowchart)(model, { width })
      send = (input) => Effect.runFork(board.input(input))
      for (const input of inputs.splice(0)) send(input)
      yield* Stream.runForEach(board.frames, (scene) => Effect.sync(() => show(Svg.write(scene))))
    })).pipe(Effect.provideService(Text.TextMetrics, Text.metricsBuiltin))
  )
  return {
    input: (input: Board.Input) => (send === undefined ? inputs.push(input) : send(input)),
    close: () => Effect.runFork(Fiber.interrupt(fiber))
  }
}
