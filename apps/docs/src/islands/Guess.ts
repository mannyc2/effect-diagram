/**
 * drag-quadrant-guess's board, in the board's place: the docs' board (Board.ts) with the page's own drag from
 * examples/code/drag-quadrant-guess.ts. The props carry the survey's chart as the example draws it; the board starts
 * from it with the language at the middle, and the drop shows the survey's figure.
 */
import { QuadrantChart } from "effect-diagram/types/quadrant"
import type { Model_ as Quadrant } from "effect-diagram/types/quadrant"
import { guess, unplaced } from "../../examples/code/drag-quadrant-guess.ts"
import * as Board from "./Board.ts"

const own: Board.Own = (props) => {
  const survey = props.model as Quadrant
  return { props: { ...props, model: unplaced(survey) }, drag: guess(survey) }
}

export const render = (key: string, props: Board.Props) => {
  const mine = own(props)
  return Board.render(key, QuadrantChart, mine.props, mine.drag)
}

export const hydrateAll = (): void => Board.hydrateAll(QuadrantChart, own)
