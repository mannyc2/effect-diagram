/**
 * A two-link arm, a vary whose grabbed point is not linear in its numbers: a shoulder fixed at (100, 300) on an
 * 800 × 600 board, an upper arm and a forearm each 260 long, and a knob at the hand. Its state is two angles in
 * radians, the shoulder's from the board's x axis and the elbow's from the upper arm's line (y runs down, so a
 * positive angle turns clockwise). A press on the knob drags both at once: a `vary` whose knob is guessed exactly where
 * it is drawn (`handAt`, sines and cosines of the numbers), the elbow held bent between 0.8 and 2.2, so the hand
 * reaches 2 · 260 · cos(elbow / 2) from the shoulder, 235.9 to 479.0, one way only. At rest, the shoulder at -π/4 and
 * the elbow at π/2, the hand is at (467.7, 300), 367.7 from the shoulder. The laws walk at most 96 screen px past the
 * anchors (twice `farPx`), 192 scene px at zoom 0.5, so they come no nearer the shoulder than about 150 and never ask
 * the knob to swing round it; and the elbow moves at most 1 / sin(0.8), 1.39 times, as fast as the hand, within the
 * twice what the listed states move that `blend` allows.
 */
import * as Drag from "effect-diagram/Drag"
import * as Scene from "effect-diagram/Scene"
import { KNOB } from "../drag/slider.ts"

/** The arm's state: the shoulder's angle and the elbow's, in radians. */
export interface Arm {
  readonly shoulder: number
  readonly elbow: number
}

/** Each link's length. */
const LINK = 260

/** Where the shoulder is fixed. */
const SHOULDER: Scene.Point = { x: 100, y: 300 }

/** How far the elbow bends, least and most. */
const BENT = { least: 0.8, most: 2.2 }

/** Where the elbow is drawn. */
const elbowAt = (s: Arm): Scene.Point => ({
  x: SHOULDER.x + LINK * Math.cos(s.shoulder),
  y: SHOULDER.y + LINK * Math.sin(s.shoulder)
})

/** Where the hand is drawn: the knob's centre. */
export const handAt = (s: Arm): Scene.Point => {
  const elbow = elbowAt(s)
  return {
    x: elbow.x + LINK * Math.cos(s.shoulder + s.elbow),
    y: elbow.y + LINK * Math.sin(s.shoulder + s.elbow)
  }
}

/** The arm drawn: its links one path from the shoulder through the elbow to the hand, and the knob a 10 × 10 box. */
export const armAt = (s: Arm): Scene.Scene => {
  const hand = handAt(s)
  return {
    ...Scene.empty(800, 600),
    marks: [
      {
        _tag: "Path",
        id: "links",
        role: "edge",
        outline: Scene.polyline([SHOULDER, elbowAt(s), hand]),
        paint: { stroke: "#555555", strokeWidth: 4 }
      },
      { _tag: "Rect", id: KNOB, role: "node", part: KNOB, x: hand.x - 5, y: hand.y - 5, width: 10, height: 10 }
    ]
  }
}

/**
 * The arm's drag from `from`: both angles at once, the knob guessed where it is drawn, the elbow kept bent; a key
 * nudges each angle 0.05.
 */
export const moved = (from: Arm): Drag.Spec<Arm> =>
  Drag.vary<Arm>({
    params: [from.shoulder, from.elbow],
    action: ([shoulder = 0, elbow = 0]) => ({ shoulder, elbow }),
    guess: ([shoulder = 0, elbow = 0]) => handAt({ shoulder, elbow }),
    constraints: [([, elbow = 0]) => BENT.least - elbow, ([, elbow = 0]) => elbow - BENT.most],
    step: [0.05, 0.05]
  })

/** The arm as a drag target, keyed by its angles. */
export const arm = Drag.target<Arm>({
  render: (state) => armAt(state),
  specAt: (state) => moved(state),
  keyOf: (s) => `shoulder=${s.shoulder},elbow=${s.elbow}`
})

/** The arm at rest: the shoulder at -π/4, the elbow at π/2. */
const REST: Arm = { shoulder: -Math.PI / 4, elbow: Math.PI / 2 }

/** The arm pressed at rest. */
export const armCases = [{ state: REST, scene: armAt(REST) }]
