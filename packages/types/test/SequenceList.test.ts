/**
 * A sequence as a list, for a room too narrow for lanes: a row to each step, in order, each saying in words what the
 * lanes would show, and blocks as bands round their rows.
 */
import type * as Problem from "@effect-diagram/doc/Problem"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Testing from "@effect-diagram/testing/testing/text"
import { Sequence } from "@effect-diagram/types/types/sequence"
import { mermaid } from "@effect-diagram/types/types/sequence/mermaid"
import { expect, layer } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import { isText } from "./tags.ts"
import * as TestDiagram from "./TestDiagram.ts"

const td = new TestDiagram.Asserts(Sequence, mermaid)
const { box } = TestDiagram.Asserts
type Step = Sequence["steps"][number]
type Message = Extract<Step, { readonly type: "message" }>
const people = [{ id: "a", label: "Ann" }, { id: "b", label: "Bob" }, { id: "c" }]
const draw = (steps: ReadonlyArray<Step>, more: Partial<Sequence> = {}) =>
  td.drawing().succeedEffect({ participants: people, steps, ...more }, { width: 390, layout: { engine: "list" } })
const say = (from: string, to: string, more: Partial<Message> = {}): Message => ({ type: "message", from, to, ...more })

/** The words of a text mark, or none when there is no such mark. */
const words = (scene: Scene.Scene, id: string) =>
  Option.getOrUndefined(
    Array.findFirst(
      scene.marks,
      (m) => (isText(m) && m.id === id ? Option.some(Array.join(m.lines, " ")) : Option.none())
    )
  )
const sides = (scene: Scene.Scene, id: string) => {
  const { height, width, x, y } = box(scene, id)
  return { left: x, right: x + width, top: y, bottom: y + height }
}
const has = (scene: Scene.Scene, id: string) => Array.some(scene.marks, (m) => m.id === id)
const told = (problems: ReadonlyArray<Problem.Problem>) => Array.map(problems, (p) => [p.code, p.at])

layer(Testing.TestTextMetrics.layer())("a message in the list", (it) => {
  const cases: ReadonlyArray<readonly [name: string, message: Message, to: string]> = [
    ["names its receiver by its label", say("a", "b"), "Bob"],
    ["names one without a label by its id", say("a", "c"), "c"],
    ["to its sender says itself", say("a", "a"), "itself"],
    ["says whom it activates", say("a", "b", { activate: true }), "Bob · activates Bob"],
    ["says whom it creates", say("a", "c", { create: true }), "c · creates c"],
    ["says when it ends its sender", say("a", "b", { destroy: "sender" }), "Bob · destroys Ann"],
    ["says when it ends its receiver", say("a", "b", { destroy: "receiver" }), "Bob · destroys Bob"],
    ["says when it ends both", say("a", "b", { destroy: "both" }), "Bob · destroys Ann and Bob"],
    [
      "says all it does, in order",
      say("b", "c", { create: true, activate: true, deactivate: true }),
      "c · creates c, activates c, deactivates Bob"
    ],
    ["says nothing of what it does not do", say("a", "b", { create: false, activate: false, deactivate: false }), "Bob"]
  ]
  for (const [name, message, to] of cases) {
    it.effect(name, () =>
      Effect.gen(function*() {
        const { scene } = yield* draw([{ ...message, id: "m" }])
        expect(words(scene, "steps/m#receiver")).toBe(to)
        expect(words(scene, "steps/m#sender")).toBe(message.from === "a" ? "Ann" : "Bob")
      }))
  }

  it.effect("is its sender, a line, then its receiver on one row, with its number before them and its words under", () =>
    Effect.gen(function*() {
      const { scene } = yield* draw([say("a", "b", { id: "m", text: "hello" })], { options: { numbered: true } })
      const row = Array.map(["#number", "#sender", "", "#receiver"], (end) => sides(scene, `steps/m${end}`))
      Array.forEach(Array.zip(row, Array.drop(row, 1)), ([one, next]) => expect(one.right).toBeLessThan(next.left))
      expect(words(scene, "steps/m#number#label")).toBe("1")
      expect(sides(scene, "steps/m#label").top).toBeGreaterThan(sides(scene, "steps/m#sender").bottom)
    }))

  it.effect("starts at the left when it has no number", () =>
    Effect.gen(function*() {
      const { scene } = yield* draw([say("a", "b", { id: "m", text: "hello" })])
      expect(sides(scene, "steps/m#sender").left).toBeCloseTo(sides(scene, "steps/m#label").left, 6)
      expect(has(scene, "steps/m#number")).toBe(false)
    }))
})

layer(Testing.TestTextMetrics.layer())("the other steps in the list", (it) => {
  const notes: ReadonlyArray<readonly [step: object, says: string]> = [
    [{ side: "left" }, "Note left of Ann"],
    [{ side: "right" }, "Note right of Ann"],
    [{ side: "over" }, "Note over Ann"],
    [{ side: "over", and: "b" }, "Note over Ann, Bob"]
  ]
  for (const [more, says] of notes) {
    it.effect(`a note says where it stands: ${says}`, () =>
      Effect.gen(function*() {
        const note = { type: "note", id: "n", side: "over", at: "a", text: "hm", ...more } as const
        const { scene } = yield* draw([note])
        expect([words(scene, "steps/n#caption"), words(scene, "steps/n#label")]).toEqual([says, "hm"])
        expect(sides(scene, "steps/n#caption").bottom).toBeLessThanOrEqual(sides(scene, "steps/n#label").top)
      }))
  }

  it.effect("an activation says whose begins or ends, and where numbers start says nothing", () =>
    Effect.gen(function*() {
      const { problems, scene } = yield* draw([
        { type: "autonumber" },
        { type: "activate", participant: "a" },
        say("a", "b", {
          id: "m"
        }),
        { type: "deactivate", participant: "a" }
      ])
      expect([words(scene, "steps/#1#label"), words(scene, "steps/#3#label")]).toEqual([
        "activate Ann",
        "deactivate Ann"
      ])
      expect(sides(scene, "steps/#3#label").top).toBeGreaterThan(sides(scene, "steps/m#sender").bottom)
      expect(told(problems)).toEqual([])
    }))

  it.effect("each stands under the one before", () =>
    Effect.gen(function*() {
      const { scene } = yield* draw([
        say("a", "b", { id: "m", text: "one" }),
        { type: "note", id: "n", side: "over", at: "a", text: "hm" },
        say("b", "a", { id: "o", text: "two" })
      ])
      expect(sides(scene, "steps/n#box").top).toBeGreaterThan(sides(scene, "steps/m#label").bottom)
      expect(sides(scene, "steps/o#sender").top).toBeGreaterThan(sides(scene, "steps/n#box").bottom)
    }))
})

layer(Testing.TestTextMetrics.layer())("a block in the list", (it) => {
  it.effect("is a band round its rows, further in at each depth, and what follows it is back at the left", () =>
    Effect.gen(function*() {
      const { scene } = yield* draw([
        say("a", "b", { id: "before", text: "x" }),
        { type: "loop", id: "l", label: "each" },
        say("a", "b", { id: "in", text: "x", in: "l" }),
        { type: "opt", id: "o", label: "maybe", in: "l" },
        say("a", "b", { id: "deep", text: "x", in: "o" }),
        say("a", "b", { id: "after", text: "x" })
      ])
      const left = (id: string) => sides(scene, `steps/${id}#label`).left
      expect([left("in") - left("before"), left("deep") - left("in")]).toEqual([
        expect.closeTo(left("deep") - left("in"), 6),
        expect.closeTo(left("in") - left("before"), 6)
      ])
      expect(left("in")).toBeGreaterThan(left("before"))
      expect(left("after")).toBeCloseTo(left("before"), 6)
      const outer = sides(scene, "steps/l")
      const inner = sides(scene, "steps/o")
      const held = ({ bottom, top }: { readonly top: number; readonly bottom: number }) =>
        Array.filter(["before", "in", "deep", "after"], (id) => {
          const row = sides(scene, `steps/${id}#label`)
          return row.top > top && row.bottom < bottom
        })
      expect([held(outer), held(inner)]).toEqual([["in", "deep"], ["deep"]])
      expect(inner.left).toBeGreaterThan(outer.left)
      expect(inner.right).toBeLessThan(outer.right)
      expect([words(scene, "steps/l#tag#label"), words(scene, "steps/l#label")]).toEqual(["loop", "each"])
    }))

  it.effect("has a line across it at a branch, over the branch's words", () =>
    Effect.gen(function*() {
      const { scene } = yield* draw([
        { type: "alt", id: "x", label: "yes" },
        say("a", "b", { id: "one", text: "x", in: "x" }),
        { type: "else", id: "no", label: "no", in: "x" },
        say("a", "b", { id: "two", text: "x", in: "x" })
      ])
      const band = sides(scene, "steps/x")
      const cut = sides(scene, "steps/no")
      expect([cut.left, cut.right]).toEqual([expect.closeTo(band.left, 6), expect.closeTo(band.right, 6)])
      expect(cut.top).toBeGreaterThan(sides(scene, "steps/one#label").bottom)
      expect(cut.top).toBeLessThan(sides(scene, "steps/no#label").top)
      expect(sides(scene, "steps/two#sender").top).toBeGreaterThan(sides(scene, "steps/no#label").bottom)
    }))

  it.effect("that is only a colour has a band and no words", () =>
    Effect.gen(function*() {
      const { scene } = yield* draw([{ type: "rect", id: "r", color: "#ff0000" }, say("a", "b", { id: "m", in: "r" })])
      expect([has(scene, "steps/r"), has(scene, "steps/r#tag"), has(scene, "steps/r#label")]).toEqual([
        true,
        false,
        false
      ])
    }))
})

layer(Testing.TestTextMetrics.layer())("who takes part, over the list", (it) => {
  it.effect("are named in order, a box's name once before those in it who stand together", () =>
    Effect.gen(function*() {
      const participants = [{ id: "a", label: "Ann" }, { id: "b", box: "q" }, { id: "c", box: "q" }]
      const { scene } = yield* draw([say("a", "b", { id: "m" })], { participants, boxes: [{ id: "q", label: "Team" }] })
      const row = Array.map(
        ["participants/a#box", "boxes/q#label", "participants/b#box", "participants/c#box"],
        (id) => sides(scene, id)
      )
      Array.forEach(Array.zip(row, Array.drop(row, 1)), ([one, next]) => expect(one.right).toBeLessThan(next.left))
      expect([words(scene, "participants/a#label"), words(scene, "boxes/q#label")]).toEqual(["Ann", "Team"])
      expect(sides(scene, "steps/m#sender").top).toBeGreaterThan(sides(scene, "participants/c#box").bottom)
    }))

  it.effect("a box with no name has none to say", () =>
    Effect.gen(function*() {
      const participants = [{ id: "a", box: "q" }, { id: "b", box: "q" }]
      const { problems, scene } = yield* draw([], { participants, boxes: [{ id: "q" }] })
      expect(has(scene, "boxes/q#label")).toBe(false)
      expect(told(problems)).toEqual([])
    }))
})

layer(Testing.TestTextMetrics.layer())("what the list does not draw", (it) => {
  const cases: ReadonlyArray<readonly [name: string, steps: ReadonlyArray<Step>, more: Partial<Sequence>, at: string]> =
    [
      ["where a message meets the outside", [say("a", "b"), say("a", "b", { connect: "sender" })], {}, "/steps"],
      ["the feet", [say("a", "b")], { options: { mirror: true } }, "/options/mirror"],
      ["a branch in no block", [{ type: "else", in: "gone" }], {}, "/steps/#0"]
    ]
  for (const [name, steps, more, at] of cases) {
    it.effect(`is said, once: ${name}`, () =>
      Effect.gen(function*() {
        expect(told((yield* draw(steps, more)).problems)).toEqual([["omitted", at]])
      }))
  }

  it.effect("is nothing in a sequence with none of these", () =>
    Effect.gen(function*() {
      expect(told((yield* draw([say("a", "b")], { options: { mirror: false } })).problems)).toEqual([])
    }))
})
