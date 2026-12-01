import type { Mark } from "../../src/index.ts"
import { Drag } from "../../src/drag/index.ts"
import type { Example } from "./Example.ts"

// Dragology's first study example: a switch whose knob is dragged between off and on, and blends between the two
// on the way.

export type State = Readonly<{ status: "on" | "off" }>

const OFF: State = { status: "off" }
const ON: State = { status: "on" }

export const draw = (state: State): Mark.Picture => {
  const isOn = state.status === "on"
  const knob: Mark.Mark = {
    id: "knob",
    role: "knob",
    of: ["status"],
    shape: { type: "ellipse", cx: isOn ? 140 : 80, cy: 80, rx: 26, ry: 26 },
    fill: "bg",
    stroke: "line",
    press: true,
    title: isOn ? "On" : "Off"
  }
  return {
    title: "A switch",
    width: 200,
    height: 160,
    marks: [
      { id: "track", role: "track", of: ["status", "track"], shape: { type: "box", x: 50, y: 50, width: 120, height: 60, radius: 30 }, fill: isOn ? "series-3" : "line-faint" },
      knob
    ]
  }
}

export const example: Example<State> = {
  id: "switch",
  title: "Switch",
  says: "Drag the knob between off and on: it blends between the two, and a release drops the nearer.",
  uses: ["Between"],
  initial: OFF,
  draw,
  drag: (_state, part) => (part === "knob" ? Drag.between([OFF, ON]) : undefined)
}
