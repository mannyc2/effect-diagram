/**
 * The graph kit's engines: class, er, state, requirement, usecase and agentflow ship layered (the default) and
 * manual. A model of one that names grid gets it when the host offers it (`Layout.register([Layout.grid])`), the
 * drawing a type that ships grid makes; without the offer the name is said as `unknown-engine` and the default engine
 * draws, as it draws the model that names none.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Layout from "effect-diagram/Layout"
import type * as Scene from "effect-diagram/Scene"
import * as Testing from "effect-diagram/testing/text"
import { AgentFlow } from "effect-diagram/types/agentflow"
import { ClassDiagram } from "effect-diagram/types/class"
import { ErDiagram } from "effect-diagram/types/er"
import { RequirementDiagram } from "effect-diagram/types/requirement"
import { StateDiagram } from "effect-diagram/types/state"
import { UseCaseDiagram } from "effect-diagram/types/usecase"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Struct from "effect/Struct"

/** The type's guide example, its layout naming grid. */
const namingGrid = <M>(model: M): M => {
  const layout = (model as { readonly layout?: Layout.Settings }).layout
  return { ...model, layout: Struct.assign(layout ?? {}, { engine: "grid" }) }
}

const unknown = (drawn: Diagram.Drawn) =>
  Array.map(Array.filter(drawn.problems, (p) => p.code === "unknown-engine"), (p) => [p.at, p.message])

/** The scene but the report of the engine not offered, which the scene keeps with its layout problems. */
const drawing = (scene: Scene.Scene): Scene.Scene => ({
  ...scene,
  layout: Array.filter(scene.layout, (p) => p.code !== "unknown-engine")
})

const check = <M, E>(type: Diagram.Diagram<M, E>) =>
  it.effect(`${type.name}: grid only when the host offers it`, () =>
    Effect.gen(function*() {
      expect(Array.map(type.engines, (e) => e.name)).toEqual(["layered", "manual"])
      // The guide's example is typed loosely (`Diagram.Guide`); it is the type's own model.
      const example = type.guide.example as M
      const model = namingGrid(example)
      const plain = yield* Diagram.draw(type, example)

      // Not offered: said at the setting, and drawn by the default engine as the model that names none.
      const alone = yield* Diagram.draw(type, model)
      expect(unknown(alone)).toEqual([["/layout/engine", "no engine named grid is available; drawn with layered"]])
      expect(drawing(alone.scene)).toEqual(plain.scene)
      expect(alone.scene.engine).toBe("layered")

      // Offered: grid draws it, the drawing a type that ships grid makes.
      const offered = yield* Diagram.draw(type, model).pipe(Effect.provide(Layout.register([Layout.grid])))
      const ships = { name: type.name, drawing: type.drawing, forms: type.forms, lint: type.lint }
      const shipped = yield* Diagram.draw({ ...ships, engines: [...type.engines, Layout.grid] }, model)
      expect(unknown(offered)).toEqual([])
      expect(offered.scene.engine).toBe("grid")
      expect(offered.scene).toEqual(shipped.scene)
      expect(offered.problems).toEqual(shipped.problems)
      expect(offered.scene.marks).not.toEqual(plain.scene.marks)
    }).pipe(Effect.provide(Testing.fixedText())))

describe("the graph kit's engines", () => {
  check(AgentFlow)
  check(ClassDiagram)
  check(ErDiagram)
  check(RequirementDiagram)
  check(StateDiagram)
  check(UseCaseDiagram)
})
