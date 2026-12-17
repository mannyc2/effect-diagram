/**
 * The graph walks P4 rewrote, held to what they reported before: a scene's parent loops (one walk over the groups),
 * and the node a Sankey's loop of flows is said to be on (`effect/Graph`'s `findCycle`).
 */
import { describe, expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Scene from "effect-diagram/Scene"
import { Sankey } from "effect-diagram/types/sankey"
import * as Array from "effect/Array"
import * as String from "effect/String"

const loops = (groups: ReadonlyArray<Scene.Group>) =>
  Array.map(
    Array.filter(
      Scene.lint({ ...Scene.empty(10, 10), groups }),
      (p) => p.code === "cycle" || p.code === "dangling-ref"
    ),
    (p) => [p.code, p.message, p.related ?? []] as const
  )

describe("Scene.lint, parent loops", () => {
  it("reports each loop once, from its least id, after the groups before it, and never a group on the way in", () => {
    expect(loops([
      { id: "c", parent: "a" },
      { id: "a", parent: "b" },
      { id: "b", parent: "c" },
      { id: "d", parent: "a" },
      { id: "e", parent: "e" },
      { id: "f", parent: "zz" }
    ])).toEqual([
      ["cycle", "the groups a → b → c → a loop: each is its own ancestor", ["a", "b", "c"]],
      ["cycle", "the groups e → e loop: each is its own ancestor", ["e"]],
      ["dangling-ref", "group f names the parent zz, which the scene lacks", []]
    ])
  })

  it("walks a long ring once (the old walk was cubic in its length)", () => {
    const n = 5000
    const id = (i: number) => `g${String.padStart(`${i}`, 5, "0")}`
    const ring = Array.makeBy(n, (i) => ({ id: id(i), parent: id((i + 1) % n) }))
    const found = loops(ring)
    expect(found.length).toBe(1)
    expect(found[0]?.[2].length).toBe(n)
    expect(found[0]?.[2][0]).toBe(id(0))
  })
})

describe("Sankey, a loop of flows", () => {
  it("names the node the depth-first walk, from the nodes in order, closes the loop on", () => {
    const said = (links: ReadonlyArray<{ readonly source: string; readonly target: string }>) =>
      Array.map(
        Array.filter(
          Diagram.problems(Sankey, {
            nodes: [{ name: "a" }, { name: "b" }, { name: "c" }, { name: "d" }],
            links: Array.map(links, (l) => ({ ...l, value: 1 }))
          }),
          (p) => p.code === "sankey/cycle"
        ),
        (p) => p.message
      )
    expect(said([{ source: "a", target: "b" }, { source: "b", target: "c" }, { source: "c", target: "b" }])).toEqual([
      "b is on a loop of flows; the bands into the loop are drawn thin"
    ])
    expect(said([{ source: "d", target: "c" }, { source: "c", target: "d" }, { source: "a", target: "b" }])).toEqual([
      "c is on a loop of flows; the bands into the loop are drawn thin"
    ])
    expect(said([{ source: "a", target: "b" }, { source: "b", target: "c" }])).toEqual([])
  })
})
