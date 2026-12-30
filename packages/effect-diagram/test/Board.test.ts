/**
 * What a board does with a finished type: a flowchart, which a layout engine places, drawn for each room as a fresh board
 * draws it, whatever the board drew before; and what a session of drops leaves in memory. What a board does by itself is
 * tested in `packages/board/test`; the second stays here, as it waits for Node's collector on the live clock.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Preferences from "effect-diagram/Preferences"
import * as Scene from "effect-diagram/Scene"
import * as Testing from "effect-diagram/testing"
import type * as Text from "effect-diagram/Text"
import { Flowchart } from "effect-diagram/types/flowchart"
import { Kanban } from "effect-diagram/types/kanban"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import type * as Scope from "effect/Scope"
import * as TestClock from "effect/testing/TestClock"
import { setFlagsFromString } from "node:v8"
import { runInNewContext } from "node:vm"
import { branching } from "./drag-models.ts"

const { TestSession } = Testing
const scoped = <A, E>(f: Effect.Effect<A, E, Scope.Scope | Text.TextMetrics>) =>
  f.pipe(Effect.scoped, Effect.provide(Testing.fixedText()))

describe("a board on a finished type", () => {
  it.effect("draws each room and each set of measured sizes as a fresh board does, in any order", () =>
    scoped(Effect.gen(function*() {
      const model = branching(9) as Flowchart
      const sizes = { "nodes/n3": { width: 260, height: 90 } }
      const rooms: ReadonlyArray<readonly [number, typeof sizes | undefined]> = [
        [1400, undefined],
        [900, undefined],
        [360, undefined],
        [1400, sizes]
      ]
      const fresh = new Map<string, Scene.Scene>()
      for (const [width, measured] of rooms) {
        const f = yield* TestSession.make(Flowchart)(model, { animate: false, width })
        if (measured !== undefined) yield* f.resize(width, measured)
        fresh.set(`${width} ${measured !== undefined}`, (yield* f.state).scene)
      }
      const s = yield* TestSession.make(Flowchart)(model, { animate: false })
      for (const i of [3, 0, 2, 1, 0, 3, 2]) {
        const [width, measured] = rooms[i] ?? [1400, undefined]
        yield* s.resize(width, measured ?? {})
        expect((yield* s.state).scene, `${width} ${measured !== undefined}`).toEqual(
          fresh.get(`${width} ${measured !== undefined}`)
        )
      }
      expect(fresh.get("1400 true")).not.toEqual(fresh.get("1400 false"))
    })))

  it.effect("lets go of each model a drop moved on from", () =>
    scoped(Effect.gen(function*() {
      const s = yield* TestSession.make(Kanban)(Kanban.guide.example as Kanban).pipe(
        Effect.provide(Preferences.layerStatic(true))
      )
      const dropped: Array<WeakRef<object>> = []
      for (let i = 0; i < 6; i++) {
        const { model, scene } = yield* s.state
        const card = yield* s.at("cards/docs")
        const lane = Scene.boundsOf(scene, [`columns/${i % 2 === 0 ? "done" : "todo"}#lane`])
        yield* s.drag(card, { x: lane.x + lane.width / 2, y: card.y })
        const now = (yield* s.state).model
        expect(now).not.toBe(model)
        dropped.push(new WeakRef(now))
      }
      const still = yield* TestClock.withLive(held(dropped.slice(0, 4)))
      expect(still).toEqual([false, false, false, false])
      expect(dropped.at(-1)?.deref()).toBe((yield* s.state).model)
    })))
})

/**
 * Which of these something still holds, as Node's collector finds once the flag is set: run after a turn of the
 * event loop, and again after a longer wait while any is still there, up to twenty times.
 * The waits are the clock's: the test runs this on the live one (`TestClock.withLive`), for the collector needs them.
 */
const held = (refs: ReadonlyArray<WeakRef<object>>): Effect.Effect<ReadonlyArray<boolean>> =>
  Effect.gen(function*() {
    setFlagsFromString("--expose-gc")
    const collect: unknown = runInNewContext("gc")
    if (typeof collect !== "function") return yield* Effect.die(new Error("Node gave no collector"))
    let still = Array.map(refs, () => true)
    for (let pass = 0; pass < 20 && still.includes(true); pass++) {
      yield* Effect.sleep(pass)
      collect()
      still = Array.map(refs, (each) => each.deref() !== undefined)
    }
    return still
  })
