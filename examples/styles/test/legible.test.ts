/** Every built-in type's guide example in each of the four styles: every word reads on what is behind it, light and dark. */
import { expect, layer } from "@effect/vitest"
import * as Layers from "effect-diagram/Layers"
import * as Scene from "effect-diagram/Scene"
import * as Types from "effect-diagram/Types"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Record from "effect/Record"
import { all } from "../src/looks.ts"
import { examples } from "../src/tools/sheets.ts"

layer(Layers.headless)((it) => {
  it.effect("words read in every type and style", () =>
    Effect.gen(function*() {
      const drawn = yield* examples(Record.keys(Types.byFolder))
      expect(drawn).toHaveLength(33)
      const lost = Array.flatMap(Record.toEntries(all), ([name, look]) =>
        Array.flatMap(drawn, ({ scene, type }) =>
          Array.map(
            Array.filter(Scene.lint(Scene.finished(Scene.repaint(scene, look))), (p) =>
              p.code === "low-contrast"),
            (p) => `${name} ${type}: ${p.message}`
          )))
      expect(lost).toEqual([])
    }))
})
