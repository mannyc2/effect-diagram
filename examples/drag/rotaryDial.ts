import { Optic } from "effect"
import { Mark, Picture } from "../../src/index.ts"
import { Drag } from "../../src/drag/index.ts"
import type { Example } from "./Example.ts"

// Dragology's fifth study example: a dial with a hand, turned by dragging, with twelve ticks around it and its
// angle written under it. The angle is in degrees clockwise from the top, and isn't wrapped: a drag that goes
// round twice reads 720.

export type State = Readonly<{ angle: number }>

const CX = 200
const CY = 120
const R = 60
const TICKS = 12

const READOUT = 13

export const draw = (state: State): Mark.Picture => {
  // The original turns the dial's group by the angle less 90, so an angle of 0 points the hand up.
  const turn = { angle: state.angle - 90, x: CX, y: CY }
  const face: Mark.Mark = {
    id: "dial",
    role: "dial",
    of: ["angle"],
    shape: { type: "ellipse", cx: CX, cy: CY, rx: R, ry: R },
    fill: "raised",
    stroke: "line-faint",
    strokeWidth: 2,
    turn,
    press: true,
    title: `Dial at ${Math.round(state.angle)} degrees`
  }
  const hand: Mark.Mark = {
    id: "dial:hand",
    role: "hand",
    of: ["angle"],
    shape: Mark.Path.line([{ x: CX, y: CY }, { x: CX + R - 14, y: CY }]),
    stroke: "fg",
    strokeWidth: 3,
    turn,
    press: true
  }
  const ticks = Array.from({ length: TICKS }, (_, index): Mark.Mark => {
    const radians = ((index * 360) / TICKS) * (Math.PI / 180)
    const at = (radius: number) => ({ x: CX + radius * Math.cos(radians), y: CY + radius * Math.sin(radians) })
    return { id: `tick-${index}`, role: "tick", of: [], shape: Mark.Path.line([at(R + 6), at(R + 16)]), stroke: "line", strokeWidth: 2 }
  })
  const words = Picture.words(`${Math.round(state.angle)}°`, { size: READOUT, weight: 500 })
  const baseline = CY + R + 40
  const top = baseline - (words.lineHeight + READOUT * 0.7) / 2
  const readout: Mark.Mark = {
    id: "readout",
    role: "readout",
    of: ["angle"],
    shape: { type: "text", x: CX - 40, y: top, width: 80, height: words.height },
    fill: "fg",
    words
  }
  return { title: "A rotary dial", width: 400, height: 250, marks: [face, hand, ...ticks, readout] }
}

export const example: Example<State> = {
  id: "rotary-dial",
  title: "Rotary dial",
  says: "Drag the dial's hand round: the angle follows the pointer, and the readout under it counts the degrees.",
  uses: ["Vary"],
  initial: { angle: 0 },
  draw,
  // The hand and the face both turn the dial: a press on the face away from its middle turns it as the hand does.
  drag: (state, part) => (part === "dial" || part === "dial:hand" ? Drag.vary(state, [Optic.id<State>().key("angle")]) : undefined),
  check: (state) => Number.isFinite(state.angle)
}
