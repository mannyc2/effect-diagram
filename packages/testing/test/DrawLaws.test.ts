/**
 * The laws of a drawing, each on a type that keeps it and on one that breaks just it: a drawing is total (`drawTotal`),
 * it fits and loses nothing without a word (`fitSound`), and it is drawn the same from its own scene (`nearStill`).
 */
import type * as Part from "@effect-diagram/doc/Part"
import type * as Problem from "@effect-diagram/doc/Problem"
import * as Look from "@effect-diagram/scene/Look"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Testing from "@effect-diagram/testing/testing"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as String from "effect/String"
import { Boxes, boxesOf, eachMark, type Fault, faulty, measured, type Model } from "./boxes.ts"

/** One box and no words. */
const ONE: Model = { nodes: [{ id: "a" }] }
const TWO: Model = { nodes: [{ id: "a" }, { id: "b", x: 70, height: 30 }] }
const LABELLED: Model = { nodes: [{ id: "a", label: "Hi" }] }

/** What `drawTotal` says of `ONE` drawn with a fault. */
const total = (fault: Fault, options?: Testing.LawOptions) =>
  Effect.flip(Testing.drawTotal(faulty(fault), { models: [ONE], ...options }))

type Code = Problem.Problem["code"]

/** A scene that raises a problem of its own. */
const raising = (code: Code, severity: "error" | "warning" | "info", at: string): Fault => (scene) => ({
  ...scene,
  layout: [...scene.layout, { code, severity, at, message: "said so" }]
})
const throwIf =
  (when: Parameters<Fault> extends [unknown, ...infer A] ? (...args: A) => boolean : never): Fault =>
  (scene, model, attempt) => {
    if (when(model, attempt)) throw new RangeError("no ink")
    return scene
  }

describe("drawTotal", () => {
  it.effect("holds of a type that draws whatever it is given", () => measured(Testing.drawTotal(Boxes, { runs: 5 })))

  it.effect("fails where a drawing throws, saying what it threw", () =>
    measured(Effect.gen(function*() {
      const broke = yield* total(throwIf(() => true))
      expect(broke).toMatchObject({
        law: "drawTotal",
        message: "the boxes drawing threw: no ink",
        counterexample: { model: ONE, width: undefined }
      })
      // A model given is its caller's, so there is none to replay.
      expect(broke.replay).toBeUndefined()
    })))

  // Each width it draws a model at: the look's own, a phone's and a page's, or those given.
  const widths: ReadonlyArray<readonly [string, number, ReadonlyArray<number> | undefined]> = [
    ["a phone's width", 390, undefined],
    ["a page's width", 1440, undefined],
    ["the first width given", 500, [500, 700]],
    ["the last width given", 700, [500, 700]]
  ]
  for (const [name, width, given] of widths) {
    it.effect(`draws at ${name}`, () =>
      measured(Effect.gen(function*() {
        // Salvaged input is drawn at 390 too, so the fault is on the model as it was given.
        const broke = yield* total(throwIf((_, attempt) => attempt.width === width), { widths: given })
        expect(broke.counterexample).toEqual({ model: ONE, width })
      })))
  }

  it.effect("draws at no other width than those given", () =>
    measured(
      Testing.drawTotal(faulty(throwIf((_, attempt) => attempt.width === 1440)), { models: [ONE], widths: [500] })
    ))

  const codes: ReadonlyArray<readonly [string, Fault, string]> = [
    [
      "a code the type does not list",
      raising("boxes/odd", "info", "/nodes/a"),
      "boxes/odd at /nodes/a is no built-in code and not in boxes's codes"
    ],
    [
      "a code of its own at another severity, at the whole model",
      raising("boxes/known", "info", ""),
      "boxes/known at / is at info, not its code's warning: said so"
    ],
    [
      "a lost name that is not in a layout rule, as a warning",
      raising("dangling-ref", "warning", "/nodes/a/in"),
      "dangling-ref at /nodes/a/in is at warning, not its code's error: said so"
    ],
    [
      "a refusal to write, which a drawing never is",
      raising("unsupported", "error", "/nodes/a"),
      "unsupported at /nodes/a is at error, not its code's warning: said so"
    ]
  ]
  const known = { codes: [{ code: "boxes/known", severity: "warning", summary: "Known." }] } as const
  for (const [name, fault, message] of codes) {
    it.effect(`fails on ${name}`, () =>
      measured(Effect.gen(function*() {
        const broke = yield* Effect.flip(Testing.drawTotal(faulty(fault, known), { models: [ONE] }))
        expect(broke.message).toBe(message)
      })))
  }

  const allowed: ReadonlyArray<readonly [string, Fault]> = [
    ["a code it lists, at that code's severity", raising("boxes/known", "warning", "/nodes/a")],
    ["a built-in code at its severity", raising("omitted", "warning", "/nodes/a")],
    ["a lost name in a layout rule, as a warning", raising("dangling-ref", "warning", "/layout/rules/0/part")]
  ]
  for (const [name, fault] of allowed) {
    it.effect(`allows ${name}`, () => measured(Testing.drawTotal(faulty(fault, known), { models: [ONE] })))
  }

  // What it salvages and draws of TWO, by the ids drawn: each fault is seen on that input alone.
  const ids = (model: Model) => Array.join(Array.map(model.nodes, (n) => n.id), " ")
  const inputs: ReadonlyArray<readonly [string, Model, (model: Model) => boolean, unknown]> = [
    ["nothing at all", TWO, (m) => m.nodes.length === 0, null],
    ["a part twice", TWO, (m) => m.nodes.length === 3, { nodes: [...TWO.nodes, TWO.nodes[0]] }],
    ["a number for the first part", TWO, (m) => ids(m) === "b", { nodes: [42, TWO.nodes[1]] }],
    [
      "every name one that names nothing",
      LABELLED,
      (m) => m.nodes[0]?.label === "nowhere",
      { nodes: [{ id: "nowhere", label: "nowhere" }] }
    ],
    // Of three parts the first two are kept, the second of them half written: two of its three fields.
    [
      "a list half written",
      { nodes: [{ id: "a" }, { id: "b", x: 5, y: 6 }, { id: "c" }] },
      (m) => m.nodes.length === 2 && m.nodes[1]?.x === 5 && m.nodes[1].y === undefined,
      { nodes: [{ id: "a" }, { id: "b", x: 5 }] }
    ],
    // Cut off at the links: what stands before them is whole.
    [
      "a field cut off",
      { nodes: [{ id: "a" }], links: [] },
      (m) => m.nodes.length === 1 && m.links === undefined,
      { nodes: [{ id: "a" }] }
    ]
  ]
  for (const [name, model, when, input] of inputs) {
    it.effect(`draws what is salvaged of ${name}`, () =>
      measured(Effect.gen(function*() {
        const broke = yield* Effect.flip(Testing.drawTotal(faulty(throwIf(when)), { models: [model] }))
        expect(broke.message).toBe("the boxes drawing threw: no ink")
        expect(broke.counterexample).toMatchObject({ input })
      })))
  }

  it.effect("draws the parts whole in a quarter, a half and three quarters of the model's text", () =>
    measured(Effect.gen(function*() {
      // Seven parts of 11 characters after the first 10: 22 of its 88 characters hold one, 44 three and 66 five.
      const model: Model = { nodes: Array.map(["a", "b", "c", "d", "e", "f", "g"], (id) => ({ id })) }
      const text =
        "{\"nodes\":[{\"id\":\"a\"},{\"id\":\"b\"},{\"id\":\"c\"},{\"id\":\"d\"},{\"id\":\"e\"},{\"id\":\"f\"},{\"id\":\"g\"}]}"
      for (const [parts, cut] of [[1, 22], [3, 44], [5, 66]] as const) {
        const broke = yield* Effect.flip(
          Testing.drawTotal(faulty(throwIf((m) => m.nodes.length === parts)), { models: [model] })
        )
        expect(broke.counterexample).toEqual({ input: String.slice(0, cut)(text) })
        expect(broke.message).toBe("the boxes drawing threw: no ink")
      }
    })))
})

describe("fitSound", () => {
  const fit = (fault: Fault, model: Model, options?: Testing.LawOptions) =>
    Testing.fitSound(faulty(fault), { models: [model], ...options })

  it.effect("holds of a type that draws every part or says it does not", () =>
    measured(Testing.fitSound(Boxes, { runs: 5 })))

  it.effect("draws at 390 and 768 px, then every 80 px from 320 to 1440", () =>
    measured(Effect.gen(function*() {
      const drawn: Array<number | undefined> = []
      yield* fit((scene, _, attempt) => {
        drawn.push(attempt.width)
        return scene
      }, ONE)
      expect(drawn).toEqual([390, 768, 320, 400, 480, 560, 640, 720, 800, 880, 960, 1040, 1120, 1200, 1280, 1360, 1440])
    })))

  const without = (id: string): Fault => (scene) => eachMark(scene, (m) => (m.part === `nodes/${id}` ? undefined : m))

  it.effect("fails on a part that is not drawn and not told of, at the first width that shows it", () =>
    measured(Effect.gen(function*() {
      const broke = yield* Effect.flip(fit(without("b"), TWO))
      expect(broke).toMatchObject({
        law: "fitSound",
        message: "nodes/b is neither drawn nor reported omitted",
        counterexample: { model: TWO, width: 390 }
      })
      const only: Fault = (
        scene,
        model,
        attempt
      ) => (attempt.width === 700 ? without("a")(scene, model, attempt) : scene)
      const later = yield* Effect.flip(fit(only, TWO, { widths: [600, 700] }))
      expect(later.message).toBe("nodes/a is neither drawn nor reported omitted")
      expect(later.counterexample).toEqual({ model: TWO, width: 700 })
    })))

  const saying = (at: string, code: Code): Fault => (scene, model, attempt) =>
    raising(code, "warning", at)(without("b")(scene, model, attempt), model, attempt)
  it.effect("allows a part left out that is reported omitted", () => measured(fit(saying("/nodes/b", "omitted"), TWO)))
  const others: ReadonlyArray<readonly [string, string, Code]> = [
    ["another part", "/nodes/a", "omitted"],
    ["another code", "/nodes/b", "clash"]
  ]
  for (const [name, at, code] of others) {
    it.effect(`fails on a part left out where ${name} is reported`, () =>
      measured(Effect.gen(function*() {
        const broke = yield* Effect.flip(fit(saying(at, code), TWO))
        expect(broke.message).toBe("nodes/b is neither drawn nor reported omitted")
      })))
  }

  it.effect("counts a part shown among others by one mark", () =>
    measured(fit((scene) => ({
      ...scene,
      marks: [{ _tag: "Rect", id: "all", role: "node", parts: ["nodes/a", "nodes/b"], x: 0, y: 0, width: 9, height: 5 }]
    }), TWO)))

  it.effect("asks for no mark of a part the type leaves unmarked, or the caller expects none of", () =>
    measured(Effect.gen(function*() {
      const quiet = faulty(without("b"), { unmarked: (_, part) => part.id === "b" })
      yield* Testing.fitSound(quiet, { models: [TWO] })
      yield* fit(without("b"), TWO, { drawn: (part) => part.id !== "b" })
      const other = yield* Effect.flip(fit(without("b"), TWO, { drawn: (part) => part.id === "b" }))
      expect(other.message).toBe("nodes/b is neither drawn nor reported omitted")
    })))

  describe("with parts the model's own look hides", () => {
    const hiding = (when: Part.Select): Model => ({
      ...TWO,
      look: { rules: [{ when, set: { hidden: true } }] }
    })
    it.effect("asks for no mark of a part it hides", () => measured(fit(without("b"), hiding({ ids: ["b"] }))))

    it.effect("asks for the others", () =>
      measured(Effect.gen(function*() {
        const broke = yield* Effect.flip(fit(without("b"), hiding({ ids: ["a"] })))
        expect(broke.message).toBe("nodes/b is neither drawn nor reported omitted")
      })))

    it.effect("asks for no mark of a part whose marks it hides by their role", () =>
      measured(Testing.fitSound(Boxes, { models: [hiding({ ids: ["b"], role: "node" })] })))

    it.effect("asks for a part that has no such mark to hide, though the rule names it", () =>
      measured(Effect.gen(function*() {
        const broke = yield* Effect.flip(fit(without("b"), hiding({ ids: ["b"], role: "node" })))
        expect(broke.message).toBe("nodes/b is neither drawn nor reported omitted")
      })))
  })

  // The floor is 12 px, the model's own where it says one, and never under 11.
  const sized = (size: number): Fault => (scene) =>
    eachMark(scene, (m) => (Scene.isText(m) ? { ...m, font: { ...m.font, size } } : m))
  const own: Model = { ...LABELLED, look: { metrics: { minText: 14 } } }
  const small = { ...Look.standard, metrics: { ...Look.standard.metrics, minText: 4 } }
  const floors: ReadonlyArray<readonly [string, Model, Look.Look, number, number]> = [
    ["the look's 12 px", LABELLED, Look.standard, 12, 11.5],
    ["the model's own 14 px", own, Look.standard, 14, 13.5],
    ["11 px, however little the look asks for", LABELLED, small, 11, 10.5]
  ]
  for (const [name, model, look, floor, under] of floors) {
    it.effect(`holds text to ${name}`, () =>
      measured(Effect.gen(function*() {
        yield* fit(sized(floor), model, { look })
        const broke = yield* Effect.flip(fit(sized(under), model, { look }))
        expect(broke.message).toBe(`text at ${under} px, under ${floor}`)
        expect(broke.counterexample).toEqual({ model, width: 390 })
      })))
  }
})

describe("nearStill", () => {
  const still = (fault: Fault, options?: Testing.LawOptions) =>
    Testing.nearStill(faulty(fault), { models: [TWO], ...options })
  /** The second box 1 px lower each time it is drawn over its last drawing, at the widths `when` names. */
  const drifts = (when: (width: number | undefined) => boolean): Fault => (scene, _, attempt) =>
    attempt.previous !== undefined && when(attempt.width) ? boxesOf(scene, "nodes/b", (b) => ({ y: b.y + 1 })) : scene

  it.effect("holds of a type that draws a model the same each time", () =>
    measured(Testing.nearStill(Boxes, { runs: 5 })))

  it.effect("fails where a drawing moves from its own scene, naming the first mark that does", () =>
    measured(Effect.gen(function*() {
      const broke = yield* Effect.flip(still(drifts(() => true)))
      expect(broke).toMatchObject({
        law: "nearStill",
        message: "drawn again from its own scene, nodes/b changed",
        counterexample: { model: TWO, width: undefined }
      })
    })))

  it.effect("draws at 390 and 1440 px too, or at the widths given", () =>
    measured(Effect.gen(function*() {
      for (const [width, widths] of [[390, undefined], [1440, undefined], [600, [500, 600]]] as const) {
        const broke = yield* Effect.flip(still(drifts((w) => w === width), { widths }))
        expect(broke.counterexample).toEqual({ model: TWO, width })
      }
      yield* still(drifts((w) => w === 1440), { widths: [500, 600] })
    })))

  it.effect("fails where the scene alone changes", () =>
    measured(Effect.gen(function*() {
      const taller: Fault = (scene, _, attempt) =>
        attempt.previous === undefined ? scene : { ...scene, height: scene.height + 1 }
      expect((yield* Effect.flip(still(taller))).message).toBe("drawn again from its own scene, the scene changed")
    })))
})
