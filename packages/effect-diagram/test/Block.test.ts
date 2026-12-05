import { describe, expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Mermaid from "effect-diagram/Mermaid"
import * as Scene from "effect-diagram/Scene"
import * as Testing from "effect-diagram/testing"
import { BlockDiagram, Model as BlockModel } from "effect-diagram/types/block"
import type { Model_ as Model } from "effect-diagram/types/block"
import { mermaid } from "effect-diagram/types/block/mermaid"
import * as Effect from "effect/Effect"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import docs from "./corpus/block-docs.json" with { type: "json" }

const isModel = Schema.is(BlockModel)
const read = (text: string): Model => {
  const r = Mermaid.read([mermaid])(text)
  if (Result.isFailure(r)) throw new Error(JSON.stringify(r.failure.reason))
  if (!isModel(r.success.model)) throw new Error("reads to a model the type refuses")
  return r.success.model
}
const draw = (model: Model, width = 1440, layout: Model["layout"] = undefined) =>
  Effect.runSync(
    Diagram.draw(BlockDiagram)({ ...model, ...(layout && { layout }) }, { width }).pipe(
      Effect.provide(Testing.fixedText())
    )
  )
const boxOf = (scene: Scene.Scene, id: string) => Scene.bounds(scene.marks.filter((m) => m.id === id))

const SAMPLE = `block
  columns 3
  a["A label"] space:2
  block:g:2
    columns 2
    h(("Circle")) i>"Odd"]
  end
  arr<["Go"]>(right, down)
  b c
  a -- "x" --> b
  b -.-> c
  c <--> a
  classDef hot fill:#f96,stroke:#333
  class a,c hot
  style b fill:#9f6`

describe("BlockDiagram", () => {
  it.effect("passes every law", () =>
    Effect.gen(function*() {
      // A space is empty cells: nothing to draw.
      const space = (id: string, model: unknown) =>
        isModel(model) && model.blocks.some((b, i) => b.kind === "space" && (b.id ?? `#${i}`) === id)
      const results = yield* Testing.laws(BlockDiagram, {
        drawn: (part, model) => !(part.collection === "blocks" && space(part.id, model))
      })
      expect(results.filter((r) => !r.ok).map((r) => `${r.law}: ${r.message}`)).toEqual([])
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("the corpus law holds on Mermaid's 30 examples", () =>
    Effect.gen(function*() {
      const result = yield* Testing.corpus(mermaid, docs.map((text, i) => ({ name: `block #${i}`, text })))
      expect(result).toEqual({ law: "corpus", ok: true, held: 30, total: 30 })
    }))

  it("reads a grid's blocks, spaces, groups, arrows and spans, its edges and its classes", () => {
    const m = read(SAMPLE)
    expect(m.columns).toBe(3)
    expect(m.blocks).toEqual([
      { id: "a", label: "A label", class: "hot" },
      { kind: "space", span: 2 },
      { id: "g", kind: "group", span: 2, columns: 2 },
      { id: "h", label: "Circle", shape: "circle", parent: "g" },
      { id: "i", label: "Odd", shape: "odd", parent: "g" },
      { id: "arr", label: "Go", points: ["right", "down"] },
      { id: "b" },
      { id: "c", class: "hot" }
    ])
    expect(m.edges).toEqual([
      { from: "a", to: "b", label: "x" },
      { from: "b", to: "c", line: "dotted" },
      { from: "c", to: "a", tail: "arrow" }
    ])
    expect(m.look?.rules?.length).toBe(2)
    // A block an edge names first takes its place where a later line names it; `&nbsp;` is a space.
    const late = read("block\n  a --> b\n  block:g\n    b\n  end\n  x<[\"&nbsp;go\"]>(x)")
    expect(late.blocks).toEqual([
      { id: "a" },
      { id: "g", kind: "group" },
      { id: "b", parent: "g" },
      { id: "x", label: " go", points: ["x"] }
    ])
    // A group without an id is numbered; a span that is not a count is refused.
    expect(read("block\n  block\n    a\n  end\n  block\n  end").blocks.map((b) => b.id)).toEqual([
      "group-1",
      "a",
      "group-2"
    ])
    expect(Result.isFailure(Mermaid.read([mermaid])("block\n  a b:x c"))).toBe(true)
  })

  it("fills its columns in order, spans and groups taking their cells, blocks growing to fill them", () => {
    const { scene } = draw(read(docs[5] ?? ""))
    const [a, g1, h, i, j, g, g2, l] = ["a", "group1", "h", "i", "j", "g", "group2", "l"].map((id) =>
      boxOf(scene, `blocks/${id}`)
    )
    // `a:3` spans the three columns; group1 two of them with g beside it, as tall as it; group2 under both.
    expect(a?.width).toBeCloseTo((g1?.width ?? 0) + (g?.width ?? 0) + 24, 0)
    expect(g?.height).toBeCloseTo(g1?.height ?? 0, 0)
    expect(g?.x).toBeGreaterThan((g1?.x ?? 0) + (g1?.width ?? 0))
    expect(i?.y).toBeCloseTo(h?.y ?? NaN)
    expect(j?.x).toBeCloseTo(h?.x ?? NaN)
    expect(j?.y).toBeGreaterThan((h?.y ?? 0) + (h?.height ?? 0))
    expect(g2?.y).toBeGreaterThan((g1?.y ?? 0) + (g1?.height ?? 0))
    expect(l?.y).toBeGreaterThan(g2?.y ?? NaN)
    // Each width reports what does not fit: a row too long for 390 scrolls, said.
    const found = [390, 768, 1440].flatMap((width) =>
      docs.flatMap((text, k) =>
        draw(read(text), width).problems.filter((p) =>
          !["scrolls", "text-floor", "form-changed", "low-contrast"].includes(p.code)
        )
          .map((p) => `#${k}@${width} ${p.code}`)
      )
    )
    expect(found).toEqual([])
    // The authors' colours under their floors are kept and said, with the part and the ratio: text under 4.5:1 on
    // its own fill, an outline under 3:1 on what its block sits on where the block's fill does not part it from that.
    const low = docs.flatMap((text, k) =>
      draw(read(text), 390).problems.flatMap((p) => (p.code === "low-contrast" ? [`#${k} ${p.message}`] : []))
    )
    expect(low).toEqual([
      "#22 blocks/B (#333) on #161a1f in dark is 1.38:1, under 3:1",
      "#23 blocks/id1 (#333) on #111418 in dark is 1.46:1, under 3:1",
      "#23 blocks/id2 (#f66) on #ffffff in light is 2.86:1, under 3:1",
      "#23 blocks/id2#label (#fff) on #bbf in light is 1.80:1, under 4.5:1",
      "#24 blocks/B (#f66) on #ffffff in light is 2.86:1, under 3:1",
      "#24 blocks/B#label (#fff) on #bbf in light is 1.80:1, under 4.5:1",
      "#25 blocks/Database#1 (#333) on #969 in light is 2.84:1, under 3:1"
    ])
  })

  it("re-forms a grid too wide for its room: each grid at half its columns, then at one, reported", () => {
    const m = read(`block
  columns 3
  read["Mermaid.read"] check["Diagram.salvage"] model["the checked model"]
  block:draw:3
    columns 3
    measure["Text.measure"] layout["Layout.layered"] paint["Look.paint"]
  end
  svg["Svg.write"] png["Png.write"] scene["Scene.snapshot"]
  read --> check
  check --> draw`)
    expect(draw(m).scene.fit.form).toBe("cells")
    const formed = [390, 260].map((width) => {
      const { scene, problems } = draw(m, width)
      expect(problems.filter((p) => p.severity !== "info")).toEqual([])
      expect(problems.filter((p) => p.code === "form-changed").map((p) => p.at)).toEqual(
        ["/layout", "/columns", "/blocks/draw/columns"]
      )
      const changes = scene.fit.changes.filter((c) => c.path.endsWith("columns"))
      return [scene.fit.form, changes.map((c) => `${c.op} ${c.path} ${String(c.value)}`)]
    })
    expect(formed).toEqual([
      ["halved", ["replace /columns 2", "replace /blocks/draw/columns 2"]],
      ["stacked", ["replace /columns 1", "replace /blocks/draw/columns 1"]]
    ])
    // Order holds, row by row: at half, the third block opens the second row, under the first.
    const halved = draw(m, 390).scene
    const [first, third] = [boxOf(halved, "blocks/read"), boxOf(halved, "blocks/model")]
    expect(third!.x).toBeCloseTo(first!.x)
    expect(third!.y).toBeGreaterThan(first!.y + first!.height)
  })

  it("names a group with no label by its id, as a block with no label is", () => {
    // cli-types-marks-look (lane fixes-e): `draw --as parts` named the CSS box model's groups by their keys.
    const text =
      "block\n  columns 1\n  block:margin\n    columns 1\n    content\n  end\n  block:top[\"Top\"]\n    b\n  end\n"
    const r = Mermaid.read([mermaid])(text)
    if (Result.isFailure(r)) throw new Error("does not read")
    const scene = Effect.runSync(
      Diagram.draw(BlockDiagram)(r.success.model as Model).pipe(Effect.provide(Testing.fixedText()))
    ).scene
    const label = (part: string) => Scene.parts(scene).find((p) => p.part === part)?.label
    expect([label("blocks/margin"), label("blocks/content"), label("blocks/top")]).toEqual(["margin", "content", "Top"])
  })

  it("draws with each of its engines", () => {
    const model = read(docs[0] ?? "")
    const found = ["manual", "layered", "grid"].map((engine) => {
      const { problems, scene } = draw(model, 1440, { engine })
      const drawn = scene.marks.filter((m) => m.role === "node" && m.id.startsWith("blocks/")).length
      return [engine, drawn, problems.filter((p) => p.severity !== "info").map((p) => p.code)]
    })
    expect(found).toEqual([["manual", 6, []], ["layered", 6, []], ["grid", 6, []]])
  })

  it("writes what it reads", () => {
    const m = read(SAMPLE)
    const written = Mermaid.write(mermaid)(m)
    expect(written.problems).toEqual([])
    expect(read(written.text)).toEqual(m)
    const odd: Model = {
      blocks: [{ id: "a", label: "a&b \"q\"", shape: "trap-t", span: 2 }, { id: "b", points: [] }],
      edges: [{ from: "a", to: "b", head: "none", tail: "arrow", line: "thick", label: "both ways" }]
    }
    expect(read(Mermaid.write(mermaid)(odd).text)).toEqual(odd)
  })
})
