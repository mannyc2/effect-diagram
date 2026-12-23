/** Scene: hit-testing to the drawn curve, distances, outlines, arc length, placements, page boxes, parts, deform, lint. */
import { describe, expect, it } from "@effect/vitest"
import * as Camera from "effect-diagram/Camera"
import * as Look from "effect-diagram/Look"
import * as Scene from "effect-diagram/Scene"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import { num, safeHref } from "../../render/src/internal/svg/escape.ts"

const rect = (id: string, x: number, y: number, more: Partial<Scene.Rect> = {}): Scene.Rect => ({
  _tag: "Rect",
  id,
  part: id,
  role: "node",
  x,
  y,
  width: 100,
  height: 50,
  ...more
})
const line = (id: string, x0: number, y0: number, x1: number, y1: number): Scene.Path => ({
  _tag: "Path",
  id,
  part: id,
  role: "edge",
  outline: Scene.cubicOutline([{
    points: [x0, y0, x0 + (x1 - x0) / 3, y0 + (y1 - y0) / 3, x0 + (x1 - x0) * 2 / 3, y0 + (y1 - y0) * 2 / 3, x1, y1],
    closed: false
  }])
})
const text = (id: string, x: number, y: number, more: Partial<Scene.Text> = {}): Scene.Text => ({
  _tag: "Text",
  id,
  role: "label",
  x,
  y,
  lines: ["label"],
  widths: [34],
  font: { family: "Geist ED", size: 14 },
  anchor: "start",
  ...more
})
const scene = Scene.overlay(Scene.empty(300, 200), [rect("a", 10, 10), line("e", 0, 100, 200, 100)])

describe("Scene.hit", () => {
  it("finds a shape within slop and a line within slop + 2, the topmost part first, decorations skipped", () => {
    expect(Option.getOrUndefined(Scene.hit(scene, { x: 50, y: 30 }))?.id).toBe("a")
    expect(Option.getOrUndefined(Scene.hit(scene, { x: 50, y: 63.5 }))?.id).toBe("a")
    expect(Option.getOrUndefined(Scene.hit(scene, { x: 50, y: 65 }))).toBeUndefined()
    expect(Option.getOrUndefined(Scene.hit(scene, { x: 100, y: 105.5 }))?.id).toBe("e")
    expect(Option.getOrUndefined(Scene.hit(scene, { x: 100, y: 107 }))).toBeUndefined()
    const covered = Scene.overlay(scene, [rect("b", 40, 20), rect("veil", 0, 0, { role: "decoration", width: 300 })])
    expect(Option.getOrUndefined(Scene.hit(covered, { x: 50, y: 30 }))?.id).toBe("b")
  })

  it("lists what is near, nearest first, and measures distance to the outline (0 inside)", () => {
    expect(Array.map(Scene.near(scene, { x: 50, y: 75 }, 30), (n) => [n.mark.id, n.distance])).toEqual([["a", 15], [
      "e",
      25
    ]])
    expect(Scene.distance(rect("a", 10, 10), { x: 50, y: 30 })).toBe(0)
    expect(Scene.distance(rect("a", 10, 10), { x: 0, y: 0 })).toBeCloseTo(Math.SQRT2 * 10)
    expect(Option.getOrUndefined(Scene.find(scene, "e"))?._tag).toBe("Path")
    expect(Scene.ofPart(scene, "a")).toHaveLength(1)
  })

  it("anchors on a side or where a ray toward a point leaves the outline", () => {
    expect(Scene.anchor(rect("a", 10, 10), "top")).toEqual({ x: 60, y: 10 })
    const toward = Scene.anchor(rect("a", 10, 10), { x: 260, y: 35 })
    expect(toward.x).toBeCloseTo(110)
    expect(toward.y).toBeCloseTo(35)
  })
})

describe("outlines and arc length", () => {
  it("keeps round corners: a 100 by 50 box with radius 8 measures 300 - 64 + 16π", () => {
    expect(Scene.length(Scene.outline(rect("a", 0, 0)))).toBeCloseTo(300, 1)
    expect(Scene.length(Scene.outline(rect("a", 0, 0, { radius: 8 })))).toBeCloseTo(236 + 16 * Math.PI, 0)
  })

  it("finds points by distance or share, and trims", () => {
    const o = line("e", 0, 0, 100, 0).outline
    expect(Scene.length(o)).toBeCloseTo(100)
    const at = Scene.pointAt(o, { distance: 25 })
    expect(at.point.x).toBeCloseTo(25)
    expect(at.angle).toBeCloseTo(0)
    expect(Scene.pointAt(o, { share: 0.5 }).point.x).toBeCloseTo(50)
    const cut = Scene.trim(o, 0.1, 0.9)
    expect(Scene.length(cut)).toBeCloseTo(80)
    expect(cut.contours[0]?.points[0]).toBeCloseTo(10)
  })
})

describe("placements", () => {
  it("maps into a space and back, and composes", () => {
    const outer: Camera.Placement = { x: 10, y: 20, scale: 2, rotate: 90 }
    const inner: Camera.Placement = { x: 5, y: 0, scale: 1, rotate: 0 }
    const p = Camera.toSpace(outer, { x: 1, y: 0 })
    expect(p.x).toBeCloseTo(10)
    expect(p.y).toBeCloseTo(22)
    const back = Camera.fromSpace(outer, p)
    expect(back.x).toBeCloseTo(1)
    expect(back.y).toBeCloseTo(0)
    const both = Camera.toSpace(Camera.compose(outer, inner), { x: 1, y: 0 })
    const step = Camera.toSpace(outer, Camera.toSpace(inner, { x: 1, y: 0 }))
    expect(both.x).toBeCloseTo(step.x)
    expect(both.y).toBeCloseTo(step.y)
    expect(Camera.toSpace(outer, line("e", 0, 0, 1, 0).outline).contours[0]?.points.length).toBe(8)
  })
})

describe("page boxes, parts, deform and repaint", () => {
  it("turns page boxes into a scene", () => {
    const box = { x: 0, y: 0, width: 120, height: 30 }
    const page = Scene.fromPage([{ id: "h1", viewport: box, document: { ...box, y: 400 }, name: "Title" }], "viewport")
    expect(page.marks[0]).toMatchObject({ _tag: "Rect", id: "h1", part: "h1", label: "Title", y: 0 })
    expect([page.width, page.height]).toEqual([120, 30])
  })

  it("lists parts in reading order with their labels", () => {
    const s = Scene.overlay(Scene.empty(400, 300), [
      rect("c", 0, 120),
      rect("b", 200, 0),
      rect("a", 0, 0),
      text("a-label", 10, 30, { part: "a", lines: ["Start"] })
    ])
    expect(Array.map(Scene.parts(s), (p) => [p.part, p.label])).toEqual([["a", "Start"], ["b", "b"], ["c", "c"]])
    expect(Scene.boundsOf(s, ["a", "b"])).toEqual({ x: 0, y: 0, width: 300, height: 50 })
    const tops = Scene.surfaces(s)
    expect(Array.map(tops, (t) => t.id).sort()).toEqual(["a", "b", "c"])
    expect(Array.map(tops, (t) => t.from.x)).toEqual(Array.sort(Array.map(tops, (t) => t.from.x), Number.Order))
  })

  it("deforms only the marks it names, keeping the area when keep is 1", () => {
    const d = Scene.deform(scene, ["a"], { origin: { x: 0, y: 0 }, angle: 0, scale: 2, keep: 1 })
    const [a, e] = d.marks
    expect(a?.transform === undefined ? undefined : Array.map(a.transform, Number.round(3))).toEqual([
      2,
      0,
      0,
      0.5,
      0,
      0
    ])
    expect(e?.transform).toBeUndefined()
  })

  it("repaints in another look, keeping the swatches the look does not name", () => {
    const s = { ...Scene.overlay(scene, [text("t", 20, 30)]), palette: { custom: { light: "#123456" } } }
    const r = Scene.repaint(s, Look.contrast)
    expect(r.look).toBe("contrast")
    expect(r.palette["text"]).toEqual({ light: "#000000", dark: "#ffffff" })
    expect(r.palette["canvas"]).toEqual({ light: "#ffffff", dark: "#000000" })
    expect(r.palette["custom"]).toEqual({ light: "#123456" })
  })

  it("translates and filters", () => {
    const t = Scene.translate(scene, { x: 5, y: 5 })
    expect(t.marks[0]).toMatchObject({ x: 15, y: 15 })
    expect(Array.map(Scene.filter(scene, (m) => m.role === "edge").marks, (m) => m.id)).toEqual(["e"])
    expect(Scene.bounds(scene.marks)).toEqual({ x: 0, y: 10, width: 200, height: 90 })
  })
})

describe("Scene.lint", () => {
  const base = { ...Scene.empty(300, 200), palette: { canvas: { light: "#ffffff" }, text: { light: "#1a2028" } } }

  it("passes a clean scene", () => {
    expect(Scene.lint(Scene.overlay(base, [rect("a", 10, 10), text("t", 20, 40)]))).toEqual([])
  })

  it("reports ids, numbers, bounds, small text, overlaps and contrast", () => {
    const codes = (marks: ReadonlyArray<Scene.Mark>) => Array.map(Scene.lint(Scene.overlay(base, marks)), (p) => p.code)
    expect(codes([rect("a", 10, 10), rect("a", 150, 10)])).toContain("duplicate-id")
    expect(Scene.lint(Scene.overlay(base, [rect("n", globalThis.Number.NaN, 0)]))[0]).toMatchObject({
      severity: "error"
    })
    expect(Scene.lint(Scene.overlay(base, [rect("far", 280, 10)]))[0]).toMatchObject({
      code: "wrong-value",
      severity: "error"
    })
    expect(codes([text("tiny", 20, 40, { font: { family: "Geist ED", size: 9 } })])).toEqual(["small-text"])
    expect(codes([text("t1", 20, 40), text("t2", 22, 42)])).toEqual(["overlap"])
    expect(codes([text("pale", 20, 40, { paint: { fill: "#cccccc" } })])).toEqual(["low-contrast"])
    expect(codes([rect("dark", 10, 10, { paint: { fill: "navy" } }), text("t", 20, 40)])).toEqual(["low-contrast"])
    expect(codes([rect("small", 10, 10, { width: 20, height: 20 })])).toEqual(["small-target"])
  })

  it("finds a label over a line by the line's runs that reach the label's box, as by all of them", () => {
    // A line through straight runs from vertex to vertex, each a cubic with its controls on the run.
    const poly = (id: string, ...v: ReadonlyArray<readonly [number, number]>): Scene.Path => ({
      ...line(id, 0, 0, 0, 0),
      outline: Scene.cubicOutline([{
        points: Array.flatMap(v, ([x, y], i) => {
          const [px, py] = v[i - 1] ?? [x, y]
          return i === 0
            ? [x, y]
            : [px + (x - px) / 3, py + (y - py) / 3, px + (x - px) * 2 / 3, py + (y - py) * 2 / 3, x, y]
        }),
        closed: false
      }])
    })
    const over = (marks: ReadonlyArray<Scene.Mark>) =>
      Array.flatMap(Scene.lint(Scene.overlay(base, marks)), (p) => (p.code === "overlap" ? [p.related] : []))
    const label = text("t", 100, 100)
    // Around the label, the line's box over the label's: every run misses it.
    expect(over([poly("around", [10, 20], [280, 20], [280, 180], [10, 180]), label])).toEqual([])
    // One run of many down through the label, the rest far from it.
    const comb = [[10, 20], [60, 20], [60, 40], [117, 40], [117, 180], [200, 180], [200, 20], [280, 20]] as const
    expect(over([poly("through", ...comb), label])).toEqual([["through"]])
    // A run that ends inside the label, and one that stops at its box's corner.
    expect(over([poly("in", [10, 20], [117, 96]), label])).toEqual([["in"]])
    expect(over([poly("short", [10, 20], [60, 60]), label])).toEqual([])
    // A long line, sixteen chords at a time: the span down through the label after two far from it, and none.
    const steps = globalThis.Array.from({ length: 34 }, (_, i) => [10 + i * 8, i % 2 === 0 ? 20 : 30] as const)
    expect(over([poly("late", ...steps, [117, 40], [117, 180]), label])).toEqual([["late"]])
    expect(over([poly("never", ...steps, [117, 40], [280, 180]), label])).toEqual([])
  })

  it("finds words over another part's shape, not over their own part's, one that holds their part, or a region", () => {
    const over = (marks: ReadonlyArray<Scene.Mark>) =>
      Array.flatMap(Scene.lint(Scene.overlay(base, marks)), (p) => (p.code === "overlap" ? [p.related] : []))
    const shape = (id: string, x: number, y: number, more: Partial<Scene.Rect> = {}) =>
      rect(id, x, y, { width: 60, height: 20, paint: { fill: "#e8eef9" }, ...more })
    const words = (part: string, x: number, width: number) =>
      text(`${part}.label`, x, 55, { part, lines: ["words"], widths: [width] })
    // Gantt's compact rows (lane fixes-c): a task's words run on over the next task's bar.
    expect(over([shape("a", 10, 40), shape("b", 80, 40), words("a", 14, 100)])).toEqual([["b"]])
    // Within their own bar; within a box that holds their bar (a treemap's parent); across a region's edge.
    expect(over([shape("a", 10, 40), words("a", 14, 40)])).toEqual([])
    const parent = shape("p", 0, 30, { width: 200, height: 40 })
    expect(over([parent, shape("a", 10, 40, { width: 120 }), words("a", 14, 100)])).toEqual([])
    expect(over([shape("g", 60, 0, { role: "group", width: 200, height: 200 }), words("e", 14, 100)])).toEqual([])
    // Words alone (a part of no shape) within a shape belong to it; their own halo hides the shape only for them.
    expect(over([shape("set", 0, 30, { width: 200, height: 40 }), words("note", 14, 100)])).toEqual([])
    const point = shape("c", 60, 40, { width: 30, height: 30 })
    const halo = shape("a.halo", 50, 40, { part: "a", role: "label", width: 90, paint: { fill: "canvas" } })
    expect(over([point, halo, words("a", 52, 70)])).toEqual([["c"]])
    // Another part's shape drawn over the first hides it there.
    expect(
      over([shape("b", 0, 30, { width: 100, height: 40 }), shape("a", 10, 40, { width: 120 }), words("a", 14, 100)])
    )
      .toEqual([])
  })

  it("weighs contrast by opacity: a shape's over the one below it, and the text's own", () => {
    const codes = (marks: ReadonlyArray<Scene.Mark>) => Array.map(Scene.lint(Scene.overlay(base, marks)), (p) => p.code)
    const band = (opacity?: number) => rect("band", 10, 10, { paint: { fill: "#1f4e99", opacity } })
    expect(codes([band(), text("t", 20, 40)])).toEqual(["low-contrast"])
    expect(codes([band(0.2), text("t", 20, 40)])).toEqual([])
    expect(codes([band(0.2), rect("navy", 10, 10, { paint: { fill: "navy" } }), text("t", 20, 40)])).toEqual([
      "low-contrast"
    ])
    expect(codes([text("faint", 20, 40, { paint: { fill: "text", opacity: 0.3 } })])).toEqual(["low-contrast"])
  })
})

describe("Scene.Schema", () => {
  it.effect("round-trips a scene", () =>
    Effect.gen(function*() {
      const s = Scene.overlay(scene, [text("t", 20, 30, { link: "https://example.com" })])
      // Through its JSON text: the scene encoded and written, then read and decoded.
      const json = Schema.fromJsonString(Scene.Schema)
      expect(yield* Schema.decodeEffect(json)(yield* Schema.encodeEffect(json)(s))).toEqual(s)
    }))
})

describe("scene geometry & security regressions", () => {
  it("handles WIDE spatial grid queries and negative/NaN radius", () => {
    expect(Array.map(Scene.near(scene, { x: 50, y: 30 }, 100_000), (n) => n.mark.id)).toEqual(["a", "e"])
    expect(Scene.near(scene, { x: 50, y: 30 }, -1)).toEqual([])
    expect(Scene.near(scene, { x: 50, y: 30 }, globalThis.Number.NaN)).toEqual([])
  })

  it("leaves a mark whose box is not a number out of what is nearest, though it holds the point", () => {
    const s = Scene.overlay(Scene.empty(300, 200), [rect("endless", 0, 0, { width: Infinity }), rect("near", 0, 60)])
    expect(Scene.index(s).kNearest({ x: 50, y: 30 }, 2)).toEqual(["near"])
  })

  it("subdivides curved closed paths right of ray origin in within() / hit()", () => {
    // Straight left edge at x=0, cubic right edge bulging outward to x=150 at y=50 (chord is at x=10).
    const bulge: Scene.Path = {
      _tag: "Path",
      id: "bulge",
      part: "bulge",
      role: "node",
      outline: Scene.cubicOutline([{
        points: [0, 0, 3, 0, 7, 0, 10, 0, 200, 0, 200, 100, 10, 100, 7, 100, 3, 100, 0, 100],
        closed: true
      }]),
      paint: { fill: "surface" }
    }
    const s = Scene.overlay(Scene.empty(250, 120), [bulge])
    expect(Scene.distance(bulge, { x: 80, y: 50 })).toBe(0)
    expect(Option.getOrUndefined(Scene.hit(s, { x: 80, y: 50 }))?.id).toBe("bulge")
    expect(Scene.distance(bulge, { x: 200, y: 50 })).toBeGreaterThan(20)
  })

  it("includes implicit closing edge in distance, length, anchor (with transform), and trim", () => {
    // Open-ended vertex list for a 100x100 right triangle with closed: true (closing edge is (0,100)->(0,0)).
    const tri: Scene.Path = {
      _tag: "Path",
      id: "tri",
      part: "tri",
      role: "node",
      outline: Scene.cubicOutline([{
        points: [0, 0, 33, 0, 67, 0, 100, 0, 67, 33, 33, 67, 0, 100],
        closed: true
      }])
    }
    expect(Scene.distance(tri, { x: -10, y: 50 })).toBeCloseTo(10, 1)
    expect(Scene.length(tri.outline)).toBeCloseTo(200 + Math.SQRT2 * 100, 0)
    const shifted: Scene.Path = { ...tri, transform: [1, 0, 0, 1, 50, 0] }
    const a = Scene.anchor(shifted, { x: -50, y: 50 })
    expect(a.x).toBeCloseTo(50, 1)
    expect(a.y).toBeCloseTo(50, 1)
    expect(Scene.trim(tri.outline, 1, 0).contours[0]?.closed).toBe(true)
    expect(Scene.trim(Scene.cubicOutline([{ points: [], closed: false }]), 0, 1)).toEqual(
      Scene.cubicOutline([{ points: [], closed: false }])
    )
  })

  it("traces an open path to its last end when its last side runs along the ray, and a mark with no area to where the ray leaves it", () => {
    const spur: Scene.Path = {
      _tag: "Path",
      id: "spur",
      role: "node",
      outline: Scene.polyline([{ x: 110, y: 0 }, { x: 110, y: 50 }, { x: 0, y: 25 }, { x: 200, y: 25 }])
    }
    // From (100, 25) along x: the upright side is crossed at (110, 25), and the last side runs on along the ray to (200, 25).
    expect(Option.getOrUndefined(Scene.trace(spur, { x: 1, y: 0 }, { origin: { x: 100, y: 25 } }))).toEqual({
      x: 200,
      y: 25
    })
    // A point: every ray leaves it where it is.
    const dot: Scene.Rect = { _tag: "Rect", id: "dot", role: "node", x: 10, y: 20, width: 0, height: 0 }
    expect(Option.getOrUndefined(Scene.trace(dot, { x: 1, y: 1 }))).toEqual({ x: 10, y: 20 })
    // A line: a ray across it leaves it at its middle, where it starts; one along it at its end.
    const level: Scene.Path = {
      _tag: "Path",
      id: "level",
      role: "edge",
      outline: Scene.polyline([{ x: 0, y: 0 }, { x: 100, y: 0 }])
    }
    expect(Option.getOrUndefined(Scene.trace(level, { x: 0, y: 1 }))).toEqual({ x: 50, y: 0 })
    expect(Option.getOrUndefined(Scene.trace(level, { x: 1, y: 0 }))).toEqual({ x: 100, y: 0 })
    const upright: Scene.Rect = { _tag: "Rect", id: "upright", role: "node", x: 5, y: 0, width: 0, height: 40 }
    expect(Option.getOrUndefined(Scene.trace(upright, { x: 1, y: 0 }))).toEqual({ x: 5, y: 20 })
    expect(Option.getOrUndefined(Scene.trace(upright, { x: 0, y: 1 }))).toEqual({ x: 5, y: 40 })
  })

  it("flies Camera.interpolate through a deep zoom: a pan tiny against the views is a zoom alone, at the zoom's log", () => {
    // Views 1000 px and 1e6 px wide and a 1 px pan, a millionth of them: the flight is a zoom alone. Midway its zoom is
    // the two's geometric mean, and its centre has gone w0 / (w0 + w1) = 1/1001 of the way (1000/1001 coming back).
    const out = Camera.interpolate(Camera.make({ zoom: 1 }), Camera.make({ x: 1, zoom: 0.001 }), 0.5)
    expect(Math.abs(out.zoom / Math.sqrt(0.001) - 1)).toBeLessThan(1e-9)
    expect(Math.abs(out.x * 1001 - 1)).toBeLessThan(1e-6)
    const back = Camera.interpolate(Camera.make({ zoom: 0.001 }), Camera.make({ x: 1, zoom: 1 }), 0.5)
    expect(Math.abs((back.x * 1001) / 1000 - 1)).toBeLessThan(1e-6)
    // A tenth of the zoom and a 0.01 px pan: the geometric mean, and 1/11 of the way.
    const tenth = Camera.interpolate(Camera.make({ zoom: 1 }), Camera.make({ x: 0.01, zoom: 0.1 }), 0.5)
    expect(Math.abs(tenth.zoom / Math.sqrt(0.1) - 1)).toBeLessThan(1e-9)
    expect(Math.abs(tenth.x * 1100 - 1)).toBeLessThan(1e-6)
    // Where the flight's numbers overflow (views past 1e300 px), the log-zoom's path: half the pan, the zoom's log midway.
    const vast = Camera.interpolate(Camera.make({ zoom: 1 }), Camera.make({ x: 10, zoom: 1e-10 }), 0.5, { span: 1e300 })
    expect(vast.x).toBe(5)
    expect(Math.abs(vast.zoom / 1e-5 - 1)).toBeLessThan(1e-9)
  })

  it("propagates NaN cubics and guards zero/singular transforms, empty text, infinite outline, num, safeHref", () => {
    const bad: Scene.Path = {
      _tag: "Path",
      id: "bad",
      role: "edge",
      outline: Scene.cubicOutline([{ points: [0, 0, globalThis.Number.NaN, 0, 50, 0, 100, 0], closed: false }])
    }
    expect(Array.some(Scene.lint(Scene.overlay(Scene.empty(100, 100), [bad])), (p) => p.code === "wrong-value")).toBe(
      true
    )
    expect(Camera.fromSpace({ x: 10, y: 20, scale: 0, rotate: 0 }, { x: 5, y: 5 })).toEqual({ x: 0, y: 0 })
    const baseDeform = { origin: { x: 0, y: 0 }, angle: 0, keep: 0 }
    expect(Scene.deform(scene, ["a"], { ...baseDeform, scale: 0 })).toBe(scene)
    expect(Scene.deform(scene, ["a"], { ...baseDeform, scale: 1, skew: 90 })).toBe(scene)
    expect(Scene.bounds([text("empty", 10, 20, { lines: [], widths: [] })]).height).toBeGreaterThanOrEqual(0)
    const flatEllipse: Scene.Ellipse = { _tag: "Ellipse", id: "z", role: "node", cx: 10, cy: 10, rx: 0, ry: 20 }
    expect(Scene.distance(flatEllipse, { x: 20, y: 10 })).toBeCloseTo(10, 1)
    expect(Scene.outline(rect("r", 0, 0), globalThis.Number.POSITIVE_INFINITY).contours[0]?.points.length)
      .toBeGreaterThan(0)
    expect([
      num(globalThis.Number.POSITIVE_INFINITY),
      num(globalThis.Number.NEGATIVE_INFINITY),
      num(globalThis.Number.NaN)
    ]).toEqual(["0", "0", "0"])
    expect(safeHref("my file.pdf")).toBe("my file.pdf")
    expect(safeHref("  my file.pdf  ")).toBe("my file.pdf")
    expect([
      safeHref(""),
      safeHref("   "),
      safeHref("//evil.test"),
      safeHref("/\\evil.test"),
      safeHref("\\evil.test"),
      safeHref("java\tscript:alert(1)")
    ]).toEqual([undefined, undefined, undefined, undefined, undefined, undefined])
  })
})
