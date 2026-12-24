/** `kit/Tracks`: a sheet type said once tells its sheet all it says, and pieces are put on lines that turn once. */
import { describe, expect, layer } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as S from "effect-diagram/kit/Sheet"
import * as T from "effect-diagram/kit/Tracks"
import type * as Layout from "effect-diagram/Layout"
import * as Scene from "effect-diagram/Scene"
import * as Testing from "effect-diagram/testing"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"

interface Model {
  readonly title?: string
  readonly layout?: Layout.Settings
}
const forms = [{ name: "one", settings: () => ({}) }]
const describeIt = () => "a plot"

/** A plot whose size a rule may set, by the name `plot`; its two drawings are `bars` and `dots`. */
const plot = T.drawable<Model>({
  name: "plot",
  collections: [],
  honors: ["Size"],
  names: ["plot"],
  engines: ["bars", "dots"],
  forms,
  describe: describeIt,
  draw: (s) => {
    const [width, height] = s.size("plot", [100, 50])
    s.rect(undefined, "plot", [0, 0, width, height], { fill: "subtle" })
    return {}
  }
})

/** Two pieces, `a` then `b` along the drawing, 20 by 10 each, 5 apart. */
const pair = (down: boolean) =>
  T.drawable<Model>({
    name: "pair",
    collections: [],
    forms,
    describe: describeIt,
    draw: (s) => {
      const t = T.tracks(s, { down, along: ["a", "b"], across: ["line"], gap: [5, 0] })
      for (const name of ["a", "b"]) {
        const draw = (box: S.Box) => s.rect(undefined, name, box, { fill: "subtle" })
        t.put(name, { width: 20, height: 10, draw }, { on: name }, { on: "line" })
      }
      t.solve().draw()
      return {}
    }
  })

/** Where a drawing's boxes are from its first one, and how large. */
const boxes = (drawn: Diagram.Drawn) => {
  const all = Array.filter(drawn.scene.marks, Scene.isRect)
  const { x = 0, y = 0 } = all[0] ?? {}
  return Array.map(all, (r) => [r.id, r.x - x, r.y - y, r.width, r.height])
}

layer(Testing.fixedText())((it) => {
  describe("kit/Tracks", () => {
    it.effect("a type's own names and engines reach its sheet, so a rule may use them", () =>
      Effect.gen(function*() {
        const layout: Layout.Settings = { engine: "dots", rules: [{ _tag: "Size", targets: ["plot"], width: 200 }] }
        const drawn = yield* Diagram.drawTotal(plot, { layout }, {})
        expect(boxes(drawn)).toEqual([["plot", 0, 0, 200, 100]])
        expect(drawn.problems).toEqual([])
      }))

    it.effect("pieces follow one another along the drawing's direction, across the page or down it", () =>
      Effect.gen(function*() {
        expect(boxes(yield* Diagram.drawTotal(pair(false), {}, {}))).toEqual([["a", 0, 0, 20, 10], [
          "b",
          25,
          0,
          20,
          10
        ]])
        expect(boxes(yield* Diagram.drawTotal(pair(true), {}, {}))).toEqual([["a", 0, 0, 20, 10], ["b", 0, 15, 20, 10]])
      }))
  })
})
