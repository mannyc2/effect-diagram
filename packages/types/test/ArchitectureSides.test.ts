/**
 * An architecture diagram's statements: what each Mermaid line leaves in the model (services, groups, junctions, edges
 * and alignments), how each is written back, what is said of an alignment that names no part; and how parts stand to
 * each other by the sides their edges name.
 */
import * as Diagram from "@effect-diagram/core/Diagram"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Testing from "@effect-diagram/testing/testing/text"
import { ArchitectureDiagram } from "@effect-diagram/types/types/architecture"
import { mermaid } from "@effect-diagram/types/types/architecture/mermaid"
import { describe, expect, it, layer } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Order from "effect/Order"
import * as String from "effect/String"
import * as Struct from "effect/Struct"
import { isPath } from "./tags.ts"
import * as TestDiagram from "./TestDiagram.ts"

const td = new TestDiagram.Asserts(ArchitectureDiagram, mermaid)
const read = td.reading().all
const write = td.writing().succeed
const { box, lines, mark } = TestDiagram.Asserts

type Edge = ArchitectureDiagram["edges"][number]
type Rules = NonNullable<NonNullable<ArchitectureDiagram["layout"]>["rules"]>
const ab = [{ id: "a" }, { id: "b" }]

/** A text of lines as the library writes them, its model by hand. */
const same = (text: ReadonlyArray<string>, model: ArchitectureDiagram) => {
  const all = ["architecture-beta", ...text]
  expect(read(Array.join(all, "\n"))).toEqual({ model, problems: [] })
  const got = write(model)
  expect([lines(got.text), got.problems]).toEqual([all, []])
}

describe("an edge in Mermaid's architecture", () => {
  const cases: ReadonlyArray<readonly [line: string, edge: Omit<Edge, "from" | "to">]> = [
    ["a:R -- L:b", { fromSide: "right", toSide: "left" }],
    ["a:L -- R:b", { fromSide: "left", toSide: "right" }],
    ["a:T -- B:b", { fromSide: "top", toSide: "bottom" }],
    ["a:B -- T:b", { fromSide: "bottom", toSide: "top" }],
    ["a:R --> T:b", { fromSide: "right", toSide: "top", arrow: "to" }],
    ["a:R <-- L:b", { fromSide: "right", toSide: "left", arrow: "from" }],
    ["a:R <--> L:b", { fromSide: "right", toSide: "left", arrow: "both" }],
    ["a:R -[reads]- L:b", { fromSide: "right", toSide: "left", label: "reads" }],
    ["a:R <-[reads]-> L:b", { fromSide: "right", toSide: "left", arrow: "both", label: "reads" }]
  ]
  for (const [line, edge] of cases) {
    it(`${line} is read as it says, and written the same`, () => {
      same(["service a", "service b", line], { services: ab, edges: [{ from: "a", to: "b", ...edge }] })
    })
  }

  it("may meet the border of the group round either end", () => {
    const groups = [{ id: "g" }, { id: "h" }]
    const services = [{ id: "a", group: "g" }, { id: "b", group: "h" }]
    const sides = { from: "a", to: "b", fromSide: "right", toSide: "left" } as const
    const text = ["group g", "group h", "service a in g", "service b in h"]
    same([...text, "a{group}:R -- L:b"], { groups, services, edges: [{ ...sides, fromGroup: true }] })
    same([...text, "a:R -- L:b{group}"], { groups, services, edges: [{ ...sides, toGroup: true }] })
  })
})

describe("a part in Mermaid's architecture", () => {
  const cases: ReadonlyArray<readonly [name: string, line: string, model: Partial<ArchitectureDiagram>]> = [
    ["a service", "service a", { services: [{ id: "a" }] }],
    ["its icon", "service a(database)", { services: [{ id: "a", icon: "database" }] }],
    ["a pack's icon and its title", "service a(logos:aws-s3)[The store]", {
      services: [{ id: "a", icon: "logos:aws-s3", label: "The store" }]
    }],
    ["words for an icon", "service a\"Go\"[The store]", { services: [{ id: "a", text: "Go", label: "The store" }] }],
    ["a title with brackets in quotes", "service a[\"a [b]\"]", { services: [{ id: "a", label: "a [b]" }] }],
    ["a group", "group g(cloud)[The g]", { groups: [{ id: "g", icon: "cloud", label: "The g" }] }],
    ["a junction", "junction j", { junctions: [{ id: "j" }] }]
  ]
  for (const [name, line, model] of cases) {
    it(`${name}, ${line}, is read and written the same`, () => {
      same([line], { services: [], edges: [], ...model })
    })
  }

  it("may each be in a group, a group too", () => {
    same(["group g", "group h in g", "service a in h", "junction j in g"], {
      groups: [{ id: "g" }, { id: "h", parent: "g" }],
      services: [{ id: "a", group: "h" }],
      junctions: [{ id: "j", group: "g" }],
      edges: []
    })
  })

  const names: ReadonlyArray<readonly [id: string, reads: boolean]> = [
    ["a-b_1", true],
    ["Left", true],
    ["groups", true],
    ["1a", true],
    ["a-", false],
    ["L", false],
    ["LR", false],
    ["group", false],
    ["titled", false],
    ["a.b", false]
  ]
  for (const [id, reads] of names) {
    it(`${reads ? "can" : "cannot"} be written by the name ${id}, be it a service, a group or a junction`, () => {
      const errors = (model: Partial<ArchitectureDiagram>) =>
        Array.some(write({ services: [], edges: [], ...model }).problems, (p) => p.severity === "error")
      expect([errors({ services: [{ id }] }), errors({ groups: [{ id }] }), errors({ junctions: [{ id }] })]).toEqual(
        [!reads, !reads, !reads]
      )
    })
  }

  it("cannot be written with an icon whose name holds a space", () => {
    const { problems } = write({ services: [{ id: "a", icon: "my icon" }], edges: [] })
    expect(Array.some(problems, (p) => p.severity === "error")).toBe(true)
  })
})

describe("an align line in Mermaid's architecture", () => {
  const row = { _tag: "Align", axis: "y", at: "start" } as const
  const column = { _tag: "Align", axis: "x" } as const

  it("lines up its parts' tops in a row and their middles in a column", () => {
    same(["service a", "service b", "align row a b", "align column b a"], {
      services: ab,
      edges: [],
      layout: { rules: [{ ...row, targets: ["a", "b"] }, { ...column, targets: ["b", "a"] }] }
    })
  })

  const other: ReadonlyArray<readonly [name: string, rule: Rules[number]]> = [
    ["of a row's middles", { _tag: "Align", axis: "y", targets: ["a", "b"] }],
    ["of a column's starts", { _tag: "Align", axis: "x", at: "start", targets: ["a", "b"] }],
    ["of parts by their keys", { ...column, targets: ["services/a", "b"] }],
    ["of one part", { ...column, targets: ["a"] }],
    ["that is none", { _tag: "Nudge", targets: ["a", "b"], dx: 4 }]
  ]
  for (const [name, rule] of other) {
    it(`does not stand for a rule ${name}, which is kept beside the text`, () => {
      const model: ArchitectureDiagram = { services: ab, edges: [], layout: { rules: [rule] } }
      const { problems, text } = write(model)
      expect(problems).toEqual([])
      expect(Array.filter(lines(text), (l) => String.startsWith("align")(l))).toEqual([])
      expect(read(text).model).toEqual(model)
    })
  }

  it("is written for a column whose middles the rule names", () => {
    const { text } = write({
      services: ab,
      edges: [],
      layout: { rules: [{ _tag: "Align", axis: "x", at: "center", targets: ["a", "b"] }] }
    })
    expect(lines(text)).toContain("align column a b")
  })
})

describe("an alignment that names no part", () => {
  const model = (...targets: ReadonlyArray<string>) => ({
    services: [{ id: "database" }, { id: "server" }],
    junctions: [{ id: "junction" }],
    groups: [{ id: "cluster" }],
    edges: [],
    layout: { rules: [{ _tag: "Nudge", targets: ["nowhere"], dx: 1 }, { _tag: "Align", targets, axis: "x" }] }
  })
  const fixes = (...targets: ReadonlyArray<string>) =>
    Array.map(
      Array.filter(Diagram.problems(ArchitectureDiagram, model(...targets)), (p) => p.code === "dangling-ref"),
      (p) => [p.at, Array.map(p.fix ?? [], (op) => [op.op, op.path, "value" in op ? op.value : undefined])]
    )
  const at = (j: number) => `/layout/rules/1/targets/${j}`

  const cases: ReadonlyArray<readonly [name: string, targets: ReadonlyArray<string>, near: string | undefined]> = [
    ["is one letter from a service's id", ["server", "databse"], "database"],
    ["is near a junction's id", ["server", "junctoin"], "junction"],
    ["is near a group's id", ["server", "clustr"], "cluster"],
    ["is near a service's id in the services", ["server", "services/databse"], "services/database"],
    ["is near a service's id, but in the groups", ["server", "groups/databse"], undefined],
    ["is near an id the rule names already", ["database", "databse"], undefined],
    ["is near an id the rule names already by its key", ["services/database", "databse"], undefined],
    ["is near none", ["server", "warehouse"], undefined]
  ]
  for (const [name, targets, near] of cases) {
    it(`and ${name} is ${near === undefined ? "to be taken away with its rule" : `to be ${near}`}`, () => {
      expect(fixes(...targets)).toEqual([[
        at(1),
        [near === undefined ? ["remove", "/layout/rules/1", undefined] : ["replace", at(1), near]]
      ]])
    })
  }

  it("is said once for each such name, and never for a part by its id or its key", () => {
    expect(Array.map(fixes("nought", "server", "nothing"), ([at]) => at)).toEqual([at(0), at(2)])
    expect(fixes("server", "junctions/junction", "cluster", "services/database")).toEqual([])
  })
})

layer(Testing.TestTextMetrics.layer())("an architecture's drawing", (it) => {
  const right = (b: Scene.Box) => b.x + b.width
  const bottom = (b: Scene.Box) => b.y + b.height
  const drawn = (model: ArchitectureDiagram) => Effect.map(td.drawing().succeedEffect(model, { width: 1440 }), (d) => d)
  const icons = [{ id: "a", icon: "server", label: "A" }, { id: "b", icon: "database", label: "B" }]
  const sides: ReadonlyArray<
    readonly [from: Edge["fromSide"], to: Edge["toSide"], where: string, is: (a: Scene.Box, b: Scene.Box) => boolean]
  > = [
    ["right", "left", "right of", (a, b) => b.x > right(a)],
    ["left", "right", "left of", (a, b) => right(b) < a.x],
    ["bottom", "top", "under", (a, b) => b.y > bottom(a)],
    ["top", "bottom", "over", (a, b) => bottom(b) < a.y]
  ]
  for (const [fromSide, toSide, where, is] of sides) {
    it.effect(`has a part ${where} the one whose ${fromSide} its ${toSide} is joined to`, () =>
      Effect.gen(function*() {
        const { scene } = yield* drawn({ services: icons, edges: [{ from: "a", to: "b", fromSide, toSide }] })
        const a = box(scene, "services/a")
        const b = box(scene, "services/b")
        expect(is(a, b)).toBe(true)
        // The line starts nearest the side of a it names and ends nearest b's.
        const line = mark(scene, "edges/a->b")
        const p = isPath(line) ? line.outline.contours[0]?.points ?? [] : []
        const nearest = (x: number, y: number, part: string) => {
          // A service's name is under its icon, and a line leaves past both.
          const of = Scene.bounds(Array.filter(scene.marks, (m) => m.part === part))
          const away = { left: x - of.x, right: x - right(of), top: y - of.y, bottom: y - bottom(of) }
          const near = Array.sortWith(Struct.keys(away), (side) => Math.abs(away[side]), Order.Number)
          return near[0]
        }
        expect([
          nearest(p[0] ?? NaN, p[1] ?? NaN, "services/a"),
          nearest(p.at(-2) ?? NaN, p.at(-1) ?? NaN, "services/b")
        ]).toEqual([
          fromSide,
          toSide
        ])
      }))
  }

  it.effect("has a head at each end an edge's arrow names, and at none where it has none", () =>
    Effect.gen(function*() {
      const heads = (arrow: Edge["arrow"]) =>
        Effect.map(
          drawn({
            services: icons,
            edges: [{ from: "a", to: "b", fromSide: "right", toSide: "left", ...(arrow && { arrow }) }]
          }),
          ({ scene }) =>
            Array.map(["tail0", "head0"], (end) => Array.some(scene.marks, (m) => m.id === `edges/a->b#${end}`))
        )
      expect([yield* heads(undefined), yield* heads("to"), yield* heads("from"), yield* heads("both")]).toEqual([
        [false, false],
        [false, true],
        [true, false],
        [true, true]
      ])
    }))

  it.effect("says an icon the look has not, a group's too, and none for the five of Mermaid's", () =>
    Effect.gen(function*() {
      const said = (icon: string) =>
        Effect.map(
          drawn({
            services: [{ id: "a", icon, label: "A", group: "g" }],
            groups: [{ id: "g", icon, label: "G" }],
            edges: []
          }),
          ({ problems }) => Array.map(problems, (p) => [p.code, p.at])
        )
      for (const icon of ["database", "server", "disk", "internet", "cloud"]) {
        expect(yield* said(icon), icon).toEqual([])
      }
      expect(yield* said("logos:none")).toEqual(expect.arrayContaining([
        ["unknown-shape", "/services/a/icon"],
        ["unknown-shape", "/groups/g/icon"]
      ]))
    }))
})

it("an architecture read aloud counts its services and edges, and names the services", () => {
  expect(Diagram.describe(ArchitectureDiagram, {
    title: "Stack",
    services: [{ id: "a", label: "Store" }, { id: "b" }],
    junctions: [{ id: "j" }],
    edges: [{ from: "a", to: "b", fromSide: "right", toSide: "left" }]
  })).toBe("Stack: an architecture diagram of 2 services and 1 edge: Store; b.")
})
