/** `snapshot`: how a mark is held, and whether its line keeps its width when zoomed, are seen, so its text says them. */
import * as Scene from "@effect-diagram/scene/Scene"
import * as Testing from "@effect-diagram/testing/testing"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as String from "effect/String"

const paint = { fill: "#00ff00", stroke: "#ff0000", strokeWidth: 2 }
const BOX: Scene.Mark = { _tag: "Rect", id: "box", role: "node", x: 10, y: 10, width: 40, height: 20, paint }
/** The last line of a scene's text: its one mark's. */
const lineOf = (more: Partial<Pick<Scene.Mark, "paint" | "pose" | "transform">>) =>
  Array.takeRight(
    String.split(Testing.snapshot({ ...Scene.empty(100, 60), marks: [{ ...BOX, ...more }] }), "\n"),
    1
  )
const PLAIN = "box Rect 10 10 40 20 fill=#00ff00 stroke=#ff0000 strokeWidth=2"

describe("a mark's line", () => {
  const said: ReadonlyArray<readonly [string, Parameters<typeof lineOf>[0], string]> = [
    ["its pose", { pose: { rotate: 45 } }, `${PLAIN} pose=(rotate=45)`],
    [
      "its pose's fields by name, before its transform, as a group's line does",
      { pose: { scale: [1, 2], rotate: 30, origin: "top-left" }, transform: [1, 0, 0, 1, 5, 0] },
      `${PLAIN} pose=(origin=top-left rotate=30 scale=1,2) transform=1 0 0 1 5 0`
    ],
    [
      "that its stroke keeps its width however it is zoomed",
      { paint: { ...paint, strokeScaling: "fixed" } },
      `${PLAIN} strokeScaling=fixed`
    ]
  ]
  for (const [name, more, line] of said) {
    it(`says ${name}`, () => {
      expect(lineOf(more)).toEqual([line])
    })
  }

  it("says nothing of a stroke that is zoomed with the rest, as one is unless told", () => {
    expect(lineOf({ paint: { ...paint, strokeScaling: "scale" } })).toEqual([PLAIN])
  })

  it("says nothing of how a stroke is zoomed where there is none", () => {
    expect(lineOf({ paint: { fill: "#00ff00", strokeScaling: "fixed" } })).toEqual([
      "box Rect 10 10 40 20 fill=#00ff00"
    ])
  })
})
