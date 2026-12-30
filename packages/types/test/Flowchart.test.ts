import * as Diagram from "@effect-diagram/core/Diagram"
import * as Mermaid from "@effect-diagram/core/Mermaid"
import * as Patch from "@effect-diagram/doc/Patch"
import type * as Layout from "@effect-diagram/layout/Layout"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Testing from "@effect-diagram/testing/testing"
import * as Text from "@effect-diagram/text/Text"
import { Flowchart } from "@effect-diagram/types/types/flowchart"
import { mermaid } from "@effect-diagram/types/types/flowchart/mermaid"
import { expect, layer } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Formatter from "effect/Formatter"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as Result from "effect/Result"
import * as String from "effect/String"
import * as Struct from "effect/Struct"
import docs from "../../effect-diagram/test/corpus/flowchart-docs.json" with { type: "json" }
import real from "../../effect-diagram/test/corpus/flowchart-real.json" with { type: "json" }
import { isEllipse, isPath, isRect, isText } from "./tags.ts"
import * as TestDiagram from "./TestDiagram.ts"

const td = new TestDiagram.Asserts(Flowchart, mermaid)
const reading = td.reading()
const read = (text: string): Flowchart => reading.succeed(text).model
const write = td.writing().succeed
const draw = (model: Flowchart, width = 1440) => td.drawing().succeedEffect(model, { width })
const laws = td.laws()
const { codes } = TestDiagram.Asserts
const marks = (scene: Scene.Scene, part: string) => Array.filter(scene.marks, (m) => m.part === part)

layer(Testing.TestTextMetrics.layer())("Flowchart", (it) => {
  it.effect("passes every law", () =>
    // An invisible line (`~~~`) only spaces its ends, as Mermaid's does: the type says it has no mark.
    Testing.laws(Flowchart, { runs: 10 }))

  it.effect(
    "the corpus law holds on Mermaid's 114 examples and the two real flowcharts",
    () => laws.verifyCorpusEffect([...docs, ...real], "flowchart", 116)
  )

  it.effect("wraps a label down the page by the look's own wrap: at 10 em by the standard 14, and wider when it says so", () =>
    Effect.gen(function*() {
      const flow = (wrap?: number): Flowchart => ({
        nodes: [{ id: "a", label: "Ask again every minute for ten minutes while the customer waits for an answer" }],
        edges: [],
        layout: { direction: "TB" },
        ...(wrap === undefined ? {} : { look: { metrics: { label: { wrap } } } })
      })
      const linesAt = (wrap?: number) =>
        Effect.map(draw(flow(wrap)), ({ scene }) => {
          const label = Array.filter(marks(scene, "nodes/a"), isText)[0]
          return { lines: label?.lines.length ?? 0, widest: Array.reduce(label?.widths ?? [], 0, Number.max) }
        })
      const standard = yield* linesAt()
      expect(yield* linesAt(14)).toEqual(standard)
      // 10 em of 14 px, then twice that.
      expect(standard.widest).toBeLessThanOrEqual(140)
      const wide = yield* linesAt(28)
      expect(wide.widest).toBeGreaterThan(140)
      expect(wide.widest).toBeLessThanOrEqual(280)
      expect(wide.lines).toBeLessThan(standard.lines)
      // A narrow wrap is taken as it is: 10 em is 10 em, and 6 is 6.
      expect(yield* linesAt(10)).toEqual(standard)
      expect((yield* linesAt(6)).widest).toBeLessThanOrEqual(84)
    }))

  it("reads shapes by bracket, by name and by alias, and the seven beyond Mermaid's table", () => {
    const m = read(`flowchart LR
  a{{six}} --> b[(db)] --> c@{ shape: folder, label: "Files" } --> d@{ shape: docs } --> e@{ shape: cloud }
  f[plain] --> g@{ shape: nope }`)
    expect(Array.map(m.nodes, (n) => n.shape)).toEqual([
      "hexagon",
      "cylinder",
      "folder",
      "docs",
      "cloud",
      undefined,
      undefined
    ])
    expect(m.nodes[2]?.label).toBe("Files")
    const { problems } = reading.succeed(`flowchart LR\n  g@{ shape: nope }`)
    expect(codes(problems)).toContain("unsupported")
  })

  it.effect("reads lines that end at groups, invisible lines, tails, lengths and links", () =>
    Effect.gen(function*() {
      const m = read(`flowchart TB
  subgraph one [The first]
    a
  end
  z --> one
  b ~~~ c
  c <--> d
  d o--x e
  e ----> f
  click f href "https://example.org" _blank`)
      expect(m.groups?.[0]).toEqual({ id: "one", label: "The first" })
      expect(m.edges[0]).toEqual({ from: "z", to: "one" })
      expect(m.edges[1]).toMatchObject({ line: "invisible" })
      expect(m.edges[2]).toEqual({ from: "c", to: "d", tail: "arrow" })
      expect(m.edges[3]).toMatchObject({ head: "cross", tail: "circle" })
      expect(m.edges[4]).toMatchObject({ length: 3 })
      expect(Option.getOrUndefined(Array.findFirst(m.nodes, (n) => n.id === "f"))?.link).toBe("https://example.org")
      const { scene, problems } = yield* draw(m)
      expect(codes(problems)).not.toContain("omitted")
      expect(marks(scene, "edges/z->one").length).toBeGreaterThan(0)
      expect(Array.filter(marks(scene, "edges/b->c"), (k) => k.role === "edge")).toEqual([])
      expect(Option.getOrUndefined(Array.findFirst(scene.marks, (k) => k.id === "nodes/f"))).toMatchObject({
        link: "https://example.org"
      })
    }))

  it("writes what it reads and reads it back equal", () => {
    const text = `flowchart LR
  a([start]) -->|go| b{choose}
  b -. no .-> c[[sub]]
  b == yes ==> d>flag]
  classDef hot fill:#f96
  class d hot`
    const m = read(text)
    const written = write(m)
    expect(written.problems).toEqual([])
    expect(read(written.text)).toEqual(m)
  })

  it.effect("draws its classDef, class and style lines: the pipeline merges the model's look", () =>
    Effect.gen(function*() {
      const m = read(
        `flowchart LR\n  a --> b\n  classDef hot fill:#f96,stroke:#333\n  class a hot\n  style b fill:#bbf`
      )
      const { scene } = yield* draw(m)
      const node = (id: string) =>
        Option.getOrUndefined(Array.findFirst(scene.marks, (k) => k.part === `nodes/${id}` && k.role === "node"))
      expect(node("a")?.paint).toMatchObject({ fill: "#f96", stroke: "#333" })
      expect(node("b")?.paint).toMatchObject({ fill: "#bbf" })
      const { look, ...plain } = m
      expect(look).toBeDefined()
      expect(Array.some((yield* draw(plain)).scene.marks, (k) => k.paint?.fill === "#f96")).toBe(false)
    }))

  it.effect("draws in each of its forms and with each of its engines, and an engine it lacks with layered, reported", () =>
    Effect.gen(function*() {
      const m = read(`flowchart\n  a --> b --> c\n  b --> d`)
      for (const form of ["wide", "tall", "narrow", "rail"]) {
        const { scene } = yield* draw({ ...m, layout: { forms: [form] } })
        expect(scene.fit.form).toBe(form)
      }
      for (const engine of ["layered", "stress", "grid", "tree", "manual", "rail"]) {
        const { problems, scene } = yield* draw({ ...m, layout: { engine } })
        expect([scene.engine, codes(problems)]).toEqual([engine, []])
        const nodes = Array.map(Array.filter(scene.marks, (k) => k.role === "node"), (k) => k.part)
        expect(nodes, engine).toEqual(["nodes/a", "nodes/b", "nodes/c", "nodes/d"])
      }
      expect(Mermaid.read([mermaid])("flowchart LR\n  a@{ shape: blob }")).toMatchObject({
        _tag: "Success",
        success: {
          problems: [{ code: "unsupported", severity: "warning", message: "node a's shape blob is drawn as a box" }]
        }
      })
      const elk = yield* draw({ ...m, layout: { engine: "elk" } })
      expect(elk.scene.engine).toBe("layered")
      const unknown = Option.getOrUndefined(Array.findFirst(elk.problems, (p) => p.code === "unknown-engine"))
      expect(unknown?.fix).toEqual([{ op: "replace", path: "/layout/engine", value: "layered" }])
      const fixed = Patch.apply(Flowchart)({ ...m, layout: { engine: "elk" } }, unknown?.fix ?? [])
      expect(Result.isSuccess(fixed)).toBe(true)
      if (Result.isSuccess(fixed)) {
        const redrawn = yield* draw(fixed.success)
        expect([redrawn.scene.engine, redrawn.problems, redrawn.scene.marks]).toEqual(["layered", [], elk.scene.marks])
      }
      // Nudge is the drawing's to apply: no engine moves a part after placement.
      const label = (s: Scene.Scene) =>
        Option.getOrUndefined(Array.findFirst(s.marks, (k) => k.part === "nodes/b" && isText(k)))
      const before = label((yield* draw(m)).scene)
      const after = label((yield* draw({ ...m, layout: { rules: [{ _tag: "Nudge", targets: ["b"], dy: 1 }] } })).scene)
      expect(isText(before) && isText(after) && after.y - before.y).toBe(
        isText(before) && before.font.size
      )
    }))

  it.effect("passes by unlaid a form its groups or its rows cannot fit, drawing what the full ladder draws", () =>
    Effect.gen(function*() {
      let laid = 0
      const counted = {
        ...Flowchart,
        drawing: (m: Flowchart, c: Diagram.DrawAttempt) => (laid++, Flowchart.drawing(m, c))
      }
      const bare = { ...counted, forms: Array.map(Flowchart.forms, ({ needs: _, ...f }) => f) }
      const grouped = read(`flowchart LR\n  subgraph one [The first]\n    a --> b --> c\n  end\n  c --> d --> e`)
      const rows = read(`flowchart TB\n  r --> a & b & c & d & e & f`)
      // At 320 px each lays out its tight wide form only: the plain one is wider than the room, by its least width.
      for (const m of [grouped, rows]) {
        laid = 0
        const told = yield* Diagram.draw(counted, m, { width: 320 })
        const once = laid
        laid = 0
        const all = yield* Diagram.draw(bare, m, { width: 320 })
        // A preparation holds its Stage-1 tree, which vitest compares field by field: preparations are equal by scene.
        expect({ ...told, prepared: told.prepared.scene }).toEqual({ ...all, prepared: all.prepared.scene })
        expect([once, laid, told.scene.fit.form]).toEqual([1, 2, "wide"])
      }
    }))

  it.effect("draws each responsive range from the last scene given, as draw does at its width", () =>
    Effect.gen(function*() {
      // Fresh, a's lines reach b, c and d in that order; the last scene, of the lines written the other way, has d first.
      const model = read(`flowchart LR\n  a --> b & c & d`)
      const other = read(`flowchart LR\n  a --> d & c & b`)
      const previous = (yield* draw(other)).scene
      const ranges = yield* Diagram.responsive(Flowchart, model, { min: 320, max: 1440, previous })
      for (const { from, problems, scene } of ranges) {
        const near = yield* Diagram.draw(Flowchart, model, { width: from, previous })
        expect([scene, problems], `${from}`).toEqual([near.scene, near.problems])
        expect(scene, `${from}`).not.toEqual((yield* draw(model, from)).scene)
      }
    }))
})

layer(Testing.TestTextMetrics.layer())("Flowchart", (it) => {
  it.effect(
    "never passes its room by rounding: format-markdown-readme's flowchart is drawn 390 wide at 390, at full size",
    () =>
      Effect.gen(function*() {
        // Its parts' sizes rounded up laid it out 391.28 px wide, scaled 0.997 (lane fixes-e): the margins take that.
        const m: Flowchart = {
          nodes: [{ id: "write", label: "Write the model" }, { id: "check", label: "Check", shape: "diamond" }, {
            id: "draw",
            label: "Draw"
          }],
          edges: [{ from: "write", to: "check" }, { from: "check", to: "draw", label: "ok" }]
        }
        const { scene } = yield* draw(m, 390)
        expect([scene.fit.form, scene.fit.scale]).toEqual(["wide", 1])
        expect(scene.width).toBeLessThanOrEqual(390)
        expect(Number.ReducerMin.combineAll(Array.map(scene.marks, (k) => Scene.bounds([k]).x))).toBeGreaterThanOrEqual(
          12
        )
      }).pipe(Effect.provideService(Text.TextMetrics, Text.metricsBuiltin))
  )

  it.effect(
    "runs the rail form's lines clear of its stops' words: a line past stops nearer the rail takes a lane left of them",
    () =>
      Effect.gen(function*() {
        // Cut down from the layout gate's 20-node graph (perf-layout-budgets at 390, lane fixes-e): n11 -> n15 passes n1, n2
        // and n5, nearer the rail, and its one curve crossed their words.
        const m = read(`flowchart TB
  n0["Node number 0"] --> n1["Node number 1"]
  n1 --> n2["Node number 2"]
  n0 --> n11["Node number 11"]
  n11 --> n14["Node number 14"]
  n11 --> n15["Node number 15"]
  n5["Node number 5"] --> n15
  n15 --> n0`)
        const { problems, scene } = yield* draw({ ...m, layout: { forms: ["rail"] } }, 390)
        expect(scene.fit.form).toBe("rail")
        expect(Array.map(Array.filter(problems, (p) => p.code === "overlap"), (p) => p.message)).toEqual([])
        // Each lane runs left of every dot: no point of a line that leaves its stops sideways is right of a dot it passes.
        const dots = Array.filter(Array.filter(scene.marks, isEllipse), (k) => k.role === "node")
        const left = Number.ReducerMin.combineAll(Array.map(dots, (k) => k.cx - k.rx))
        const lane = (id: string) => {
          const line = Option.getOrUndefined(Array.findFirst(scene.marks, (k) => k.id === id))
          return isPath(line)
            ? Number.ReducerMin.combineAll(Array.filter(line.outline.contours[0]?.points ?? [], (_, i) => i % 2 === 0))
            : NaN
        }
        expect(lane("edges/n11->n15")).toBeLessThan(left)
        expect(lane("edges/n15->n0")).toBeLessThan(left)
      })
  )

  it.effect("gives parallel lines and self loops each their own label place, in every engine and form", () =>
    Effect.gen(function*() {
      const m: Flowchart = {
        nodes: [{ id: "a", label: "Alpha" }, { id: "b", label: "Beta" }, { id: "c", label: "Gamma" }],
        edges: [
          { from: "a", to: "b", label: "one" },
          { from: "a", to: "b", label: "two" },
          { from: "a", to: "b", label: "three" },
          { from: "b", to: "b", label: "again" },
          { from: "b", to: "c", label: "on" }
        ]
      }
      const engines = Array.map(["stress", "grid", "tree"], (engine) => ({ engine }))
      for (const layout of [{}, ...engines, { forms: ["rail"] }, { forms: ["tall"] }]) {
        for (const width of [390, 1440]) {
          const { problems } = yield* draw({ ...m, layout }, width)
          expect(codes(problems), Formatter.format({ layout, width })).not.toContain("overlap")
        }
      }
    }))

  it.effect("draws nested groups in alternating tints, and each shape's details", () =>
    Effect.gen(function*() {
      const m = read(`flowchart TB
  subgraph outer
    subgraph inner
      a@{ shape: cross-circ }
    end
  end`)
      const { scene } = yield* draw(m)
      const fill = (id: string) => Option.getOrUndefined(Array.findFirst(scene.marks, (k) => k.id === id))?.paint?.fill
      expect([fill("groups/outer"), fill("groups/inner")]).toEqual(["subtle", "muted"])
      expect(Array.filter(scene.marks, (k) => k.part === "nodes/a" && k.role === "decoration")).toHaveLength(2)
    }))
})

layer(Testing.TestTextMetrics.layer())("Flowchart: the rules of its layout", (it) => {
  it.effect("says a rule a group's own engine does not honour, and a rule that names no part", () =>
    Effect.gen(function*() {
      const model = read(`flowchart TB
  s --> x
  subgraph g
    x --> y
    y --> z
  end
  z --> t`)
      const rules: ReadonlyArray<Layout.Rule> = [
        { _tag: "Group", group: "g", engine: "manual" },
        { _tag: "Align", targets: ["x", "z"], axis: "x" },
        { _tag: "Nudge", targets: ["nowhere"], dx: 1 }
      ]
      const { problems } = yield* td.drawing().succeedEffect(model, { width: 1440, layout: { rules } })
      const said = Array.filter(problems, (p) => String.startsWith(p.at, "/layout/rules"))
      expect(Array.sort(Array.map(said, (p) => [p.code, p.at]), Array.makeOrder(Order.String))).toEqual([[
        "unhonored",
        "/layout/rules/1"
      ], [
        "unmet",
        "/layout/rules/2"
      ]])
      expect(Option.getOrUndefined(Array.findFirst(said, (p) => p.code === "unmet"))?.fix).toEqual([{
        op: "remove",
        path: "/layout/rules/2"
      }])
    }))

  it.effect("says which of a rule's names is no part here, with the nearest there is, and keeps it for the others", () =>
    Effect.gen(function*() {
      const model = read("flowchart TB\n  review --> ship\n  ship --> done")
      const rules: ReadonlyArray<Layout.Rule> = [
        { _tag: "Size", targets: ["reviw", "ship"], width: 200 },
        { _tag: "Size", targets: ["review", "nodes/done"], width: 90 },
        { _tag: "Align", targets: ["ship", "zz"], axis: "x" }
      ]
      const { problems, scene } = yield* td.drawing().succeedEffect(model, { width: 1440, layout: { rules } })
      expect(Array.filter(problems, (p) => String.startsWith(p.at, "/layout/rules"))).toEqual([
        // A name put right mends the rule: no fix takes it away.
        {
          code: "dangling-ref",
          severity: "warning",
          at: "/layout/rules/0",
          message: "the Size rule names reviw (did you mean review?): no part here"
        },
        {
          code: "dangling-ref",
          severity: "warning",
          at: "/layout/rules/2",
          message: "the Align rule names zz: no part here"
        }
      ])
      const widths = Array.map(
        ["review", "ship", "done"],
        (id) => Option.getOrUndefined(Array.findFirst(scene.marks, (m) => isRect(m) && m.part === `nodes/${id}`))
      )
      expect(widths).toMatchObject([{ width: 90 }, { width: 200 }, { width: 90 }])
    }))

  it.effect("says an empty name of a rule in quotes and once, and holds drawTotal with it", () =>
    Effect.gen(function*() {
      const model = read("flowchart TB\n  review --> ship")
      const rules: ReadonlyArray<Layout.Rule> = [{ _tag: "Nudge", targets: ["", "review", ""], dx: 1 }]
      const ruled: Flowchart = { ...model, layout: Struct.assign(model.layout ?? {}, { rules }) }
      const { problems } = yield* draw(ruled)
      expect(Array.filter(problems, (p) => String.startsWith(p.at, "/layout"))).toEqual([{
        code: "dangling-ref",
        severity: "warning",
        at: "/layout/rules/0",
        message: "the Nudge rule names \"\": no part here"
      }])
      yield* Testing.drawTotal(Flowchart, { models: [ruled] })
    }))

  it.effect("says a rule it does not keep for the parts it names beside the name that is no part here", () =>
    Effect.gen(function*() {
      const model = read("flowchart TB\n  subgraph box\n    a\n  end\n  a --> b")
      const rules: ReadonlyArray<Layout.Rule> = [{ _tag: "Nudge", targets: ["box", "zz"], dx: 1 }]
      const { problems } = yield* td.drawing().succeedEffect(model, { width: 1440, layout: { rules } })
      const at = "/layout/rules/0"
      expect(Array.filter(problems, (p) => p.at === at)).toEqual([
        { code: "dangling-ref", severity: "warning", at, message: "the Nudge rule names zz: no part here" },
        {
          code: "unmet",
          severity: "warning",
          at,
          message: "a nudge moves no group",
          fix: [{ op: "remove", path: at }]
        }
      ])
    }))

  it.effect("holds layoutHonest on a pin against the flow, which the drawing says at the rule's pointer", () =>
    Effect.gen(function*() {
      // a and c pinned to one line across a chain that runs a, b, c down: the ranks keep c two below a, and say so.
      // (layoutHonest measures pins against each other, so one pin alone is always met.)
      const model = read("flowchart TB\n  a --> b --> c")
      const rules: ReadonlyArray<Layout.Rule> = [{ _tag: "Pin", part: "a", y: 0 }, { _tag: "Pin", part: "c", y: 0 }]
      const ruled: Flowchart = { ...model, layout: Struct.assign(model.layout ?? {}, { rules }) }
      const { problems } = yield* draw(ruled)
      expect(Array.map(Array.filter(problems, (p) => String.startsWith(p.at, "/layout/rules")), (p) => [p.code, p.at]))
        .toEqual([
          ["pin-against-flow", "/layout/rules/1"]
        ])
      yield* Testing.layoutHonest(Flowchart, { models: [ruled] })
    }))

  it.effect("holds a pin that names the form drawn as one that names none, and leaves out one for another form", () =>
    Effect.gen(function*() {
      const m = read("flowchart TB\n  a --> b\n  a --> c")
      const pinned = (form: string | undefined) => {
        const pin = { _tag: "Pin", part: "b", x: 400, y: 300, ...(form !== undefined && { form }) } as const
        return draw({ ...m, layout: Struct.assign(m.layout ?? {}, { rules: [pin] }) })
      }
      const place = (scene: Scene.Scene) => scene.points["nodes/b"]
      const held = (yield* pinned(undefined)).scene
      const free = (yield* draw(m)).scene
      expect(place(held)).not.toEqual(place(free))
      expect(place((yield* pinned(held.fit.form)).scene)).toEqual(place(held))
      expect(place((yield* pinned("another")).scene)).toEqual(place(free))
    }))

  it.effect("breaks a word wider than its box at a case change, never leaving a line one or two characters", () =>
    Effect.gen(function*() {
      // The graph kit's types broke such a word by characters: "AuthenticatorA-ssertionRespon-se", "Wardl-ey".
      const m = read("flowchart TD\n  A[AuthenticatorAssertionResponse] --> B[OrderedCollectionPageAuthenticator]")
      for (const width of [390, 1440]) {
        const { scene } = yield* draw(m, width)
        const lines = (id: string) =>
          Array.flatMap(scene.marks, (k) => (k.id === `nodes/${id}#label` && isText(k) ? k.lines : []))
        expect(lines("A"), `at ${width}`).toEqual(["Authenticator", "AssertionResponse"])
        expect(Array.join(lines("B"), ""), `at ${width}`).toBe("OrderedCollectionPageAuthenticator")
      }
    }).pipe(Effect.provide(Text.layerBuiltin)))

  it("writes an empty label as the space Mermaid needs, and no class that is no name", () => {
    const { text } = write({
      nodes: [{ id: "A", label: "", class: "x]y ok" }, { id: "B" }],
      edges: [{ from: "A", to: "B", label: "" }]
    })
    expect(text).toBe("flowchart\n  A[\" \"]\n  B\n  A -->|\" \"| B\n  class A ok\n")
  })
})
