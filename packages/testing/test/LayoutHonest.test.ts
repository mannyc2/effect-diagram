/**
 * `layoutHonest`: every layout rule is honoured or reported, measured on the parts as drawn. The boxes honour no rule
 * and say so; a drawing that says nothing is held to where its boxes are, which the model says, so how far each is out
 * is worked out by hand.
 */
import type * as Problem from "@effect-diagram/doc/Problem"
import type * as Layout from "@effect-diagram/layout/Layout"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Testing from "@effect-diagram/testing/testing"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as String from "effect/String"
import { Boxes, boxesOf, type Fault, faulty, measured, type Model, options } from "./boxes.ts"

type Rules = ReadonlyArray<Layout.Rule>
type Node = Model["nodes"][number]
type Code = Problem.Problem["code"]

const isNudge = /*#__PURE__*/ Data.taggedEnum<Layout.Rule>().$is("Nudge")

const hasOwn = (model: Model) => (model.layout?.rules ?? []).length > 0
/** The scene without a word on its rules of a kind (any unless given). */
const hushed = (scene: Scene.Scene, tag = "") => ({
  ...scene,
  layout: Array.filter(scene.layout, (p) => !String.endsWith(tag)(p.message))
})

/** A drawing that says nothing of the rules its model has, and of those it is given besides that it honours none. */
const quietOfOwn: Fault = (scene, model) => (hasOwn(model) ? hushed(scene) : scene)

/** The law on the first box, 40 by 20 at (0, 0), so with its middle at (20, 10), and others, under rules of their own. */
const own = (others: ReadonlyArray<Node>, rules: Rules, more: Omit<Model, "nodes"> = {}, fault = quietOfOwn) =>
  Testing.layoutHonest(faulty(fault), { models: [{ nodes: [{ id: "a" }, ...others], ...more, layout: { rules } }] })

const said = (law: ReturnType<typeof own>) => Effect.map(Effect.flip(law), (broke) => broke.message)

describe("an Align that is not reported", () => {
  const align = (axis: "x" | "y", at?: "start" | "center" | "end", targets = ["a", "b"]): Rules => [
    { _tag: "Align", targets, axis, ...(at && { at }) }
  ]
  // The most that is let pass is 1 px, and a half more is told.
  const cases: ReadonlyArray<readonly [string, Rules, Node, Node]> = [
    ["middles, unless it says otherwise", align("y"), { id: "b", y: 5, height: 12 }, { id: "b", y: 5, height: 13 }],
    ["middles, where it says so", align("y", "center"), { id: "b", y: 5, height: 12 }, { id: "b", y: 5, height: 13 }],
    ["starts", align("y", "start"), { id: "b", y: 1, height: 50 }, { id: "b", y: 1.5, height: 17 }],
    ["ends", align("y", "end"), { id: "b", y: 5, height: 14 }, { id: "b", y: 5, height: 13.5 }],
    ["middles across", align("x"), { id: "b", x: 0, y: 70, width: 42 }, { id: "b", x: 0, y: 70, width: 43 }],
    ["ends across", align("x", "end"), { id: "b", x: 29, y: 70, width: 10 }, { id: "b", x: 28.5, y: 70, width: 10 }]
  ]
  for (const [name, rules, holds, breaks] of cases) {
    it.effect(`shares its parts' ${name}, to a px`, () =>
      measured(Effect.gen(function*() {
        yield* own([holds], rules)
        const [axis] = Array.map(rules, (r) => ("axis" in r ? r.axis : ""))
        expect(yield* said(own([breaks], rules))).toBe(`rule 0, Align on ${axis}, is 1.5 px out, not reported`)
      })))
  }

  it.effect("is measured from the first of all its parts to the last", () =>
    measured(Effect.gen(function*() {
      // Middles at 10, 13 and 8.
      const three = [{ id: "b", y: 3 }, { id: "c", height: 16 }]
      expect(yield* said(own(three, align("y", undefined, ["a", "b", "c"]))))
        .toBe("rule 0, Align on y, is 5.0 px out, not reported")
    })))

  it.effect("fails with the model it is on", () =>
    measured(Effect.gen(function*() {
      const model: Model = { nodes: [{ id: "a" }, { id: "b", y: 40 }], layout: { rules: align("y") } }
      const broke = yield* Effect.flip(Testing.layoutHonest(faulty(quietOfOwn), { models: [model] }))
      expect(broke.law).toBe("layoutHonest")
      expect(broke.counterexample).toEqual({ model })
    })))

  it.effect("leaves out a line, which the layout does not place", () =>
    // The line's own middle is at 32.5, between those of its ends at 10 and 55.
    measured(own([{ id: "b", y: 30, height: 50 }], align("y", undefined, ["a", "links/a->b"]), {
      links: [{ from: "a", to: "b" }]
    })))

  it.effect("goes by the points a type names, and leaves out a part it names none for", () => {
    const pointed: Fault = (scene, model, attempt) => ({
      ...quietOfOwn(scene, model, attempt),
      points: { "nodes/a": { x: 20, y: 40 }, "nodes/b": { x: 130, y: 41 } }
    })
    const others = [{ id: "b", y: 30 }, { id: "c", y: 90 }]
    return measured(Effect.gen(function*() {
      yield* own(others, align("y"), {}, pointed)
      yield* own(others, align("y", undefined, ["a", "c"]), {}, pointed)
      expect(yield* said(own(others, align("x"), {}, pointed)))
        .toBe("rule 0, Align on x, is 110.0 px out, not reported")
      // A box starts where it is drawn, wherever its point is.
      expect(yield* said(own(others, align("y", "start"), {}, pointed)))
        .toBe("rule 0, Align on y, is 30.0 px out, not reported")
    }))
  })
})

describe("a Gap that is not reported", () => {
  const gap = (from: string, to: string, axis: "x" | "y", min: number): Rules => [{ _tag: "Gap", from, to, axis, min }]

  it.effect("is as wide as it asks for between the middles, to a px", () =>
    measured(Effect.gen(function*() {
      // 60 wide from 89, its middle is at 119, 99 past the first's.
      yield* own([{ id: "b", x: 89, width: 60 }], gap("a", "b", "x", 100))
      expect(yield* said(own([{ id: "b", x: 88.5, width: 60 }], gap("a", "b", "x", 100))))
        .toBe("rule 0, Gap, is 98.5 px on x, under 100, not reported")
    })))

  it.effect("or between the starts, where that is more", () =>
    measured(Effect.gen(function*() {
      // 20 wide from 99, its middle is only 89 past the first's.
      yield* own([{ id: "b", x: 99, width: 20 }], gap("a", "b", "x", 100))
      expect(yield* said(own([{ id: "b", x: 98.5, width: 20 }], gap("a", "b", "x", 100))))
        .toBe("rule 0, Gap, is 98.5 px on x, under 100, not reported")
    })))

  it.effect("is measured from one part to the other, along its axis", () =>
    measured(Effect.gen(function*() {
      const lower = [{ id: "b", y: 50, height: 40 }]
      expect(yield* said(own(lower, gap("a", "nodes/b", "y", 62))))
        .toBe("rule 0, Gap, is 60.0 px on y, under 62, not reported")
      // Backwards the starts are 50 apart and the middles 60.
      expect(yield* said(own(lower, gap("nodes/b", "a", "y", 62))))
        .toBe("rule 0, Gap, is -50.0 px on y, under 62, not reported")
    })))
})

describe("Pins that are not reported", () => {
  /** The second box: its middle is at (130, 55), so 110 right of the first's and 45 under it. */
  const B: Node = { id: "b", x: 100, y: 30, width: 60, height: 50 }
  const pins = (x: number | undefined, y: number | undefined, form?: string): Rules => [
    { _tag: "Pin", part: "a", x: 0, y: 0 },
    { _tag: "Pin", part: "b", ...(x !== undefined && { x }), ...(y !== undefined && { y }), ...(form && { form }) }
  ]

  it.effect("keep the distance they ask for, to a px, wherever the drawing starts", () =>
    measured(Effect.gen(function*() {
      yield* own([B], pins(110, 45))
      yield* own([B], pins(109, 46))
      expect(yield* said(own([B], pins(108.5, 45)))).toBe("rule 1, Pin, is 1.5 px off on x, not reported")
      expect(yield* said(own([B], pins(110, 46.5)))).toBe("rule 1, Pin, is -1.5 px off on y, not reported")
    })))

  it.effect("hold on the one axis they name", () =>
    measured(Effect.gen(function*() {
      yield* own([B], pins(110, undefined))
      yield* own([B], pins(undefined, 45))
      expect(yield* said(own([B], pins(undefined, 40)))).toBe("rule 1, Pin, is 5.0 px off on y, not reported")
    })))

  it.effect("hold in the form they name alone", () =>
    measured(Effect.gen(function*() {
      yield* own([B], pins(10, 10, "rail"))
      expect(yield* said(own([B], pins(10, 45, "as-is")))).toBe("rule 1, Pin, is 100.0 px off on x, not reported")
    })))

  it.effect("are held against those in the same frame", () =>
    measured(Effect.gen(function*() {
      const groups = [{ id: "g" }, { id: "h" }]
      const framed = (a: string, b: string): Model => ({
        nodes: [{ id: "a", in: a }, { ...B, in: b }],
        groups,
        layout: { rules: pins(10, 45) }
      })
      yield* Testing.layoutHonest(faulty(quietOfOwn), { models: [framed("g", "h")] })
      const together = yield* Effect.flip(Testing.layoutHonest(faulty(quietOfOwn), { models: [framed("h", "h")] }))
      expect(together.message).toBe("rule 1, Pin, is 100.0 px off on x, not reported")
    })))
})

describe("a rule", () => {
  const LOW = [{ id: "b", y: 40 }]
  const align: Layout.Rule = { _tag: "Align", targets: ["a", "b"], axis: "y" }
  const spread: Layout.Rule = { _tag: "Distribute", targets: ["a", "b"], axis: "x" }

  it.effect("of a kind the law does not measure holds, and is counted among the others", () =>
    measured(Effect.gen(function*() {
      yield* own(LOW, [spread])
      expect(yield* said(own(LOW, [spread, align]))).toBe("rule 1, Align on y, is 40.0 px out, not reported")
    })))

  const reporting = (code: Code, at: string): Fault => (scene, model) =>
    hasOwn(model) ? { ...scene, layout: [{ code, severity: "warning", at, message: "not so" }] } : scene
  const reports: ReadonlyArray<readonly [string, Code, string]> = [
    ["unhonored", "unhonored", "/layout/rules/1"],
    ["unmet", "unmet", "/layout/rules/1"],
    ["in a clash", "clash", "/layout/rules/1"],
    ["against the flow", "pin-against-flow", "/layout/rules/1"],
    ["at one of its fields", "unmet", "/layout/rules/1/targets/0"]
  ]
  for (const [name, code, at] of reports) {
    it.effect(`holds where it is reported ${name}`, () => measured(own(LOW, [spread, align], {}, reporting(code, at))))
  }

  const elsewhere: ReadonlyArray<readonly [string, Code, string]> = [
    ["another rule is reported", "unhonored", "/layout/rules/0"],
    ["a rule whose number begins as its does is reported", "unhonored", "/layout/rules/10"],
    ["something else is said of it", "low-contrast", "/layout/rules/1"]
  ]
  for (const [name, code, at] of elsewhere) {
    it.effect(`does not hold where ${name}`, () =>
      measured(Effect.gen(function*() {
        expect(yield* said(own(LOW, [spread, align], {}, reporting(code, at))))
          .toBe("rule 1, Align on y, is 40.0 px out, not reported")
      })))
  }
})

describe("the rules the law gives a model", () => {
  /** A drawing that says nothing of one kind of the rules it is given. */
  const quietOf = (tag: string): Fault => (scene) => hushed(scene, tag)
  const given = (fault: Fault, model: Model) => Testing.layoutHonest(faulty(fault), { models: [model] })
  /** The first box and one 60 by 50 with its middle at a point: the law asks for pins (240, 200) apart, and a gap of 160. */
  const middleAt = (x: number, y: number, height = 50): Model => ({
    nodes: [{ id: "a" }, { id: "b", x: x - 30, y: y - height / 2, width: 60, height }]
  })
  const kinds: ReadonlyArray<readonly [string, Model, Model, string]> = [
    ["Pin", middleAt(260, 210), middleAt(130, 210), "rule 1, Pin, is -130.0 px off on x, not reported"],
    ["Pin", middleAt(260, 210), middleAt(260, 60), "rule 1, Pin, is -150.0 px off on y, not reported"],
    ["Align", middleAt(130, 11, 22), middleAt(130, 55), "rule 0, Align on y, is 45.0 px out, not reported"],
    ["Gap", middleAt(180, 55), middleAt(130, 55), "rule 0, Gap, is 110.0 px on x, under 160, not reported"]
  ]
  for (const [tag, holds, breaks, message] of kinds) {
    it.effect(`hold a drawing to a ${tag} it says nothing of: ${message}`, () =>
      measured(Effect.gen(function*() {
        yield* given(quietOf(tag), holds)
        const broke = yield* Effect.flip(given(quietOf(tag), breaks))
        expect(broke.message).toBe(message)
        const rules = tag === "Pin" ? [{ _tag: tag }, { _tag: tag }] : [{ _tag: tag }]
        expect(broke.counterexample).toMatchObject({ model: breaks, layout: { rules } })
      })))
  }

  it.effect("name the first two parts in one frame, and none where no two share one", () =>
    measured(Effect.gen(function*() {
      const asked: Array<unknown> = []
      const spying: Fault = (scene, _, attempt) => {
        for (const rule of attempt.settings.rules ?? []) asked.push("part" in rule ? rule.part : rule._tag)
        return scene
      }
      const groups = [{ id: "g" }]
      yield* given(spying, { nodes: [{ id: "a", in: "g" }, { id: "b" }], groups })
      expect(asked).toEqual([])
      yield* given(spying, { nodes: [{ id: "a", in: "g" }, { id: "b" }, { id: "c", in: "g" }], groups })
      expect(asked).toEqual(["nodes/a", "nodes/c", "Align", "Gap", "Nudge"])
    })))

  describe("a Nudge of the first box it says nothing of", () => {
    /** The boxes of a row of three, changed once the rules hold a nudge. */
    const nudged = (change: (scene: Scene.Scene) => Scene.Scene): Fault => (scene, _, attempt) =>
      Array.some(attempt.settings.rules ?? [], isNudge) ? hushed(change(scene)) : scene
    const ROW: Model = { nodes: [{ id: "a" }, { id: "b" }, { id: "c" }], links: [{ from: "a", to: "b" }] }
    const LEAVES = "rule 0, Nudge, leaves nodes/a where it was, not reported"
    const by = (dx: number, dy: number, parts: ReadonlyArray<string>, wider = 0) => (scene: Scene.Scene) =>
      Array.reduce(
        parts,
        scene,
        (at, part) => boxesOf(at, part, (b) => ({ x: b.x + dx, y: b.y + dy, width: b.width + wider }))
      )

    const holds: ReadonlyArray<readonly [string, (scene: Scene.Scene) => Scene.Scene]> = [
      ["it moves a px across", by(1, 0, ["nodes/a"])],
      ["it moves a px down", by(0, 1, ["nodes/a"])],
      ["every other box moves a px from it", by(-1, 0, ["nodes/b", "nodes/c"])],
      ["every other box moves a px slantwise", by(-0.7, 0.8, ["nodes/b", "nodes/c"])]
    ]
    for (const [name, change] of holds) {
      it.effect(`holds where ${name}`, () => measured(given(nudged(change), ROW)))
    }

    const breaks: ReadonlyArray<readonly [string, (scene: Scene.Scene) => Scene.Scene]> = [
      ["nothing moves", (scene) => scene],
      ["it moves by less than a px", by(0.9, 0.9, ["nodes/a"])],
      ["one of the others stays", by(5, 0, ["nodes/b"])],
      ["the others move by less than a px", by(0.6, 0.7, ["nodes/b", "nodes/c"])],
      ["the others change their size as they move", by(5, 0, ["nodes/b", "nodes/c"], 2)]
    ]
    for (const [name, change] of breaks) {
      it.effect(`fails where ${name}`, () =>
        measured(Effect.gen(function*() {
          expect((yield* Effect.flip(given(nudged(change), ROW))).message).toBe(LEAVES)
        })))
    }

    it.effect("counts neither its frame, its lines nor a legend among the others", () =>
      measured(Effect.gen(function*() {
        // Both other boxes move; the frame, the line and the legend stay where they were.
        const framed: Model = {
          nodes: [{ id: "a", in: "g" }, { id: "b" }, { id: "c", in: "g" }],
          links: [{ from: "a", to: "b" }],
          groups: [{ id: "g" }]
        }
        const still = { x: 0, y: 90, width: 9, height: 9 }
        const withKey = (role: Scene.Role): Fault => (scene, model, attempt) => {
          const next = nudged(by(0, 7, ["nodes/b", "nodes/c"]))(scene, model, attempt)
          return { ...next, marks: [...next.marks, { _tag: "Rect", id: "key", role, part: "keys/key", ...still }] }
        }
        yield* given(withKey("legend"), framed)
        // The same mark, were it no legend, is one of the others, and it stays.
        expect((yield* Effect.flip(given(withKey("node"), framed))).message).toBe(LEAVES)
      })))
  })
})

describe("layoutHonest", () => {
  it.effect("holds of a type that honours no rule and says so", () =>
    measured(Testing.layoutHonest(Boxes, { runs: 5 })))

  const alone = (model: Model) =>
    Testing.layoutHonest(faulty((scene) => scene, { guide: { ...options.guide, example: model } }), { runs: 0 })
  it.effect("fails where none of its models had a rule or two parts to give one, and holds where one did", () =>
    measured(Effect.gen(function*() {
      const broke = yield* Effect.flip(alone({ nodes: [{ id: "a" }] }))
      expect(broke.law).toBe("layoutHonest")
      expect(broke.message).toBe(
        "checked nothing: no model it drew has a rule, or two parts in one frame to give one: draw more (`runs`)"
      )
      yield* alone({ nodes: [{ id: "a" }, { id: "b" }] })
      yield* alone({ nodes: [{ id: "a" }], layout: { rules: [{ _tag: "Rank", targets: ["a"], rank: "first" }] } })
      // A model given is its caller's to choose.
      yield* Testing.layoutHonest(Boxes, { models: [{ nodes: [{ id: "a" }] }] })
    })))
})
