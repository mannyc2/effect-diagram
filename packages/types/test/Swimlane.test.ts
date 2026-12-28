import type * as Layout from "@effect-diagram/layout/Layout"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Testing from "@effect-diagram/testing/testing/text"
import { Swimlane } from "@effect-diagram/types/types/swimlane"
import { mermaid } from "@effect-diagram/types/types/swimlane/mermaid"
import { expect, layer } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import * as Struct from "effect/Struct"
import docs from "../../effect-diagram/test/corpus/swimlane-docs.json" with { type: "json" }
import { isPath, isText } from "./tags.ts"
import * as TestDiagram from "./TestDiagram.ts"

const td = new TestDiagram.Asserts(Swimlane, mermaid)
const read = (text: string): Swimlane => td.reading().succeed(text).model
const write = td.writing().succeed
const draw = (model: Swimlane, width = 1440) => td.drawing().succeedEffect(model, { width })
const laws = td.laws()

const decodeSwimlane = Schema.decodeEffect(Swimlane.schema)

layer(Testing.TestTextMetrics.layer())("Swimlane", (it) => {
  // An invisible line (`~~~`) only spaces its ends, as flowchart's does: the type says it has no mark.
  it.effect("passes every law", () => laws.verifyEffect())

  it.effect("the corpus law holds on Mermaid's 13 examples", () => laws.verifyCorpusEffect(docs, "swimlane", 13))

  it("reads flowchart's lines under its header, the subgraphs as lanes", () => {
    const m = read(`swimlane-beta LR
  subgraph sales [Sales team]
    lead[Qualify lead]
  end
  subgraph Finance
    review{Ready?}
  end
  loose((Loose))
  lead -->|ok| review --> loose
  classDef hot fill:#f96
  class review hot`)
    expect(m.groups).toEqual([{ id: "sales", label: "Sales team" }, { id: "Finance" }])
    expect(m.nodes).toEqual([
      { id: "lead", label: "Qualify lead", group: "sales" },
      { id: "review", label: "Ready?", shape: "diamond", group: "Finance", class: "hot" },
      { id: "loose", label: "Loose", shape: "circle" }
    ])
    expect(m.edges).toEqual([{ from: "lead", to: "review", label: "ok" }, { from: "review", to: "loose" }])
    expect(m.layout).toEqual({ direction: "LR" })
  })

  it.effect("draws each lane a band across the drawing, its nodes in it, and reports what does not fit", () =>
    Effect.gen(function*() {
      const across = (m: Swimlane, axis: "x" | "y") =>
        Effect.gen(function*() {
          const { scene, problems } = yield* draw(m)
          expect(problems).toEqual([])
          const box = (id: string) => Scene.bounds(Array.filter(scene.marks, (k) => k.id === id))
          const [at, size] = axis === "y" ? (["y", "height"] as const) : (["x", "width"] as const)
          const lanes = Array.map(m.groups ?? [], (g) => box(`groups/${g.id}`))
          // Bands in the groups' order, apart, and each node inside its own.
          Array.forEach(lanes, (b, i) =>
            expect(b[at]).toBeGreaterThan((lanes[i - 1]?.[at] ?? -1) + (lanes[i - 1]?.[size] ?? 0)))
          for (const n of m.nodes) {
            const b = box(`nodes/${n.id}`)
            const lane = Option.getOrUndefined(
              Option.flatMap(
                Array.findFirstIndex(m.groups ?? [], (g) =>
                  g.id === n.group),
                (i) => Array.get(lanes, i)
              )
            )
            expect(b[at] >= (lane?.[at] ?? 0) && b[at] + b[size] <= (lane?.[at] ?? 0) + (lane?.[size] ?? 0)).toBe(true)
          }
          return lanes
        })
      // Rows for LR, as long as the drawing; columns for TB.
      const rows = yield* across(read(docs[9] ?? ""), "y")
      expect(new Set(Array.map(rows, (b) => `${b.x} ${b.width}`)).size).toBe(1)
      const columns = yield* across(read(docs[10] ?? ""), "x")
      expect(new Set(Array.map(columns, (b) => `${b.y} ${b.height}`)).size).toBe(1)
      const told = ["lossy", "form-changed", "wrapped", "moved-label", "text-floor"]
      const found: Array<string> = []
      for (const width of [390, 768, 1440]) {
        for (const [i, text] of docs.entries()) {
          const { problems } = yield* draw(read(text), width)
          found.push(
            ...Array.map(Array.filter(problems, (p) => !told.includes(p.code)), (p) => `#${i}@${width} ${p.code}`)
          )
        }
      }
      // At 390 px every drawing fits: the seven whose author holds a direction, which scrolled, turn to the narrow form,
      // its lanes as narrow as their words allow (today's draws them 640 to 1,595 px wide with no warning). #11's author
      // outlines its review step in #d6a500, 2.12:1 on its lane: kept, and said at each width.
      expect(found).toEqual(["#11@390 low-contrast", "#11@768 low-contrast", "#11@1440 low-contrast"])
    }))

  it.effect("says unmet a rule that places a lane, or one that relates parts of two lanes across the flow", () =>
    Effect.gen(function*() {
      const m = read(docs[9] ?? "")
      const rules: ReadonlyArray<Layout.Rule> = [
        { _tag: "Align", targets: ["Applicant", "screen"], axis: "x" },
        { _tag: "Align", targets: ["apply", "screen"], axis: "y" }
      ]
      const { problems } = yield* draw({ ...m, layout: Struct.assign(m.layout ?? {}, { rules }) })
      expect(Array.map(Array.filter(problems, (p) => p.code === "unmet"), (p) => p.at)).toEqual([
        "/layout/rules/0",
        "/layout/rules/1"
      ])
    }))

  it.effect("says nothing of the rules it asks for itself, under any engine", () =>
    Effect.gen(function*() {
      const m = read(docs[9] ?? "")
      for (const engine of ["layered", "manual"]) {
        const { scene } = yield* draw({ ...m, layout: Struct.assign(m.layout ?? {}, { engine }) })
        // One of its own would be said at `/layout`, one of the author's under `/layout/rules`.
        expect(Array.filter(scene.layout, (p) => String.startsWith("/layout")(p.at))).toEqual([])
      }
    }))

  it.effect("fits four lanes of real words in 390 px, each lane as narrow as its words allow, every word kept", () =>
    Effect.gen(function*() {
      // RFC 2026's path to publication, the author's revision a branch back: four lanes scrolled at 390.
      const text = `swimlane-beta
  draft["Posts an Internet-Draft"]
  revise["Revises the draft"]
  recommend["Recommends it to its Area Director"]
  lastcall["Sends a Last-Call"]
  approve["Approves it"]
  published["Publishes it as an RFC"]
  subgraph author ["Author"]
    draft
    revise
  end
  subgraph wg ["Working group"]
    recommend
  end
  subgraph iesg ["IESG"]
    lastcall
    approve
  end
  subgraph editor ["RFC Editor"]
    published
  end
  draft --> recommend
  recommend -- "asks for changes" --> revise
  revise --> recommend
  recommend --> lastcall
  lastcall -- "two weeks or more" --> approve
  approve -- "tells the IETF" --> published`
      const { problems, scene } = yield* draw(read(text), 390)
      expect(scene.fit.form).toBe("narrow")
      expect(scene.width * scene.fit.scale).toBeLessThanOrEqual(390)
      expect(Array.filter(problems, (p) => p.severity !== "info")).toEqual([])
      const drawn = Array.flatMap(
        scene.marks,
        (m) => (isText(m) ? String.split(Array.join(m.lines, " "), /\s+/) : [])
      )
      const said = Array.flatMap(
        [...String.matchAll(text, /\["([^"]+)"\]|"([^"]+)"/g)],
        (m) => String.split(m[1] ?? m[2] ?? "", " ")
      )
      expect(Array.filter(said, (word) => !drawn.includes(word))).toEqual([])
      // The four lanes side by side, each holding its steps.
      const lanes = Array.map(
        ["author", "wg", "iesg", "editor"],
        (id) => Scene.bounds(Array.filter(scene.marks, (m) => m.id === `groups/${id}`))
      )
      expect(Array.map(lanes, (b, i) => i === 0 || b.x >= (lanes[i - 1]?.x ?? 0) + (lanes[i - 1]?.width ?? 0))).toEqual(
        [
          true,
          true,
          true,
          true
        ]
      )
    }))
})

layer(Testing.TestTextMetrics.layer())("Swimlane", (it) => {
  it.effect(
    "keeps every line inside the lanes' box, a line the engine ran past the outer lane in a lane widened for it",
    () =>
      Effect.gen(function*() {
        // The Escape line, from the board's second step to its last, ran below the page's lane at 1440.
        const model = read(`swimlane-beta
  hold["Holds the part pressed"]
  show["Draws the state a drop lands on"]
  check["Checks the new state"]
  accept{"accept?"}
  land["Lands: Edited"]
  home["Goes home"]
  subgraph board ["Board"]
    hold
    show
    check
    land
    home
  end
  subgraph page ["Page"]
    accept
  end
  hold -- "moved past 3 px" --> show
  show -- released --> check
  check -- "it checks" --> accept
  accept -- yes --> land
  accept -- no --> home
  show -- Escape --> home`)
        for (const width of [390, 768, 1440]) {
          const { problems, scene } = yield* draw(model, width)
          expect(Array.filter(problems, (p) => p.severity !== "info")).toEqual([])
          const box = Scene.bounds(Array.filter(scene.marks, (m) => m.role === "group" && !String.includes(m.id, "#")))
          const outside = Array.flatMap(scene.marks, (m) => {
            if (!isPath(m) || m.role !== "edge" || String.includes(m.id, "#")) return []
            const off = Array.filter(
              globalThis.Array.from({ length: 49 }, (_, i) => Scene.pointAt(Scene.outline(m), { share: i / 48 }).point),
              (p) =>
                !Number.between(p.x, { minimum: box.x - 1, maximum: box.x + box.width + 1 }) ||
                !Number.between(p.y, { minimum: box.y - 1, maximum: box.y + box.height + 1 })
            )
            return off.length === 0 ? [] : [`${m.id}@${width}`]
          })
          expect(outside).toEqual([])
        }
      })
  )

  it("writes what it reads", () => {
    const text = `swimlane-beta TB
  accDescr: who does what
  subgraph buyer [The buyer]
    pick([Pick])
    pay[Pay]
  end
  subgraph store
    ship[[Ship]]
  end
  pick --> pay -->|"paid"| ship
  class ship hot
  classDef hot fill:#f96
  style pay stroke:#000`
    const m = read(text)
    const written = write(m)
    expect(written.problems).toEqual([])
    expect(String.startsWith(written.text, "swimlane-beta TB")).toBe(true)
    expect(read(written.text)).toEqual(m)
  })

  it.effect(
    "honours previous: keeps parallel steps in their lane order, nested groups near, and nearStill on the guide example",
    () =>
      Effect.gen(function*() {
        const drawNear = (model: Swimlane, width?: number, previous?: Scene.Scene) =>
          td.drawing().succeedEffect(model, { width, previous })
        // nearStill on Swimlane's guide example at natural, narrow and wide widths.
        const guide = yield* decodeSwimlane(Swimlane.guide.example)
        for (const width of [undefined, 390, 1440]) {
          const first = (yield* drawNear(guide, width)).scene
          const again = (yield* drawNear(guide, width, first)).scene
          expect(again).toEqual(first)
        }
        // Two parallel steps in one lane: an edit that flips their fresh order keeps their previous order under `previous`.
        const before: Swimlane = {
          nodes: [
            { id: "s", label: "Start", group: "l1" },
            { id: "a", label: "Step A", group: "l2" },
            { id: "b", label: "Step B", group: "l2" },
            { id: "e1", label: "End 1", group: "l1" },
            { id: "e2", label: "End 2", group: "l1" }
          ],
          edges: [
            { from: "s", to: "a" },
            { from: "s", to: "b" },
            { from: "a", to: "e1" },
            { from: "b", to: "e2" }
          ],
          groups: [{ id: "l1", label: "Lane 1" }, { id: "l2", label: "Lane 2" }],
          layout: { direction: "TB" }
        }
        const after: Swimlane = {
          ...before,
          edges: [
            { from: "s", to: "b" },
            { from: "s", to: "a" },
            { from: "b", to: "e1" },
            { from: "a", to: "e2" }
          ]
        }
        const sBefore = (yield* drawNear(before, 1440)).scene
        const sFresh = (yield* drawNear(after, 1440)).scene
        const sNear = (yield* drawNear(after, 1440, sBefore)).scene
        expect(sBefore.points["nodes/a"]?.x).toBeLessThan(sBefore.points["nodes/b"]?.x ?? 0)
        expect(sFresh.points["nodes/b"]?.x).toBeLessThan(sFresh.points["nodes/a"]?.x ?? 0)
        expect(sNear.points["nodes/a"]?.x).toBeLessThan(sNear.points["nodes/b"]?.x ?? 0)
        // A nested group inside a lane hands its members' previous places to the inner engine so an added step moves less.
        const ids = ["a", "b", "c", "d", "e", "f"]
        const pairs: ReadonlyArray<readonly [string, string]> = [
          ["a", "b"],
          ["a", "c"],
          ["b", "d"],
          ["c", "d"],
          ["d", "e"],
          ["c", "f"]
        ]
        const nestBefore: Swimlane = {
          nodes: Array.map(ids, (id) => ({ id, label: `Step ${id}`, group: "sub" })),
          edges: Array.map(pairs, ([from, to]) => ({ from, to })),
          groups: [{ id: "lane", label: "Lane" }, { id: "sub", label: "Sub", parent: "lane" }]
        }
        const nestAfter: Swimlane = {
          ...nestBefore,
          nodes: [...nestBefore.nodes, { id: "y", label: "Step y", group: "sub" }],
          edges: [...nestBefore.edges, { from: "a", to: "y" }]
        }
        const n1 = (yield* drawNear(nestBefore, 1440)).scene
        const nFresh = (yield* drawNear(nestAfter, 1440)).scene
        const nNear = (yield* drawNear(nestAfter, 1440, n1)).scene
        const drift = (s: Scene.Scene) =>
          Number.ReducerMax.combineAll(Array.map(ids, (id) =>
            Math.hypot(
              (s.points[`nodes/${id}`]?.x ?? 0) - (n1.points[`nodes/${id}`]?.x ?? 0),
              (s.points[`nodes/${id}`]?.y ?? 0) - (n1.points[`nodes/${id}`]?.y ?? 0)
            )))
        expect(drift(nFresh)).toBeGreaterThan(10)
        expect(drift(nNear)).toBeLessThan(2)
      })
  )
})
