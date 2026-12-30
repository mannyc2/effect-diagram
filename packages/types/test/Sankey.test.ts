import * as Diagram from "@effect-diagram/core/Diagram"
import * as DragTarget from "@effect-diagram/core/DragTarget"
import * as Mermaid from "@effect-diagram/core/Mermaid"
import * as Data from "@effect-diagram/doc/Data"
import * as Drag from "@effect-diagram/drag/Drag"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Testing from "@effect-diagram/testing/testing/text"
import { Sankey } from "@effect-diagram/types/types/sankey"
import { mermaid } from "@effect-diagram/types/types/sankey/mermaid"
import { expect, layer } from "@effect/vitest"
import { assertDefined } from "@effect/vitest/utils"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Result from "effect/Result"
import * as String from "effect/String"
import docs from "../../effect-diagram/test/corpus/sankey-docs.json" with { type: "json" }
import { isText } from "./tags.ts"
import * as TestDiagram from "./TestDiagram.ts"

const td = new TestDiagram.Asserts(Sankey, mermaid)
const read = td.reading().succeed
const write = td.writing().succeed
const draw = (model: Sankey, width = 768) => td.drawing().succeedEffect(model, { width })
const laws = td.laws()
const { box, codes, mark } = TestDiagram.Asserts
const models = Array.map(docs, (text) => read(text).model)
const flow: Sankey = {
  nodes: [{ name: "a" }, { name: "b" }, { name: "c" }],
  links: [{ source: "a", target: "b", value: 3 }, { source: "b", target: "c", value: 2 }]
}

layer(Testing.TestTextMetrics.layer())("Sankey", (it) => {
  it.effect("passes every law, on its own models and the corpus's", () =>
    Effect.gen(function*() {
      for (const options of [{}, { models }]) yield* laws.verifyEffect(options)
    }))

  it.effect("the corpus law holds on Mermaid's eight examples", () => laws.verifyCorpusEffect(docs, "sankey", 8))

  it("reads either header, quoted fields, a value's leading number, and the config", () => {
    const { model, problems } = read(
      "---\ntitle: Energy\nconfig:\n  sankey:\n    width: 500\n    nodePadding: 0\n    showValues: true\n" +
        "    prefix: \"$\"\n    suffix: \" TWh\"\n    labelStyle: outlined\n    nodeAlignment: left\n    linkColor: target\n" +
        "    nodeColors:\n      Coal: \"#333\"\n---\nsankey-beta\n\nCoal,\"Power, \"\"grid\"\"\",5.5kg\n  Gas , Power , 2\n" +
        "Power,\"two\nlines\",7\n"
    )
    expect(problems).toEqual([])
    expect(model).toEqual({
      title: "Energy",
      nodes: [{ name: "Coal", color: "#333" }, { name: "Power, \"grid\"" }, { name: "Gas" }, { name: "Power" }, {
        name: "two\nlines"
      }],
      links: [
        { source: "Coal", target: "Power, \"grid\"", value: 5.5 },
        { source: "Gas", target: "Power", value: 2 },
        { source: "Power", target: "two\nlines", value: 7 }
      ],
      width: 500,
      nodePadding: 0,
      prefix: "$",
      suffix: " TWh",
      outlined: true,
      alignment: "left",
      linkColor: "target"
    })
  })

  it("reads a name in quotes over two lines, a quoted word in it, and a brace in one without quotes", () => {
    const names = ["say \"hi\" to\nall", "b", "c{"]
    const model: Sankey = {
      nodes: Array.map(names, (name) => ({ name })),
      links: [{ source: "say \"hi\" to\nall", target: "b", value: 1 }, { source: "c{", target: "b", value: 2 }]
    }
    const text = "sankey\n\"say \"\"hi\"\" to\nall\",b,1\nc{,b,2\n"
    expect(read(text).model.links).toEqual(model.links)
    expect(write(model)).toMatchObject({ text, problems: [] })
  })

  it("refuses what Mermaid refuses, and says what it cannot hold", () => {
    const fails = (text: string) => Result.isFailure(Mermaid.read([mermaid])(`sankey\n${text}`))
    expect(Array.map(["A,B", "A,B,-1", "A,B,x", "\"A,B,1", "A,B,1,2"], fails)).toEqual([true, true, true, true, true])
    const { model, problems } = read(
      "---\nconfig:\n  sankey:\n    linkColor: gradient\n    height: 0\n---\nsankey\nA,B,1"
    )
    // A height under its minimum is a warning, and the model keeps its default.
    expect([model.linkColor, model.height, Array.map(problems, (p) => [p.code, p.severity, p.message])]).toEqual([
      undefined,
      undefined,
      [
        ["lossy", "info", "linkColor gradient is drawn as source"],
        ["unsupported", "warning", "config.sankey.height takes a number from 1, not 0: the default is kept"]
      ]
    ])
  })

  it("writes what the model holds back as Mermaid and config, and says what reads back otherwise", () => {
    const seventh = models[7]
    assertDefined(seventh)
    const model: Sankey = {
      ...seventh,
      title: "Energy",
      width: 500,
      nodePadding: 0,
      prefix: "$",
      suffix: " TWh",
      outlined: true,
      alignment: "left",
      linkColor: "#ccc"
    }
    const { text, problems } = write(model)
    expect([problems, String.includes(text, "nodePadding: 0"), String.includes(text, "Electricity grid: \"#4e79a7\"")])
      .toEqual([
        [],
        true,
        true
      ])
    expect(read(text).model).toEqual(model)
    const quoted: Sankey = {
      nodes: [{ name: "Heat, \"homes\"" }, { name: "two\nlines" }],
      links: [{ source: "Heat, \"homes\"", target: "two\nlines", value: 1.5 }]
    }
    expect(read(write(quoted).text).model).toEqual(quoted)
    // Names are trimmed, and only a flow names a node.
    const { problems: lost } = write({
      nodes: [{ name: "b" }, { name: " a" }, { name: "lonely" }],
      links: [{ source: " a", target: "b", value: 1 }]
    })
    expect(Array.map(lost, (p) => p.message)).toEqual([
      "the text adds {\"name\":\"a\"} at /nodes/b",
      "/nodes/ a is not kept",
      "/nodes/lonely is not kept",
      "/links/ a->b is not kept",
      "the text adds {\"source\":\"a\",\"target\":\"b\",\"value\":1} at /links"
    ])
  })

  it.effect("checks for nothing to draw, flows into themselves or round a loop, colours, and names", () =>
    Effect.gen(function*() {
      const at = (m: Sankey) =>
        draw(m).pipe(
          Effect.map((d) =>
            Array.map(Array.filter(d.problems, (p) => String.startsWith(p.code, "sankey/")), (p) => [p.code, p.at])
          )
        )
      const two = [{ name: "a" }, { name: "b" }]
      expect(yield* at({ nodes: [], links: [] })).toEqual([["sankey/empty", "/links"]])
      expect(yield* at({ nodes: two, links: [{ source: "a", target: "b", value: 0 }] })).toEqual([[
        "sankey/zero",
        "/links"
      ]])
      const self = { source: "a", target: "a", value: 1 }
      expect(yield* at({ nodes: two, links: [{ source: "a", target: "b", value: 1 }, self] })).toEqual([
        ["sankey/self", "/links/a->a"]
      ])
      const loop = [{ source: "a", target: "b", value: 1 }, { source: "b", target: "a", value: 1 }]
      expect(yield* at({ nodes: two, links: loop })).toEqual([["sankey/cycle", "/links"]])
      expect(
        yield* at({
          nodes: [{ name: "a/b", color: "nope" }, { name: "c" }],
          links: [{ source: "a/b", target: "c", value: 1 }],
          linkColor: "rainbow"
        })
      ).toEqual([["sankey/color", "/nodes/a~1b/color"], ["sankey/color", "/linkColor"]])
      const named = Diagram.problems(Sankey, {
        nodes: [{ name: "a" }, { name: "a" }],
        links: [{ ...self, target: "z" }]
      })
      expect(Array.map(named, (p) => [p.code, p.at])).toEqual([["duplicate-id", "/nodes/1"], [
        "dangling-ref",
        "/links/a->z/target"
      ]])
    }))

  it.effect("reads CSV as its flows, the nodes in the order the rows name them", () =>
    Effect.gen(function*() {
      const read = yield* Data.csv(Sankey)("from,to,amount\nCoal,Power,40\nGas,Power,\"1,250\"\nPower,Homes,45\n")
      expect(read).toEqual({
        nodes: [{ name: "Coal" }, { name: "Power" }, { name: "Gas" }, { name: "Homes" }],
        links: [
          { source: "Coal", target: "Power", value: 40 },
          { source: "Gas", target: "Power", value: 1250 },
          { source: "Power", target: "Homes", value: 45 }
        ]
      })
      const bad = yield* Effect.flip(Data.csv(Sankey)("from,to,amount\nCoal,Power,lots\n"))
      expect(bad.reason).toMatchObject({
        problems: [{ code: "wrong-value", at: "/links/Coal->Power/value" }]
      })
    }))

  it.effect("draws every input at 390, 768 and 1440 inside the room, every node's bar and label, overlaps said", () =>
    Effect.gen(function*() {
      for (const [i, model] of models.entries()) {
        for (const width of [390, 768, 1440]) {
          const { problems, scene } = yield* draw(model, width)
          expect(scene.width * scene.fit.scale).toBeLessThanOrEqual(width)
          expect(codes(problems)).not.toContain("scrolls")
          // The lint takes a band's colour without its opacity, so a label on a band reads as low contrast; the
          // audit measures the drawn page instead (6.9:1 at the least on the corpus).
          const found = Array.filter(Scene.lint(scene), (p) => p.code !== "small-target" && p.code !== "low-contrast")
          const said = Array.map(problems, (p) => `${p.code} ${p.message}`)
          for (const p of found) expect(said).toContain(`${p.code} ${p.message}`)
          // Only the 48 nodes of Mermaid's first example crowd 390 and 768: a pair of labels, said, and labels that
          // run across another column's bar (nine at 390, one at 768), said since the lint finds words over shapes.
          expect(found.length).toBeLessThanOrEqual(i === 0 && width < 1440 ? (width === 390 ? 10 : 2) : 0)
          for (const n of model.nodes) {
            expect([mark(scene, `nodes/${n.name}`)._tag, mark(scene, `nodes/${n.name}#label`)._tag])
              .toEqual(["Rect", "Text"])
          }
        }
      }
    }))
})

layer(Testing.TestTextMetrics.layer())("Sankey", (it) => {
  it.effect("sets a label clear of every band and every other bar, or says it could not; the outer columns' outside", () =>
    Effect.gen(function*() {
      // A label covers a shape where one of the points 2 px apart inside it lies inside the shape.
      const covers = (scene: Scene.Scene, label: Scene.Mark, own: string) => {
        const b = Scene.bounds([label])
        const shapes = Array.filter(scene.marks, (k) => (k.role === "edge" || k.role === "node") && k.id !== own)
        for (let x = b.x + 1; x < b.x + b.width - 1; x += 2) {
          for (let y = b.y + 1; y < b.y + b.height - 1; y += 2) {
            if (Array.some(shapes, (k) => Scene.distance(k, { x, y }) === 0)) return true
          }
        }
        return false
      }
      let clear = 0
      for (const model of models) {
        for (const width of [390, 768, 1440]) {
          const { problems, scene } = yield* draw(model, width)
          const said = Array.map(Array.filter(problems, (p) => p.code === "overlap"), (p) => p.at)
          for (const n of model.nodes) {
            const covered = covers(scene, mark(scene, `nodes/${n.name}#label`), `nodes/${n.name}`)
            if (covered) {
              expect(said, `${width}: ${n.name}`).toContain(
                `/nodes/${String.replace(String.replace(n.name, /~/g, "~0"), /\//g, "~1")}`
              )
            } else clear++
          }
        }
      }
      expect(clear).toBeGreaterThan(0)
      // a's label left of its bar, c's right of its bar, b's clear beside, above or below its own.
      const { problems, scene } = yield* draw(flow)
      expect(codes(problems)).toEqual([])
      expect(box(scene, "nodes/a#label").x + box(scene, "nodes/a#label").width).toBeLessThan(box(scene, "nodes/a").x)
      expect(box(scene, "nodes/c#label").x).toBeGreaterThan(box(scene, "nodes/c").x + box(scene, "nodes/c").width)
      for (const n of ["a", "b", "c"]) {
        expect(covers(scene, mark(scene, `nodes/${n}#label`), `nodes/${n}`), n).toBe(false)
      }
    }))

  it.effect("writes each node's flow with its prefix and suffix unless showValues is false, and outlines on asking", () =>
    Effect.gen(function*() {
      const lines = (m: Sankey) =>
        draw(m).pipe(
          Effect.map((d) => {
            const k = mark(d.scene, "nodes/b#label")
            return isText(k) ? k.lines : []
          })
        )
      expect(yield* lines({ ...flow, prefix: "$", suffix: " k" })).toEqual(["b $3 k"])
      expect(yield* lines({ ...flow, showValues: false })).toEqual(["b"])
      expect(Array.some((yield* draw({ ...flow, outlined: true })).scene.marks, (k) => k.id === "nodes/b#label#back"))
        .toBe(
          true
        )
      expect((yield* draw(flow)).scene.description).toBe("A Sankey diagram of 3 nodes and 2 flows: a to b 3; b to c 2.")
    }))

  it.effect("colours a band by its source, its target or one colour, and a bar by its node's colour", () =>
    Effect.gen(function*() {
      const fill = (s: Scene.Scene, id: string) => mark(s, id).paint?.fill
      const coloured: Sankey = { ...flow, nodes: [{ name: "a", color: "#e15759" }, { name: "b" }, { name: "c" }] }
      const source = (yield* draw(coloured)).scene
      expect([fill(source, "nodes/a"), fill(source, "links/a->b")]).toEqual(["#e15759", "#e15759"])
      expect(fill((yield* draw({ ...coloured, linkColor: "target" })).scene, "links/a->b")).toBe(
        fill(source, "nodes/b")
      )
      expect(fill((yield* draw({ ...coloured, linkColor: "#888" })).scene, "links/b->c")).toBe("#888")
    }))

  it.effect("sizes the chart and nudges a node or a band with layout rules", () =>
    Effect.gen(function*() {
      const rules = (...r: NonNullable<NonNullable<Sankey["layout"]>["rules"]>) =>
        draw({ ...flow, layout: { rules: r } })
      const plain = (yield* draw(flow)).scene
      const sized = (yield* rules({ _tag: "Size", targets: ["sankey"], width: 300, height: 200 })).scene
      expect([plain.width - sized.width, plain.height - sized.height]).toEqual([300, 200])
      const nudged = (yield* rules({ _tag: "Nudge", targets: ["nodes/a"], dx: 1 })).scene
      expect(box(nudged, "nodes/a").x - box(plain, "nodes/a").x).toBeCloseTo(14, 6)
      expect(box(nudged, "nodes/a#label").x - box(plain, "nodes/a#label").x).toBeCloseTo(14, 6)
      const band = (yield* rules({ _tag: "Nudge", targets: ["links/a->b"], dy: 1 })).scene
      expect(box(band, "links/a->b").y - box(plain, "links/a->b").y).toBeCloseTo(14, 6)
      expect(codes((yield* rules({ _tag: "Size", targets: ["a"], width: 300 })).problems)).toContain("unmet")
    }))

  it.effect("reports a rule it does not honour and an engine that is not its own", () =>
    Effect.gen(function*() {
      const { problems } = yield* draw({
        ...flow,
        layout: { engine: "layered", rules: [{ _tag: "Order", targets: ["a"] }] }
      })
      expect(Array.map(problems, (p) => [p.code, p.at])).toEqual([
        ["unknown-engine", "/layout/engine"],
        ["unhonored", "/layout/rules/0"]
      ])
    }))

  it.effect("a press on a band holds the flow for a value drag, and a drop sets its value", () =>
    Effect.scoped(Effect.gen(function*() {
      // Two sources into one node: a's band, above b's, is the smaller, so its value moves it.
      const model: Sankey = {
        nodes: [{ name: "a" }, { name: "b" }, { name: "c" }, { name: "d" }],
        links: [{ source: "a", target: "c", value: 3 }, { source: "b", target: "c", value: 5 }, {
          source: "c",
          target: "d",
          value: 8
        }]
      }
      const { scene } = yield* draw(model, 768)
      const part = "links/a->c"
      const target = DragTarget.make(Sankey)
      const b = box(scene, part)
      const at = { x: b.x + b.width / 2, y: b.y + b.height / 2 }
      // A link has ends, but its band is a closed outline: a press on it holds the band's body, not an end.
      expect(target.hasEnds?.(part, model)).toBe(true)
      expect(Drag.grabOf(scene, part, at, true)._tag).toBe("Body")
      const session = yield* Drag.start(target, { state: model, scene, part, pointer: Drag.sample(at, 0, 0) })
      expect(Array.map(Drag.reach(yield* session.spec), (c) => [c.gesture, c.patch[0]?.path])).toEqual([
        ["value", "/links/a->c/value"],
        ["value", "/links/a->c/value"]
      ])
      // Pulled down: the band thickens under the pointer, so a's flow to c grows.
      for (let k = 1; k <= 10; k++) {
        yield* session.move(Drag.sample({ x: at.x, y: at.y + 6 * k }, k, 16 * k))
        yield* session.awaitSettled
      }
      const set = Option.getOrUndefined(Option.flatMap(yield* session.drop, (c) => Array.head(c.patch)))
      expect(set !== undefined && "value" in set && typeof set.value === "number" && set.value > 3).toBe(true)
      // A drag sets a flow to 100 times what the flows come to at most (3 + 5 + 8 = 16: 1,600), as it does a pie's
      // slice: its target refuses more, which the Schema takes.
      const flowOf = (value: number): Diagram.Choice => ({
        key: `value:${value}`,
        gesture: "value",
        label: `Set a to c to ${value}`,
        patch: [{ op: "replace", path: "/links/a->c/value", value }],
        layout: []
      })
      expect(Option.map(target.apply(model, flowOf(1600)), (m) => m.links[0]?.value)).toEqual(Option.some(1600))
      expect(target.apply(model, flowOf(1600.01))).toEqual(Option.none())
    })))
})
