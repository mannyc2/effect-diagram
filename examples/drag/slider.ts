import { Optic } from "effect"
import { type Mark, Picture } from "../../src/index.ts"
import { Drag } from "../../src/drag/index.ts"
import type { Example } from "./Example.ts"

// Dragology's fourth study example: a slider whose thumb is dragged along a track from 0 to 240, with the value
// written under it.

export type State = Readonly<{ value: number }>

const W = 240
const H = 6
const R = 12
const LEFT = 30
const MIDDLE = 60

const READOUT = 13

export const draw = (state: State): Mark.Picture => {
  const x = LEFT + state.value
  const words = Picture.words(String(Math.round(state.value)), { size: READOUT, weight: 500 })
  // The readout's baseline is 28 under the track, as the original's text.
  const baseline = MIDDLE + 28
  const top = baseline - (words.lineHeight + READOUT * 0.7) / 2
  return {
    title: "A slider",
    width: 320,
    height: 130,
    marks: [
      { id: "track", role: "track", of: [], shape: { type: "box", x: LEFT, y: MIDDLE - H / 2, width: W, height: H, radius: H / 2 }, fill: "line-faint" },
      { id: "fill", role: "fill", of: ["value"], shape: { type: "box", x: LEFT, y: MIDDLE - H / 2, width: state.value, height: H, radius: H / 2 }, fill: "series-1" },
      {
        id: "thumb",
        role: "thumb",
        of: ["value"],
        shape: { type: "ellipse", cx: x, cy: MIDDLE, rx: R, ry: R },
        fill: "bg",
        stroke: "line",
        strokeWidth: 1.5,
        press: true,
        title: `Value ${Math.round(state.value)}`
      },
      { id: "readout", role: "readout", of: ["value"], shape: { type: "text", x: x - 30, y: top, width: 60, height: words.height }, fill: "fg", words }
    ]
  }
}

export const example: Example<State> = {
  id: "slider",
  title: "Slider",
  says: "Drag the thumb along the track: it follows the pointer from 0 to 240 and stops at either end.",
  uses: ["Vary"],
  initial: { value: 100 },
  draw,
  drag: (state, part) =>
    part === "thumb" ? Drag.vary(state, [Optic.id<State>().key("value")], { constraint: (s) => Drag.inOrder([0, s.value, W]) }) : undefined,
  // A hundredth of a pixel either side, for the solver's rounding.
  check: (state) => Number.isFinite(state.value) && state.value >= -0.01 && state.value <= W + 0.01
}
