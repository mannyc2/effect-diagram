import { describe, expect, it } from "@effect/vitest"
import { Result } from "effect"
import { Mark, Picture, Problem, Svg } from "effect-diagram"
import { Mermaid } from "effect-diagram/mermaid"
import { Venn } from "effect-diagram/types"
import { encoded } from "../harness.ts"

const read = (text: string) => {
  const result = Mermaid.Venn.decode(text)
  if (Result.isFailure(result)) throw new Error(result.failure.message)
  return result.success
}

describe("venn", () => {
  const model = read(
    'venn-beta\n  title Skills\n  set A["Alpha"]:20\n    text A1["React"]\n  set B["Beta"]:12\n  union A,B["AB"]:3\n    text AB1["OpenAPI"]\n  style A fill:#ff6b6b\n  style A,B color:#333\n'
  )

  it("reads sets, overlaps, texts and styles", () => {
    expect(model.title).toBe("Skills")
    expect(model.sets).toEqual([{ id: "A", label: "Alpha", size: 20 }, { id: "B", label: "Beta", size: 12 }])
    expect(model.overlaps).toEqual([{ sets: ["A", "B"], label: "AB", size: 3 }])
    expect(model.texts).toEqual([{ id: "A1", label: "React", in: ["A"] }, { id: "AB1", label: "OpenAPI", in: ["A", "B"] }])
    expect(model.styles).toEqual([{ on: ["A"], style: { fill: "#ff6b6b" } }, { on: ["A", "B"], style: { color: "#333" } }])
  })

  it("leaves a size out when the source does", () => {
    const bare = read("venn-beta\n  set A\n  set B\n  union A,B\n")
    expect(bare.sets).toEqual([{ id: "A" }, { id: "B" }])
    expect(bare.overlaps).toEqual([{ sets: ["A", "B"] }])
  })

  it("keeps the later of two statements about one set", () => {
    expect(read("venn-beta\n  set A:5\n  set A:7\n").sets).toEqual([{ id: "A", size: 7 }])
  })

  it("takes the quotes off a set's name wherever one is named: a union, a text and a style", () => {
    // Pele reads the same of this text: an overlap, a text and a style, each of A and `B b`.
    const quoted = read('venn-beta\n  text A,"B b" T1["both"]\n  set A\n  set "B b"\n  union A,"B b"\nstyle "B b",A fill:#f00\n')
    expect(quoted.overlaps).toEqual([{ sets: ["A", "B b"] }])
    expect(quoted.texts).toEqual([{ id: "T1", label: "both", in: ["A", "B b"] }])
    expect(quoted.styles).toEqual([{ on: ["A", "B b"], style: { fill: "#f00" } }])
  })

  /**
   * Each union the reader refuses, as the text's last line, with the words of the refusal and what on that line
   * it is about: the first set that isn't stated, or the union itself where it names one set.
   */
  const REFUSED: ReadonlyArray<readonly [what: string, lines: ReadonlyArray<string>, at: string]> = [
    ["unknown set identifier: Z", ["venn-beta", "  set A", "  set B", "  union A,Z"], "Z"],
    ["unknown set identifier: Y, Z", ["venn-beta", "  set A", "  union A, Y, Z"], "Y"],
    ["unknown set identifier: B b", ["venn-beta", "  set A", "  union A,\"B b\""], "\"B b\""],
    ["unknown set identifier: Z", ["---", "title: Skills", "---", "venn-beta", "  set A", "  %% the next line names a set that isn't stated", "  union Z,A"], "Z"],
    ["union requires multiple identifiers", ["venn-beta", "  set A", "  union A"], "union"]
  ]

  it.each(REFUSED)("says %s at the union's line, and at what it is about", (what, lines, at) => {
    const failed = Mermaid.Venn.decode(lines.join("\n"))
    const problem = Result.isFailure(failed) ? failed.failure.problems[0] : undefined
    const line = lines.at(-1) ?? ""
    // The union is the last line, and a column counts from 1.
    expect({ what: problem?.what, at: problem?.at }).toEqual({ what, at: { line: lines.length, column: line.indexOf(at) + 1, source: line } })
  })

  it("round-trips through Mermaid", () => {
    expect(read(encoded(Mermaid.Venn, model))).toEqual(model)
  })

  it("draws a circle for each set, in a series tone, with areas in proportion to the sizes", () => {
    const picture = Venn.type.draw(model)
    const circles = Picture.withRole(picture, "circle")
    expect(circles.map((mark) => mark.id)).toEqual(["set:A", "set:B"])
    expect(circles.map((mark) => mark.fill)).toEqual(["series-1", "series-2"])
    const radius = (index: number): number => {
      const shape = circles[index]?.shape
      return shape?.type === "ellipse" ? shape.rx : 0
    }
    expect((radius(0) / radius(1)) ** 2).toBeCloseTo(20 / 12, 5)
    expect(Picture.withRole(picture, "text").map((mark) => mark.id)).toEqual(["text:A1", "text:AB1"])
    expect(Picture.problems(picture)).toEqual([])
  })

  it("draws a style's colour as a style, and an overlap only when styled", () => {
    const picture = Venn.type.draw(model)
    expect(Picture.find(picture, "set:A")?.style?.["fill"]).toBe("#ff6b6b")
    expect(Picture.withRole(picture, "overlap").map((mark) => mark.id)).toEqual([])
    const styled = Venn.type.draw(read("venn-beta\n  set A\n  set B\n  union A,B[\"AB\"]\n  style A,B fill:#0f0\n"))
    expect(Picture.withRole(styled, "overlap").map((mark) => mark.id)).toEqual(["overlap:A+B"])
    expect(Svg.render(styled)).toContain("#0f0")
  })

  /** The circle drawn for a set: its centre and its radius. */
  const circleOf = (picture: Mark.Picture, id: string): Readonly<{ x: number; y: number; r: number }> => {
    const shape = Picture.find(picture, `set:${id}`)?.shape
    if (shape?.type !== "ellipse") throw new Error(`no circle for the set ${id}`)
    return { x: shape.cx, y: shape.cy, r: shape.rx }
  }

  it("places two circles so their overlap has the area asked", () => {
    const picture = Venn.type.draw({ sets: [{ id: "A", size: 20 }, { id: "B", size: 12 }], overlaps: [{ sets: ["A", "B"], size: 3 }] })
    const [a, b] = [circleOf(picture, "A"), circleOf(picture, "B")]
    // The area two circles share when their centres are d apart, in the drawing's pixels, and in sizes where A's
    // circle is 20 of them: a set's circle is as big as its size.
    const d = Math.hypot(b.x - a.x, b.y - a.y)
    const shared = a.r ** 2 * Math.acos((d ** 2 + a.r ** 2 - b.r ** 2) / (2 * d * a.r)) + b.r ** 2 * Math.acos((d ** 2 + b.r ** 2 - a.r ** 2) / (2 * d * b.r)) -
      Math.sqrt((-d + a.r + b.r) * (d + a.r - b.r) * (d - a.r + b.r) * (d + a.r + b.r)) / 2
    expect(shared / ((Math.PI * a.r ** 2) / 20)).toBeCloseTo(3, 4)
  })

  it("finds the region all three circles share", () => {
    const picture = Venn.type.draw({
      sets: [{ id: "A", size: 10 }, { id: "B", size: 10 }, { id: "C", size: 10 }],
      overlaps: [{ sets: ["A", "B"], size: 3 }, { sets: ["B", "C"], size: 3 }, { sets: ["A", "C"], size: 3 }, { sets: ["A", "B", "C"], size: 1, label: "All" }]
    })
    // The region's words are at its roomiest point, which is inside each of the three circles.
    const words = Picture.find(picture, "label:A+B+C")
    if (words === undefined) throw new Error("no words for the region of A, B and C")
    const box = Mark.bounds(words)
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2]
    expect(Math.min(...["A", "B", "C"].map((id) => circleOf(picture, id)).map((circle) => circle.r - Math.hypot(x - circle.x, y - circle.y)))).toBeGreaterThan(0)
  })

  it("says what it holds", () => {
    const text = Venn.type.describe?.(model) ?? ""
    expect(text).toContain("2 sets and 1 overlap")
    expect(text).toContain("| Alpha (A) | 20 |")
    expect(text).toContain("| A, B | AB | 3 |")
    expect(text).toContain("OpenAPI")
  })

  it("draws two texts named alike as two marks, the second numbered, each of its own text", () => {
    const model = Venn.make({ sets: ["A", "B"], texts: [{ id: "t", label: "One", in: ["A"] }, { id: "t", label: "Two", in: ["B"] }] })
    expect(Venn.type.check(model).map((problem) => [problem.code, problem.severity])).toEqual([["venn-duplicate-text", "warning"]])
    const texts = Venn.type.draw(model).marks.filter((mark) => mark.role === "text")
    expect(texts.map((mark) => [mark.id, mark.of])).toEqual([["text:t", ["texts", 0]], ["text:t#2", ["texts", 1]]])
  })

  it("reports an overlap of a set that doesn't exist, and a text with no place", () => {
    const codes = Venn.type.check(Venn.make({ sets: ["A"], overlaps: [{ sets: ["A", "Z"] }], texts: [{ id: "t", in: ["Q"] }] })).map((problem) => problem.code)
    expect(codes).toContain("venn-unknown-set")
    expect(codes).toContain("venn-text-sets")
  })

  it("changes a set an overlap names that isn't one, where it is written, to the nearest set the overlap doesn't name", () => {
    const changes = (model: Venn.Model, code: string) => Venn.type.check(model).flatMap((problem) => (problem.code === code ? [[problem.path, problem.change]] : []))
    const sets = [{ id: "Cats" }, { id: "Dogs" }, { id: "Cart" }]
    // Cats is named twice before it, so it is the third name written, and its change is there.
    expect(changes({ sets, overlaps: [{ sets: ["Cats", "Cats", "Dog"] }] }, "venn-unknown-set")).toEqual([["overlaps[0].sets[2]", Problem.set("overlaps[0].sets[2]", "Dogs")]])
    // "Cat" is one letter off "Cats" and "Cart", and the overlap names Cats already.
    expect(changes({ sets, overlaps: [{ sets: ["Cats", "Cat"] }] }, "venn-unknown-set")).toEqual([["overlaps[0].sets[1]", Problem.set("overlaps[0].sets[1]", "Cart")]])
  })

  it("changes a text's sets only where every name that isn't a set has a set near it, and the sets it gives are each named once", () => {
    const changes = (model: Venn.Model) => Venn.type.check(model).flatMap((problem) => (problem.code === "venn-text-sets" ? [problem.change] : []))
    const sets = [{ id: "Cats" }, { id: "Dogs" }]
    expect(changes({ sets, texts: [{ id: "t", in: ["Cat", "Dog"] }] })).toEqual([Problem.set("texts[0].in", ["Cats", "Dogs"])])
    expect(changes({ sets, texts: [{ id: "t", in: ["Cat", "warehouse"] }] })).toEqual([undefined])
    // Near only Cats, which the text names already.
    expect(changes({ sets, texts: [{ id: "t", in: ["Cats", "Cat"] }] })).toEqual([undefined])
    // Both nearest Cats, which would name it twice.
    expect(changes({ sets: [{ id: "Cats" }], texts: [{ id: "t", in: ["Cat", "Catz"] }] })).toEqual([undefined])
  })

  it("draws an empty diagram without a problem", () => {
    expect(Picture.problems(Venn.type.draw({ sets: [] }))).toEqual([])
  })
})
