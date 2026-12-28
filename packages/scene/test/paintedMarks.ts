/**
 * Marks to paint, one line each: a box, a line of words, a straight line, and a scene of them. For what a look's rules
 * and the legibility pass do to a mark's colours, where its place matters only as far as what lies on what.
 */
import * as Scene from "@effect-diagram/scene/Scene"
import * as String from "effect/String"
import { font } from "./fixtures.ts"

/** A box from its left, top, width and height. */
export const box = (
  id: string,
  [x, y, width, height]: readonly [number, number, number, number],
  more?: Partial<Scene.Rect>
): Scene.Rect => ({ _tag: "Rect", id, role: "node", x, y, width, height, ...more })

/** One line of words, 8 a character, from its left and its baseline: 19 high, its middle 6 above the baseline. */
export const words = (
  id: string,
  [x, y]: readonly [number, number],
  line: string,
  more?: Partial<Scene.Text>
): Scene.Text => ({
  _tag: "Text",
  id,
  role: "label",
  x,
  y,
  lines: [line],
  widths: [8 * String.length(line)],
  font,
  anchor: "start",
  ...more
})

/** A straight line from one point to another. */
export const line = (
  id: string,
  [ax, ay]: readonly [number, number],
  [bx, by]: readonly [number, number],
  more?: Partial<Scene.Path>
): Scene.Path => ({
  _tag: "Path",
  id,
  role: "edge",
  outline: Scene.polyline([Scene.point(ax, ay), Scene.point(bx, by)]),
  ...more
})

/** A scene of marks, 200 by 100. */
export const sceneOf = (marks: ReadonlyArray<Scene.Mark>, more?: Partial<Scene.Scene>): Scene.Scene => ({
  ...Scene.empty(200, 100),
  marks,
  ...more
})
