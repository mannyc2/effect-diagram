/**
 * `TestSession`: a board and the hands on it. A tool that only listens is given every input the board takes, so what
 * each hand sends is read there: where, in which order, and when by the test's clock.
 */
import type * as Board from "@effect-diagram/board/Board"
import type * as Stage from "@effect-diagram/board/Stage"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Testing from "@effect-diagram/testing/testing"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Cause from "effect/Cause"
import * as Clock from "effect/Clock"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as SubscriptionRef from "effect/SubscriptionRef"
import { Boxes, boxesOf, example, faulty, measured, type Model } from "./boxes.ts"

const isMove = Data.taggedEnum<Board.Input>().$is("Move")
const { $is: isInteraction } = Data.taggedEnum<Board.Interaction>()
const last = <A>(all: ReadonlyArray<A>) => Option.getOrUndefined(Array.last(all))

/** A tool that notes each input. */
const listening = () => {
  const inputs: Array<Board.Input> = []
  const running: Stage.Running = { id: "ear", path: [], step: (input) => (inputs.push(input), running) }
  return { inputs, tools: [{ id: "ear", start: () => running }] }
}

/** A board of the example, 640 px wide and not animated unless the options say so, and what it was given. */
const board = (options: Board.Options<Model> = {}, model = example) =>
  Effect.gen(function*() {
    const { inputs, tools } = listening()
    const session = yield* Testing.TestSession.make(Boxes)(model, { width: 640, animate: false, tools, ...options })
    return { ...session, inputs }
  })
const pointer = (tag: "Down" | "Move" | "Up" | "Cancel", x: number, y: number, seq: number, t = 0) => ({
  _tag: tag,
  pointer: 1,
  sample: { at: { x, y }, seq, t }
})

describe("a pointer", () => {
  it.effect("presses down and up at one point, and chooses what is there", () =>
    measured(Effect.gen(function*() {
      const session = yield* board()
      yield* session.press({ x: 130, y: 55 })
      expect(session.inputs).toMatchObject([pointer("Down", 130, 55, 1), pointer("Up", 130, 55, 2)])
      expect((yield* session.state).selection).toEqual(["nodes/b"])
    })))

  it.effect("drags in as many steps as it is told, each as long as the others, and lets go at the end", () =>
    measured(Effect.gen(function*() {
      const session = yield* board()
      yield* session.drag({ x: 20, y: 10 }, { x: 60, y: 30 }, { steps: 4 })
      expect(session.inputs).toMatchObject([
        pointer("Down", 20, 10, 1),
        pointer("Move", 30, 15, 2),
        pointer("Move", 40, 20, 3),
        pointer("Move", 50, 25, 4),
        pointer("Move", 60, 30, 5),
        pointer("Up", 60, 30, 6)
      ])
    })))

  it.effect("drags in eight steps unless told otherwise, and in one at the least", () =>
    measured(Effect.gen(function*() {
      const session = yield* board()
      const moves = Effect.sync(() => Array.filter(session.inputs, isMove).length)
      yield* session.drag({ x: 20, y: 10 }, { x: 60, y: 30 })
      expect(yield* moves).toBe(8)
      yield* session.drag({ x: 20, y: 10 }, { x: 60, y: 30 }, { steps: 0 })
      expect(yield* moves).toBe(9)
    })))

  it.effect("keeps hold of what it drags when told not to let go, until it is released or cancelled", () =>
    measured(Effect.gen(function*() {
      const session = yield* board()
      const holds = Effect.map(session.state, ({ interaction }) => isInteraction("Dragging")(interaction))
      yield* session.drag({ x: 20, y: 10 }, { x: 60, y: 30 }, { release: false })
      expect(yield* holds).toBe(true)
      yield* session.move({ x: 70, y: 41 })
      yield* session.cancel
      expect(yield* holds).toBe(false)
      expect(last(session.inputs)).toMatchObject(pointer("Cancel", 70, 41, 11))
      yield* session.drag({ x: 20, y: 10 }, { x: 60, y: 30 }, { release: false, steps: 2 })
      yield* session.release({ x: 61, y: 32 })
      expect(yield* holds).toBe(false)
      expect(last(session.inputs)).toMatchObject(pointer("Up", 61, 32, 15))
    })))

  it.effect("hovers what it moves over with nothing in hand", () =>
    measured(Effect.gen(function*() {
      const session = yield* board()
      const hovered = Effect.map(session.state, ({ interaction }) =>
        isInteraction("Hover")(interaction) ? interaction.part : undefined)
      yield* session.move({ x: 130, y: 55 })
      expect(yield* hovered).toBe("nodes/b")
      yield* session.move({ x: 400, y: 300 })
      expect(yield* hovered).toBeUndefined()
      expect(yield* session.events).toMatchObject([
        { _tag: "Hovered", part: Option.some("nodes/b") },
        { _tag: "Hovered", part: Option.none() }
      ])
    })))

  it.effect("is where the board shows the point: on one zoomed to twice, twice as far from the middle", () =>
    measured(Effect.gen(function*() {
      const session = yield* board()
      yield* SubscriptionRef.update(session.board.camera, (camera) => ({ ...camera, zoom: 2 }))
      yield* session.settle
      yield* session.move({ x: 130, y: 55 })
      // The middle of the drawing, 160 by 80, stays at (80, 40): the point is 50 right of it and 15 under it.
      expect(last(session.inputs)).toMatchObject(pointer("Move", 180, 70, 1))
    })))
})

describe("the other hands", () => {
  it.effect("press a key, with Shift where told", () =>
    measured(Effect.gen(function*() {
      const session = yield* board()
      yield* session.key("Tab")
      yield* session.key("ArrowLeft", true)
      expect(session.inputs).toMatchObject([{ _tag: "Key", key: "Tab" }, {
        _tag: "Key",
        key: "ArrowLeft",
        shift: true
      }])
    })))

  it.effect("find the middle of a part as it is drawn, and stop at one that is not", () =>
    measured(Effect.gen(function*() {
      const session = yield* board()
      // The second box, 60 by 50 at (100, 30).
      expect(yield* session.at("nodes/b")).toEqual({ x: 130, y: 55 })
      const none = yield* Effect.exit(session.at("nodes/z"))
      expect(Exit.isFailure(none) ? Cause.pretty(none.cause) : "").toContain("nodes/z has no mark")
    })))

  it.effect("make the box another width, and the board draws in it", () =>
    measured(Effect.gen(function*() {
      const session = yield* board()
      yield* session.resize(300)
      const { scene, width } = yield* session.state
      expect(width).toBe(300)
      expect(scene.fit.given).toBe(300)
    })))
})

describe("time", () => {
  it.effect("stands still but for `frame`, 16 ms at a time unless told, and stamps what comes after", () =>
    measured(Effect.gen(function*() {
      const session = yield* board()
      yield* session.press({ x: 20, y: 10 })
      expect(yield* Clock.currentTimeMillis).toBe(0)
      yield* session.frame()
      expect(yield* Clock.currentTimeMillis).toBe(16)
      yield* session.frame(40)
      yield* session.move({ x: 21, y: 11 })
      expect(last(session.inputs)).toMatchObject(pointer("Move", 21, 11, 3, 56))
    })))

  it.effect("steps a change frame by frame from the drawing before it to the one after, each kept", () =>
    measured(Effect.gen(function*() {
      const session = yield* board({ animate: true })
      const xs = Effect.map(
        session.frames,
        Array.map((scene) => last(Array.filter(scene.marks, (m) => m.id === "nodes/b")))
      )
      yield* session.board.edit([{ op: "add", path: "/nodes/b/x", value: 200 }])
      yield* session.frame(48)
      const early = yield* xs
      yield* session.frame(2000)
      const all = yield* xs
      expect(early.length).toBeGreaterThan(1)
      expect(all.length).toBeGreaterThan(early.length)
      expect(last(all)).toMatchObject({ x: 200, y: 30 })
      const across = Array.flatMap(all, (m) => (m !== undefined && Scene.isRect(m) ? [m.x] : []))
      expect(across).toHaveLength(all.length)
      // The box starts at 100, where the drawing before had it, and only ever goes on to the right.
      expect(across[0]).toBeLessThan(110)
      expect(across).toEqual(Array.sort(across, Order.Number))
      expect(across[early.length - 1]).toBeLessThan(200)
      expect((yield* session.events)[0]).toMatchObject({ _tag: "Edited", version: 1 })
    })))
})

describe("dragFeel", () => {
  it.effect("checks the laws it is told to, each over the models it is given", () =>
    measured(Effect.gen(function*() {
      const models = [{ nodes: [{ id: "a" }, { id: "b" }, { id: "c" }] }]
      const results = yield* Testing.dragFeel(Boxes, { models, laws: ["still", "follow"], zoomLevels: [1] })
      // The boxes only change places in their row, so no drag of theirs is the free `vary` that `follow` reads.
      expect(Array.map(results, (r) => [r.law, r.ok, r.checked > 0])).toEqual([
        ["still", true, true],
        ["follow", false, false]
      ])
      const none = yield* Testing.dragFeel(Boxes, { models: [{ nodes: [] }], laws: ["still"], zoomLevels: [1] })
      // With nothing to drag it checked nothing, which is no pass.
      expect(Array.map(none, (r) => r.ok)).toEqual([false])
    })))
})

describe("a board of a type with a fault", () => {
  it.effect("shows what that type draws", () =>
    measured(Effect.gen(function*() {
      const lower = faulty((scene) => boxesOf(scene, "nodes/a", () => ({ y: 80 })))
      const session = yield* Testing.TestSession.make(lower)(example, { width: 640, animate: false })
      expect(yield* session.at("nodes/a")).toEqual({ x: 20, y: 90 })
    })))
})
