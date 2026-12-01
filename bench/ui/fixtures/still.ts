// What a page loads to show a diagram the build drew, for the bytes gate's "effect-diagram/ui, static board" row (MAP.md's
// rule 2): the still's component, given the picture as data, with no layout, check, reader or Schema, and none of the
// board a reader uses, so it's a still picture a screen reader can read (REDESIGN.md at f57f40e5a, decision 8). The build writes
// the picture into the page as data, so here it's declared, outside the bundle, and only code counts.
// The fixture is built, never run.
import type { Html } from "@effect/ui/html"
import type { Mark } from "effect-diagram"
import { Still } from "../../../src/ui/index.ts"

declare const PICTURE: Mark.Picture

const TYPE = { draw: (picture: Mark.Picture) => picture }

export const view = <Msg>(h: Html.H<Msg>) =>
  Still.Still(h, {
    key: "parcel",
    props: { id: "parcel", type: TYPE, state: PICTURE, card: (mark, _state, _look, own) => own.div(mark.id) }
  })
