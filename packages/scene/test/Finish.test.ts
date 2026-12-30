/**
 * A look's finish (`Look.finish`, `Scene.finished`): what each mark becomes, what words get by what they stand on, and
 * that the scene's own marks stay as they were drawn. Every expected value is worked by hand from `chalk` below.
 */
import * as Look from "@effect-diagram/scene/Look"
import * as Pen from "@effect-diagram/scene/Pen"
import * as Scene from "@effect-diagram/scene/Scene"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import { font, isPath, isRect, measure } from "./fixtures.ts"

/** Dark ink on pale paper: a flat fill and a line round it, brick for what stands out, hatching for kraft. */
const ink: Scene.Finish = {
  colors: { paper: { light: "#ffffff", dark: "#000000" }, line: { light: "#111111", dark: "#eeeeee" } },
  defs: { fills: { hatch: { _tag: "Pattern", kind: "hatch", size: 10, color: "line", background: "paper" } } },
  surfaces: {
    surface: [{ fill: "paper" }, { name: "edge", open: true, stroke: "line", strokeWidth: 2 }],
    accent: "#7a1f0c",
    kraft: { plain: [{ fill: "hatch" }], shade: "line" }
  },
  series: ["#aa0000", "#00aa00"],
  tones: ["paper", "#888888", "line"],
  line: { stroke: "line", widths: [1, 2, 4], of: { accent: "#7a1f0c" }, series: [{ stroke: "#aa0000", dash: [4, 2] }] },
  words: { fill: ["line", "#ffffff"], plate: "paper" },
  sheet: "paper"
}
const look = Look.merge(Look.standard, { name: "ink", finish: ink })

const drawn = (draw: (pen: Pen.Pen) => void) => {
  const pen = Pen.make()
  draw(pen)
  return Scene.repaint(Scene.modify(Scene.empty(200, 100), pen.drawn), look)
}
const words = (text: string, fill = "text") => ({ box: measure({ text, font, wrap: "none" }), font, fill })
const mark = (scene: Scene.Scene, id: string): Scene.Mark => Option.getOrThrow(Scene.find(scene, id))
const paintOf = (scene: Scene.Scene, id: string) => mark(scene, id).paint

describe("Scene.finished", () => {
  it("lays each surface's coats on by what it is made of, its colour's name where it says nothing", () => {
    const scene = drawn((pen) => {
      pen.rect(undefined, "card", [10, 10, 40, 20], { fill: "surface", stroke: "border" })
      pen.rect(undefined, "loud", [60, 10, 40, 20], { fill: "accent" })
      pen.rect(undefined, "box", [110, 10, 40, 20], { fill: "surface" }, { made: { of: "kraft" } })
      pen.rect(undefined, "side", [110, 40, 40, 20], { fill: "surface" }, { made: { of: "kraft", light: "shade" } })
      // A material the finish has no row for is a surface like any other.
      pen.rect(undefined, "odd", [10, 40, 40, 20], { fill: "surface" }, { made: { of: "velvet" } })
    })
    const out = Scene.finished(scene)
    expect(paintOf(out, "card")).toEqual({ fill: "paper" })
    expect(paintOf(out, "card#edge")).toEqual({ fill: "none", stroke: "line", strokeWidth: 2 })
    expect(paintOf(out, "loud")).toEqual({ fill: "#7a1f0c" })
    expect(paintOf(out, "box")).toEqual({ fill: "hatch" })
    expect(paintOf(out, "side")).toEqual({ fill: "line" })
    expect(paintOf(out, "odd")).toEqual({ fill: "paper" })
    // The sheet lies under all of it and stays put when the camera moves.
    expect(out.marks[0]).toMatchObject({ id: "~sheet#0", width: 200, height: 100, paint: { fill: "paper" } })
    expect(Array.findFirst(out.groups ?? [], (g) => g.id === "~sheet")).toEqual(
      Option.some({ id: "~sheet", space: "viewport" })
    )
  })

  it("leaves the scene's own marks as they were drawn, and what it gives has nothing left to lay on", () => {
    const scene = drawn((pen) => pen.rect(undefined, "card", [10, 10, 40, 20], { fill: "surface", stroke: "border" }))
    expect(scene.marks).toHaveLength(1)
    expect(paintOf(scene, "card")).toEqual({ fill: "surface", stroke: "border" })
    const out = Scene.finished(scene)
    expect(Scene.finished(out)).toBe(out)
    // A mark that has not changed keeps the marks it was given: a film's frames share them.
    expect(mark(Scene.finished({ ...scene }), "card")).toBe(mark(out, "card"))
  })

  it("puts another look's finish on, or takes it off, with no mark drawn again", () => {
    const scene = drawn((pen) => pen.rect(undefined, "card", [10, 10, 40, 20], { fill: "surface" }))
    const flat = Look.merge(look, { finish: { surfaces: { surface: "#abcdef" } } })
    expect(Look.affects(look, flat)).toBe("paint")
    expect(paintOf(Scene.finished(Scene.repaint(scene, flat)), "card")).toEqual({ fill: "#abcdef" })
    const bare = Scene.repaint(scene, Look.standard)
    expect(bare.finish).toBeUndefined()
    expect(Scene.finished(bare)).toBe(bare)
  })

  it("may say only a part of it: the rest is much as the look has it, and words are as lines are", () => {
    const part = Look.merge(Look.standard, { finish: { sheet: "canvas" } })
    const scene = drawn((pen) => {
      pen.rect(undefined, "card", [10, 10, 40, 20], { fill: "surface" })
      pen.text(undefined, "word", words("abc"), [12, 12])
    })
    const out = Scene.finished(Scene.repaint(scene, part))
    expect(paintOf(out, "card")).toEqual({ fill: "surface" })
    expect(paintOf(out, "card#edge")).toEqual({ fill: "none", stroke: "border" })
    expect(paintOf(out, "word")).toEqual({ fill: "text" })
    expect(Scene.lint(Scene.repaint(scene, part))).toEqual([])
  })

  it("keeps a colour that says something where it has no list to say it by, and the others are as any surface", () => {
    const part = Look.merge(Look.standard, {
      finish: { colors: ink.colors ?? {}, surfaces: { surface: "paper" }, line: { stroke: "line" }, sheet: "paper" }
    })
    const names = ["accent", "danger", "dangerTint", "#ffcc00", "surface", "muted", "subtle"]
    const scene = drawn((pen) => {
      Array.forEach(names, (fill, i) => pen.rect(undefined, fill, [i * 20, 0, 16, 16], { fill }))
    })
    const out = Scene.finished(Scene.repaint(scene, part))
    expect(Array.map(names, (id) => paintOf(out, id)?.fill)).toEqual([...names.slice(0, 4), "paper", "paper", "paper"])
  })

  it("reads a number, a category and any other colour by the finish's lists", () => {
    const scene = drawn((pen) => {
      const at = (i: number) => [i * 20, 10, 16, 16] as const
      pen.rect(undefined, "none", at(0), { fill: "surface" }, { made: { tone: 0 } })
      pen.rect(undefined, "half", at(1), { fill: "surface" }, { made: { tone: 0.5 } })
      pen.rect(undefined, "all", at(2), { fill: "surface" }, { made: { tone: 1 } })
      // Counted from 0, going round: 3 of two is the second.
      pen.rect(undefined, "fourth", at(3), { fill: "categorical.3" })
      // No row: black is as dark as the look's text, so the last tone.
      pen.rect(undefined, "black", at(4), { fill: "#000000" })
      pen.path(undefined, "series", [0, 50, 10, 50, 20, 50, 30, 50], { stroke: "categorical.1", strokeWidth: 3 })
    })
    const out = Scene.finished(scene)
    expect(Array.map(["none", "half", "all", "fourth", "black"], (id) => paintOf(out, id)?.fill)).toEqual(
      ["paper", "#888888", "line", "#00aa00", "line"]
    )
    expect(paintOf(out, "series")).toEqual({ fill: "none", stroke: "#aa0000", dash: [4, 2], strokeWidth: 4 })
  })

  it("keeps the look's own colours for categories it has no list for, so that they stay apart", () => {
    const { series: _, ...rest } = ink
    const plain = Look.merge(Look.standard, { finish: { ...rest, line: { stroke: "line" } } })
    const scene = drawn((pen) => {
      pen.rect(undefined, "a", [0, 0, 20, 10], { fill: "categorical.0" })
      pen.rect(undefined, "b", [30, 0, 20, 10], { fill: "categorical.1" })
      pen.path(undefined, "c", [0, 50, 10, 50, 20, 50, 30, 50], { stroke: "categorical.2", strokeWidth: 2 })
    })
    const out = Scene.finished(Scene.repaint(scene, plain))
    expect([paintOf(out, "a")?.fill, paintOf(out, "b")?.fill, paintOf(out, "c")?.stroke]).toEqual(
      ["categorical.0", "categorical.1", "categorical.2"]
    )
  })

  it("draws the line of a ring in the canvas's colour, which would be lost on the sheet", () => {
    const scene = drawn((pen) => {
      pen.circle(undefined, "none-or-more", [20, 20, 6], { fill: "canvas", stroke: "edge", strokeWidth: 1.5 })
      pen.circle(undefined, "merge", [60, 20, 6], { fill: "canvas", stroke: "categorical.0", strokeWidth: 3 })
    })
    const out = Scene.finished(scene, { sheet: false })
    expect(Array.map(out.marks, (m) => [m.id, m.paint?.fill, m.paint?.stroke, m.paint?.strokeWidth])).toEqual([
      ["none-or-more", "paper", undefined, undefined],
      ["none-or-more#border", "none", "line", 2],
      ["merge", "paper", undefined, undefined],
      ["merge#border", "none", "#aa0000", 4]
    ])
  })

  it("draws nothing for a mark that only catches a press, and keeps the dash a drawing gives", () => {
    const edged = Look.merge(look, { finish: { surfaces: { surface: [{ fill: "paper", stroke: "line" }] } } })
    const scene = drawn((pen) => {
      pen.rect(undefined, "press", [0, 0, 40, 20], { fill: "none" })
      pen.rect(undefined, "dashed", [50, 0, 40, 20], { fill: "surface", stroke: "border", dash: [3, 3] })
      // A name every object has is a material with no row, like any other.
      pen.rect(undefined, "odd", [100, 0, 40, 20], { fill: "surface" }, { made: { of: "constructor" } })
    })
    const out = Scene.finished(Scene.repaint(scene, edged), { sheet: false })
    expect(Array.map(out.marks, (m) => m.id)).toEqual(["press", "dashed", "odd"])
    expect(paintOf(out, "press")).toEqual({ fill: "none" })
    expect(paintOf(out, "dashed")).toEqual({ fill: "paper", stroke: "line", dash: [3, 3] })
    expect(paintOf(out, "odd")).toEqual({ fill: "paper", stroke: "line" })
  })
})

describe("a finish's words, reveals and checks", () => {
  it("gives words the first colour that reads on what is behind them, else a plate", () => {
    const scene = drawn((pen) => {
      pen.rect(undefined, "loud", [0, 0, 100, 30], { fill: "accent" })
      pen.rect(undefined, "box", [0, 40, 100, 30], { fill: "surface" }, { made: { of: "kraft" } })
      pen.text(undefined, "on-loud", words("abc"), [20, 5])
      pen.text(undefined, "on-box", words("abc"), [20, 45])
      pen.text(undefined, "on-sheet", words("abc"), [120, 5])
      // Half on the box, half on the sheet.
      pen.text(undefined, "across", words("abcdef"), [80, 48])
    })
    const out = Scene.finished(scene)
    // #7a1f0c, in light and in dark: near-black is 1.8:1 on it, white 10:1.
    expect(paintOf(out, "on-loud")?.fill).toBe("#ffffff")
    expect(paintOf(out, "on-sheet")?.fill).toBe("line")
    // Hatching eats words: 3 letters of 8 px at 20 are 24 wide, and the plate goes 0.3 em past them each side.
    expect(mark(out, "on-box#plate")).toMatchObject({ x: 20 - 4.8, width: 24 + 9.6, paint: { fill: "paper" } })
    expect(paintOf(out, "across#plate")).toEqual({ fill: "paper" })
    expect(Option.isNone(Scene.find(out, "on-sheet#plate"))).toBe(true)
  })

  it("lays the plates of neighbouring words under all of them, and none where words say they are on the sheet", () => {
    const scene = drawn((pen) => {
      pen.rect(undefined, "box", [0, 40, 100, 30], { fill: "surface" }, { made: { of: "kraft" } })
      pen.text(undefined, "a", words("1"), [20, 45])
      pen.text(undefined, "b", words("2"), [30, 45])
      pen.text(undefined, "c", words("3"), [40, 45], { on: "canvas" })
    })
    expect(Array.map(Scene.finished(scene, { sheet: false }).marks, (m) => m.id)).toEqual(
      ["box", "a#plate", "b#plate", "a", "b", "c"]
    )
  })

  it("reads words on the sheet too, and through a surface that is only a line", () => {
    const night = Look.merge(look, {
      finish: {
        surfaces: { wire: [{ stroke: "line" }] },
        // Words in the colour of the sheet they are on.
        sheet: "line",
        words: { fill: ["line"], plate: "paper" }
      }
    })
    const scene = drawn((pen) => {
      pen.rect(undefined, "wire", [0, 40, 100, 30], { fill: "surface" }, { made: { of: "wire" } })
      pen.text(undefined, "on-sheet", words("abc"), [120, 5])
      pen.text(undefined, "on-wire", words("abc"), [20, 45])
    })
    const out = Scene.finished(Scene.repaint(scene, night))
    expect(paintOf(out, "on-sheet#plate")).toEqual({ fill: "paper" })
    expect(paintOf(out, "on-wire#plate")).toEqual({ fill: "paper" })
    // With no plate to lay, black or white, whichever reads: here the sheet is #111111 in light and in dark.
    const colors = { line: { light: "#111111" }, paper: { light: "#ffffff" } }
    const bare = Look.merge(Look.standard, { finish: { ...ink, colors, sheet: "line", words: { fill: "line" } } })
    expect(paintOf(Scene.finished(Scene.repaint(scene, bare)), "on-sheet")?.fill).toBe("#ffffff")
  })

  it("reads words by what is drawn there: a bar in the line's colour, a space cleared, the sheet's top coat, its dots", () => {
    const scene = drawn((pen) => {
      pen.rect(undefined, "bar", [0, 0, 60, 30], { fill: "strong" })
      pen.rect(undefined, "back", [0, 40, 60, 30], { fill: "canvas" }, { role: "label" })
      pen.text(undefined, "on-bar", words("abc"), [10, 5])
      pen.text(undefined, "on-back", words("abc"), [10, 45])
      pen.text(undefined, "on-sheet", words("abc"), [120, 5])
    })
    const worn = (finish: Partial<Scene.Finish>) =>
      Scene.finished(Scene.repaint(scene, Look.merge(Look.standard, { finish: { ...ink, ...finish } })))
    // Words are drawn as lines are, and so is the bar: with no plate, the sheet's own colour is the one that reads.
    expect(paintOf(worn({ words: { fill: "line" } }), "on-bar")?.fill).toBe("paper")
    // What clears a space is in the sheet's colour, that of its last coat that hides the others.
    const night = worn({
      words: { fill: ["paper", "line"], plate: "paper" },
      sheet: [{ fill: "paper" }, { fill: "line" }]
    })
    expect(Array.map(["back", "on-back", "on-sheet"], (id) => paintOf(night, id)?.fill)).toEqual([
      "line",
      "paper",
      "paper"
    ])
    // A tint is no colour of its own, and dots in a corner are not under the words.
    const corner = Scene.outline(mark(scene, "bar"))
    const tinted = worn({
      sheet: [{ fill: "paper" }, { fill: "rgba(0,0,0,0.04)" }, { fill: "hatch", outline: corner }]
    })
    expect(Array.map(["back", "on-back", "on-sheet"], (id) => paintOf(tinted, id)?.fill)).toEqual([
      "paper",
      "line",
      "line"
    ])
    expect(Option.isNone(Scene.find(tinted, "on-sheet#plate"))).toBe(true)
    const dotted = worn({ sheet: "hatch" })
    expect(paintOf(dotted, "on-sheet#plate")).toEqual({ fill: "paper" })
    expect(Option.isNone(Scene.find(dotted, "on-back#plate"))).toBe(true)
  })

  it("reads words on what is made of canvas against what the finish makes of that", () => {
    const scene = drawn((pen) => {
      pen.rect(undefined, "card", [0, 0, 60, 30], { fill: "surface" }, { made: { of: "canvas" } })
      pen.text(undefined, "word", words("abc"), [10, 5])
    })
    const finish: Scene.Finish = {
      ...ink,
      surfaces: { ...ink.surfaces, canvas: "line" },
      words: { fill: ["line", "paper"] }
    }
    const out = Scene.finished(Scene.repaint(scene, Look.merge(Look.standard, { finish })))
    expect([paintOf(out, "card")?.fill, paintOf(out, "word")?.fill]).toEqual(["line", "paper"])
  })

  it("draws a number in the look's own scale where the finish has no tones", () => {
    const { tones: _, ...rest } = ink
    const scene = drawn((pen) => {
      pen.rect(undefined, "low", [0, 0, 20, 10], { fill: "surface" }, { made: { tone: 0 } })
      pen.rect(undefined, "high", [30, 0, 20, 10], { fill: "surface" }, { made: { tone: 1 } })
    })
    const plain = Scene.repaint(scene, Look.merge(Look.standard, { finish: rest }))
    const out = Scene.finished(plain)
    expect([paintOf(out, "low")?.fill, paintOf(out, "high")?.fill]).toEqual(["sequential.1", "sequential.5"])
    expect(out.palette["sequential.5"]).toBeDefined()
  })

  it("finds what words stand on again each time a look is put on", () => {
    const label = drawn((pen) => pen.text(undefined, "word", words("abc"), [20, 5]))
    expect(paintOf(Scene.finished(label), "word")?.fill).toBe("line")
    const under = drawn((pen) => pen.rect(undefined, "loud", [0, 0, 100, 30], { fill: "accent" }))
    const both = Scene.modify(under, (s) => ({ marks: [...s.marks, ...label.marks] }))
    expect(paintOf(Scene.finished(Scene.repaint(both, look)), "word")?.fill).toBe("#ffffff")
  })

  it("has its words checked in its own colours", () => {
    const pale = Look.merge(look, { finish: { words: { fill: "line", on: { accent: { fill: "#7a1f0c" } } } } })
    const scene = drawn((pen) => {
      pen.rect(undefined, "loud", [0, 0, 100, 30], { fill: "accent" })
      pen.text(undefined, "word", words("abc"), [20, 5])
    })
    expect(Array.map(Scene.lint(Scene.repaint(scene, pale)), (p) => p.code)).toEqual(["low-contrast", "low-contrast"])
    expect(Scene.lint(scene)).toEqual([])
  })

  it("draws a surface's open coat as far as a reveal has drawn it, the rest fading in", () => {
    const scene = drawn((pen) => pen.rect(undefined, "card", [0, 0, 30, 10], { fill: "surface" }))
    const half = Scene.finished(
      Scene.modify(scene, (s) => ({ marks: Array.map(s.marks, (m) => ({ ...m, drawn: 0.5 })) }))
    )
    expect(paintOf(half, "card")?.opacity).toBe(0.5)
    const edge = Option.getOrThrow(Option.liftPredicate(mark(half, "card#edge"), isPath))
    // Half of 80 px round.
    expect(Scene.length(edge.outline)).toBeCloseTo(40, 3)
    expect(edge.paint?.opacity).toBeUndefined()
    // In a group that fades as one, only the line is drawn: the rest is as opaque as the group.
    const inGroup = { ...mark(scene, "card"), drawn: 0.5, shown: 1 }
    const held = Scene.finished(Scene.modify(scene, () => ({ marks: [inGroup] })))
    expect(paintOf(held, "card")?.opacity).toBeUndefined()
    expect(Scene.length(Option.getOrThrow(Option.liftPredicate(mark(held, "card#edge"), isPath)).outline)).toBeCloseTo(
      40,
      3
    )
  })

  it("draws lines, dots and widths at the finish's scale, and leaves the sheet out for a clear ground", () => {
    const small = Look.merge(look, {
      finish: { scale: 0.5, frame: [{ name: "rule", stroke: "line", strokeWidth: 4 }] }
    })
    const scene = Scene.repaint(drawn((pen) => pen.rect(undefined, "card", [0, 0, 30, 10], { fill: "surface" })), small)
    const out = Scene.finished(scene, { sheet: false })
    expect(paintOf(out, "card#edge")?.strokeWidth).toBe(1)
    expect(out.defs?.fills?.["hatch"]).toMatchObject({ size: 5, strokeWidth: 0.5 })
    expect(paintOf(out, "~frame#rule")?.strokeWidth).toBe(2)
    expect(out.marks).toHaveLength(3)
    expect(isRect(mark(out, "card"))).toBe(true)
  })

  it.effect("travels: a look and a scene with a finish come back from JSON as they were", () =>
    Effect.gen(function*() {
      const scene = drawn((pen) =>
        pen.rect(undefined, "card", [0, 0, 30, 10], { fill: "surface" }, { made: { of: "kraft" } })
      )
      const scenes = Schema.fromJsonString(Scene.Schema)
      const sent = yield* Schema.decodeEffect(scenes)(yield* Schema.encodeEffect(scenes)(scene))
      expect(Scene.finished(sent)).toEqual(Scene.finished(scene))
      const looks = Schema.fromJsonString(Look.Schema)
      expect(yield* Schema.decodeEffect(looks)(yield* Schema.encodeEffect(looks)(look))).toEqual(look)
    }))

  it("says a material with no row, and a colour in the finish that nothing has", () => {
    const scene = drawn((pen) => {
      pen.rect(undefined, "box", [0, 0, 40, 20], { fill: "surface" }, { made: { of: "krafft" } })
      pen.rect(undefined, "ok", [50, 0, 40, 20], { fill: "surface" }, { made: { of: "accent" } })
      pen.text(undefined, "word", words("abc"), [100, 0], { on: "kraftt" })
      pen.text(undefined, "bare", words("abc"), [100, 50], { on: "canvas" })
    })
    const typo = Look.merge(look, { finish: { surfaces: { kraft: [{ fill: "papper" }] } } })
    expect(Array.map(Scene.lint(Scene.repaint(scene, typo)), (p) => [p.code, p.severity, p.message])).toEqual([
      [
        "wrong-value",
        "warning",
        "the finish's surfaces.kraft papper is neither a colour of the scene nor a CSS colour; the nearest is paper"
      ],
      ["wrong-value", "warning", "box is made of krafft, which the look's finish has no row for; the nearest is kraft"],
      ["wrong-value", "warning", "word stands on kraftt, which the look's finish has no row for; the nearest is kraft"]
    ])
  })
})

describe("what a drawing says by its lines", () => {
  const card = (stroke: string, strokeWidth: number) => ({ fill: "surface", stroke, strokeWidth })

  it("keeps what a drawing says by a line round a thing: its dashes, a colour picked out, the gap between slices", () => {
    const scene = drawn((pen) => {
      pen.rect(undefined, "dashed", [0, 0, 40, 20], { fill: "surface", stroke: "border", dash: [3, 3] })
      pen.rect(undefined, "picked", [50, 0, 40, 20], { fill: "surface", stroke: "accent" }, { made: { of: "kraft" } })
      pen.rect(undefined, "usual", [100, 0, 40, 20], { fill: "surface", stroke: "border" }, { made: { of: "kraft" } })
      pen.rect(undefined, "slice", [0, 50, 40, 20], { fill: "categorical.0", stroke: "canvas", strokeWidth: 3 })
      pen.rect(undefined, "space", [50, 50, 40, 20], { fill: "canvas" })
    })
    const out = Scene.finished(scene, { sheet: false })
    expect(Array.map(out.marks, (m) => [m.id, m.paint?.fill, m.paint?.stroke, m.paint?.strokeWidth])).toEqual([
      ["dashed", "paper", undefined, undefined],
      ["dashed#edge", "none", "line", 2],
      ["picked", "hatch", undefined, undefined],
      ["picked#border", "none", "#7a1f0c", 2],
      ["usual", "hatch", undefined, undefined],
      ["slice", "#aa0000", undefined, undefined],
      ["slice#border", "none", "paper", 3],
      ["space", "paper", undefined, undefined]
    ])
    expect(paintOf(out, "dashed#edge")?.dash).toEqual([3, 3])
  })

  it("keeps a line round a thing in a category's colour, in the look's danger, a bold one and one an author picked", () => {
    const line = { ...ink.line, of: { accent: "#7a1f0c", danger: { stroke: "#cc0000", dash: [6, 3], strokeWidth: 5 } } }
    const worn = Look.merge(look, { finish: { line } })
    const scene = drawn((pen) => {
      const at = (i: number) => [i * 25, 0, 20, 20] as const
      pen.rect(undefined, "usual", at(0), card("border", 1))
      pen.rect(undefined, "thick", at(1), card("border", 2.5))
      pen.rect(undefined, "strong", at(2), card("strong", 1.5))
      pen.rect(undefined, "series", at(3), card("categorical.1", 1.5))
      pen.rect(undefined, "danger", at(4), card("danger", 1.5))
      pen.rect(undefined, "own", at(5), card("#336699", 1))
      // It says again what the surface is made of.
      pen.rect(undefined, "same", at(6), card("accent", 1.5), { made: { of: "accent" } })
    })
    const out = Scene.finished(Scene.repaint(scene, worn), { sheet: false })
    // The line round every surface (`edge`) is gone where the drawing's own takes its place.
    expect(Array.map(out.marks, ({ id, paint }) => [id, paint?.stroke, paint?.strokeWidth, paint?.dash])).toEqual([
      ["usual", undefined, undefined, undefined],
      ["usual#edge", "line", 2, undefined],
      ["thick", undefined, undefined, undefined],
      ["thick#border", "line", 4, undefined],
      ["strong", undefined, undefined, undefined],
      ["strong#border", "line", 4, undefined],
      ["series", undefined, undefined, undefined],
      ["series#border", "#aa0000", 2, [4, 2]],
      ["danger", undefined, undefined, undefined],
      ["danger#border", "#cc0000", 5, [6, 3]],
      ["own", undefined, undefined, undefined],
      ["own#border", "line", 4, undefined],
      ["same", undefined, undefined, undefined]
    ])
  })

  const borderOf = (scene: Scene.Scene, id: string) => {
    const { dash, stroke, strokeWidth } = Option.getOrUndefined(Scene.find(scene, `${id}#border`))?.paint ?? {}
    return [stroke, strokeWidth, dash]
  }

  it("keeps a look's emphasis: a border of 2 px is a bold line, in whatever colour it is", () => {
    const line = { ...ink.line, of: { accent: "#7a1f0c", danger: { stroke: "#cc0000", strokeWidth: 5 } } }
    const { emphasis } = Look.standard.metrics.stroke
    const scene = drawn((pen) => {
      const at = (i: number) => [i * 25, 0, 20, 20] as const
      pen.rect(undefined, "usual", at(0), card("border", emphasis))
      pen.rect(undefined, "accent", at(1), card("accent", emphasis))
      pen.rect(undefined, "danger", at(2), card("danger", emphasis))
      // A strong line no wider than a usual border is one: what is outside a C4 system.
      pen.rect(undefined, "fine", at(3), card("strong", 1))
    })
    const out = Scene.finished(Scene.repaint(scene, Look.merge(look, { finish: { line } })), { sheet: false })
    expect(borderOf(out, "usual")).toEqual(["line", 4, undefined])
    expect(borderOf(out, "accent")).toEqual(["#7a1f0c", 4, undefined])
    // Its row's own line is wider than the bold one.
    expect(borderOf(out, "danger")).toEqual(["#cc0000", 5, undefined])
    expect(borderOf(out, "fine")).toEqual([undefined, undefined, undefined])
  })

  it("draws the usual border by a row of its own, on what says what it is made of too", () => {
    const line = { ...ink.line, of: { border: { stroke: "#555555", strokeWidth: 3 } } }
    const scene = drawn((pen) => {
      pen.rect(undefined, "named", [0, 0, 20, 20], card("border", 1))
      pen.rect(undefined, "said", [30, 0, 20, 20], card("border", 1), { made: { of: "kraft" } })
    })
    const out = Scene.finished(Scene.repaint(scene, Look.merge(look, { finish: { line } })), { sheet: false })
    expect(borderOf(out, "named")).toEqual(["#555555", 3, undefined])
    expect(borderOf(out, "said")).toEqual(["#555555", 3, undefined])
  })

  it("draws a ring in the canvas's colour as wide as its row says, and whole", () => {
    const line = { ...ink.line, series: [{ stroke: "#aa0000", dash: [4, 2], strokeWidth: 7 }] }
    const scene = drawn((pen) =>
      pen.circle(undefined, "merge", [60, 20, 6], { fill: "canvas", stroke: "categorical.0", strokeWidth: 3 })
    )
    const out = Scene.finished(Scene.repaint(scene, Look.merge(look, { finish: { line } })), { sheet: false })
    expect(borderOf(out, "merge")).toEqual(["#aa0000", 7, undefined])
  })

  it("paints a dot on a category's line as the line, and a larger one as the category", () => {
    const scene = drawn((pen) => {
      pen.circle(undefined, "dot", [20, 20, 3], { fill: "accent" }, { made: { of: "categorical.0" } })
      pen.circle(undefined, "disc", [60, 20, 9], { fill: "accent" }, { made: { of: "categorical.1" } })
    })
    const line = { ...ink.line, series: [{ stroke: "#0000aa" }] }
    const out = Scene.finished(Scene.repaint(scene, Look.merge(look, { finish: { line } })), { sheet: false })
    expect([paintOf(out, "dot")?.fill, paintOf(out, "disc")?.fill]).toEqual(["#0000aa", "#00aa00"])
  })

  it("keeps a mark's id where the finish has only a line for it, and gives each line a name of its own", () => {
    const surfaces: Scene.Finish["surfaces"] = {
      kraft: [{ stroke: "line", strokeWidth: 2 }],
      metal: [{ name: "border", fill: "paper" }]
    }
    const scene = drawn((pen) => {
      pen.rect(undefined, "bare", [0, 0, 20, 20], card("accent", 1), { made: { of: "kraft" } })
      pen.rect(undefined, "named", [30, 0, 20, 20], card("accent", 1), { made: { of: "metal" } })
    })
    const out = Scene.finished(Scene.repaint(scene, Look.merge(look, { finish: { surfaces } })), { sheet: false })
    expect(Array.map(out.marks, (m) => m.id)).toEqual(["bare", "bare#border", "named", "named#border"])
  })

  it("draws lines made of something with the dash and the width of their row, at the finish's scale", () => {
    const of = { rail: { stroke: "#333333", dash: [8, 4], strokeWidth: 6 } }
    const scene = drawn((pen) => {
      const across = (y: number) => [0, y, 10, y, 20, y, 30, y]
      pen.path(undefined, "rail", across(10), { stroke: "edge", strokeWidth: 1 }, { made: { of: "rail" } })
      pen.path(undefined, "own", across(20), { stroke: "edge", dash: [1, 1] }, { made: { of: "rail" } })
    })
    const worn = (scale: number) =>
      Scene.finished(Scene.repaint(scene, Look.merge(look, { finish: { scale, line: { ...ink.line, of } } })))
    const rail = { fill: "none", stroke: "#333333", dash: [8, 4], strokeWidth: 6 }
    expect(paintOf(worn(1), "rail")).toEqual(rail)
    expect(paintOf(worn(0.5), "rail")).toEqual({ ...rail, dash: [4, 2], strokeWidth: 3 })
    // A dash the drawing gives says something of its own.
    expect(paintOf(worn(1), "own")?.dash).toEqual([1, 1])
  })

  it("draws nothing for what is made of none, and words on it stand on what is under it", () => {
    const scene = drawn((pen) => {
      pen.rect(undefined, "loud", [0, 0, 100, 30], { fill: "accent" })
      pen.rect(undefined, "words", [10, 2, 60, 26], { fill: "canvas", stroke: "none" }, { made: { of: "none" } })
      pen.text(undefined, "word", words("abc"), [20, 5])
      pen.rect(undefined, "ringed", [0, 40, 20, 20], card("accent", 3), { made: { of: "none" } })
      pen.path(undefined, "line", [0, 70, 10, 70, 20, 70, 30, 70], { stroke: "edge" }, { made: { of: "none" } })
    })
    const out = Scene.finished(scene, { sheet: false })
    expect(Array.map(out.marks, (m) => m.id)).toEqual(["loud", "words", "word", "ringed", "line"])
    expect(Array.map(["words", "ringed", "line"], (id) => paintOf(out, id))).toEqual(
      Array.replicate({ fill: "none" }, 3)
    )
    // As on `accent`: near-black is 1.8:1 there.
    expect(paintOf(out, "word")?.fill).toBe("#ffffff")
    expect(Scene.lint(scene)).toEqual([])
  })
})
