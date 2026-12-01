import { describe, expect, it } from "@effect/vitest"
import { Result } from "effect"
import { Mark, Picture, Svg } from "effect-diagram"
import { Mermaid } from "effect-diagram/mermaid"
import { Sankey } from "effect-diagram/types"
import { encoded } from "../harness.ts"

const read = (text: string) => {
  const result = Mermaid.Sankey.decode(text)
  if (Result.isFailure(result)) throw new Error(result.failure.message)
  return result.success
}

describe("sankey", () => {
  const model = read('sankey\n\n%% a comment\nCoal,Power,10\nGas,Power,"5.5"\nPower,"Homes, flats",12\nPower,Losses,3.5\n')

  it("reads flows, in order, with quoted names and comments", () => {
    expect(model.links).toEqual([
      { source: "Coal", target: "Power", value: 10 },
      { source: "Gas", target: "Power", value: 5.5 },
      { source: "Power", target: "Homes, flats", value: 12 },
      { source: "Power", target: "Losses", value: 3.5 }
    ])
    expect(Sankey.nodes(model)).toEqual(["Coal", "Power", "Gas", "Homes, flats", "Losses"])
  })

  it("reads the options of front matter", () => {
    const rich = read('---\nconfig:\n  sankey:\n    width: 500\n    showValues: false\n    prefix: "$"\n    labelStyle: outlined\n    nodeAlignment: left\n    linkColor: target\n    nodeColors:\n      Coal: "#111111"\n---\nsankey\nCoal,Power,1\n')
    expect(rich).toMatchObject({ width: 500, showValues: false, prefix: "$", outlined: true, alignment: "left", linkColor: "target", colors: { Coal: "#111111" } })
  })

  it("says where a bad row is", () => {
    const failed = Mermaid.Sankey.decode("sankey\n\nA,B,1\nC,D\n")
    expect(Result.isFailure(failed) && failed.failure.problems[0]?.at?.line).toBe(4)
    const odd = Mermaid.Sankey.decode("sankey\n\nA,B,x\n")
    expect(Result.isFailure(odd) && odd.failure.problems[0]?.at?.line).toBe(3)
  })

  it("round-trips through Mermaid", () => {
    const rich = read('---\nconfig:\n  sankey:\n    width: 500\n    prefix: "$"\n    labelStyle: outlined\n    nodeColors:\n      Coal: "#111111"\n---\nsankey\nCoal,"Power, ""big""",1.5\n')
    expect(read(encoded(Mermaid.Sankey, rich))).toEqual(rich)
    expect(read(encoded(Mermaid.Sankey, model))).toEqual(model)
  })

  it("draws a bar for each node and a band for each flow, as thick as the flow asks", () => {
    const picture = Sankey.type.draw(model)
    expect(Picture.withRole(picture, "node").map((mark) => mark.id)).toEqual(["node:Coal", "node:Power", "node:Gas", "node:Homes, flats", "node:Losses"])
    expect(Picture.withRole(picture, "flow")).toHaveLength(4)
    const height = (id: string): number => {
      const shape = Picture.find(picture, id)?.shape
      return shape?.type === "box" ? shape.height : 0
    }
    expect(height("node:Power") / height("node:Losses")).toBeCloseTo(15.5 / 3.5, 3)
    expect(Picture.find(picture, "node:Coal")?.fill).toBe("series-1")
    expect(Picture.problems(picture)).toEqual([])
  })

  it("writes each node's flow after its name", () => {
    const picture = Sankey.type.draw(model)
    expect(Picture.withRole(picture, "value").map((mark) => mark.words?.lines[0]?.runs[0]?.text)).toEqual(["10", "15.5", "5.5", "12", "3.5"])
    expect(Picture.withRole(Sankey.type.draw({ ...model, showValues: false }), "value")).toEqual([])
  })

  it("puts nodes in columns by distance from a source", () => {
    // D is a sink, which a justified chart puts in the last column.
    const picture = Sankey.type.draw(Sankey.make({ links: [["A", "B", 1], ["B", "C", 1], ["A", "D", 1]], alignment: "justify" }))
    const lefts = Picture.withRole(picture, "node").map((mark) => Mark.bounds(mark).x)
    const columns = [...new Set(lefts)].sort((a, b) => a - b)
    expect(lefts.map((left) => columns.indexOf(left))).toEqual([0, 1, 2, 2])
  })

  it("takes a node's colour from the model, through the allow-list", () => {
    const styled = Sankey.type.draw({ ...model, colors: { Coal: "#112233", Gas: "url(javascript:1)" } })
    expect(Picture.find(styled, "node:Coal")?.style?.["fill"]).toBe("#112233")
    expect(Picture.find(styled, "node:Gas")?.style).toBeUndefined()
    expect(Svg.render(styled)).toContain("#112233")
  })

  it("narrows to the room it has", () => {
    const narrow = Sankey.type.draw(model, { room: 360 })
    expect(narrow.width).toBeLessThan(Sankey.type.draw(model).width)
  })

  it("says what it holds", () => {
    const text = Sankey.type.describe?.(model) ?? ""
    expect(text).toContain("5 nodes and 4 flows")
    expect(text).toContain("| Power | 15.5 | 15.5 |")
    expect(text).toContain("| Power | Homes, flats | 12 |")
  })

  it("reports a loop, a negative flow and a bad colour, and still draws", () => {
    const bad = Sankey.make({ links: [["A", "B", 1], ["B", "A", 1], ["B", "C", -2]], colors: { A: "nope(" } })
    const codes = Sankey.type.check(bad).map((problem) => problem.code)
    expect(codes).toEqual(expect.arrayContaining(["sankey-cycle", "sankey-value", "sankey-color"]))
    expect(Number.isFinite(Sankey.type.draw(bad).width)).toBe(true)
  })

  it("names each size it can't be drawn at by a code of one word, at the field it is in", () => {
    const sized = Sankey.make({ links: [["A", "B", 1]], width: 0, height: 0, nodeWidth: 0, nodePadding: -1 })
    expect(Sankey.type.check(sized).map((problem) => [problem.code, problem.path])).toEqual([
      ["sankey-width", "width"],
      ["sankey-height", "height"],
      ["sankey-node-width", "nodeWidth"],
      ["sankey-node-padding", "nodePadding"]
    ])
  })

  it("draws an empty diagram without a problem", () => {
    expect(Picture.problems(Sankey.type.draw({ links: [] }))).toEqual([])
  })
})
