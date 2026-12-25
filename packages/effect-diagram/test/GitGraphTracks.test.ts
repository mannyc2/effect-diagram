/** A git graph's tracks: pieces are put on lines that turn once, for a drawing across the page and one down it. */
import { describe, expect, layer } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as S from "effect-diagram/kit/Sheet"
import * as Scene from "effect-diagram/Scene"
import * as Testing from "effect-diagram/testing"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as T from "../../types/src/types/gitgraph/tracks.ts"

interface Model {
  readonly title?: string
}

/** Two pieces, `a` then `b` along the drawing, 20 by 10 each, 5 apart. */
const pair = (down: boolean): Diagram.Drawable<Model> => ({
  name: "pair",
  forms: [{ name: "one", settings: () => ({}) }],
  engines: [],
  drawing: (model, attempt) => {
    const s = S.sheet("pair", model, attempt, { collections: [] })
    const t = T.tracks(s, { down, along: ["a", "b"], across: ["line"], gap: [5, 0] })
    for (const name of ["a", "b"]) {
      const draw = (box: S.Box) => s.rect(undefined, name, box, { fill: "subtle" })
      t.put(name, { width: 20, height: 10, draw }, { on: name }, { on: "line" })
    }
    t.solve().draw()
    return s.done("a pair")
  }
})

/** Where a drawing's boxes are from its first one, and how large. */
const boxes = (drawn: Diagram.Drawn) => {
  const all = Array.filter(drawn.scene.marks, Scene.isRect)
  const { x = 0, y = 0 } = all[0] ?? {}
  return Array.map(all, (r) => [r.id, r.x - x, r.y - y, r.width, r.height])
}

layer(Testing.fixedText())((it) => {
  describe("GitGraph's tracks", () => {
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
