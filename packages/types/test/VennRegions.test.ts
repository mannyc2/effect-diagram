/**
 * A Venn diagram's sets, overlaps, texts and styles: what each Mermaid line leaves in the model, how it is written
 * back, what a model is warned of, and how large its circles are for their sizes.
 */
import * as Diagram from "@effect-diagram/core/Diagram"
import * as Testing from "@effect-diagram/testing/testing/text"
import { Venn } from "@effect-diagram/types/types/venn"
import { mermaid } from "@effect-diagram/types/types/venn/mermaid"
import { describe, expect, it, layer } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import { isEllipse } from "./tags.ts"
import * as TestDiagram from "./TestDiagram.ts"

const td = new TestDiagram.Asserts(Venn, mermaid)
const read = td.reading().all
const write = td.writing().succeed
const { lines } = TestDiagram.Asserts
const ab = [{ id: "A" }, { id: "B" }]

describe("a line in Mermaid's venn-beta", () => {
  const cases: ReadonlyArray<
    readonly [name: string, text: ReadonlyArray<string>, model: Venn, written?: ReadonlyArray<string>]
  > = [
    ["a set", ["set A"], { sets: [{ id: "A" }] }],
    ["a set's name and size", ["set A[\"Alpha\"]:12"], { sets: [{ id: "A", label: "Alpha", size: 12 }] }],
    ["a set's size alone", ["set A:0.5"], { sets: [{ id: "A", size: 0.5 }] }],
    ["a set in quotes", ["set \"My set\""], { sets: [{ id: "My set" }] }],
    ["a name with no quotes", ["set A[Alpha one]"], { sets: [{ id: "A", label: "Alpha one" }] }, [
      "set A[\"Alpha one\"]"
    ]],
    ["an overlap, its sets in order", ["set A", "set B", "union B,A[\"Both\"]:3"], {
      sets: ab,
      overlaps: [{ sets: ["A", "B"], label: "Both", size: 3 }]
    }, ["set A", "set B", "union A, B[\"Both\"]:3"]],
    ["a text that names its set", ["set A", "text A one[\"Words\"]"], {
      sets: [{ id: "A" }],
      texts: [{ id: "one", in: ["A"], label: "Words" }]
    }],
    ["a text that names two", ["set A", "set B", "union A,B", "text B,A one"], {
      sets: ab,
      overlaps: [{ sets: ["A", "B"] }],
      texts: [{ id: "one", in: ["A", "B"] }]
    }, ["set A", "set B", "union A, B", "text A, B one"]],
    ["a style of a set", ["set A", "style A fill:#ff0000,stroke-width:2"], {
      sets: [{ id: "A" }],
      styles: [{ on: ["A"], style: { fill: "#ff0000", "stroke-width": "2" } }]
    }],
    ["a style of an overlap", ["set A", "set B", "union A,B", "style B,A color:rgb(1, 2, 3)"], {
      sets: ab,
      overlaps: [{ sets: ["A", "B"] }],
      styles: [{ on: ["A", "B"], style: { color: "rgb(1, 2, 3)" } }]
    }, ["set A", "set B", "union A, B", "style A, B color:rgb(1, 2, 3)"]]
  ]
  for (const [name, text, model, written = text] of cases) {
    it(`${name}: read as it says, and written so that it reads the same`, () => {
      expect(read(`venn-beta\n${Array.join(text, "\n")}`)).toEqual({ model, problems: [] })
      const got = write(model)
      expect([lines(got.text), got.problems]).toEqual([["venn-beta", ...written], []])
    })
  }

  it("a text indented under a set or an overlap is in the last of them", () => {
    const { model } = read("venn-beta\nset A\n  text one\nset B\n  text two\nunion A,B\n  text three\n  text four")
    expect(model?.texts).toEqual([
      { id: "one", in: ["A"] },
      { id: "two", in: ["B"] },
      { id: "three", in: ["A", "B"] },
      { id: "four", in: ["A", "B"] }
    ])
  })

  it("a set or an overlap said again stands in the first one's place, with only what the later says", () => {
    const { model } = read("venn-beta\nset A[\"One\"]:5\nset B\nset A:7\nunion A,B[\"x\"]\nunion B,A:2")
    expect(model?.sets).toEqual([{ id: "A", size: 7 }, { id: "B" }])
    expect(model?.overlaps).toEqual([{ sets: ["A", "B"], size: 2 }])
  })

  const wrong: ReadonlyArray<readonly [line: string, says: string]> = [
    ["union A", "a union names two or more sets"],
    ["union A,C,D", "a union names C, D, which no set is"],
    ["text one", "a text names its sets, or is indented under them"],
    ["style A fill", "expecting a key, a colon and a value, got fill"],
    ["style A fill:red, , stroke:blue", "expecting a key, a colon and a value"]
  ]
  for (const [line, says] of wrong) {
    it(`${line} is an error at its line`, () => {
      const { model, problems } = read(`venn-beta\nset A\nset B\n${line}`)
      expect(model).toBe(undefined)
      expect([problems[0]?.code, problems[0]?.span?.line]).toEqual(["syntax", 4])
      expect(problems[0]?.message).toContain(says)
    })
  }
})

describe("what a Venn diagram is warned of", () => {
  const found = (model: Venn) => Array.map(Diagram.problems(Venn, model), (p) => [p.code, p.severity, p.at])
  const cases: ReadonlyArray<readonly [name: string, model: Venn, at: ReadonlyArray<readonly [string, string]>]> = [
    ["no sets", { sets: [] }, [["venn/empty", "/sets"]]],
    ["a set of no size, or less", { sets: [{ id: "A", size: 0 }, { id: "B", size: -1 }, { id: "C", size: 0.1 }] }, [
      ["venn/size", "/sets/A/size"],
      ["venn/size", "/sets/B/size"]
    ]],
    ["an overlap of no size", { sets: ab, overlaps: [{ sets: ["A", "B"], size: 0 }] }, [[
      "venn/size",
      "/overlaps/#0/size"
    ]]],
    [
      "an overlap larger than its smallest set",
      { sets: [{ id: "A", size: 9 }, { id: "B", size: 4 }], overlaps: [{ sets: ["A", "B"], size: 5 }] },
      [["venn/big", "/overlaps/#0/size"]]
    ],
    [
      "none for one as large as that set",
      { sets: [{ id: "A", size: 9 }, { id: "B", size: 4 }], overlaps: [{ sets: ["A", "B"], size: 4 }] },
      []
    ],
    ["none for one that says no size: ten by its sets squared", {
      sets: [{ id: "A", size: 2.5 }, { id: "B" }],
      overlaps: [{ sets: ["A", "B"] }]
    }, []],
    ["that one over a smaller set", { sets: [{ id: "A", size: 2.4 }, { id: "B" }], overlaps: [{ sets: ["A", "B"] }] }, [
      ["venn/big", "/overlaps/#0/size"]
    ]],
    ["a style on nothing", {
      sets: ab,
      texts: [{ id: "t", in: ["A"] }],
      styles: [{ on: ["A"], style: {} }, { on: ["t"], style: {} }, { on: ["A", "B"], style: {} }, {
        on: ["C"],
        style: {}
      }]
    }, [["venn/style", "/styles/2/on"], ["venn/style", "/styles/3/on"]]],
    [
      "a style's colour that is none",
      { sets: ab, styles: [{ on: ["A"], style: { fill: "nocolour", stroke: "red" } }] },
      [
        ["venn/color", "/styles/0/style/fill"]
      ]
    ]
  ]
  for (const [name, model, at] of cases) {
    it(name, () => expect(found(model)).toEqual(Array.map(at, ([code, path]) => [code, "warning", path])))
  }

  it("an overlap too large is made as large as its smallest set by the fix", () => {
    const [problem] = Diagram.problems(Venn, {
      sets: [{ id: "A", size: 9 }, { id: "B", size: 4 }],
      overlaps: [{ sets: ["A", "B"], size: 5 }]
    })
    expect(problem?.fix).toEqual([expect.objectContaining({ path: "/overlaps/#0/size", value: 4 })])
  })
})

describe("a Venn diagram's alt text", () => {
  it("says each set and overlap with its size, 10 and its share when it says none, and where texts are", () => {
    const model: Venn = {
      title: "Pets",
      sets: [{ id: "A", label: "Cats", size: 12 }, { id: "B" }],
      overlaps: [{ sets: ["A", "B"] }, { sets: ["A", "B"], label: "Both", size: 1 }],
      texts: [{ id: "t", label: "Tom", in: ["A"] }, { id: "u", in: ["A", "B"] }]
    }
    // Two sets share 10 over 2 squared.
    expect(Diagram.describe(Venn, model)).toBe(
      "Pets: a Venn diagram of 2 sets and 2 overlaps: Cats (A) 12; B 10; A and B 2.5; A and B: Both 1; Tom in A; u in A and B."
    )
    expect(Diagram.describe(Venn, { sets: [{ id: "A" }] })).toBe("A Venn diagram of 1 set: A 10.")
  })
})

layer(Testing.TestTextMetrics.layer())("a Venn diagram's circles", (it) => {
  /** A set's own circle; its outline is another mark of the same part. */
  const circles = (model: Venn) =>
    Effect.map(
      td.drawing().succeedEffect(model, { width: 1440 }),
      ({ scene }) =>
        Array.flatMap(model.sets, ({ id }) =>
          Array.flatMap(scene.marks, (m) =>
            isEllipse(m) && m.id === `sets/${id}` ? [{ r: m.rx, x: m.cx, y: m.cy }] : []))
    )

  it.effect("have areas as their sizes are", () =>
    Effect.gen(function*() {
      const [a, b, c] = yield* circles({ sets: [{ id: "A", size: 40 }, { id: "B", size: 10 }, { id: "C" }] })
      // Four times the area is twice the radius; one that says no size has 10.
      expect((a?.r ?? 0) / (b?.r ?? 1)).toBeCloseTo(2, 6)
      expect(c?.r).toBeCloseTo(b?.r ?? 0, 6)
    }))

  it.effect("meet when they overlap, by as much as they share, and stand apart when they do not", () =>
    Effect.gen(function*() {
      /** The area two circles of one radius share at a distance: two caps of angle 2·acos(d / 2r). */
      const lens = (r: number, d: number) => {
        const half = Math.acos(d / (2 * r))
        return r * r * (2 * half - Math.sin(2 * half))
      }
      const [a, b] = yield* circles({ sets: ab, overlaps: [{ sets: ["A", "B"], size: 4 }] })
      if (!a || !b) return expect.fail("a circle is missing")
      const share = lens(a.r, Math.hypot(a.x - b.x, a.y - b.y)) / (Math.PI * a.r * a.r)
      expect(share).toBeCloseTo(0.4, 2)
      const [c, d] = yield* circles({ sets: ab })
      if (!c || !d) return expect.fail("a circle is missing")
      expect(Math.hypot(c.x - d.x, c.y - d.y)).toBeGreaterThanOrEqual(c.r + d.r - 1e-6)
    }))
})
