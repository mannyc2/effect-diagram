// What a page loads to show a drawing on the Effect UI board a reader uses, for the bytes gate's "effect-diagram/ui" row
// (MAP.md's rule 1): the board as a component with the three kinds the core gives a page, pins, steps and zoom, and a
// card. The drawing is a picture the page already has, declared and outside the bundle, and only the board's code
// counts. Effect UI is outside as Effect is, since a page that draws with it loads it anyway.
// The fixture is built, never run.
import type { Html } from "@effect/ui/html"
import type { Mark } from "effect-diagram"
import { Board } from "../../../src/ui/index.ts"

declare const PICTURE: Mark.Picture

const TYPE: Board.Draws<Mark.Picture> = { draw: (picture) => picture }

export const view = <Msg>(h: Html.H<Msg>) =>
  Board.Board(h, {
    key: "parcel",
    props: { id: "parcel", type: TYPE, state: PICTURE, allow: [Board.pin, Board.steps, Board.zoom], card: (mark, _state, _look, own) => own.div(mark.id) }
  })
