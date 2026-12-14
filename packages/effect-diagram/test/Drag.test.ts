import { expect, layer } from "@effect/vitest"
import * as Draw from "effect-diagram/Diagram"
import * as Drag from "effect-diagram/DragV1"
import * as Scene from "effect-diagram/Scene"
import * as Testing from "effect-diagram/testing"
import { Flowchart } from "effect-diagram/types/flowchart"
import type { Model_ as Model } from "effect-diagram/types/flowchart"
import { Kanban } from "effect-diagram/types/kanban"
import type { Model_ as KanbanModel } from "effect-diagram/types/kanban"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as String from "effect/String"
import * as SubscriptionRef from "effect/SubscriptionRef"
import * as Engine from "../../drag/src/internal/dragV1/engine.ts"
import * as Land from "../../drag/src/internal/dragV1/land.ts"
import * as Match from "../../drag/src/internal/dragV1/match.ts"
import * as Memory from "../../drag/src/internal/dragV1/memory.ts"
import * as Nodes from "../../drag/src/internal/dragV1/nodes.ts"
import * as View from "../../drag/src/internal/dragV1/view.ts"
import { branching, nested } from "./drag-models.ts"

const settle = (n: number) =>
  Effect.gen(function*() {
    for (let i = 0; i < n; i++) yield* Effect.yieldNow
  })
const centre = (scene: Scene.Scene, part: string) => {
  const b = Scene.bounds([Memory.mainMark(scene, part)!])
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 }
}
const pointTarget = <M>(leaf: Memory.Leaf<M>) => (leaf.geom._tag === "Point" ? leaf.geom.target : undefined)
const pointEff = <M>(leaf: Memory.Leaf<M>) => (leaf.geom._tag === "Point" ? leaf.geom.eff : undefined)
const activeLeafKey = <M>(m: Memory.Memory<M>) =>
  m.shown.active._tag === "Leaf" || m.shown.active._tag === "Blended" ? m.shown.active.leaf.key : undefined

layer(Testing.TestTextMetrics.layer())("Drag.start, the engine", (it) => {
  it.effect("draws nothing on the pointer's path, and the nearest states first behind it", () =>
    Effect.scoped(Effect.gen(function*() {
      const model = branching(12) as Model
      const { scene } = yield* Draw.draw(Flowchart, model)
      // A line's end reaches every other node: eleven states.
      const at = Memory.grabIn(scene, "edges/n2->n5", { _tag: "End", end: "to" })!
      const session = yield* Engine.start(Draw.dragTargetV1(Flowchart), model, scene, {
        collection: "edges",
        id: "n2->n5"
      }, at)
      const memory = session.memory()
      // The guesses as the drag started, before any render landed.
      const guesses = Array.map(
        Array.filter(memory.list, (l) => l.choice.patch.length > 0 && pointEff(l) !== undefined),
        (l) => ({ key: l.key, at: pointEff(l)! })
      )
      const drawn = () => Array.filter(memory.list, Memory.isDrawn).length
      const before = drawn()
      yield* session.move({ x: at.x + 6, y: at.y + 2 })
      expect(drawn()).toBe(before)
      // Record exact landing order as each leaf transitions to `Drawn`/`Evicted`.
      const landOrder: Array<string> = []
      const seen = new Set<string>()
      for (let i = 0; i < 400; i++) {
        yield* Effect.yieldNow
        for (const l of memory.list) {
          if (Memory.isDrawn(l) && l.choice.patch.length > 0 && !seen.has(l.key)) {
            seen.add(l.key)
            landOrder.push(l.key)
          }
        }
      }
      expect(landOrder.length).toBeGreaterThan(4)
      // The first four drawn are among the six nearest by guess when the drag started.
      const byGuess = Array.map(
        guesses
          .sort((a, b) => Math.hypot(a.at.x - at.x, a.at.y - at.y) - Math.hypot(b.at.x - at.x, b.at.y - at.y))
          .slice(0, 6),
        (l) => l.key
      )
      for (const key of landOrder.slice(0, 4)) expect(byGuess).toContain(key)
    })))

  it.effect("escape gives back exactly the start", () =>
    Effect.scoped(Effect.gen(function*() {
      const model = nested(14) as Model
      const { scene } = yield* Draw.draw(Flowchart, model)
      const at = centre(scene, "nodes/n4")
      const session = yield* Engine.start(
        Draw.dragTargetV1(Flowchart),
        model,
        scene,
        { collection: "nodes", id: "n4" },
        at
      )
      for (let k = 1; k <= 30; k++) {
        yield* session.move({ x: at.x + 3 * k, y: at.y + 2 * k })
        yield* settle(5)
      }
      yield* session.cancel
      const frame = yield* SubscriptionRef.get(session.frame)
      expect(frame.choice).toBeUndefined()
      expect(frame.scene).toBe(scene)
      const drawn = Array.filter(session.memory().list, Memory.isDrawn).length
      yield* settle(100)
      expect(Array.filter(session.memory().list, Memory.isDrawn).length).toBe(drawn)
    })))

  it.effect("a drop lands on the state under the pointer, checked, and stops the renders", () =>
    Effect.scoped(Effect.gen(function*() {
      const model = nested(14) as Model
      const { scene } = yield* Draw.draw(Flowchart, model)
      const at = centre(scene, "nodes/n4")
      const session = yield* Engine.start(
        Draw.dragTargetV1(Flowchart),
        model,
        scene,
        { collection: "nodes", id: "n4" },
        at
      )
      yield* settle(2000)
      const memory = session.memory()
      const into = Option.getOrUndefined(
        Array.findFirst(
          memory.list,
          (l) => String.startsWith(l.key, "into:") && pointTarget(l) !== undefined && !Memory.isBad(l)
        )
      )!
      const intoTarget = pointTarget(into)!
      // Walk to the state's own target in small steps, so every target glides in on the way.
      let p = at
      for (let k = 0; k < 4000 && Math.hypot(p.x - intoTarget.x, p.y - intoTarget.y) > 0; k++) {
        const d = Math.hypot(intoTarget.x - p.x, intoTarget.y - p.y)
        p = d <= 2
          ? intoTarget
          : { x: p.x + (2 * (intoTarget.x - p.x)) / d, y: p.y + (2 * (intoTarget.y - p.y)) / d }
        yield* session.move(p)
      }
      const dropped = yield* session.drop
      expect(dropped).toBeDefined()
      // Another state may draw the part at the same place; then the one shown is within the stickiness of it.
      const shownTarget = pointTarget(memory.leaves.get(dropped!.key)!)!
      expect(Math.hypot(shownTarget.x - p.x, shownTarget.y - p.y)).toBeLessThanOrEqual(8 + 1e-6)
      expect(Array.map(Drag.reach(session.spec), (c) => c.key)).toContain(dropped!.key)
    })))

  it.effect("public combinators: dropTarget, whenFar, withSnapRadius, switchToStateAndFollow, withChaining", () =>
    Effect.scoped(Effect.gen(function*() {
      const kb = Kanban.guide.example as KanbanModel
      const { scene } = yield* Draw.draw(Kanban, kb)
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
      const s1 = yield* Engine.start(
        Draw.dragTargetV1(Kanban),
        kb,
        scene,
        { collection: "cards", id: "docs" },
        cardAt,
        {
          drag: dropSpec
        }
      )
      yield* settle(400)
      yield* s1.move(doneAt)
      expect((yield* s1.drop)?.key).toBe("to:done")

      // whenFar matches main near doneAt and falls back to background once past gap px.
      const farSpec: Drag.Override<KanbanModel> = () =>
        Drag.fixed<KanbanModel>(moveDone, { guess: doneAt }).pipe(
          Drag.whenFar(Drag.fixed(stay, { guess: cardAt }), { gap: 20 })
        )
      const s2 = yield* Engine.start(
        Draw.dragTargetV1(Kanban),
        kb,
        scene,
        { collection: "cards", id: "docs" },
        cardAt,
        {
          drag: farSpec
        }
      )
      yield* settle(400)
      const farTarget = pointTarget(s2.memory().leaves.get("to:done")!)!
      yield* s2.move(farTarget)
      expect(activeLeafKey(s2.memory())).toBe("to:done")
      yield* s2.move({ x: farTarget.x + 200, y: farTarget.y + 200 })
      expect(activeLeafKey(s2.memory())).toBe("stay")
      expect(yield* s2.drop).toBeUndefined()

      // withSnapRadius snaps a floating mark onto its target when within radius px.
      const snapSpec: Drag.Override<KanbanModel> = () =>
        Drag.fixed<KanbanModel>(moveDone, { guess: doneAt }).pipe(Drag.withFloating, Drag.withSnapRadius(40))
      const s3 = yield* Engine.start(
        Draw.dragTargetV1(Kanban),
        kb,
        scene,
        { collection: "cards", id: "docs" },
        cardAt,
        {
          drag: snapSpec
        }
      )
      yield* settle(400)
      const target = pointTarget(s3.memory().leaves.get("to:done")!)!
      yield* s3.move({ x: target.x + 10, y: target.y })
      const nearBox = Scene.bounds([Memory.mainMark((yield* SubscriptionRef.get(s3.frame)).scene, "cards/docs")!])
      const targetBox = Scene.bounds([
        Memory.mainMark(Memory.leafScene(s3.memory().leaves.get("to:done")!)!, "cards/docs")!
      ])
      expect(nearBox.x).toBeCloseTo(targetBox.x, 1)

      // switchToStateAndFollow chains into a follow-up spec and preserves prior patch ops.
      const followSpec: Drag.Override<KanbanModel> = () =>
        Drag.closest([
          Drag.fixed(stay, { guess: cardAt }),
          Drag.switchToStateAndFollow(moveDone, () => Drag.fixed(moveTodo, { guess: cardAt }))
        ])
      const s4 = yield* Engine.start(
        Draw.dragTargetV1(Kanban),
        kb,
        scene,
        { collection: "cards", id: "docs" },
        cardAt,
        {
          drag: followSpec
        }
      )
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
      const s5 = yield* Engine.start(
        Draw.dragTargetV1(Kanban),
        kb,
        scene,
        { collection: "cards", id: "docs" },
        cardAt,
        {
          drag: () => chainSpec
        }
      )
      expect(s5.memory().chains).toBe(true)
      expect(Array.map(Drag.reach(chainSpec), (c) => c.key)).toEqual(["to:done"])

      // during decorates the rendered scene without altering the drop choice.
      const decorated = Drag.fixed<KanbanModel>(stay, { guess: cardAt }).pipe(
        Drag.during((sc) => ({ ...sc, description: `${sc.description}|overlay` }))
      )
      const s6 = yield* Engine.start(
        Draw.dragTargetV1(Kanban),
        kb,
        scene,
        { collection: "cards", id: "docs" },
        cardAt,
        {
          drag: () => decorated
        }
      )
      yield* s6.move(cardAt)
      expect((yield* SubscriptionRef.get(s6.frame)).scene.description).toMatch(/\|overlay$/)
      expect(activeLeafKey(s6.memory())).toBe("stay")
      expect(yield* s6.drop).toBeUndefined()

      // withBranchTransition registers branch transition options on top-level specs.
      const branched = Drag.fixed<KanbanModel>(stay, { guess: cardAt }).pipe(
        Drag.withBranchTransition({ duration: 120, curve: "linear" })
      )
      expect(Nodes.transitions(Nodes.nodeOf(branched)).branch).toEqual({
        duration: 120,
        curve: "linear"
      })
    })))

  it.effect("during and onDrop compose inner-before-outer (bug #13)", () =>
    Effect.scoped(Effect.gen(function*() {
      const kb = Kanban.guide.example as KanbanModel
      const { scene } = yield* Draw.draw(Kanban, kb)
      const cardAt = centre(scene, "cards/docs")
      const moveDone: Drag.Choice = {
        key: "to:done",
        gesture: "into",
        label: "base",
        patch: [{ op: "replace", path: "/cards/docs/column", value: "done" }],
        layout: []
      }
      const spec = Drag.fixed<KanbanModel>(moveDone, { guess: cardAt }).pipe(
        Drag.during((sc) => ({ ...sc, description: `${sc.description}>inner` })),
        Drag.during((sc) => ({ ...sc, description: `${sc.description}>outer` })),
        Drag.onDrop((c) => ({ ...c, label: `${c.label}>inner` })),
        Drag.onDrop((c) => ({ ...c, label: `${c.label}>outer` }))
      )
      const s = yield* Engine.start(Draw.dragTargetV1(Kanban), kb, scene, { collection: "cards", id: "docs" }, cardAt, {
        drag: () => spec
      })
      yield* s.move(cardAt)
      const f = yield* SubscriptionRef.get(s.frame)
      expect(f.scene.description).toMatch(/>inner>outer$/)
      expect(f.choice?.label).toBe("base>inner>outer")
    })))

  it("transitions() finds nested withBranchTransition inside closest (bug #14)", () => {
    const stay: Drag.Choice = { key: "stay", gesture: "custom", label: "Stay", patch: [], layout: [] }
    const nestedSpec = Drag.closest([
      Drag.fixed<KanbanModel>(stay).pipe(Drag.withBranchTransition({ duration: 90 }))
    ])
    expect(Nodes.transitions(Nodes.nodeOf(nestedSpec)).branch).toEqual({ duration: 90 })
  })

  it("partAfter handles non-from end fields (sankey source) and #N duplicate suffixes (bug #15)", () => {
    const srcChoice: Drag.Choice = {
      key: "end:source:nodes/c",
      gesture: "end",
      label: "Connect from c",
      patch: [{ op: "replace", path: "/links/a->b/source", value: "c" }],
      layout: []
    }
    expect(Memory.partAfter("links/a->b", srcChoice)).toBe("links/c->b")
    expect(Memory.partAfter("links/a->b#2", srcChoice)).toBe("links/c->b")
    const dupFrom: Drag.Choice = {
      key: "end:from:nodes/z",
      gesture: "end",
      label: "Connect from z",
      patch: [{ op: "replace", path: "/edges/a->b#3/from", value: "z" }],
      layout: []
    }
    expect(Memory.partAfter("edges/a->b#3", dupFrom)).toBe("edges/z->b")
  })

  it("glide guards NaN pointer and grabIn/grabOf apply transform on Path endpoints", () => {
    const pathScene = Scene.overlay(Scene.empty(100, 100), [
      {
        _tag: "Path",
        id: "edges/a->b",
        part: "edges/a->b",
        role: "edge",
        outline: Scene.cubicOutline([{ points: [0, 0, 10, 0, 20, 0, 30, 0], closed: false }]),
        transform: [1, 0, 0, 1, 50, 25]
      }
    ])
    expect(Memory.grabIn(pathScene, "edges/a->b", { _tag: "End", end: "from" })).toEqual({ x: 50, y: 25 })
    expect(Memory.grabIn(pathScene, "edges/a->b", { _tag: "End", end: "to" })).toEqual({ x: 80, y: 25 })
    expect(Memory.grabOf(pathScene, "edges/a->b", { x: 79, y: 25 }, true)).toEqual({ _tag: "End", end: "to" })
    const stay: Drag.Choice = { key: "stay", gesture: "custom", label: "Stay", patch: [], layout: [] }
    const mem = Match.press({
      model: {},
      scene: pathScene,
      part: "edges/a->b",
      at: { x: 50, y: 25 },
      root: { _tag: "Fixed", state: stay },
      check: () => ({ next: {} })
    })
    expect(Match.glide(mem, { x: globalThis.Number.NaN, y: 10 })).toBe(false)
    expect(Match.glide(mem, { x: globalThis.Number.POSITIVE_INFINITY, y: 10 })).toBe(false)
    expect(mem.pointer).toEqual({ x: 50, y: 25 })
  })

  it("landVary retries -step when initial +step probe fails near upper bound, and towards uses step[1] for Y", () => {
    const sceneAt = (x: number) =>
      Scene.overlay(Scene.empty(200, 200), [
        { _tag: "Rect", id: "p/a", part: "p/a", role: "node", x, y: 50, width: 10, height: 10 }
      ])
    const varyNode: Nodes.VaryNode = {
      _tag: "Vary",
      params: [100],
      step: [10, 25],
      state: ([v = 100]) => ({
        key: `v:${v}`,
        gesture: "value",
        label: `v=${v}`,
        patch: [{ op: "replace", path: "/v", value: v }],
        layout: []
      })
    }
    const mem = Match.press({
      model: { v: 100 },
      scene: sceneAt(100),
      part: "p/a",
      at: { x: 105, y: 55 },
      root: varyNode,
      check: (_m, patch) => {
        const op = patch[0]
        const v = op !== undefined && op.op !== "remove" && typeof op.value === "number" ? op.value : 0
        return Number.between(v, { minimum: 0, maximum: 100 }) ? { next: { v } } : undefined
      }
    })
    const job1 = Land.next(mem)
    expect(job1 && "vary" in job1 ? job1.params : undefined).toEqual([110])
    if (job1 && "vary" in job1) Land.landVary(mem, job1.vary, job1.params, undefined)
    const job2 = Land.next(mem)
    expect(job2 && "vary" in job2 ? job2.params : undefined).toEqual([90])
    if (job2 && "vary" in job2) Land.landVary(mem, job2.vary, job2.params, sceneAt(90))
    expect(Land.next(mem)).toBeUndefined()
    // Move left from upper bound now solves smoothly below 100.
    Match.step(mem, { x: 75, y: 55 })
    expect(View.frame(mem).choice?.key).toBe("v:70")
    // towards() uses step[1] (25) for Y axis and step[0] (10) for X axis.
    expect(View.towards(mem, { x: 0, y: 0 }, { x: 1, y: 0 }, false)).toEqual({ x: 10, y: 0 })
    expect(View.towards(mem, { x: 0, y: 0 }, { x: 0, y: 1 }, false)).toEqual({ x: 0, y: 25 })
  })

  it.effect("non-interrupt draw defect marks leaf Bad instead of spinning forever", () =>
    Effect.scoped(Effect.gen(function*() {
      const kb = Kanban.guide.example as KanbanModel
      const { scene } = yield* Draw.draw(Kanban, kb)
      const cardAt = centre(scene, "cards/docs")
      const doneAt = centre(scene, "columns/done")
      let calls = 0
      const moveDone: Drag.Choice = {
        key: "to:done",
        gesture: "into",
        label: "Move",
        patch: [{ op: "replace", path: "/cards/docs/column", value: "done" }],
        layout: []
      }
      const s = yield* Engine.launch({
        target: Draw.dragTargetV1(Kanban),
        model: kb,
        scene,
        part: { collection: "cards", id: "docs" },
        at: cardAt,
        options: { drag: () => Drag.fixed<KanbanModel>(moveDone, { guess: doneAt }) },
        drew: () => {
          calls++
          throw new Error("boom")
        }
      })
      yield* settle(60)
      expect(calls).toBe(1)
      expect(s.memory().leaves.get("to:done")?.status._tag).toBe("Bad")
      expect(s.idle()).toBe(true)
    })))
})
