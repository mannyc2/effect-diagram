/**
 * The four looks by what their docs say of each: the numbers they name, the palettes others published, and contrast by
 * WCAG 2's and APCA's own formulas (colourFormulas.ts), not by the audit they are checked with.
 */
import * as Geometry from "@effect-diagram/scene/Geometry"
import * as Look from "@effect-diagram/scene/Look"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Record from "effect/Record"
import { apart, contrast, labOf, lightnessContrast, shares } from "./colourFormulas.ts"

const LOOKS = [Look.standard, Look.print, Look.contrast, Look.mermaid]

/** Okabe and Ito's eight, as they published them (2008). */
const OKABE_ITO = ["#e69f00", "#56b4e9", "#009e73", "#f0e442", "#0072b2", "#d55e00", "#cc79a7", "#000000"]

/** The words a palette names and the grounds its docs put them on, then its lines. */
const WORDS = [
  ["text", "canvas"],
  ["text", "surface"],
  ["text", "subtle"],
  ["text", "muted"],
  ["text2", "canvas"],
  ["text2", "surface"],
  ["text2", "subtle"],
  ["text2", "muted"],
  ["accentText", "canvas"],
  ["textOnAccent", "accent"]
] as const
const LINES = ["border", "edge", "accentLine"] as const

const each = (f: (name: string, palette: Look.Palette, look: Look.Look) => void) => {
  for (const look of LOOKS) {
    for (const [scheme, palette] of Look.schemesOf(look)) f(`${look.name}, ${scheme}`, palette, look)
  }
}

const rises = (vs: ReadonlyArray<number>): boolean =>
  Array.every(Array.zip(vs, Array.drop(vs, 1)), ([before, after]) => before < after)

describe("every built-in look", () => {
  each((name, p) => {
    it(`reads: words at 4.5:1 or more, lines at 3:1 (${name})`, () => {
      for (const [words, ground] of WORDS) {
        expect(contrast(p[words], p[ground]), `${words} on ${ground}`).toBeGreaterThanOrEqual(4.5)
      }
      for (const line of LINES) expect(contrast(p[line], p.canvas), line).toBeGreaterThanOrEqual(3)
    })

    it(`tells its eight series apart (${name})`, () => {
      const labs = Array.map(p.categorical, (c) => labOf(shares(c)))
      expect(labs.length).toBe(8)
      for (const [i, a] of labs.entries()) {
        for (const b of Array.take(labs, i)) expect(apart(a, b), `series ${i}`).toBeGreaterThanOrEqual(0.05)
      }
    })

    it(`steps one measure away from the canvas, and one with a centre out from it both ways (${name})`, () => {
      expect(rises(Array.map(p.sequential, (c) => contrast(c, p.canvas)))).toBe(true)
      const out = Array.map(p.diverging, (c) => contrast(c, p.canvas))
      expect(out.length).toBe(7)
      expect(rises(Array.drop(out, 3))).toBe(true)
      expect(rises(Array.reverse(Array.take(out, 4)))).toBe(true)
    })
  })

  for (const look of LOOKS) {
    it(`sets body text in its own font's size, weight and line (${look.name})`, () => {
      const { font, type } = look.metrics
      expect([font.size, font.weight]).toEqual([type.body.size, type.body.weight])
      expect(font.size * (font.lineHeight ?? NaN)).toBeCloseTo(type.body.line, 9)
    })

    it(`sets its text in the weights a rule may name (${look.name})`, () => {
      const weights = Array.map(Record.values(look.metrics.type), (step) => step.weight)
      expect(Array.difference(weights, [400, 500, 600, 700])).toEqual([])
    })

    it(`gives every shape and line end a path in its unit box (${look.name})`, () => {
      const paths = { ...look.shapes, ...look.markers }
      expect(Record.size(paths)).toBeGreaterThan(40)
      for (const [name, { path }] of Record.toEntries(paths)) {
        const drawn = Geometry.parsePath(path)
        expect(drawn.length, name).toBeGreaterThan(0)
        for (const v of Array.flatMap(drawn, (sub) => Geometry.flatten(sub.points))) {
          expect(Number.between(v, { minimum: -0.005, maximum: 1.005 }), `${name}: ${v}`).toBe(true)
        }
      }
    })

    it(`defines two soft shadows, a hard one, a sticker, a glow and grain (${look.name})`, () => {
      expect(look.defs?.effects).toMatchObject({
        "shadow-sm": { _tag: "Shadow" },
        "shadow-md": { _tag: "Shadow" },
        "shadow-hard": { _tag: "Shadow", blur: 0, color: "text" },
        sticker: { _tag: "Sticker", color: "#ffffff", shadow: {} },
        "glow-accent": { _tag: "Glow", color: "accent" },
        "grain-paper": { _tag: "Grain" }
      })
    })

    it(`keeps the room an arrowhead takes as big as the arrow it draws there (${look.name})`, () => {
      const { halfWidthPerStroke, lengthPerStroke } = look.metrics.arrowhead
      expect([lengthPerStroke, 2 * halfWidthPerStroke]).toEqual([
        look.markers["arrow"]?.size,
        look.markers["arrow"]?.size
      ])
    })
  }

  // Mermaid's black on its #9370db, its own choice, is 5.6:1 but under APCA's 60.
  each((name, p, look) => {
    if (look === Look.mermaid) return
    it(`reads by APCA too, at 60 or more (${name})`, () => {
      for (const [words, ground] of WORDS) {
        expect(lightnessContrast(p[words], p[ground]), `${words} on ${ground}`).toBeGreaterThanOrEqual(60)
      }
    })
  })
})

describe("Look.standard", () => {
  const { metrics } = Look.standard

  it("writes labels at 14 px, what is secondary at 12 and titles at 20, and nothing under 12", () => {
    expect([metrics.type.label.size, metrics.type.caption.size, metrics.type.title.size]).toEqual([14, 12, 20])
    expect(metrics.minText).toBe(12)
  })

  it("sits on a grid of 4 px, its groups, margins and lines of text too, and draws lines in four weights", () => {
    const { grid, groupPadding, margin } = metrics.space
    expect(grid).toBe(4)
    const lines = Array.map(Record.values(metrics.type), (step) => step.line)
    for (const px of [groupPadding, margin.wide, margin.narrow, ...lines]) expect(px % grid, `${px}`).toBe(0)
    expect(metrics.stroke).toEqual({ grid: 1, border: 1, edge: 1.5, emphasis: 2 })
  })

  it("draws 816 px wide when it is given no width, a Gantt no wider than 1200 and an XY chart than 960", () => {
    expect(metrics.readingWidth).toBe(816)
    expect(metrics.maxWidth).toEqual({ gantt: 1200, xychart: 960 })
  })

  it("has a dark palette, and Okabe and Ito's series on light", () => {
    expect(Look.standard.dark).toBeDefined()
    expect(Look.standard.light.categorical).toEqual(OKABE_ITO)
  })
})

describe("Look.contrast", () => {
  it("keeps every word at 7:1 and has no tints, light and dark", () => {
    for (const [scheme, p] of Look.schemesOf(Look.contrast)) {
      for (const [words, ground] of WORDS) {
        expect(contrast(p[words], p[ground]), `${words} on ${ground}, ${scheme}`).toBeGreaterThanOrEqual(7)
      }
      for (const tint of ["surface", "subtle", "muted", "accentTint", "dangerTint"] as const) {
        expect(p[tint], `${tint}, ${scheme}`).toBe(p.canvas)
      }
    }
    expect(Look.schemesOf(Look.contrast).length).toBe(2)
  })

  it("draws lines in black or white, each heavier than the standard's", () => {
    for (const [scheme, ink] of [["light", "#000000"], ["dark", "#ffffff"]] as const) {
      const p = Look.contrast[scheme]
      expect([p?.border, p?.edge, p?.strong], scheme).toEqual([ink, ink, ink])
    }
    for (const line of ["border", "edge", "emphasis"] as const) {
      expect(Look.contrast.metrics.stroke[line], line).toBeGreaterThan(Look.standard.metrics.stroke[line])
    }
  })
})

describe("Look.print", () => {
  it("is grey throughout and light only", () => {
    const { categorical, dash, diverging, sequential, ...tokens } = Look.print.light
    for (const color of [...Record.values(tokens), ...categorical, ...sequential, ...diverging]) {
      const [r, g, b] = shares(color)
      expect([g, b], color).toEqual([r, r])
    }
    expect(dash.reply).not.toBe(dash.deadEnd)
    expect(Look.print.dark).toBeUndefined()
  })
})

describe("Look.mermaid", () => {
  it("draws in Mermaid's default theme: its font, colours and lines, light only", () => {
    const { dark, light, metrics } = Look.mermaid
    expect(light).toMatchObject({
      surface: "#ececff",
      border: "#9370db",
      edge: "#333333",
      text: "#333333",
      subtle: "#ffffde",
      categorical: OKABE_ITO
    })
    expect(metrics.font).toMatchObject({ family: "trebuchet ms", size: 16 })
    expect([metrics.stroke.border, metrics.stroke.edge]).toEqual([1, 2])
    expect(dark).toBeUndefined()
  })

  it("has square corners, and a diamond that is one", () => {
    expect(Look.mermaid.metrics.radius).toEqual({ node: 0, group: 0, bar: 0 })
    // Corners at the middles of the four sides; the other looks' diamond is a hexagon.
    const [outline] = Geometry.parsePath(Look.mermaid.shapes["diamond"]?.path ?? "")
    const corners = Array.map(Array.range(0, 3), (i) => (outline?.points ?? []).slice(6 * i, 6 * i + 2))
    expect(corners).toEqual([[0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5]])
    expect(Look.standard.shapes["diamond"]).toEqual(Look.standard.shapes["hexagon"])
  })
})
