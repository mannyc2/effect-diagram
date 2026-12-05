/**
 * drag-xychart-draw-guess's board, in the board's place: the docs' board (Board.ts) with the page's own drag from
 * examples/code/drag-xychart-draw-guess.ts. The props carry NOAA's 1995–2025 annual means; the board starts flat
 * after 2015 so the reader drags 2017–2025 into place, and dropping 2025 reveals the measured curve beside the guess.
 */
import { XyChart } from "effect-diagram/types/xychart"
import type { Model_ as XyModel } from "effect-diagram/types/xychart"
import { guess, unplaced } from "../../examples/code/drag-xychart-draw-guess.ts"
import * as Board from "./Board.ts"

const own: Board.Own = (props) => {
  const truth = props.model as XyModel
  return { props: { ...props, model: unplaced(truth) }, drag: guess(truth) }
}

export const render = (key: string, props: Board.Props) => {
  const mine = own(props)
  return Board.render(key, XyChart, mine.props, mine.drag)
}

export const hydrateAll = (): void => Board.hydrateAll(XyChart, own)
