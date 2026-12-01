import { describe, expect, it } from "@effect/vitest"
import { Result } from "effect"
import { Picture, Type } from "effect-diagram"
import { Mermaid } from "effect-diagram/mermaid"
import { Mindmap as Types } from "effect-diagram/types"
import { encoded, wordsOnWords } from "../harness.ts"

const reader = Mermaid.Mindmap
const read = (text: string): Types.Model => Result.getOrThrow(reader.decode(text))

describe("mindmap", () => {
  const map = `mindmap\n  root((Core))\n    A[First]\n      a1\n      a2\n    B(Second)\n      ::icon(fa fa-book)\n      :::big\n    C))Third(( \n    D{{Fourth}}\n    E)Fifth(\n`

  it("reads the root, the branches and their shapes", () => {
    const model = read(map)
    expect(model.root?.text).toBe("Core")
    expect(model.root?.shape).toBe("circle")
    expect(model.root?.children.map((node) => [node.text, node.shape])).toEqual([["First", "square"], ["Second", "rounded"], ["Third", "bang"], ["Fourth", "hexagon"], ["Fifth", "cloud"]])
    expect(model.root?.children[1]).toMatchObject({ icon: "fa fa-book", class: "big" })
  })

  it("names a node and the line to it by the node's id, which a branch moved keeps, and two nodes of one id apart", () => {
    const model = read(map)
    const root = model.root
    if (root === undefined) throw new Error("The map has a root")
    const ids = (children: typeof root.children) => Types.type.draw({ ...model, root: { ...root, children } }).marks.filter((mark) => mark.role === "node" || mark.role === "edge").map((mark) => mark.id).sort()
    const [first, second, ...rest] = root.children
    if (first === undefined || second === undefined) throw new Error("The root has branches")
    const ours = ids(root.children)
    expect(ours).toEqual(["edge:A", "edge:B", "edge:C", "edge:D", "edge:E", "edge:a1", "edge:a2", "node:A", "node:B", "node:C", "node:D", "node:E"])
    expect(ids([second, first, ...rest])).toEqual(ours)
    expect(ids([{ ...first, children: [] }, { ...second, children: first.children }, ...rest])).toEqual(ours)
    expect(ids([first, { ...second, id: "A" }, ...rest])).toEqual(expect.arrayContaining(["node:A", "node:A#2", "edge:A", "edge:A#2"]))
  })

  it("refuses a second root, at its line", () => {
    const failed = reader.decode("mindmap\n    a\n  b")
    expect(Result.isFailure(failed)).toBe(true)
    if (Result.isFailure(failed)) expect(failed.failure.problems[0]?.at?.line).toBe(3)
  })

  it("checks the width and the root", () => {
    const codes = (model: Types.Model) => Types.type.check(model).map((problem) => problem.code)
    expect(codes({ title: "" })).toEqual(["mindmap-empty"])
    expect(codes(Types.make({ maxNodeWidth: 0, root: { text: "" } }))).toEqual(["mindmap-node-width", "mindmap-node-empty"])
    expect(Types.type.check(Types.make({ maxNodeWidth: 5000, root: { text: "x" } }))[0]?.change).toMatchObject({ value: 200 })
  })

  it("draws every shape with nothing on anything, wide and as an outline", () => {
    const model = read(map.replace("a1", "a1 with a very long wordthatcannotbreakanywhereatall inside"))
    for (const room of [undefined, 260]) {
      const picture = Types.type.draw(model, { room })
      expect(Picture.problems(picture)).toEqual([])
      expect(wordsOnWords(picture)).toEqual([])
    }
    const narrow = Types.type.draw(model, { room: 260 })
    const whole = Types.type.draw(model)
    expect(narrow.width).toBeLessThan(whole.width)
    expect(narrow.height).toBeGreaterThan(whole.height)
  })

  it("draws a map with no root as nothing but its title", () => {
    const picture = Types.type.draw({ title: "Empty" })
    expect(picture.marks.map((mark) => mark.role)).toEqual(["title"])
  })

  it("says the map in words", () => {
    expect(Types.type.describe(read(map))).toContain("  - a1")
  })

  it("round trips", () => {
    for (const text of [map, `---\ntitle: Ideas\nconfig:\n  mindmap:\n    maxNodeWidth: 120\n---\nmindmap\n  Root text\n    one two\n    three[Three]`, "mindmap\n  only"]) {
      const model = read(text)
      expect(read(encoded(reader, model))).toEqual(model)
    }
  })

  it("passes the type's own checks", () => {
    expect(Type.problems(Types.type, read(map))).toEqual([])
  })
})
