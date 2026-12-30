/**
 * A packet's bits: how Mermaid writes them, where each field starts and ends, and how a row's end cuts a field in two.
 * A row of `n` bits is `n` widths of a bit, so a place in a row is worked out from the bits before it.
 */
import * as Diagram from "@effect-diagram/core/Diagram"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Testing from "@effect-diagram/testing/testing/text"
import { Packet } from "@effect-diagram/types/types/packet"
import { mermaid } from "@effect-diagram/types/types/packet/mermaid"
import { describe, expect, it, layer } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as String from "effect/String"
import { isRect, isText } from "./tags.ts"
import * as TestDiagram from "./TestDiagram.ts"

const td = new TestDiagram.Asserts(Packet, mermaid)
const read = td.reading().all
const write = td.writing().succeed
const { box, lines } = TestDiagram.Asserts
/** Fields of so many bits each, named A, B, C, … */
const of = (bits: ReadonlyArray<number>, more: Partial<Packet> = {}): Packet => ({
  ...more,
  fields: Array.map(bits, (n, i) => {
    const id = "ABCDEFGH"[i] ?? ""
    return { id, label: id, bits: n }
  })
})

describe("a field in Mermaid's packet", () => {
  const cases: ReadonlyArray<
    readonly [name: string, text: ReadonlyArray<string>, bits: ReadonlyArray<number>, written?: ReadonlyArray<string>]
  > = [
    ["from a bit to a bit", ["0-15: \"A\""], [16]],
    ["of one bit", ["0: \"A\"", "1: \"B\""], [1, 1]],
    ["from a bit to itself", ["0-0: \"A\""], [1], ["0: \"A\""]],
    ["after the one before it", ["0-3: \"A\"", "4: \"B\"", "5-31: \"C\""], [4, 1, 27]],
    ["of so many bits more", ["+8: \"A\"", "+1: \"B\"", "+3: \"C\""], [8, 1, 3], [
      "0-7: \"A\"",
      "8: \"B\"",
      "9-11: \"C\""
    ]],
    ["written both ways", ["0-7: \"A\"", "+4: \"B\"", "12-13: \"C\""], [8, 4, 2], [
      "0-7: \"A\"",
      "8-11: \"B\"",
      "12-13: \"C\""
    ]]
  ]
  for (const [name, text, bits, written = text] of cases) {
    it(name, () => {
      expect(read(`packet\n${Array.join(text, "\n")}`)).toEqual({ model: of(bits), problems: [] })
      const got = write(of(bits))
      expect([lines(got.text), got.problems]).toEqual([["packet", ...written], []])
    })
  }

  const wrong: ReadonlyArray<readonly [line: string, says: string]> = [
    ["9-8: \"B\"", "the field 9-8 ends before it starts"],
    ["9-12: \"B\"", "the field 9-12 does not start where the one before it ends, at bit 8"],
    ["7: \"B\"", "the field 7 does not start where the one before it ends, at bit 8"]
  ]
  for (const [line, says] of wrong) {
    it(`${line} after bit 7 is an error at its line`, () => {
      const { model, problems } = read(`packet-beta\n0-7: "A"\n${line}`)
      expect(model).toBe(undefined)
      expect(Array.map(problems, (p) => [p.code, p.span?.line, p.message])).toEqual([["syntax", 3, `line 3: ${says}`]])
    })
  }

  it("two of one name have two ids", () => {
    const { model } = read("packet\n0: \"Source Port\"\n1: \"Source Port\"")
    expect(Array.map(model?.fields ?? [], (f) => f.label)).toEqual(["Source Port", "Source Port"])
    expect(new Set(Array.map(model?.fields ?? [], (f) => f.id)).size).toBe(2)
  })

  const keys: ReadonlyArray<readonly [key: string, more: Partial<Packet>]> = [
    ["bitsPerRow: 16", { bitsPerRow: 16 }],
    ["bitWidth: 20", { bitWidth: 20 }],
    ["showBits: false", { showBits: false }],
    ["bitOrder: descending", { bitOrder: "descending" }]
  ]
  for (const [key, more] of keys) {
    it(`the config's ${key} is read, and written again`, () => {
      const text = `---\nconfig:\n  packet:\n    ${key}\n---\npacket\n0-7: "A"`
      expect(read(text)).toEqual({ model: of([8], more), problems: [] })
      expect(read(write(of([8], more)).text)).toEqual({ model: of([8], more), problems: [] })
    })
  }
})

describe("how long a packet may be", () => {
  const errors = (model: Packet) => Array.filter(Diagram.problems(Packet, model), (p) => p.severity === "error")

  it("10,000 rows are the most, of 32 bits when it says nothing, and of its own otherwise", () => {
    // 10,000 rows of 32 bits are 320,000 bits; of 2 bits, 20,000.
    expect(errors(of([320_000]))).toEqual([])
    expect(errors(of([320_000, 1]))).toHaveLength(1)
    expect(errors(of([19_999, 1], { bitsPerRow: 2 }))).toEqual([])
    expect(errors(of([20_000, 1], { bitsPerRow: 2 }))[0]?.message).toContain("the packet takes more than 10000 rows")
  })
})

describe("a packet's alt text", () => {
  it("says each field's bits, and how wide a row is", () => {
    expect(Diagram.describe(Packet, of([4, 1, 12], { title: "Head" }))).toBe(
      "Head: a packet of 3 fields and 17 bits, in rows of 32.\n- A: bits 0-3\n- B: bits 4\n- C: bits 5-16"
    )
    expect(Diagram.describe(Packet, of([1], { bitsPerRow: 8 }))).toBe(
      "A packet of 1 field and 1 bit, in rows of 8.\n- A: bits 0"
    )
  })
})

const draw = (model: Packet, width = 1440) =>
  Effect.map(td.drawing().succeedEffect(model, { width }), ({ scene }) => scene)
/** A field's pieces, top down: each its left, its width and its top. */
const pieces = (scene: Scene.Scene, id: string) =>
  Array.flatMap(scene.marks, (m) => (isRect(m) && m.part === `fields/${id}` ? [box(scene, m.id)] : []))
/** The bit numbers written over the fields, each with where its middle is. */
const numbers = (scene: Scene.Scene) =>
  Array.flatMap(
    scene.marks,
    (m) =>
      isText(m) && String.includes("#bit-")(m.id)
        ? [[Array.join(m.lines, ""), box(scene, m.id).x + box(scene, m.id).width / 2] as const]
        : []
  )

layer(Testing.TestTextMetrics.layer())("a packet's grid", (it) => {
  it.effect("each field is as wide as its bits, and starts where the bits before it end", () =>
    Effect.gen(function*() {
      const scene = yield* draw(of([8, 4, 4], { bitsPerRow: 16 }))
      const [a, b, c] = Array.map(["A", "B", "C"], (id) => pieces(scene, id)[0])
      if (a === undefined || b === undefined || c === undefined) return expect.fail("a field is missing")
      // The gap between two fields is the same everywhere, so b's start less a's is a's 8 bits, and c's less b's is 4.
      expect((b.x - a.x) / (c.x - b.x)).toBeCloseTo(2, 6)
      expect(b.width).toBeCloseTo(c.width, 6)
      expect([a.y, b.y]).toEqual([expect.closeTo(c.y, 6), expect.closeTo(c.y, 6)])
      expect(a.x + a.width).toBeLessThan(b.x)
    }))

  it.effect("a field past a row's end goes on at the start of the next, as often as it must, named once", () =>
    Effect.gen(function*() {
      // Rows of 8: A has bits 0 to 5; B has 6 and 7, all of the second row, and 16 to 17 of the third.
      const scene = yield* draw(of([6, 12], { bitsPerRow: 8 }))
      const [a] = pieces(scene, "A")
      const [one, two, three, ...more] = pieces(scene, "B")
      if (!a || !one || !two || !three) return expect.fail("a piece is missing")
      expect(more).toEqual([])
      expect([two.x, three.x]).toEqual([expect.closeTo(a.x, 6), expect.closeTo(a.x, 6)])
      expect(two.x + two.width).toBeCloseTo(one.x + one.width, 6)
      expect(three.width).toBeCloseTo(one.width, 6)
      expect([one.y < two.y, two.y < three.y]).toEqual([true, true])
    }))

  it.effect("its rows run from the right when the bits descend", () =>
    Effect.gen(function*() {
      const up = yield* draw(of([6, 12], { bitsPerRow: 8 }))
      const down = yield* draw(of([6, 12], { bitsPerRow: 8, bitOrder: "descending" }))
      const right = Array.reduce(pieces(up, "B"), -Infinity, (most, p) => Math.max(most, p.x + p.width))
      const left = Array.reduce(pieces(up, "B"), Infinity, (least, p) => Math.min(least, p.x))
      const turned = Array.map(["A", "B"], (id) =>
        Array.map(pieces(up, id), (p) => [expect.closeTo(left + right - p.x - p.width, 6), expect.closeTo(p.width, 6)]))
      expect(Array.map(["A", "B"], (id) =>
        Array.map(pieces(down, id), (p) => [p.x, p.width]))).toEqual(turned)
    }))

  it.effect("the numbers over a row are each piece's first and last bit, or its one, left to right", () =>
    Effect.gen(function*() {
      const said = (scene: Scene.Scene) => Array.map(numbers(scene), ([n]) => n)
      expect(said(yield* draw(of([3, 1, 6], { bitsPerRow: 8 })))).toEqual(["0", "2", "3", "4", "7", "8", "9"])
      expect(said(yield* draw(of([3, 1, 4], { bitsPerRow: 8, bitOrder: "descending" })))).toEqual([
        "7",
        "4",
        "3",
        "2",
        "0"
      ])
      expect(said(yield* draw(of([3, 1], { showBits: false })))).toEqual([])
    }))

  it.effect("a bit is no wider than it is told to be", () =>
    Effect.gen(function*() {
      const at = (bitWidth?: number) =>
        Effect.map(draw(of([2, 2], bitWidth === undefined ? {} : { bitWidth })), (scene) => {
          const a = pieces(scene, "A")[0]
          const b = pieces(scene, "B")[0]
          return a && b ? (b.x - a.x) / 2 : 0
        })
      expect(yield* at()).toBeCloseTo(32, 6)
      expect(yield* at(20)).toBeCloseTo(20, 6)
    }))
})

layer(Testing.TestTextMetrics.layer())("a packet's list", (it) => {
  it.effect("each field is a line with its bits, over a bar at its place in a row, a bar to each row it is in", () =>
    Effect.gen(function*() {
      const scene = yield* draw(of([8, 40, 16]), 320)
      const words = Array.flatMap(
        scene.marks,
        (m) => isText(m) && /#(label|bits)$/.test(m.id) ? [Array.join(m.lines, " ")] : []
      )
      expect(words).toEqual(["A", "0-7", "B", "8-47", "C", "48-63"])
      const bar = (id: string) => box(scene, `fields/${id}`)
      const row = bar("A#row-1")
      const share = (id: string) => {
        const { width, x } = bar(id)
        return [(x - row.x) / row.width, width / row.width]
      }
      expect(Array.map(["A#bar-1", "B#bar-1", "B#bar-2", "C#bar-1"], share)).toEqual([
        [expect.closeTo(0, 6), expect.closeTo(1 / 4, 6)],
        [expect.closeTo(1 / 4, 6), expect.closeTo(3 / 4, 6)],
        [expect.closeTo(0, 6), expect.closeTo(1 / 2, 6)],
        [expect.closeTo(1 / 2, 6), expect.closeTo(1 / 2, 6)]
      ])
      expect(Array.some(scene.marks, (m) => m.id === "fields/C#bar-2")).toBe(false)
    }))
})
