/**
 * `kit/Draw`'s `partsOf`: one way of taking a drawing apart into a visual of its parts, each leaf sized as asked (the
 * rest of the drawing from its corner, or as far as its marks reach), which compiles back to the drawing; and the
 * types that draw a visual (`pictured`) take it from `kit/Draw`, not from one another.
 */
import { describe, expect, it } from "@effect/vitest"
import * as D from "effect-diagram/kit/Draw"
import * as Scene from "effect-diagram/Scene"
import * as Text from "effect-diagram/Text"
import * as Visual from "effect-diagram/Visual"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as String from "effect/String"
import * as Fs from "node:fs"
import * as Path from "node:path"

const drawing: Scene.Scene = {
  ...Scene.empty(100, 100),
  marks: [
    { _tag: "Rect", id: "a", part: "nodes/a", role: "node", x: 10.5, y: 20, width: 30, height: 10 },
    { _tag: "Rect", id: "t", role: "title", x: 0, y: 0, width: 50, height: 8 }
  ]
}

const prepared = (v: Visual.Visual) => Visual.prepare(v, { measure: Text.measureBuiltin })

describe("kit/Draw partsOf", () => {
  it.effect("sizes a part's leaf as the rest of the drawing from its corner, or as far as its marks reach", () =>
    Effect.gen(function*() {
      const box = (sizing: D.Sizing) =>
        Effect.map(prepared(D.partsOf(drawing, undefined, sizing)), (p) => Option.getOrThrow(p.boxOf("nodes/a")))
      expect(yield* box("rest")).toEqual({ x: 10, y: 20, width: 90, height: 80 })
      expect(yield* box("reach")).toEqual({ x: 10, y: 20, width: 31, height: 10 })
    }))

  it.effect("compiles back to the drawing's marks, sized either way", () =>
    Effect.gen(function*() {
      for (const sizing of ["rest", "reach"] as const) {
        expect((yield* prepared(D.partsOf(drawing, undefined, sizing))).scene.marks).toEqual(drawing.marks)
      }
    }))

  it("is where pie and sequence take their pictured drawing from: no type imports flowchart's", () => {
    const types = Path.join(import.meta.dirname, "../../types/src/types")
    const importsFlowchart = (dir: string) =>
      Array.some(
        Fs.readdirSync(Path.join(types, dir)),
        (f) => String.includes(`from "../flowchart/visual`)(Fs.readFileSync(Path.join(types, dir, f), "utf8"))
      )
    expect(Array.filter(["pie", "sequence"], importsFlowchart)).toEqual([])
    expect(Fs.existsSync(Path.join(types, "flowchart/visual.ts"))).toBe(false)
  })
})

describe("kit/Draw board", () => {
  it("draws its layers in order, under then marks then over, and is its own for each draw", () => {
    const board = D.board()
    const mark = (id: string) => D.rect(id, "node", undefined, [0, 0, 1, 1], {})
    board.over.push(mark("label"))
    board.marks.push(mark("box"))
    board.under.push(mark("line"))
    D.sayOn(board, "omitted", "edges/a->b", "no route")
    expect(Array.map(D.layered(board), (m) => m.id)).toEqual(["line", "box", "label"])
    expect(Array.map(board.problems, (p) => [p.code, p.at])).toEqual([["omitted", "/edges/a->b"]])
    expect(D.layered(D.board())).toEqual([])
  })
})
