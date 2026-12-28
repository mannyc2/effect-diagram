/**
 * The catalog tests' own small flowchart, drawn by hand so every answer reads these numbers alone: three nodes 40 px
 * a side on a drawing laid out left to right by the layered engine, `a` and `b` in the first rank (`a` above) and `c`
 * in the second, beside `a`, and one line from `a` to `c`.
 *
 * ```text
 *   16  56   104 144
 *   +--+      +--+   16
 *   |A |------|C |   (the line: 56,36 to 104,36)
 *   +--+      +--+   56
 *   +--+             80
 *   |B |
 *   +--+             120
 * ```
 */
import * as Scene from "effect-diagram/Scene"
import type * as Flow from "effect-diagram/types/flowchart"

export type Model = Flow.Flowchart

export const model: Model = {
  nodes: [{ id: "a", label: "A" }, { id: "b", label: "B" }, { id: "c", label: "C" }],
  edges: [{ from: "a", to: "c" }]
}

export const a = { collection: "nodes", id: "a" }
export const b = { collection: "nodes", id: "b" }
export const c = { collection: "nodes", id: "c" }
export const line = { collection: "edges", id: "a->c" }

/** Each node's box: its middle is 20 px in from its corner. */
export const BOXES = {
  a: { x: 16, y: 16, width: 40, height: 40 },
  b: { x: 16, y: 80, width: 40, height: 40 },
  c: { x: 104, y: 16, width: 40, height: 40 }
} as const

const node = (id: "a" | "b" | "c"): Scene.Mark => ({
  _tag: "Rect",
  id: `nodes/${id}`,
  part: `nodes/${id}`,
  role: "node",
  ...BOXES[id]
})

/** The line's two ends: `from` on A's right side, `to` on C's left. */
export const FROM: Scene.Point = { x: 56, y: 36 }
export const TO: Scene.Point = { x: 104, y: 36 }

const blank = Scene.empty(160, 136)

/** The drawing: the layered engine's, laid out left to right as the wide form lays a flowchart. */
export const scene: Scene.Scene = {
  ...blank,
  type: "flowchart",
  engine: "layered",
  fit: { ...blank.fit, changes: [{ op: "replace", path: "/layout/direction", value: "LR" }] },
  marks: [
    node("a"),
    node("b"),
    node("c"),
    {
      _tag: "Path",
      id: "edges/a->c",
      part: "edges/a->c",
      role: "edge",
      outline: {
        contours: [{ points: [FROM.x, FROM.y, 72, 36, 88, 36, TO.x, TO.y], closed: false }],
        fillRule: "nonzero"
      }
    }
  ]
}

/** The middle of a node's box: where a press with no point of its own falls. */
export const middle = (id: "a" | "b" | "c"): Scene.Point => ({
  x: BOXES[id].x + BOXES[id].width / 2,
  y: BOXES[id].y + BOXES[id].height / 2
})
