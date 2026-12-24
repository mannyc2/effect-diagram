/**
 * Pinned regressions discovered by the Phase 5 deep fuzzing, differential XSS, metamorphic layout,
 * and static type verification sweeps.
 */
import { describe, expect, expectTypeOf, it, layer } from "@effect/vitest"
import type * as Agent from "effect-diagram/Agent"
import type * as Board from "effect-diagram/Board"
import * as Diagram from "effect-diagram/Diagram"
import * as Drag from "effect-diagram/Drag"
import * as DragTarget from "effect-diagram/DragTarget"
import * as FontFiles from "effect-diagram/FontFiles"
import type * as Look from "effect-diagram/Look"
import type * as Motion from "effect-diagram/Motion"
import type * as Part from "effect-diagram/Part"
import * as Patch from "effect-diagram/Patch"
import type * as Problem from "effect-diagram/Problem"
import * as Scene from "effect-diagram/Scene"
import * as Svg from "effect-diagram/Svg"
import * as Testing from "effect-diagram/testing/text"
import * as Text from "effect-diagram/Text"
import { Flowchart } from "effect-diagram/types/flowchart"
import type { Flowchart as FlowchartModel } from "effect-diagram/types/flowchart/model"
import { QuadrantChart } from "effect-diagram/types/quadrant"
import { Wardley } from "effect-diagram/types/wardley"
import { DiagramView } from "effect-diagram/ui"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Path from "effect/Path"
import type * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import { Html, HtmlServer } from "effect/ui/html"
import * as PlainPatch from "../../doc/src/internal/model/patch.ts"
import { files } from "./host.ts"
import { isRect } from "./tags.ts"

const baseScene = (
  overrides: Pick<Scene.Scene, "title" | "description" | "palette" | "marks">
): Scene.Scene => ({ ...Scene.empty(200, 100), type: "flowchart", ...overrides })

const renderView = (scene: Scene.Scene) =>
  HtmlServer.renderToHtml(
    Html.component({ name: "P5", model: Schema.Null, message: Schema.Never }).make({
      init: () => null,
      update: ($) => $.model,
      view: (h) => DiagramView(h, scene)
    }),
    {}
  )

const makeFormat4OverlapTtf = (segs: number): Uint8Array => {
  const head = new Uint8Array(20)
  new DataView(head.buffer).setUint16(18, 1000)
  const hhea = new Uint8Array(36)
  new DataView(hhea.buffer).setUint16(34, 2)
  const hmtx = new Uint8Array(8)
  new DataView(hmtx.buffer).setUint16(0, 500)
  new DataView(hmtx.buffer).setUint16(4, 600)
  const subLen = 16 + segs * 8
  const cmap = new Uint8Array(12 + subLen)
  const cv = new DataView(cmap.buffer)
  cv.setUint16(2, 1) // numTables
  cv.setUint16(4, 3) // platformID Windows
  cv.setUint16(6, 1) // encodingID Unicode BMP
  cv.setUint32(8, 12) // offset
  cv.setUint16(12, 4) // format 4
  cv.setUint16(14, subLen)
  cv.setUint16(18, segs * 2) // segCountX2
  for (let s = 0; s < segs; s++) {
    cv.setUint16(12 + 14 + s * 2, s === segs - 1 ? 0xffff : 0xfffe) // endCode
    cv.setUint16(12 + 16 + segs * 2 + s * 2, s === segs - 1 ? 0xffff : 0) // startCode
    cv.setInt16(12 + 16 + segs * 4 + s * 2, 1) // idDelta
    cv.setUint16(12 + 16 + segs * 6 + s * 2, 0) // idRangeOffset
  }
  const tables: ReadonlyArray<readonly [string, Uint8Array]> = [
    ["cmap", cmap],
    ["head", head],
    ["hhea", hhea],
    ["hmtx", hmtx]
  ]
  const headerLen = 12 + tables.length * 16
  const total = headerLen + Array.reduce(tables, 0, (a, [, b]) => a + b.length)
  const out = new Uint8Array(total)
  const ov = new DataView(out.buffer)
  ov.setUint32(0, 0x00010000)
  ov.setUint16(4, tables.length)
  let off = headerLen
  Array.forEach(tables, ([tag, body], i) => {
    const rec = 12 + i * 16
    for (let j = 0; j < 4; j++) out[rec + j] = Option.getOrElse(String.charCodeAt(tag, j), () => 0)
    ov.setUint32(rec + 8, off)
    ov.setUint32(rec + 12, body.length)
    out.set(body, off)
    off += body.length
  })
  return out
}

layer(Testing.TestTextMetrics.layer())("Phase 5 pinned regressions", (it) => {
  it.effect("Fit remaps /layout/rules/<i> pointers when earlier form-scoped Pin rules are dropped", () =>
    Effect.gen(function*() {
      const model: FlowchartModel = {
        nodes: [{ id: "a", label: "Alpha" }, { id: "b", label: "Beta" }],
        edges: [{ from: "a", to: "b" }],
        layout: {
          engine: "rail",
          rules: [
            { _tag: "Pin", form: "nonexistent-form", part: "nodes/a", x: 10, y: 10 },
            { _tag: "Align", axis: "y", targets: ["nodes/a", "nodes/b"] }
          ]
        }
      }
      const { problems } = yield* Diagram.draw(Flowchart, model, { width: 800 })
      const hit = Option.getOrUndefined(Array.findFirst(problems, (p) => p.code === "unhonored" || p.code === "unmet"))
      expect(hit?.at).toBe("/layout/rules/1")
    }))

  it.effect("ghost Pin targeting nonexistent node does not shift rail root layout origin", () =>
    Effect.gen(function*() {
      const plain: FlowchartModel = {
        nodes: [{ id: "a", label: "Alpha" }, { id: "b", label: "Beta" }],
        edges: [{ from: "a", to: "b" }],
        layout: { engine: "rail" }
      }
      const withGhost: FlowchartModel = {
        ...plain,
        layout: { engine: "rail", rules: [{ _tag: "Pin", part: "nodes/__ghost__", x: 500, y: 500 }] }
      }
      const d1 = yield* Diagram.draw(Flowchart, plain, { width: 800 })
      const d2 = yield* Diagram.draw(Flowchart, withGhost, { width: 800 })
      expect(d2.scene.width).toBeCloseTo(d1.scene.width, 5)
      expect(d2.scene.points["nodes/a"]?.x).toBeCloseTo(d1.scene.points["nodes/a"]?.x ?? -1, 5)
    }))

  it.effect("Drag.start with non-finite initial coordinates produces finite floating marks after move", () =>
    Effect.gen(function*() {
      const model: FlowchartModel = {
        nodes: [{ id: "a", label: "Alpha" }, { id: "b", label: "Beta" }],
        edges: [{ from: "a", to: "b" }]
      }
      const { scene } = yield* Diagram.draw(Flowchart, model, { width: 600 })
      const handle = yield* Drag.start(DragTarget.make(Flowchart), {
        state: model,
        scene,
        part: "nodes/a",
        pointer: Drag.sample({ x: Number.NaN, y: Number.POSITIVE_INFINITY }, 0, 0)
      })
      yield* handle.move(Drag.sample({ x: 80, y: 40 }, 1, 16))
      yield* handle.awaitSettled
      const preview = yield* handle.latest
      const mark = Option.getOrUndefined(Array.findFirst(preview.scene.marks, (m) => m.part === "nodes/a"))
      expect(mark?._tag).toBe("Rect")
      if (isRect(mark)) {
        expect(Number.isFinite(mark.x)).toBe(true)
        expect(Number.isFinite(mark.y)).toBe(true)
      }
    }).pipe(Effect.scoped))

  it.effect("metamorphic: alpha-renaming node ids preserves geometry", () =>
    Effect.gen(function*() {
      const m1: FlowchartModel = {
        nodes: [{ id: "start", label: "One" }, { id: "mid", label: "Two" }, { id: "end", label: "Three" }],
        edges: [{ from: "start", to: "mid" }, { from: "mid", to: "end" }]
      }
      const m2: FlowchartModel = {
        nodes: [{ id: "n1", label: "One" }, { id: "n2", label: "Two" }, { id: "n3", label: "Three" }],
        edges: [{ from: "n1", to: "n2" }, { from: "n2", to: "n3" }]
      }
      const s1 = (yield* Diagram.draw(Flowchart, m1, { width: 800 })).scene
      const s2 = (yield* Diagram.draw(Flowchart, m2, { width: 800 })).scene
      expect(s2.width).toBeCloseTo(s1.width, 2)
      expect(s2.height).toBeCloseTo(s1.height, 2)
      expect(s2.points["nodes/n2"]?.x).toBeCloseTo(s1.points["nodes/mid"]?.x ?? -1, 2)
      expect(s2.points["nodes/n2"]?.y).toBeCloseTo(s1.points["nodes/mid"]?.y ?? -1, 2)
    }))

  it.effect("Svg and BoardView block CSS newline breakout, expression(), drop unsafe stroke-width, clamp font-size, and strip invalid XML chars", () =>
    Effect.gen(function*() {
      const evil = baseScene({
        title: "Hi \uD800\uFFFE\x01 🚀",
        description: "Desc \uDC00\uFFFF\x02",
        palette: {
          canvas: { light: "expression(alert(1))", dark: "#111111" },
          text: { light: "#111111", dark: "#ffffff" }
        },
        marks: [
          {
            _tag: "Rect",
            id: "r\uD8001",
            role: "node",
            layer: "lay\uFFFE1",
            x: 0,
            y: 0,
            width: 50,
            height: 20,
            paint: { stroke: "expression(evil())", strokeWidth: 3 }
          },
          {
            _tag: "Text",
            id: "t1",
            role: "label",
            x: 10,
            y: 10,
            lines: ["ok \uD800 🚀"],
            widths: [30],
            anchor: "start",
            font: { family: "Geist\r\nbackground:url(//evil.com)", size: -12 }
          },
          {
            _tag: "Icon",
            id: "i1",
            role: "node",
            x: 20,
            y: 20,
            size: -8,
            name: "star\x01"
          }
        ]
      })
      const svg = Svg.write(evil)
      const { html } = yield* renderView(evil)
      for (const out of [svg, html]) {
        expect(out).not.toContain("expression(")
        expect(out).not.toMatch(/font-family:[^\n;]*[\r\n]/)
        expect(out).not.toContain("stroke-width")
        expect(out).not.toContain("font-size=\"-12\"")
        expect(out).not.toContain("font-size=\"-8\"")
        // oxlint-disable-next-line no-control-regex
        expect(out).not.toMatch(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\uFFFE\uFFFF]/)
        // Valid emoji surrogate pair preserved, lone surrogates stripped.
        expect(out).toContain("🚀")
        expect(String.replace(out, /[\uD800-\uDBFF][\uDC00-\uDFFF]/g, "")).not.toMatch(/[\uD800-\uDFFF]/)
      }
    }))
})

const isQuadrantChart = Schema.is(QuadrantChart.schema)
const isWardley = Schema.is(Wardley.schema)

describe("Phase 5 FontFiles, bounds, writer & static types", () => {
  it.effect("FontFiles parses overlapping cmap format-4 segments in O(segs log segs) and rejects truncated TTFs", () =>
    Effect.gen(function*() {
      const evil = makeFormat4OverlapTtf(64)
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const real = new Uint8Array(
        yield* fs.readFile(path.join(import.meta.dirname, "../../render/fonts/geist-400.ttf"))
      )
      const truncated = real.subarray(0, 2000)
      const mem = FileSystem.layerNoop({
        readFile: (p) => Effect.succeed(p === "/evil.ttf" ? evil : truncated)
      })
      const load = (p: string) =>
        Effect.flatMap(
          Effect.service(Text.Fonts),
          (svc) => svc.table({ family: "Test", size: 14 })
        ).pipe(Effect.provide(Layer.provide(FontFiles.layer({ Test: p }), mem)))
      const t0 = performance.now()
      const table = yield* load("/evil.ttf")
      expect(performance.now() - t0).toBeLessThan(100)
      expect(table.advance(65)).toBeGreaterThan(0)
      const truncErr = yield* Effect.flip(load("/trunc.ttf"))
      expect(truncErr.reason).toContain("truncated")
    }).pipe(Effect.provide(Layer.merge(files, Path.layer))))

  it("quadrant radius and wardley labelOffset reject astronomical float64 values", () => {
    expect(isQuadrantChart({ points: [{ label: "p", x: 0.5, y: 0.5, radius: 1e200 }] })).toBe(false)
    expect(
      isWardley({
        nodes: [{ id: "a", label: "A", visibility: 0.5, evolution: 0.5, labelOffset: { x: 0, y: -1e200 } }]
      })
    ).toBe(false)
  })

  it("PlainPatch.writer does not push failed operations on non-JSON documents", () => {
    const w = PlainPatch.writer([], { x: Number.NaN })
    const ok = w.push({ op: "replace", path: "/x", value: 1 })
    expect(ok).toBe(false)
    expect(w.out).toEqual([])
  })

  it("static API contracts hold via expectTypeOf", () => {
    expectTypeOf(Flowchart.guide.example).toEqualTypeOf<FlowchartModel>()
    expectTypeOf<Board.Change<FlowchartModel>>().toEqualTypeOf<
      | {
        readonly target: "model"
        readonly patch: Patch.Patch
        readonly by: Board.Author
        readonly next: FlowchartModel
      }
      | { readonly target: "look"; readonly patch: Patch.Patch; readonly by: Board.Author; readonly next: Look.Look }
    >()
    expectTypeOf<Board.Interaction["_tag"]>().toEqualTypeOf<"Idle" | "Hover" | "Dragging">()
    expectTypeOf<Agent.GuideResult["_tag"]>().toEqualTypeOf<"Types" | "Type" | "Refused">()
    expectTypeOf<Agent.DrawResult["_tag"]>().toEqualTypeOf<"Png" | "Svg" | "Scene" | "Parts" | "Words" | "Refused">()
    expectTypeOf<Agent.CheckResult["ok"]>().toEqualTypeOf<boolean>()
    expectTypeOf<Agent.EditResult["ok"]>().toEqualTypeOf<boolean>()
    expectTypeOf<Agent.RefId>().toExtend<string>()
    expectTypeOf<Part.PartKey>().toExtend<string>()
    expectTypeOf<Part.JsonPointer>().toExtend<string>()
    const inv = Patch.invert(Flowchart)
    expectTypeOf<ReturnType<typeof inv>>().toEqualTypeOf<
      Result.Result<Patch.Patch, Problem.DiagramError>
    >()
    expectTypeOf<Extract<Motion.PlayerEvent, { readonly _tag: "Interrupted" }>["timeMs"]>().toEqualTypeOf<number>()
  })
})
