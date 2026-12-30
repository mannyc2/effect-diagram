/** `kit/Draw`'s words for a drawing's alt text: counts, lists, names, and the whole of what a type says. */
import * as Draw from "@effect-diagram/core/kit/Draw"
import { describe, expect, it } from "@effect/vitest"

describe("the words of kit/Draw", () => {
  it("counted takes the word for one with 1 alone", () => {
    expect([
      Draw.counted(0, "category", "categories"),
      Draw.counted(1, "category", "categories"),
      Draw.counted(2, "category", "categories")
    ]).toEqual(["0 categories", "1 category", "2 categories"])
  })

  it("listed puts commas between all but the last two", () => {
    expect([
      Draw.listed([]),
      Draw.listed(["a"]),
      Draw.listed(["a", "b"]),
      Draw.listed(["a", "b", "c", "d"])
    ]).toEqual(["", "a", "a and b", "a, b, c and d"])
  })

  it("namesOf is each part's label, else its id", () => {
    expect(Draw.namesOf([{ id: "a", label: "Ada" }, { id: "b" }, { id: "c", label: "" }])).toEqual(["Ada", "b", ""])
  })
})

describe("Draw.says", () => {
  const cases: ReadonlyArray<readonly [string, Draw.Says, string]> = [
    [
      "the title, the kind, the counts and the names",
      {
        title: "Plan",
        kind: "flowchart",
        counts: [[3, "step", "steps"], [2, "line", "lines"]],
        items: ["A", "B", "C"]
      },
      "Plan: a flowchart of 3 steps and 2 lines: A; B; C."
    ],
    ["the kind alone", { kind: "flowchart" }, "A flowchart."],
    ["no empty title", { title: "", kind: "flowchart" }, "A flowchart."],
    ["\"an\" before a vowel", { kind: "entity-relationship diagram" }, "An entity-relationship diagram."],
    ["\"an\" after a title too", { title: "Shop", kind: "ER diagram" }, "Shop: an ER diagram."],
    ["\"a\" before a u said as you", { kind: "use case diagram" }, "A use case diagram."],
    ["no \"of\" with no counts", { kind: "chart", counts: [] }, "A chart."],
    ["one count alone", { kind: "chart", counts: [[1, "bar", "bars"]] }, "A chart of 1 bar."],
    [
      "what the parts sit in",
      { kind: "timeline", counts: [[4, "period", "periods"]], within: [1, "section", "sections"] },
      "A timeline of 4 periods in 1 section."
    ],
    [
      "what else there is, right after",
      { kind: "chart", detail: ", from 1 to 9", items: ["A"] },
      "A chart, from 1 to 9: A."
    ],
    ["four names, and no more", { kind: "chart", items: ["A", "B", "C", "D"] }, "A chart: A; B; C; D."],
    [
      "how many names it leaves out past four",
      { kind: "chart", items: ["A", "B", "C", "D", "E"] },
      "A chart: A; B; C; D and 1 more."
    ],
    ["as many names as it is told", { kind: "chart", items: ["A", "B", "C"], most: 1 }, "A chart: A and 2 more."],
    [
      "every name when told so",
      { kind: "chart", items: ["A", "B", "C", "D", "E", "F"], most: Infinity },
      "A chart: A; B; C; D; E; F."
    ],
    ["no empty name, nor counts it", { kind: "chart", items: ["A", "", "B", ""], most: 1 }, "A chart: A and 1 more."],
    ["nothing after the kind where every name is empty", { kind: "chart", items: ["", ""] }, "A chart."],
    ["its lines under the rest", { kind: "chart", lines: ["- A: 1", "- B: 2"] }, "A chart.\n- A: 1\n- B: 2"]
  ]
  for (const [name, said, expected] of cases) {
    it(`says ${name}`, () => {
      expect(Draw.says(said)).toBe(expected)
    })
  }
})
