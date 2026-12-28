/**
 * What `kit/Graph` hands its engine (`Kit.prepare`): the room of lines' labels and of groups' captions, the groups in one
 * another, and the spacing; and which engine that is. A character is 7 wide and a line 20 high.
 */
import type * as Kit from "@effect-diagram/core/kit/Graph"
import * as Layout from "@effect-diagram/layout/Layout"
import * as Look from "@effect-diagram/scene/Look"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import { type Asks, drawn, edge, group, node, prepared, putting } from "./graphs.ts"
import { look } from "./sheets.ts"

const two = [node("a"), node("b")]
const down: Asks = { settings: { direction: "TB" } }
const right: Asks = { settings: { direction: "LR" } }

describe("the room a line's labels take", () => {
  const roomOf = (own: Partial<Kit.EdgeSpec>, asks?: Asks) => {
    const [line] = prepared({ nodes: two, edges: [edge("a", "b", own)] }, asks).graph.edges
    return line?.label
  }
  const ends = { fromLabel: "1", toLabel: "0..*" }

  it("is its words and 4 at each side, 2 above and below", () => {
    expect(roomOf({ label: "abcd" })).toEqual({ width: 28 + 8, height: 20 + 4 })
  })

  it("is none for a line with no words", () => {
    expect(roomOf({})).toBeUndefined()
  })

  it("is longer down by its ends' lines and 12, twice, where the flow is down", () => {
    expect([roomOf({ label: "abcd", ...ends }, down), roomOf(ends, down)]).toEqual([
      { width: 36, height: 24 + 2 * 32 },
      { width: 8, height: 4 + 2 * 32 }
    ])
  })

  it("is longer across by its wider end and 12, twice, where the flow is across", () => {
    // `0..*` is 28 wide, and `1` 7.
    expect([roomOf({ label: "abcd", ...ends }, right), roomOf({ fromLabel: "1" }, right)]).toEqual([
      { width: 36 + 2 * 40, height: 24 },
      { width: 8 + 2 * 19, height: 4 }
    ])
  })

  it("is none for a line that is not drawn", () => {
    expect(roomOf({ label: "abcd", ...ends, line: "invisible" })).toBeUndefined()
  })

  it("is of words wrapped at 10 em, at half the rail's width in the rail form, and at 6 em there at the least", () => {
    // 23 characters are 161 wide, two words of 5 are 77, and one is 35.
    const label = "aaaaa bbbbb ccccc ddddd"
    const rail = (width: number): Asks => ({ width, settings: { engine: "rail" } })
    expect(Array.map([undefined, rail(500), rail(200)], (asks) => roomOf({ label }, asks))).toEqual([
      { width: 77 + 8, height: 44 },
      { width: 161 + 8, height: 24 },
      { width: 77 + 8, height: 44 }
    ])
    expect(roomOf({ label: "aaaaa bbbbbbb" }, rail(200))).toEqual({ width: 49 + 8, height: 44 })
  })

  it("is of words set as a look rule on the line's label says", () => {
    const rules = [Look.rule({ ids: ["a-b"], role: "label" }, { size: "caption" })]
    expect(roomOf({ label: "abcd" }, { rules })).toEqual({ width: 24 + 8, height: 16 + 4 })
  })

  it("is of a number where labels are notes", () => {
    expect(roomOf({ label: "abcd" }, { settings: { edgeLabels: "notes" } })).toEqual({ width: 7 + 8, height: 24 })
  })
})

describe("the lines an engine is given", () => {
  it("are by key, from part to part, and as many ranks long as they are told", () => {
    const edges = [edge("a", "b", { length: 3 }), edge("b", "groups/g")]
    const { graph: g } = prepared({ nodes: two, edges, groups: [group("g")] })
    expect(g.edges).toEqual([
      { id: "edges/a-b", from: "nodes/a", to: "nodes/b", minlen: 3 },
      { id: "edges/b-groups/g", from: "nodes/b", to: "groups/g" }
    ])
  })
})

describe("the room of a group", () => {
  const roomOf = (own: Partial<Kit.GroupSpec>, asks?: Asks, parts: Partial<Kit.Spec> = {}) => {
    const [g] = prepared({ groups: [group("g", own)], ...parts }, asks).graph.groups
    return { padding: g?.padding, label: g?.label }
  }

  it("is half the look's padding and 4 round its members, and none for a caption it has not", () => {
    expect(roomOf({})).toEqual({ padding: 14, label: undefined })
    const wider = Look.merge(look, { metrics: { space: { groupPadding: 30 } } })
    expect(roomOf({}, { look: wider }).padding).toBe(19)
  })

  it("is its caption's words, 12 across and 4 down", () => {
    expect(roomOf({ label: "abc" }).label).toEqual({ width: 21 + 12, height: 24 })
  })

  it("is an icon as wide as the caption's line is high and 4 more, before a caption alone", () => {
    expect(roomOf({ label: "abc", icon: "cloud" }).label).toEqual({ width: 21 + 12 + 24, height: 24 })
    expect(roomOf({ icon: "cloud" }).label).toBeUndefined()
  })

  it("wraps a caption where a node's label would, but at 12 em at the least", () => {
    // Five words of 4 are 24 characters, 168 wide; a label is cut at 140 from the top down, and at 196 else.
    const label = "aaaa bbbb cccc dddd eeee"
    expect(roomOf({ label }, down).label).toEqual({ width: 168 + 12, height: 24 })
    expect(roomOf({ label: `${label}f` }, down).label?.height).toBe(44)
    expect(roomOf({ label: `${label} ff` }).label).toEqual({ width: 189 + 12, height: 24 })
  })

  it("is 4 round its members where the graph is narrow, its caption wrapped there", () => {
    expect(roomOf({ label: "aa bbb cc" }, {}, { narrow: 45 })).toEqual({
      padding: 4,
      label: { width: 42 + 12, height: 44 }
    })
  })

  it("is of a caption set as a look rule says", () => {
    const rules = [Look.rule({ ids: ["g"] }, { size: "caption" })]
    expect(roomOf({ label: "abc" }, { rules }).label).toEqual({ width: 18 + 12, height: 20 })
  })
})

describe("the groups an engine is given", () => {
  const upOf = (...groups: ReadonlyArray<Kit.GroupSpec>) =>
    Array.map(prepared({ groups }).graph.groups, (g) => [g.id, g.parent])
  const inside = (id: string, parent?: string) => group(id, parent === undefined ? {} : { parent: `groups/${parent}` })

  it("are in the groups they say", () => {
    expect(upOf(inside("a"), inside("b", "a"), inside("c", "b"))).toEqual([
      ["groups/a", undefined],
      ["groups/b", "groups/a"],
      ["groups/c", "groups/b"]
    ])
  })

  it("have the first of a ring in none, and the others round one another from there", () => {
    expect(upOf(inside("a", "c"), inside("b", "a"), inside("c", "b"))).toEqual([
      ["groups/a", undefined],
      ["groups/b", "groups/a"],
      ["groups/c", "groups/b"]
    ])
  })

  it("have one that is in itself in none", () => {
    expect(upOf(inside("a", "a"), inside("b", "a"))).toEqual([["groups/a", undefined], ["groups/b", "groups/a"]])
  })
})

describe("the spacing an engine is given", () => {
  const spaced = (density: "compact" | "regular" | "airy", spacing?: Layout.Settings["spacing"]) =>
    prepared({}, { look: Look.merge(look, { metrics: { density } }), settings: { spacing } }).spacing
  const cases: ReadonlyArray<readonly [string, Layout.Spacing, Layout.Spacing]> = [
    ["is 24, 48 and 12 between nodes, ranks and lines", spaced("regular"), { node: 24, rank: 48, edge: 12 }],
    ["is three quarters in a compact look", spaced("compact"), { node: 18, rank: 36, edge: 9 }],
    // 31.2, 62.4 and 15.6.
    ["is 1.3 times in an airy one, in whole px", spaced("airy"), { node: 31, rank: 62, edge: 16 }],
    ["is an author's as written", spaced("airy", { node: 10, rank: 7 }), { node: 10, rank: 7, edge: 16 }],
    ["is an author's 0", spaced("regular", { node: 0 }), { node: 0, rank: 48, edge: 12 }],
    ["is from 0 to 1000", spaced("regular", { node: -5, rank: 1001 }), { node: 0, rank: 1000, edge: 12 }]
  ]
  for (const [name, given, expected] of cases) {
    it(name, () => {
      expect(given).toEqual(expected)
    })
  }
})

describe("the engine a graph is drawn with", () => {
  const engines = [putting({}), Layout.manual]
  const pickedOf = (settings: Layout.Settings, own: ReadonlyArray<Layout.Engine> = engines) => {
    const { engine, problems } = prepared({}, { engines: own, settings }).picked
    return [engine.name, Array.map(problems, (p) => [p.code, p.at])]
  }

  it("is the first of the type's, or the one asked", () => {
    expect([pickedOf({}), pickedOf({ engine: "manual" })]).toEqual([["put", []], ["manual", []]])
  })

  it("is the first when the one asked is not there, said", () => {
    expect(pickedOf({ engine: "nope" })).toEqual(["put", [["unknown-engine", "/layout/engine"]]])
  })

  it("is the layered one when the type has none", () => {
    expect(pickedOf({}, [])[0]).toBe("layered")
  })

  it.effect("runs on the graph and the spacing, and has the engines a group may name", () =>
    Effect.gen(function*() {
      const seen: Array<unknown> = []
      const { run, ...info } = putting({})
      const engine: Layout.Engine = {
        ...info,
        run: (g, spacing, more) => {
          seen.push(g.direction, spacing, Array.map(more?.engines ?? [], (e) => e.name))
          return run(g)
        }
      }
      const scene = yield* drawn({ nodes: two }, {}, { ...right, engines: [engine, Layout.manual] })
      expect([scene.engine, ...seen]).toEqual(["put", "LR", { node: 24, rank: 48, edge: 12 }, ["put", "manual"]])
    }))

  it("lays out from the top down unless told", () => {
    expect([prepared({}).graph.direction, prepared({}, right).graph.direction]).toEqual(["TB", "LR"])
  })
})
