import type { Mark } from "../../src/index.ts"
import { Drag } from "../../src/drag/index.ts"
import type { Example } from "./Example.ts"

// Dragology's second study example: a knob dragged among three places, red, green and blue. Inside the triangle
// the three places make, the knob blends between them; a release drops the nearest.

export type Name = "r" | "g" | "b"

export type State = Readonly<{ name: Name }>

const NAMES: ReadonlyArray<Name> = ["r", "g", "b"]

// The original's places, inside a group moved 60 across and 30 down.
const POS: Readonly<Record<Name, Mark.Point>> = {
  r: { x: 60 + 50, y: 30 + 20 },
  g: { x: 60 + 16, y: 30 + 78 },
  b: { x: 60 + 84, y: 30 + 78 }
}

const TONE: Readonly<Record<Name, string>> = { r: "series-4", g: "series-3", b: "series-1" }

const R = 16

const STATES: Readonly<Record<Name, State>> = { r: { name: "r" }, g: { name: "g" }, b: { name: "b" } }

export const draw = (state: State): Mark.Picture => {
  const places = NAMES.map((name): Mark.Mark => ({
    id: `place-${name}`,
    role: "place",
    of: ["name", name],
    shape: { type: "ellipse", cx: POS[name].x, cy: POS[name].y, rx: R, ry: R },
    fill: TONE[name],
    opacity: 0.25
  }))
  const at = POS[state.name]
  const knob: Mark.Mark = {
    id: "knob",
    role: "knob",
    of: ["name"],
    shape: { type: "ellipse", cx: at.x, cy: at.y, rx: R, ry: R },
    fill: TONE[state.name],
    stroke: "bg",
    strokeWidth: 3,
    press: true,
    title: state.name === "r" ? "Red" : state.name === "g" ? "Green" : "Blue"
  }
  return { title: "A three-way switch", width: 200, height: 200, marks: [...places, knob] }
}

export const example: Example<State> = {
  id: "three-way-switch",
  title: "Three-way switch",
  says: "Drag the knob among red, green and blue: inside their triangle it blends between the three, and a release drops the nearest.",
  uses: ["Between"],
  initial: STATES.r,
  draw,
  drag: (_state, part) => (part === "knob" ? Drag.between([STATES.r, STATES.g, STATES.b]) : undefined)
}
