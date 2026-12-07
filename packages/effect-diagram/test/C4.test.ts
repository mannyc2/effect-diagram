import { expect, layer } from "@effect/vitest"
import * as Mermaid from "effect-diagram/Mermaid"
import * as Scene from "effect-diagram/Scene"
import * as Testing from "effect-diagram/testing"
import { C4Diagram } from "effect-diagram/types/c4"
import type { Model_ as Model } from "effect-diagram/types/c4"
import { mermaid } from "effect-diagram/types/c4/mermaid"
import * as Effect from "effect/Effect"
import * as Result from "effect/Result"
import docs from "./corpus/c4-docs.json" with { type: "json" }
import * as TestDiagram from "./TestDiagram.ts"

const td = new TestDiagram.Asserts(C4Diagram, mermaid)
const reading = td.reading()
const read = (text: string): Model => reading.succeed(text).model
const write = td.writing().succeed
const draw = (model: Model, width = 1440, layout: Model["layout"] = undefined) =>
  td.drawing().succeedEffect({ ...model, ...(layout && { layout }) }, { width })
const laws = td.laws()
const { box } = TestDiagram.Asserts
const centre = (scene: Scene.Scene, id: string) => {
  const b = Scene.bounds(scene.marks.filter((m) => m.id === id))
  return [b.x + b.width / 2, b.y + b.height / 2] as const
}

const SAMPLE = `C4Container
  title Sample
  UpdateLayoutConfig($c4ShapeInRow="2", $c4BoundaryInRow="1")
  Person(user, "User", "Holds an account", $tags="v1")
  System_Boundary(sys, "System") {
    Container(web, "Web", "React", "The site")
    ContainerDb(db, "Store", "Postgres")
    Deployment_Node(node, "Node", "Ubuntu")
    {
      Component_Ext(c, "Cache")
    }
  }
  SystemQueue_Ext(q, Queue)
  Rel(user, web, "Uses", "HTTPS")
  BiRel(web, db, "Reads")
  Rel_Back(q, web, "Feeds")
  RelIndex(1, web, q, "Calls", $tags="x")
  Rel(user, web, "Visits")
  UpdateElementStyle(user, $bgColor="grey")
  UpdateRelStyle(user, web, $lineColor="red", $offsetX="5")`

layer(Testing.TestTextMetrics.layer())("C4Diagram", (it) => {
  it.effect("passes every law", () => laws.verifyEffect())

  it.effect("the corpus law holds on Mermaid's 6 examples", () => laws.verifyCorpusEffect(docs, "c4", 6))

  it("reads elements, boundaries, relations by their keywords and places, styles and the rows", () => {
    const { model: m, problems } = reading.succeed(SAMPLE)
    expect([m.level, m.title, m.elementsInRow, m.boundariesInRow]).toEqual(["container", "Sample", 2, 1])
    expect(m.elements).toEqual([
      { id: "user", label: "User", kind: "person", description: "Holds an account", tags: "v1" },
      { id: "web", label: "Web", kind: "container", technology: "React", description: "The site", boundary: "sys" },
      { id: "db", label: "Store", kind: "container", variant: "database", technology: "Postgres", boundary: "sys" },
      { id: "c", label: "Cache", kind: "component", external: true, boundary: "node" },
      { id: "q", label: "Queue", kind: "system", variant: "queue", external: true }
    ])
    expect(m.boundaries).toEqual([
      { id: "sys", label: "System", kind: "system" },
      { id: "node", label: "Node", kind: "node", technology: "Ubuntu", boundary: "sys" }
    ])
    // The second `Rel(user, web, ...)` changes the first: its words, its technology kept.
    expect(m.relations).toEqual([
      { from: "user", to: "web", label: "Visits", technology: "HTTPS" },
      { from: "web", to: "db", label: "Reads", way: "both" },
      { from: "q", to: "web", label: "Feeds", way: "back" },
      { from: "web", to: "q", label: "Calls" }
    ])
    expect(m.look?.rules).toEqual([
      { when: { ids: ["elements/user"] }, set: { fill: "grey" } },
      { when: { ids: ["relations/user->web"] }, set: { stroke: "red" } }
    ])
    // What the model has no room for is said, not dropped silently.
    expect(problems.map((p) => [p.code, p.message])).toEqual([
      ["lossy", "RelIndex's tags \"x\" is not kept"],
      ["lossy", "UpdateRelStyle's offsetX \"5\" is not kept"]
    ])
    const refused = [
      "C4Context\n  Person()",
      "C4Context\n  Persons(a, \"A\")",
      "C4Context\n  System_Boundary(b, \"B\")",
      "C4Context\n  Boundary(b, \"B\") {\n    Person(a, \"A\")"
    ]
    expect(refused.filter((text) => Result.isSuccess(Mermaid.read([mermaid])(text)))).toEqual([])
  })

  it.effect("puts each frame's elements in rows, then its boundaries, and says what does not fit", () =>
    Effect.gen(function*() {
      // #2: the boundary's four to a row, its fifth under its first; the boundary under the top's row of three.
      const { scene } = yield* draw(read(docs[2] ?? ""))
      const [email, customer, spa, web, db, api] = [
        "email_system",
        "customer",
        "spa",
        "web_app",
        "database",
        "backend_api"
      ]
        .map((id) => centre(scene, `elements/${id}`))
      expect(customer?.[1]).toBeCloseTo(email?.[1] ?? NaN)
      expect(spa?.[1]).toBeGreaterThan(customer?.[1] ?? NaN)
      expect(web?.[1]).toBeCloseTo(spa?.[1] ?? NaN)
      expect(db?.[1]).toBeCloseTo(spa?.[1] ?? NaN)
      expect(api?.[0]).toBeCloseTo(spa?.[0] ?? NaN)
      expect(api?.[1]).toBeGreaterThan(spa?.[1] ?? NaN)
      const found: Array<string> = []
      for (const width of [390, 768, 1440]) {
        for (const [k, text] of docs.entries()) {
          const { problems } = yield* draw(read(text), width)
          found.push(
            ...problems.filter((p) => !["form-changed", "moved-label", "low-contrast"].includes(p.code))
              .map((p) => `#${k}@${width} ${p.code}`)
          )
        }
      }
      expect(found).toEqual([])
      // The authors' colours under their floors are kept and said, with the part and the ratio: text under 4.5:1 on
      // its own fill, the lines an author paints blue under 3:1 on the dark scheme's grounds, and the words they colour
      // on a relation (`textColor`, which the graph kit dropped before the look's rules were painted in one place).
      const rels = (k: number) => [
        ...["customerA->SystemAA", "SystemAA->SystemE", "SystemAA->SystemC"].map((r) =>
          `#${k} relations/${r}#label (blue) on #111418 in dark is 2.15:1, under 4.5:1`
        ),
        `#${k} relations/SystemC->customerA#label (red) on #ffffff in light is 4.00:1, under 4.5:1`
      ]
      const low: Array<string> = []
      for (const [k, text] of docs.entries()) {
        const { problems } = yield* draw(read(text), 390)
        low.push(...problems.flatMap((p) => (p.code === "low-contrast" ? [`#${k} ${p.message}`] : [])))
      }
      expect(low).toEqual([
        "#0 relations/customerA->SystemAA (blue) on #161a1f in dark is 2.03:1, under 3:1",
        "#0 relations/SystemAA->SystemE (blue) on #161a1f in dark is 2.03:1, under 3:1",
        "#0 relations/SystemAA->SystemC (blue) on #1d2228 in dark is 1.86:1, under 3:1",
        "#0 elements/customerA#label (red) on grey in light is 1.01:1, under 4.5:1",
        ...rels(0),
        "#1 relations/customerA->SystemAA (blue) on #161a1f in dark is 2.03:1, under 3:1",
        "#1 relations/SystemAA->SystemE (blue) on #161a1f in dark is 2.03:1, under 3:1",
        "#1 relations/SystemAA->SystemC (blue) on #1d2228 in dark is 1.86:1, under 3:1",
        "#1 elements/customerA#label (red) on grey in light is 1.01:1, under 4.5:1",
        ...rels(1),
        ...["c1->c2", "c2->c3", "c3->c4"].map((r) =>
          `#4 relations/${r}#label (red) on #ffffff in light is 4.00:1, under 4.5:1`
        )
      ])
    }))

  it.effect("draws with each of its engines", () =>
    Effect.gen(function*() {
      const model = read(docs[2] ?? "")
      const found: Array<readonly [string, number, Array<string>]> = []
      for (const engine of ["manual", "layered", "grid"]) {
        const { problems, scene } = yield* draw(model, 1440, { engine })
        const drawn = scene.marks.filter((m) => m.role === "node" && m.id.startsWith("elements/")).length
        found.push([engine, drawn, problems.filter((p) => p.severity !== "info").map((p) => p.code)])
      }
      expect(found).toEqual([["manual", 8, []], ["layered", 8, []], ["grid", 8, []]])
    }))

  it("writes what it reads", () => {
    const m = read(SAMPLE)
    const written = write(m)
    expect(written.problems).toEqual([])
    expect(read(written.text)).toEqual(m)
    const odd: Model = {
      boundariesInRow: 3,
      elements: [
        { id: "a.b", label: "say \"hi\"\nthere", kind: "person", technology: "Java", external: true },
        { id: "x", kind: "component", variant: "queue", link: "https://example.com", boundary: "n" }
      ],
      boundaries: [
        { id: "n", kind: "node-left", technology: "K8s", description: "A cluster" },
        { id: "e", kind: "enterprise", label: "Empty", description: "d" }
      ],
      relations: [{ from: "x", to: "a.b", way: "left", description: "why" }]
    }
    expect(read(write(odd).text)).toEqual(odd)
  })

  it.effect("runs each relation beside the cards between its ends, in the column at 390 and past a row's cards at 1440", () =>
    Effect.gen(function*() {
      const model = read(`C4Context
  Person(author, "Author", "Writes diagrams as text")
  Person(agent, "Agent", "Checks and draws over MCP")
  Person(reader, "Reader", "Reads the drawings")
  System(lib, "effect-diagram", "Reads, checks and draws")
  Rel(author, lib, "Draws with")
  Rel(agent, lib, "Calls")
  Rel(reader, lib, "Views")`)
      // A line's points strictly inside a card it does not join (3 px in from the card's edges).
      const through = (scene: Scene.Scene) => {
        const cards = scene.marks.filter((m) => m.role === "node" && m.part !== undefined && !m.id.includes("#"))
        return scene.marks.flatMap((line) => {
          if (line._tag !== "Path" || line.role !== "edge" || line.id.includes("#")) return []
          const q = line.outline.points
          return cards.flatMap((card) => {
            const b = Scene.bounds([card])
            if (line.id.split("/")[1]?.split("->").some((end) => card.part === `elements/${end}`)) return []
            for (let i = 0; i + 7 < q.length; i += 6) {
              for (let k = 1; k < 20; k++) {
                const [t, u] = [k / 20, 1 - k / 20]
                const at = (j: number) =>
                  u ** 3 * (q[i + j] ?? 0) + 3 * u * u * t * (q[i + j + 2] ?? 0) + 3 * u * t * t * (q[i + j + 4] ?? 0) +
                  t ** 3 * (q[i + j + 6] ?? 0)
                const [x, y] = [at(0), at(1)]
                if (x > b.x + 3 && x < b.x + b.width - 3 && y > b.y + 3 && y < b.y + b.height - 3) {
                  return [`${line.id} through ${card.part}`]
                }
              }
            }
            return []
          })
        })
      }
      const wide = yield* draw(model, 1440)
      expect(wide.scene.fit.form).toBe("rows")
      expect(through(wide.scene)).toEqual([])
      const narrow = yield* draw(model, 390)
      expect(narrow.scene.fit.form).not.toBe("rows")
      expect(narrow.scene.width * narrow.scene.fit.scale).toBeLessThanOrEqual(390)
      expect(through(narrow.scene)).toEqual([])
      // Each label (a note's number at 390) sits on its own line, beside the column.
      for (const { scene } of [wide, narrow]) {
        for (const rel of ["author->lib", "agent->lib"]) {
          const [lb, pb] = [box(scene, `relations/${rel}#label`), box(scene, `relations/${rel}`)]
          expect(lb.x < pb.x + pb.width + 2 && lb.x + lb.width > pb.x - 2).toBe(true)
          expect(lb.y < pb.y + pb.height + 2 && lb.y + lb.height > pb.y - 2).toBe(true)
        }
      }
    }))
})
