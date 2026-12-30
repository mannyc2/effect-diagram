/**
 * A sequence in lanes: where each step's line, head, number, bar, note and band stand against the lifelines and each
 * other, and what is said of a step that is not drawn. Places are compared with each other, never with pixel numbers.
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
import * as String from "effect/String"
import { isPath, isText } from "./tags.ts"
import * as TestDiagram from "./TestDiagram.ts"

const td = new TestDiagram.Asserts(Sequence, mermaid)
const draw = (model: Sequence, width?: number) => td.drawing().succeedEffect(model, { width })
const { box } = TestDiagram.Asserts
const mark = (scene: Scene.Scene, id: string) => Option.getOrUndefined(Array.findFirst(scene.marks, (m) => m.id === id))

type Step = Sequence["steps"][number]
type Message = Extract<Step, { readonly type: "message" }>
const abc = [{ id: "a" }, { id: "b" }, { id: "c" }]
const say = (from: string, to: string, more: Partial<Message> = {}): Message => ({ type: "message", from, to, ...more })
const of = (steps: ReadonlyArray<Step>, more: Partial<Sequence> = {}): Sequence => ({
  participants: abc,
  steps,
  ...more
})

/** Where a participant's lifeline is, across. */
const lineOf = (scene: Scene.Scene, id: string) => box(scene, `participants/${id}#line`).x
/** A box's sides and middles. */
const sides = (scene: Scene.Scene, id: string) => {
  const { height, width, x, y } = box(scene, id)
  return { left: x, right: x + width, top: y, bottom: y + height, across: x + width / 2, down: y + height / 2 }
}
const has = (scene: Scene.Scene, id: string) => mark(scene, id) !== undefined
/** The words of each text mark whose id ends so, in the order they are drawn. */
const wordsAt = (scene: Scene.Scene, end: string) =>
  Array.flatMap(scene.marks, (m) => (isText(m) && String.endsWith(end)(m.id) ? [Array.join(m.lines, " ")] : []))
const told = (problems: ReadonlyArray<Problem.Problem>) =>
  Array.map(Array.filter(problems, (p) => p.code !== "form-changed"), (p) => [p.code, p.at])

layer(Testing.TestTextMetrics.layer())("a message in lanes", (it) => {
  const heads: ReadonlyArray<readonly [name: string, more: Partial<Message>, head: boolean, tail: boolean]> = [
    ["at its receiver when it says nothing", {}, true, false],
    ["at its sender", { ends: "sender" }, false, true],
    ["at both ends", { ends: "both" }, true, true],
    ["at neither", { head: "none" }, false, false],
    ["at neither, whichever end it names", { head: "none", ends: "both" }, false, false]
  ]
  for (const [name, more, head, tail] of heads) {
    it.effect(`has its head ${name}, its tip on the lifeline there`, () =>
      Effect.gen(function*() {
        const { scene } = yield* draw(of([say("a", "b", { id: "m", ...more })]))
        expect([has(scene, "steps/m#head"), has(scene, "steps/m#tail")]).toEqual([head, tail])
        if (head) expect(sides(scene, "steps/m#head").right).toBeCloseTo(lineOf(scene, "b"), 6)
        else expect(sides(scene, "steps/m").right).toBeCloseTo(lineOf(scene, "b"), 6)
        if (tail) expect(sides(scene, "steps/m#tail").left).toBeCloseTo(lineOf(scene, "a"), 6)
        else expect(sides(scene, "steps/m").left).toBeCloseTo(lineOf(scene, "a"), 6)
      }))
  }

  it.effect("that goes left has its head's tip at the left, on the receiver's lifeline", () =>
    Effect.gen(function*() {
      const { scene } = yield* draw(of([say("c", "b", { id: "m" })]))
      expect(sides(scene, "steps/m#head").left).toBeCloseTo(lineOf(scene, "b"), 6)
      expect(sides(scene, "steps/m").right).toBeCloseTo(lineOf(scene, "c"), 6)
    }))

  it.effect("has a head of its kind: a cross of two strokes, a half on its side of the line, a filled one or not", () =>
    Effect.gen(function*() {
      const { scene } = yield* draw(of([
        say("a", "b", { id: "cross", head: "cross" }),
        say("a", "b", { id: "arrow" }),
        say("a", "b", { id: "async", head: "async" }),
        say("a", "b", { id: "half", head: "half" }),
        say("a", "b", { id: "low", head: "half", side: "bottom" }),
        say("a", "b", { id: "stick", head: "stick" }),
        say("a", "b", { id: "lowstick", head: "stick", side: "bottom" })
      ]))
      expect([has(scene, "steps/cross#head1"), has(scene, "steps/arrow#head1")]).toEqual([true, false])
      const filled = Array.map(["cross", "arrow", "async", "half", "stick"], (id) => {
        const fill = mark(scene, `steps/${id}#head`)?.paint?.fill
        return fill !== undefined && fill !== "none"
      })
      expect(filled).toEqual([false, true, false, true, false])
      // A line is flat, so its box's top is where it runs.
      for (const [upper, lower] of [["half", "low"], ["stick", "lowstick"]] as const) {
        const up = sides(scene, `steps/${upper}#head`)
        const down = sides(scene, `steps/${lower}#head`)
        expect([up.bottom, down.top]).toEqual([
          expect.closeTo(sides(scene, `steps/${upper}`).top, 6),
          expect.closeTo(sides(scene, `steps/${lower}`).top, 6)
        ])
        expect(up.top).toBeLessThan(up.bottom)
        expect(down.bottom).toBeGreaterThan(down.top)
      }
    }))

  it.effect("dotted is dashed, and a solid one is not", () =>
    Effect.gen(function*() {
      const { scene } = yield* draw(of([say("a", "b", { id: "m", line: "dotted" }), say("b", "a", { id: "n" })]))
      const dash = (id: string) => mark(scene, id)?.paint?.dash
      expect(dash("steps/n")).toBe(undefined)
      expect(dash("steps/m")).toHaveLength(2)
    }))

  const rings = [["sender", ["a"]], ["receiver", ["b"]], ["both", ["a", "b"]]] as const
  for (const [connect, at] of rings) {
    it.effect(`connected at ${connect} has a ring on that lifeline and no other`, () =>
      Effect.gen(function*() {
        const { scene } = yield* draw(of([say("a", "b", { id: "m", connect })]))
        const found = Array.map(
          Array.filter(["from", "to"], (end) => has(scene, `steps/m#${end}`)),
          (end) => sides(scene, `steps/m#${end}`).across
        )
        expect(found).toEqual(Array.map(at, (id) => expect.closeTo(lineOf(scene, id), 6)))
      }))
  }

  it.effect("to itself leaves its lifeline to the right and comes back to it lower down", () =>
    Effect.gen(function*() {
      const { scene } = yield* draw(of([say("b", "b", { id: "m", head: "none" })]))
      const m = mark(scene, "steps/m")
      const points = m !== undefined && isPath(m) ? (m.outline.contours[0]?.points ?? []) : []
      const x = lineOf(scene, "b")
      expect([points[0], points.at(-2)]).toEqual([expect.closeTo(x, 6), expect.closeTo(x, 6)])
      expect(points.at(-1)).toBeGreaterThan(points[1] ?? Infinity)
      const { left, right } = sides(scene, "steps/m")
      expect(left).toBeCloseTo(x, 6)
      expect(right).toBeLessThan(lineOf(scene, "c"))
    }))

  it.effect("comes under the one before it, its words over its line", () =>
    Effect.gen(function*() {
      const { scene } = yield* draw(
        of([say("a", "b", { id: "m", text: "one" }), say("b", "c", { id: "n", text: "two" })])
      )
      const m = sides(scene, "steps/m")
      const words = sides(scene, "steps/n#label")
      const n = sides(scene, "steps/n")
      expect(words.top).toBeGreaterThan(m.bottom)
      expect(words.bottom).toBeLessThan(n.top)
    }))

  it.effect("has its words at the left, in the middle or at the right between its lifelines", () =>
    Effect.gen(function*() {
      const rooms = yield* Effect.forEach(["left", "center", "right"] as const, (align) =>
        Effect.map(
          draw(of([say("c", "a", { id: "m", text: "short" })], { options: { align } })),
          ({ scene }) => {
            const { left, right } = sides(scene, "steps/m#label")
            return { before: left - lineOf(scene, "a"), after: lineOf(scene, "c") - right }
          }
        ), { concurrency: 1 })
      const [left, center, right] = rooms
      if (center === undefined || right === undefined) return expect.fail("a room is missing")
      expect(left.before).toBeLessThan(left.after)
      expect(center.before).toBeCloseTo(center.after, 6)
      expect(right).toEqual({ before: expect.closeTo(left.after, 6), after: expect.closeTo(left.before, 6) })
    }))

  it.effect("wraps wide only when it asks to", () =>
    Effect.gen(function*() {
      const text = Array.join(Array.makeBy(40, () => "word"), " ")
      const { scene } = yield* draw(
        of([say("a", "b", { id: "m", text }), say("a", "b", { id: "n", text, wrap: true })]),
        2400
      )
      expect(scene.fit.form).toBe("wide")
      const lines = (id: string) => {
        const m = mark(scene, id)
        return m !== undefined && isText(m) ? m.lines.length : 0
      }
      expect(lines("steps/m#label")).toBe(1)
      expect(lines("steps/n#label")).toBeGreaterThan(1)
    }))
})

layer(Testing.TestTextMetrics.layer())("a sequence's numbers", (it) => {
  const auto = (more: object = {}) => ({ type: "autonumber" as const, ...more })
  const ab = say("a", "b")
  const cases: ReadonlyArray<readonly [name: string, model: Sequence, numbers: ReadonlyArray<string>]> = [
    ["none without being asked for", of([ab, ab]), []],
    ["1, 2 for a diagram that is numbered", of([ab, ab], { options: { numbered: true } }), ["1", "2"]],
    ["only the messages after the step that starts them", of([ab, auto(), ab, ab]), ["2", "3"]],
    ["from a start, by a step", of([auto({ start: 10, step: 5 }), ab, ab]), ["10", "15"]],
    ["in tenths, with no rounding error", of([auto({ start: 1, step: 0.1 }), ab, ab, ab, ab]), [
      "1",
      "1.1",
      "1.2",
      "1.3"
    ]],
    [
      "none once they are off, and on again as if they had gone on",
      of([auto(), ab, auto({ off: true }), ab, auto(), ab]),
      ["1", "3"]
    ],
    ["not for a note", of([auto(), ab, { type: "note", side: "over", at: "a", text: "x" }, ab]), ["1", "2"]]
  ]
  for (const [name, model, numbers] of cases) {
    it.effect(name, () =>
      Effect.gen(function*() {
        const { scene } = yield* draw(model)
        expect(wordsAt(scene, "#number#label")).toEqual(numbers)
      }))
  }

  it.effect("a step that numbers nothing is said, and one that numbers a message is not", () =>
    Effect.gen(function*() {
      expect(told((yield* draw(of([ab, auto()]))).problems)).toEqual([["omitted", "/steps/#1"]])
      expect(told((yield* draw(of([auto(), ab]))).problems)).toEqual([])
    }))
})

layer(Testing.TestTextMetrics.layer())("an activation in lanes", (it) => {
  it.effect("runs from the message that begins it to the one that ends it, and lines stop at its near side", () =>
    Effect.gen(function*() {
      const { scene } = yield* draw(of([
        say("a", "b", { id: "in", activate: true }),
        say("b", "c", { id: "out", head: "none" }),
        say("b", "a", { id: "back", deactivate: true }),
        say("a", "b", { id: "late", head: "none" })
      ]))
      const bar = sides(scene, "participants/b#bar")
      expect(bar.across).toBeCloseTo(lineOf(scene, "b"), 6)
      expect(bar.top).toBeCloseTo(sides(scene, "steps/in").top, 6)
      expect(bar.bottom).toBeCloseTo(sides(scene, "steps/back").top, 6)
      expect(sides(scene, "steps/in#head").right).toBeCloseTo(bar.left, 6)
      expect(sides(scene, "steps/out").left).toBeCloseTo(bar.right, 6)
      expect(sides(scene, "steps/back").right).toBeCloseTo(bar.left, 6)
      expect(sides(scene, "steps/late").right).toBeCloseTo(lineOf(scene, "b"), 6)
      expect([has(scene, "participants/a#bar"), has(scene, "participants/c#bar")]).toEqual([false, false])
    }))

  it.effect("that a step begins right after a message starts where the message arrives, and stops its line", () =>
    Effect.gen(function*() {
      const steps: ReadonlyArray<Step> = [
        say("a", "b", { id: "in", head: "none" }),
        { type: "activate", participant: "b" },
        say("b", "a", { id: "back", head: "none" }),
        { type: "deactivate", participant: "b" }
      ]
      const { scene } = yield* draw(of(steps))
      const bar = sides(scene, "participants/b#bar")
      expect([bar.top, bar.bottom]).toEqual([
        expect.closeTo(sides(scene, "steps/in").top, 6),
        expect.closeTo(sides(scene, "steps/back").top, 6)
      ])
      expect(sides(scene, "steps/in").right).toBeCloseTo(bar.left, 6)
    }))

  it.effect("on another stands further right, begins later and ends first; one never ended runs to the lifeline's end", () =>
    Effect.gen(function*() {
      const { scene } = yield* draw(of([
        say("a", "b", { activate: true }),
        say("a", "b", { activate: true }),
        say("b", "a", { id: "one", deactivate: true }),
        say("a", "c")
      ]))
      const low = sides(scene, "participants/b#bar")
      const high = sides(scene, "participants/b#bar2")
      expect(high.left).toBeGreaterThan(low.left)
      expect(high.top).toBeGreaterThan(low.top)
      expect(high.bottom).toBeCloseTo(sides(scene, "steps/one").top, 6)
      expect(low.bottom).toBeCloseTo(sides(scene, "participants/b#line").bottom, 6)
    }))

  it.effect("that ends with none begun is said and draws nothing", () =>
    Effect.gen(function*() {
      const { problems, scene } = yield* draw(of([{ type: "deactivate", participant: "b" }, say("a", "b")]))
      expect(told(problems)).toEqual([["omitted", "/steps/#0"]])
      expect(has(scene, "participants/b#bar")).toBe(false)
    }))
})

layer(Testing.TestTextMetrics.layer())("a participant in lanes", (it) => {
  it.effect("made by a message has its head level with it, and the line stops at the head", () =>
    Effect.gen(function*() {
      const { scene } = yield* draw(of([say("a", "c"), say("a", "b", { id: "m", create: true, head: "none" })]))
      const head = sides(scene, "participants/b")
      const other = sides(scene, "participants/a")
      const m = sides(scene, "steps/m")
      expect(head.down).toBeCloseTo(m.top, 6)
      expect(head.top).toBeGreaterThan(other.bottom)
      expect(Math.abs(m.right - head.left)).toBeLessThan(2)
    }))

  const ends = [["sender", ["a"]], ["receiver", ["b"]], ["both", ["a", "b"]]] as const
  for (const [destroy, gone] of ends) {
    it.effect(`ended by a message, its ${destroy}, has a cross at its line's foot, over the others' feet`, () =>
      Effect.gen(function*() {
        const { scene } = yield* draw(of([say("a", "b", { destroy }), say("c", "c"), say("c", "c")]))
        const crossed = Array.filter(["a", "b", "c"], (id) => has(scene, `participants/${id}#end`))
        expect(crossed).toEqual(gone)
        for (const id of gone) {
          const { bottom } = sides(scene, `participants/${id}#line`)
          expect(sides(scene, `participants/${id}#end`).down).toBeCloseTo(bottom, 6)
          expect(bottom).toBeLessThan(sides(scene, "participants/c#line").bottom)
        }
      }))
  }

  it.effect("stands again at the foot when asked, under its lifeline, but not one that a message ended", () =>
    Effect.gen(function*() {
      const steps = [say("a", "b", { destroy: "receiver" }), say("a", "c")]
      const { scene } = yield* draw(of(steps, { options: { mirror: true } }))
      const head = sides(scene, "participants/a")
      const foot = sides(scene, "participants/a#foot")
      expect([foot.left, foot.right]).toEqual([expect.closeTo(head.left, 6), expect.closeTo(head.right, 6)])
      expect(foot.top).toBeCloseTo(sides(scene, "participants/a#line").bottom, 6)
      expect(has(scene, "participants/b#foot")).toBe(false)
      expect(has((yield* draw(of(steps))).scene, "participants/a#foot")).toBe(false)
    }))

  it.effect("is framed by its box with those next to it; one that stands apart is framed again, by itself", () =>
    Effect.gen(function*() {
      const participants = [{ id: "a", box: "q" }, { id: "b", box: "q" }, { id: "c" }, { id: "d", box: "q" }]
      const boxes = [{ id: "q", label: "Q" }]
      const { problems, scene } = yield* draw({ participants, boxes, steps: [say("a", "d")] })
      const one = sides(scene, "boxes/q")
      const two = sides(scene, "boxes/q#run3")
      expect(one.left).toBeLessThan(sides(scene, "participants/a").left)
      expect(one.right).toBeGreaterThan(sides(scene, "participants/b").right)
      expect(one.right).toBeLessThan(sides(scene, "participants/c").left)
      expect(two.left).toBeGreaterThan(sides(scene, "participants/c").right)
      expect(two.across).toBeCloseTo(lineOf(scene, "d"), 6)
      expect(sides(scene, "boxes/q#label").across).toBeCloseTo(one.across, 6)
      expect(one.bottom).toBeGreaterThan(sides(scene, "participants/a#line").bottom)
      expect(told(problems)).toEqual([])
    }))

  it.effect("in a box there is not, and a box with nobody in it, are said", () =>
    Effect.gen(function*() {
      const { problems, scene } = yield* draw({
        participants: [{ id: "a", box: "gone" }, { id: "b" }],
        boxes: [{ id: "empty" }],
        steps: []
      })
      expect(told(problems)).toEqual([["dangling-ref", "/participants/a/box"], ["omitted", "/boxes/empty"]])
      expect([has(scene, "participants/a"), has(scene, "boxes/empty")]).toEqual([true, false])
    }))

  it.effect("that only a note or an activation names is not unused", () =>
    Effect.gen(function*() {
      const steps: ReadonlyArray<Step> = [
        { type: "note", side: "over", at: "a", and: "b", text: "x" },
        { type: "activate", participant: "c" }
      ]
      const { problems } = yield* draw(of(steps, { options: { hideUnused: true } }))
      expect(told(problems)).toEqual([])
    }))
})

layer(Testing.TestTextMetrics.layer())("a note in lanes", (it) => {
  const note = (side: "left" | "right" | "over", at: string, and?: string): Step => ({
    type: "note",
    side,
    at,
    text: "hm",
    ...(and !== undefined && { and })
  })

  it.effect("stands left of its participant's line, right of it, or over it, in the middle", () =>
    Effect.gen(function*() {
      const { scene } = yield* draw(of([note("left", "b"), note("right", "b"), note("over", "b")]))
      const [left, right, over] = Array.map([0, 1, 2], (i) => sides(scene, `steps/#${i}`))
      const x = lineOf(scene, "b")
      expect(left?.right).toBeLessThan(x)
      expect(right?.left).toBeGreaterThan(x)
      expect(over?.across).toBeCloseTo(x, 6)
      expect(x - (left?.right ?? 0)).toBeCloseTo((right?.left ?? 0) - x, 6)
      expect(right?.top).toBeGreaterThan(left?.bottom ?? Infinity)
      expect(sides(scene, "steps/#0#label").across).toBeCloseTo(left?.across ?? 0, 6)
    }))

  it.effect("over two spans from the one to the other, whichever is named first", () =>
    Effect.gen(function*() {
      const { scene } = yield* draw(of([note("over", "a", "c"), note("over", "c", "a")]))
      const one = sides(scene, "steps/#0")
      const two = sides(scene, "steps/#1")
      expect(one.left).toBeLessThan(lineOf(scene, "a"))
      expect(one.right).toBeGreaterThan(lineOf(scene, "c"))
      expect(one.across).toBeCloseTo((lineOf(scene, "a") + lineOf(scene, "c")) / 2, 6)
      expect([two.left, two.right]).toEqual([expect.closeTo(one.left, 6), expect.closeTo(one.right, 6)])
    }))
})

layer(Testing.TestTextMetrics.layer())("a block in lanes", (it) => {
  const contains = (scene: Scene.Scene, band: string, id: string) => {
    const a = sides(scene, band)
    const b = sides(scene, id)
    return a.left <= b.left && a.right >= b.right && a.top <= b.top && a.bottom >= b.bottom
  }

  it.effect("frames its own steps, a block inside it with room to spare, and no step before or after", () =>
    Effect.gen(function*() {
      const { scene } = yield* draw(of([
        say("a", "b", { id: "before" }),
        { type: "loop", id: "l", label: "each" },
        say("a", "b", { id: "in", in: "l" }),
        { type: "opt", id: "o", label: "maybe", in: "l" },
        say("a", "b", { id: "deep", in: "o" }),
        say("b", "c", { id: "after" })
      ]))
      const held = (band: string) =>
        Array.filter(["before", "in", "deep", "after"], (id) => contains(scene, band, `steps/${id}`))
      expect(held("steps/l")).toEqual(["in", "deep"])
      expect(held("steps/o")).toEqual(["deep"])
      const outer = sides(scene, "steps/l")
      const inner = sides(scene, "steps/o")
      expect(outer.left).toBeLessThan(inner.left)
      expect(outer.right).toBeGreaterThan(inner.right)
      expect(outer.bottom).toBeGreaterThan(inner.bottom)
      // Only a and b take part in it, so it ends before c.
      expect(outer.right).toBeLessThan(lineOf(scene, "c"))
      expect([wordsAt(scene, "l#tag#label"), wordsAt(scene, "l#label")]).toEqual([["loop"], ["each"]])
      expect([contains(scene, "steps/l", "steps/l#tag"), contains(scene, "steps/l", "steps/l#label")]).toEqual([
        true,
        true
      ])
    }))

  for (const [form, width] of [["wide", 2400], ["narrow", 600]] as const) {
    it.effect(`with no step in it frames everybody, and its words, ${form}`, () =>
      Effect.gen(function*() {
        const label = Array.join(Array.makeBy(20, () => "condition"), " ")
        const { scene } = yield* draw(of([{ type: "break", id: "x", label }]), width)
        expect(scene.fit.form).toBe(form)
        const band = sides(scene, "steps/x")
        expect(band.left).toBeLessThan(lineOf(scene, "a"))
        expect(band.right).toBeGreaterThan(lineOf(scene, "c"))
        expect(contains(scene, "steps/x", "steps/x#label")).toBe(true)
      }))
  }

  it.effect("is cut by a line at each branch, from side to side, between the steps of its parts", () =>
    Effect.gen(function*() {
      const { scene } = yield* draw(of([
        { type: "alt", id: "x", label: "yes" },
        say("a", "b", { id: "one", in: "x" }),
        { type: "else", id: "no", label: "no", in: "x" },
        say("a", "b", { id: "two", in: "x" })
      ]))
      const band = sides(scene, "steps/x")
      const cut = sides(scene, "steps/no")
      expect([cut.left, cut.right]).toEqual([expect.closeTo(band.left, 6), expect.closeTo(band.right, 6)])
      expect(cut.top).toBeGreaterThan(sides(scene, "steps/one").bottom)
      expect(sides(scene, "steps/no#label").top).toBeGreaterThan(cut.bottom)
      expect(sides(scene, "steps/two").top).toBeGreaterThan(sides(scene, "steps/no#label").bottom)
    }))

  it.effect("that is only a colour has no words, and is filled with its own", () =>
    Effect.gen(function*() {
      const { scene } = yield* draw(of([
        { type: "rect", id: "r", color: "#ff0000" },
        say("a", "b", { id: "m", in: "r" }),
        { type: "rect", id: "s" }
      ]))
      expect([has(scene, "steps/r#tag"), has(scene, "steps/r#label")]).toEqual([false, false])
      const fill = (id: string) => mark(scene, id)?.paint?.fill
      expect(contains(scene, "steps/r", "steps/m")).toBe(true)
      expect(fill("steps/r")).not.toEqual(fill("steps/s"))
    }))

  it.effect("and steps with nobody to stand by are said, by what each lacks", () =>
    Effect.gen(function*() {
      const lost = yield* draw(of([say("a", "x"), say("y", "a"), { type: "activate", participant: "z" }, {
        type: "note",
        side: "over",
        at: "a",
        and: "w",
        text: "x"
      }, { type: "else", in: "gone" }]))
      expect(told(lost.problems)).toEqual([
        ["dangling-ref", "/steps/a->x/to"],
        ["dangling-ref", "/steps/y->a/from"],
        ["dangling-ref", "/steps/#2/participant"],
        ["dangling-ref", "/steps/#3/and"],
        ["omitted", "/steps/#4"]
      ])
      const nobody = yield* draw({ participants: [], steps: [{ type: "loop", id: "l" }] })
      expect(told(nobody.problems)).toEqual([["sequence/no-participants", "/participants"], ["omitted", "/steps/l"]])
    }))
})

layer(Testing.TestTextMetrics.layer())("a narrow sequence", (it) => {
  const text = "a long way to say that all of it is well and nothing at all is left to do about any of it"

  it.effect("wraps what does not fit, says so at its words, and keeps them in the room", () =>
    Effect.gen(function*() {
      const { problems, scene } = yield* draw({
        participants: [{ id: "a" }, { id: "b" }],
        steps: [say("a", "b", { id: "m", text }), say("b", "a", { id: "n", text: "ok" }), {
          type: "note",
          id: "o",
          side: "over",
          at: "a",
          text
        }]
      }, 390)
      expect(scene.fit.form).toBe("narrow")
      const wrapped = Array.filter(told(problems), ([code]) => code === "wrapped")
      expect(wrapped).toEqual([["wrapped", "/steps/m/text"], ["wrapped", "/steps/o/text"]])
      for (const id of ["steps/m#label", "steps/n#label", "steps/o"]) {
        expect(sides(scene, id).left, id).toBeGreaterThanOrEqual(0)
        expect(sides(scene, id).right, id).toBeLessThanOrEqual(scene.width)
      }
    }))

  it.effect("does not say so of words that asked to wrap", () =>
    Effect.gen(function*() {
      const participants = [{ id: "a" }, { id: "b" }]
      const { problems } = yield* draw({ participants, steps: [say("a", "b", { id: "m", text, wrap: true })] }, 390)
      expect(told(problems)).toEqual([])
    }))
})
