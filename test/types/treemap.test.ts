import { describe, expect, it } from "@effect/vitest"
import { Result } from "effect"
import { Picture } from "effect-diagram"
import { Mermaid } from "effect-diagram/mermaid"
import { Treemap } from "effect-diagram/types"
import { encoded } from "../harness.ts"

const read = (text: string) => {
  const result = Mermaid.Treemap.decode(text)
  if (Result.isFailure(result)) throw new Error(result.failure.message)
  return result.success
}

const sample = `treemap-beta
"Products"
    "Electronics"
        "Phones": 50
        "Computers": 30
    "Clothing":::warm
        "Men's": 40
"Other": 20:::warm
classDef warm fill:#f96,stroke:#333,color:#000;
`

describe("treemap", () => {
  const model = read(sample)

  it("reads a tree by its indentation", () => {
    expect(model.roots).toEqual([
      {
        name: "Products",
        children: [
          { name: "Electronics", children: [{ name: "Phones", value: 50 }, { name: "Computers", value: 30 }] },
          { name: "Clothing", class: "warm", children: [{ name: "Men's", value: 40 }] }
        ]
      },
      { name: "Other", value: 20, class: "warm" }
    ])
    expect(model.classes).toEqual({ warm: ["fill:#f96", "stroke:#333", "color:#000"] })
  })

  it("says the line it can't read", () => {
    const failed = Mermaid.Treemap.decode('treemap-beta\n"A"\n  "B": 1\n  oops\n')
    expect(Result.isFailure(failed) && failed.failure.problems[0]?.at?.line).toBe(4)
  })

  it("round-trips through Mermaid", () => {
    expect(read(encoded(Mermaid.Treemap, model))).toEqual(model)
    const rich = read("---\nconfig:\n  treemap:\n    valueFormat: '$.1%'\n    showValues: false\n    nodeWidth: 50\n---\ntreemap-beta\n  title Share\n  accTitle: Shares\n  \"A\": 0.4\n  \"B\": 0.6\n")
    expect(rich.width).toBe(500)
    expect(read(encoded(Mermaid.Treemap, rich))).toEqual(rich)
  })

  it("draws a rectangle for every part with a value, parents before their children", () => {
    const picture = Treemap.type.draw(model)
    expect(Picture.withRole(picture, "leaf").map((mark) => mark.id)).toEqual(expect.arrayContaining(["node:Products/Electronics/Phones", "node:Other"]))
    expect(Picture.withRole(picture, "leaf")).toHaveLength(4)
    expect(Picture.withRole(picture, "section").length).toBe(3)
    expect(Picture.problems(picture)).toEqual([])
  })

  it("gives each leaf an area in proportion to its value", () => {
    const picture = Treemap.type.draw(Treemap.make({ roots: [{ name: "a", value: 75 }, { name: "b", value: 25 }], width: 400, height: 400 }))
    const area = (id: string): number => {
      const shape = Picture.find(picture, id)?.shape
      return shape?.type === "box" ? shape.width * shape.height : 0
    }
    expect(area("node:a") / area("node:b")).toBeGreaterThan(2.6)
    expect(area("node:a") / area("node:b")).toBeLessThan(3.4)
  })

  it("tones a branch by its place among the top-level parts, and gives a class's style as an allowed style", () => {
    const picture = Treemap.type.draw(model)
    expect(Picture.find(picture, "node:Products/Electronics/Phones")?.fill).toBe("series-1")
    expect(Picture.find(picture, "node:Other")?.fill).toBe("series-2")
    expect(Picture.find(picture, "node:Other")?.style).toEqual({ fill: "#f96", stroke: "#333", color: "#000" })
  })

  it("is the same drawing for the same model, and narrows for room", () => {
    expect(Treemap.type.draw(model)).toEqual(Treemap.type.draw(model))
    expect(Treemap.type.draw(model, { room: 360 }).width).toBeLessThanOrEqual(360)
  })

  it("says every node's value and share", () => {
    const words = Treemap.type.describe(model)
    expect(words).toContain("| Products › Electronics › Phones | 50 | 36% |")
    expect(words).toContain("4 leaves")
  })

  describe("check", () => {
    it("finds a leaf with no number, a negative one, and warns of repeated names and an undefined class", () => {
      const found = Treemap.type.check({ roots: [{ name: "a", value: Number.NaN }, { name: "a", value: -1, class: "x" }, { name: "ok", value: 3 }] })
      expect(found.map((problem) => problem.code).sort()).toEqual(["treemap-class", "treemap-negative", "treemap-repeated", "treemap-value"])
    })
  })

  describe("a value's format", () => {
    /** The words a leaf of the value given shows under its name, written in the format given. */
    const shown = (valueFormat: string, value: number): string | undefined =>
      Picture.find(Treemap.type.draw({ roots: [{ name: "a", value }], valueFormat }), "node:a:value")?.words?.lines.map((line) => line.runs.map((run) => run.text).join("")).join("\n")

    it("writes the specifiers Mermaid documents", () => {
      expect(shown(",", 1234567)).toBe("1,234,567")
      expect(shown("$0,0", 700000)).toBe("$700,000")
      expect(shown("$.1%", 0.35)).toBe("$35.0%")
      expect(shown("nonsense!", 1200)).toBe("1,200")
    })
  })
})
