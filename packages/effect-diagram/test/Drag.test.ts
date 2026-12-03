import { describe, expect, it } from "@effect/vitest"
import * as Draw from "effect-diagram/Diagram"
import * as Drag from "effect-diagram/Drag"
import * as Testing from "effect-diagram/testing"
import { Flowchart } from "effect-diagram/types/flowchart"
import type { Model_ as Model } from "effect-diagram/types/flowchart"
import * as Effect from "effect/Effect"
import * as SubscriptionRef from "effect/SubscriptionRef"
import * as Core from "../src/internal/drag.ts"
import * as Engine from "../src/internal/dragStart.ts"
import { branching, nested } from "./drag-models.ts"

const settle = (n: number) =>
  Effect.gen(function*() {
    for (let i = 0; i < n; i++) yield* Effect.yieldNow
  })
const centre = (scene: { readonly marks: ReadonlyArray<{ readonly id: string }> }, id: string) => {
  const m = scene.marks.find((x) => x.id === id) as unknown as { x: number; y: number; width: number; height: number }
  return { x: m.x + m.width / 2, y: m.y + m.height / 2 }
}

describe("Drag.start, the engine", () => {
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
    })).pipe(Effect.provide(Testing.fixedText())))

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
    })).pipe(Effect.provide(Testing.fixedText())))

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
    })).pipe(Effect.provide(Testing.fixedText())))
})
