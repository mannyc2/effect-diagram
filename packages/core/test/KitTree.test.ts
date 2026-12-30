/** `kit/Tree`: which items of a tree hang from which, and the nodes and lines a graph draws them by. */
import * as Tree from "@effect-diagram/core/kit/Tree"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"

interface Person {
  readonly id: string
  readonly parent?: string
}

/** A firm: Cy comes before his chief Ann, Dan names somebody who is not there, and Eve herself. */
const firm: ReadonlyArray<Person> = [
  { id: "cy", parent: "ann" },
  { id: "lead" },
  { id: "ann", parent: "lead" },
  { id: "dan", parent: "left" },
  { id: "boris", parent: "lead" },
  { id: "eve", parent: "eve" }
]
/** Three in a ring, and one who hangs from it. */
const ring: ReadonlyArray<Person> = [
  { id: "a", parent: "c" },
  { id: "b", parent: "a" },
  { id: "c", parent: "b" },
  { id: "d", parent: "a" }
]

describe("kidsOf", () => {
  const cases: ReadonlyArray<
    readonly [string, ReadonlyArray<Person>, ReadonlyArray<readonly [string | undefined, ReadonlyArray<string>]>]
  > = [
    [
      "is who hangs from each, as they come, and at the top who names none, nobody there, or himself",
      firm,
      [["ann", ["cy"]], [undefined, ["lead", "dan", "eve"]], ["lead", ["ann", "boris"]]]
    ],
    ["has nobody at the top of a ring, each hanging from the one it names", ring, [
      ["c", ["a"]],
      ["a", ["b", "d"]],
      ["b", ["c"]]
    ]],
    ["is empty for nobody", [], []]
  ]
  for (const [name, people, expected] of cases) {
    it(name, () => {
      const kids = Array.map(Array.fromIterable(Tree.kidsOf(people)), ([parent, of]) => [
        parent,
        Array.map(of, (p) => p.id)
      ])
      expect(kids).toEqual(expected)
    })
  }
})

describe("spec", () => {
  const drawn = (people: ReadonlyArray<Person>, top?: string) =>
    Tree.spec("people", people, (p, kids, root) => ({
      label: `${p.id}: ${kids}${root ? ", at the top" : ""}`,
      shape: root ? "oval" : "rect"
    }), top)
  /** Each line's two ends. */
  const ends = (people: ReadonlyArray<Person>, top?: string) =>
    Array.map(drawn(people, top).edges, ({ from, to }) => [from, to])

  it("draws each as asked, told how many hang from it and whether it is at the top", () => {
    const { nodes } = drawn(firm)
    expect(Array.map(nodes, (n) => [n.label, n.shape])).toEqual([
      ["cy: 0", "rect"],
      ["lead: 2, at the top", "oval"],
      ["ann: 1", "rect"],
      ["dan: 0, at the top", "oval"],
      ["boris: 0", "rect"],
      ["eve: 0, at the top", "oval"]
    ])
  })

  it("names each node by its collection and id, and keeps the item it is", () => {
    const { nodes } = drawn(firm)
    expect(Array.map(nodes.slice(0, 2), (n) => [n.key, n.id])).toEqual([["people/cy", "cy"], ["people/lead", "lead"]])
    expect(nodes[2]?.element).toBe(firm[2])
  })

  it("draws a line to each from who it hangs from, and none to the top", () => {
    expect(ends(firm)).toEqual([
      ["people/ann", "people/cy"],
      ["people/lead", "people/ann"],
      ["people/lead", "people/boris"]
    ])
  })

  it("hangs those at the top from the node it is told", () => {
    expect(ends(firm, "firm")).toEqual([
      ["people/ann", "people/cy"],
      ["firm", "people/lead"],
      ["people/lead", "people/ann"],
      ["firm", "people/dan"],
      ["people/lead", "people/boris"],
      ["firm", "people/eve"]
    ])
  })

  it("draws a ring as a ring, hung from nothing", () => {
    expect(ends(ring, "firm")).toEqual([
      ["people/c", "people/a"],
      ["people/a", "people/b"],
      ["people/b", "people/c"],
      ["people/a", "people/d"]
    ])
  })

  it("has each line plain, of the part it leads to and by a name of its own", () => {
    expect(drawn(firm).edges[1]).toEqual({
      key: "lines/ann",
      id: "ann",
      part: "people/ann",
      element: firm[2],
      from: "people/lead",
      to: "people/ann",
      line: "solid",
      head: "none",
      tail: "none"
    })
  })
})

it("a tree is drawn by the tree engine unless its model names one of two more", () => {
  expect(Array.map(Tree.engines, (e) => e.name)).toEqual(["tree", "layered", "manual"])
})
