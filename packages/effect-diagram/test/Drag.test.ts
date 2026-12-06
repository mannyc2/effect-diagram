import { expect, layer } from "@effect/vitest"
import * as Draw from "effect-diagram/Diagram"
import * as Drag from "effect-diagram/Drag"
import * as Scene from "effect-diagram/Scene"
import * as Testing from "effect-diagram/testing"
import { Flowchart } from "effect-diagram/types/flowchart"
import type { Model_ as Model } from "effect-diagram/types/flowchart"
import { Kanban } from "effect-diagram/types/kanban"
import type { Model_ as KanbanModel } from "effect-diagram/types/kanban"
import * as Effect from "effect/Effect"
import * as SubscriptionRef from "effect/SubscriptionRef"
import * as Core from "../src/internal/drag.ts"
import * as Engine from "../src/internal/dragStart.ts"
import { branching, nested } from "./drag-models.ts"

const settle = (n: number) =>
  Effect.gen(function*() {
    for (let i = 0; i < n; i++) yield* Effect.yieldNow
  })
const centre = (scene: Scene.Scene, part: string) => {
  const b = Scene.bounds([Core.mainMark(scene, part)!])
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 }
}

layer(Testing.TestTextMetrics.layer())("Drag.start, the engine", (it) => {
  it.effect("draws nothing on the pointer's path, and the nearest states first behind it", () =>
    Effect.scoped(Effect.gen(function*() {
      const model = branching(12) as Model
      const { scene } = yield* Draw.draw(Flowchart)(model)
      // A line's end reaches every other node: eleven states.
      const at = Core.grabIn(scene, "edges/n2->n5", { u: 0, v: 0, end: "to" })!
      const session = yield* Engine.start(Flowchart, model, scene, { collection: "edges", id: "n2->n5" }, at)
      const memory = session.memory()
      // The guesses as the drag started, before any render landed.
      const guesses = memory.list.filter((l) => l.choice.patch.length > 0 && l.eff !== undefined).map((l) => ({
        key: l.key,
        at: l.eff!
      }))
      const drawn = () => memory.list.filter((l) => l.drawn).length
      const before = drawn()
      yield* session.move({ x: at.x + 6, y: at.y + 2 })
      expect(drawn()).toBe(before)
      yield* settle(400)
      const landed = memory.list.filter((l) => l.drawn && l.choice.patch.length > 0).sort((a, b) => a.used - b.used)
      expect(landed.length).toBeGreaterThan(4)
      // The first four drawn are among the six nearest by guess when the drag started.
      const byGuess = guesses
        .sort((a, b) => Math.hypot(a.at.x - at.x, a.at.y - at.y) - Math.hypot(b.at.x - at.x, b.at.y - at.y))
        .slice(0, 6).map((l) => l.key)
      for (const l of landed.slice(0, 4)) expect(byGuess).toContain(l.key)
    })))

  it.effect("escape gives back exactly the start", () =>
    Effect.scoped(Effect.gen(function*() {
      const model = nested(14) as Model
      const { scene } = yield* Draw.draw(Flowchart)(model)
      const at = centre(scene, "nodes/n4")
      const session = yield* Engine.start(Flowchart, model, scene, { collection: "nodes", id: "n4" }, at)
      for (let k = 1; k <= 30; k++) {
        yield* session.move({ x: at.x + 3 * k, y: at.y + 2 * k })
        yield* settle(5)
      }
      yield* session.cancel
      const frame = yield* SubscriptionRef.get(session.frame)
      expect(frame.choice).toBeUndefined()
      expect(frame.scene).toBe(scene)
      const drawn = session.memory().list.filter((l) => l.drawn).length
      yield* settle(100)
      expect(session.memory().list.filter((l) => l.drawn).length).toBe(drawn)
    })))

  it.effect("a drop lands on the state under the pointer, checked, and stops the renders", () =>
    Effect.scoped(Effect.gen(function*() {
      const model = nested(14) as Model
      const { scene } = yield* Draw.draw(Flowchart)(model)
      const at = centre(scene, "nodes/n4")
      const session = yield* Engine.start(Flowchart, model, scene, { collection: "nodes", id: "n4" }, at)
      yield* settle(2000)
      const memory = session.memory()
      const into = memory.list.find((l) => l.key.startsWith("into:") && l.target !== undefined && l.check === "ok")!
      // Walk to the state's own target in small steps, so every target glides in on the way.
      let p = at
      for (let k = 0; k < 4000 && Math.hypot(p.x - into.target!.x, p.y - into.target!.y) > 0; k++) {
        const d = Math.hypot(into.target!.x - p.x, into.target!.y - p.y)
        p = d <= 2
          ? into.target!
          : { x: p.x + (2 * (into.target!.x - p.x)) / d, y: p.y + (2 * (into.target!.y - p.y)) / d }
        yield* session.move(p)
      }
      const dropped = yield* session.drop
      expect(dropped).toBeDefined()
      // Another state may draw the part at the same place; then the one shown is within the stickiness of it.
      const shown = memory.leaves.get(dropped!.key)!
      expect(Math.hypot(shown.target!.x - p.x, shown.target!.y - p.y)).toBeLessThanOrEqual(8 + 1e-6)
      expect(Drag.reach(session.spec).map((c) => c.key)).toContain(dropped!.key)
    })))

  it.effect("public combinators: dropTarget, whenFar, withSnapRadius, switchToStateAndFollow, withChaining", () =>
    Effect.scoped(Effect.gen(function*() {
      const kb = Kanban.guide.example as KanbanModel
      const { scene } = yield* Draw.draw(Kanban)(kb)
      const cardAt = centre(scene, "cards/docs")
      const doneAt = centre(scene, "columns/done")
      const moveDone: Drag.Choice = {
        key: "to:done",
        gesture: "into",
        label: "Move to Done",
        patch: [{ op: "replace", path: "/cards/docs/column", value: "done" }],
        layout: []
      }
      const moveTodo: Drag.Choice = {
        key: "to:todo",
        gesture: "into",
        label: "Back to Todo",
        patch: [{ op: "replace", path: "/cards/docs/column", value: "todo" }],
        layout: []
      }
      const stay: Drag.Choice = { key: "stay", gesture: "custom", label: "Stay", patch: [], layout: [] }

      // dropTarget (in: "start") matches pointer inside the target zone's bbox.
      const dropSpec: Drag.Override<KanbanModel> = () =>
        Drag.closest([Drag.fixed(stay, { guess: cardAt }), Drag.dropTarget("columns/done", moveDone, { in: "start" })])
      const s1 = yield* Engine.start(Kanban, kb, scene, { collection: "cards", id: "docs" }, cardAt, { drag: dropSpec })
      yield* settle(400)
      yield* s1.move(doneAt)
      expect((yield* s1.drop)?.key).toBe("to:done")

      // whenFar matches main near doneAt and falls back to background once past gap px.
      const farSpec: Drag.Override<KanbanModel> = () =>
        Drag.fixed<KanbanModel>(moveDone, { guess: doneAt }).pipe(
          Drag.whenFar(Drag.fixed(stay, { guess: cardAt }), { gap: 20 })
        )
      const s2 = yield* Engine.start(Kanban, kb, scene, { collection: "cards", id: "docs" }, cardAt, { drag: farSpec })
      yield* settle(400)
      const farTarget = s2.memory().leaves.get("to:done")!.target!
      yield* s2.move(farTarget)
      expect(s2.memory().shown.leaf?.key).toBe("to:done")
      yield* s2.move({ x: farTarget.x + 200, y: farTarget.y + 200 })
      expect(s2.memory().shown.leaf?.key).toBe("stay")
      expect(yield* s2.drop).toBeUndefined()

      // withSnapRadius snaps a floating mark onto its target when within radius px.
      const snapSpec: Drag.Override<KanbanModel> = () =>
        Drag.fixed<KanbanModel>(moveDone, { guess: doneAt }).pipe(Drag.withFloating, Drag.withSnapRadius(40))
      const s3 = yield* Engine.start(Kanban, kb, scene, { collection: "cards", id: "docs" }, cardAt, { drag: snapSpec })
      yield* settle(400)
      const target = s3.memory().leaves.get("to:done")!.target!
      yield* s3.move({ x: target.x + 10, y: target.y })
      const nearBox = Scene.bounds([Core.mainMark((yield* SubscriptionRef.get(s3.frame)).scene, "cards/docs")!])
      const targetBox = Scene.bounds([Core.mainMark(s3.memory().leaves.get("to:done")!.scene!, "cards/docs")!])
      expect(nearBox.x).toBeCloseTo(targetBox.x, 1)

      // switchToStateAndFollow chains into a follow-up spec and preserves prior patch ops.
      const followSpec: Drag.Override<KanbanModel> = () =>
        Drag.closest([
          Drag.fixed(stay, { guess: cardAt }),
          Drag.switchToStateAndFollow(moveDone, () => Drag.fixed(moveTodo, { guess: cardAt }))
        ])
      const s4 = yield* Engine.start(Kanban, kb, scene, { collection: "cards", id: "docs" }, cardAt, {
        drag: followSpec
      })
      yield* settle(400)
      yield* s4.move(doneAt)
      yield* settle(400)
      yield* s4.move(cardAt)
      const chained = yield* s4.drop
      expect(chained?.patch.length).toBeGreaterThanOrEqual(1)

      // withChaining marks the spec's memory with chaining enabled and remains reachable.
      const chainSpec = Drag.closest<KanbanModel>([
        Drag.fixed<KanbanModel>(stay, { guess: cardAt }),
        Drag.fixed<KanbanModel>(moveDone, { guess: doneAt })
      ])
        .pipe(Drag.withChaining)
      const s5 = yield* Engine.start(Kanban, kb, scene, { collection: "cards", id: "docs" }, cardAt, {
        drag: () => chainSpec
      })
      expect(s5.memory().chains).toBe(true)
      expect(Drag.reach(chainSpec).map((c) => c.key)).toEqual(["to:done"])

      // during decorates the rendered scene without altering the drop choice.
      const decorated = Drag.fixed<KanbanModel>(stay, { guess: cardAt }).pipe(
        Drag.during((sc) => ({ ...sc, description: `${sc.description}|overlay` }))
      )
      const s6 = yield* Engine.start(Kanban, kb, scene, { collection: "cards", id: "docs" }, cardAt, {
        drag: () => decorated
      })
      yield* s6.move(cardAt)
      expect((yield* SubscriptionRef.get(s6.frame)).scene.description).toMatch(/\|overlay$/)
      expect(s6.memory().shown.leaf?.key).toBe("stay")
      expect(yield* s6.drop).toBeUndefined()

      // withBranchTransition registers branch transition options on top-level specs.
      const branched = Drag.fixed<KanbanModel>(stay, { guess: cardAt }).pipe(
        Drag.withBranchTransition({ duration: 120, easing: "linear" })
      )
      expect(Core.transitions(Core.nodeOf(branched)).branch).toEqual({
        duration: 120,
        easing: "linear"
      })
    })))

  // Known bugs #13 & #14 (fixed in Lane 2D): inner `during` runs after outer; nested transitions are missed.
  it.fails("during composes inner-before-outer (bug #13)", async () => {
    await Effect.runPromise(Effect.scoped(
      Effect.gen(function*() {
        const kb = Kanban.guide.example as KanbanModel
        const { scene } = yield* Draw.draw(Kanban)(kb)
        const cardAt = centre(scene, "cards/docs")
        const stay: Drag.Choice = { key: "stay", gesture: "custom", label: "Stay", patch: [], layout: [] }
        const spec = Drag.fixed<KanbanModel>(stay, { guess: cardAt }).pipe(
          Drag.during((sc) => ({ ...sc, description: `${sc.description}>inner` })),
          Drag.during((sc) => ({ ...sc, description: `${sc.description}>outer` }))
        )
        const s = yield* Engine.start(Kanban, kb, scene, { collection: "cards", id: "docs" }, cardAt, {
          drag: () => spec
        })
        yield* s.move(cardAt)
        expect((yield* SubscriptionRef.get(s.frame)).scene.description).toMatch(/>inner>outer$/)
      }).pipe(Effect.provide(Testing.TestTextMetrics.layer()))
    ))
  })

  it.fails("transitions() finds nested withBranchTransition inside closest (bug #14)", () => {
    const stay: Drag.Choice = { key: "stay", gesture: "custom", label: "Stay", patch: [], layout: [] }
    const nestedSpec = Drag.closest([
      Drag.fixed<KanbanModel>(stay).pipe(Drag.withBranchTransition({ duration: 90 }))
    ])
    expect(Core.transitions(Core.nodeOf(nestedSpec)).branch).toEqual({ duration: 90 })
  })
})
