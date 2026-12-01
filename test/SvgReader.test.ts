/**
 * SVG read back as a picture. What `Svg.render` writes reads back as the marks it drew: every documented example of
 * every type, drawn, read and drawn again, is the same string, in each theme, padded and prefixed, with its marks'
 * ids and roles, and a picture with every part a file carries comes back as the same marks. A Figma-style, an
 * Inkscape-style and an Illustrator-style file read as a mark for each shape, named by their tools' names and layers
 * and painted by their attributes, styles and style sheet, and resvg draws each file and the picture read from it
 * alike. Path data reads as a browser reads it.
 */
import { Resvg } from "@resvg/resvg-js"
import { describe, expect, it } from "@effect/vitest"
import { Result } from "effect"
import { readFileSync } from "node:fs"
import { SvgReader } from "effect-diagram/formats"
import { type Mark, Picture, Svg } from "effect-diagram"
import { corpus } from "./harness.ts"
import { GRAMMARS } from "./reading.ts"

const CORPUS: Readonly<Record<string, string>> = { gitGraph: "git", quadrantChart: "quadrant", treeView: "treeview" }

const read = (svg: string): Mark.Picture => {
  const result = SvgReader.read(svg)
  if (Result.isFailure(result)) throw new Error(result.failure.message)
  return result.success
}

const file = (name: string): string => readFileSync(new URL(`./fixtures/svg/${name}.svg`, import.meta.url), "utf8")

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> => typeof value === "object" && value !== null

/** Whether two values are the same, each number within a twentieth of a pixel, as a file's tenths leave them. */
const near = (a: unknown, b: unknown): boolean => {
  if (typeof a === "number" && typeof b === "number") return Math.abs(a - b) <= 0.05 + 1e-9
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((item, index) => near(item, b[index]))
  if (isRecord(a) && isRecord(b)) return Object.keys({ ...a, ...b }).every((key) => near(a[key], b[key]))
  return a === b
}

/** How far apart resvg draws two SVGs at the same width: the mean difference of a channel, and the share of channels apart by more than 32. */
const apart = (a: string, b: string, width: number): Readonly<{ mean: number; far: number }> => {
  const [one, two] = [a, b].map((svg) => new Resvg(svg, { fitTo: { mode: "width", value: width } }).render().pixels)
  let [sum, far] = [0, 0]
  for (let index = 0; index < (one?.length ?? 0); index++) {
    const by = Math.abs((one?.[index] ?? 0) - (two?.[index] ?? 0))
    sum += by
    if (by > 32) far++
  }
  return { mean: sum / (one?.length ?? 1), far: far / (one?.length ?? 1) }
}

/** A file with its text left out, since resvg sets a file's fonts and ours apart. */
const shapesOnly = (svg: string): string => svg.replace(/<text[\s\S]*?<\/text>/g, "")

describe("SvgReader, our own files", () => {
  it("reads every documented example back as the same drawing, in each theme, padded and prefixed", () => {
    const options: ReadonlyArray<Svg.Options> = [{}, { theme: "light" }, { theme: "dark" }, { padding: 16, background: "bg" }, { idPrefix: "x-" }]
    let examples = 0
    for (const grammar of GRAMMARS) {
      const name = grammar.type.name
      for (const text of corpus(CORPUS[name] ?? name)) {
        const model = grammar.decode(text)
        if (Result.isFailure(model)) continue
        const picture: Mark.Picture = grammar.type.draw(model.success)
        examples++
        for (const option of options) {
          const drawn = Svg.render(picture, option)
          expect(Svg.render(read(drawn), option), `${name}, ${JSON.stringify(option)}`).toBe(drawn)
        }
        expect(read(Svg.render(picture)).marks.map((mark) => [mark.id, mark.role])).toEqual(picture.marks.map((mark) => [mark.id, mark.role]))
      }
    }
    expect(examples).toBeGreaterThan(500)
  })

  it("gives back each part of a mark a file carries", () => {
    const note = Picture.words("~~old~~ new", { size: 12, align: "start", weight: 600 })
    const code = Picture.words("9400 1000", { size: 12, mono: true, align: "end" })
    const picture: Mark.Picture = {
      title: "Parcel",
      description: "A parcel, its stamp and its label",
      width: 320,
      height: 200,
      marks: [
        { id: "box", role: "node", of: [], kind: "parcel", shape: { type: "box", x: 20, y: 20, width: 120, height: 60, radius: 6 }, fill: "raised", stroke: "line", strokeWidth: 2, words: Picture.words("**Ship** to\n_Room_ `101`", { size: 14 }), press: true, title: "The parcel", link: { href: "https://example.com/parcel", target: "_blank" } },
        { id: "stamp", role: "node", of: [], shape: { type: "ellipse", cx: 220, cy: 50, rx: 30, ry: 20 }, fill: "#cc0000", stroke: "rgba(0, 0, 0, 0.5)", dash: "dotted", turn: { angle: 15, x: 220, y: 50 }, opacity: 0.8, style: { "stroke-linejoin": "bevel" } },
        { id: "route", role: "line", of: [], shape: { type: "path", segments: [["M", 140, 50], ["C", 160, 50, 170, 50, 190, 50]] }, stroke: "accent", dash: "dashed", scale: { by: 1.5, x: 165, y: 50 } },
        { id: "note", role: "label", of: [], shape: { type: "text", x: 160, y: 100, width: note.width, height: note.height }, words: note, fill: "muted" },
        { id: "code", role: "label", of: [], shape: { type: "text", x: 300 - code.width, y: 130, width: code.width, height: code.height }, words: code, fill: "accent" },
        { id: "photo", role: "image", of: [], shape: { type: "box", x: 20, y: 120, width: 80, height: 60 }, image: { href: "https://example.com/photo.png", fit: "fill" } }
      ]
    }
    const back = read(Svg.render(picture))
    expect({ title: back.title, description: back.description, width: back.width, height: back.height }).toEqual({ title: "Parcel", description: "A parcel, its stamp and its label", width: 320, height: 200 })
    for (const [index, mark] of picture.marks.entries()) expect(near(back.marks[index], mark), mark.id).toBe(true)
  })

  it("gives back a style's opacity as the mark's own, times it, as the file draws it, and the rest of the style as it was", () => {
    const styled: Mark.Mark = { id: "a", role: "node", of: [], shape: { type: "box", x: 10, y: 10, width: 60, height: 40 }, fill: "bg", opacity: 0.8, style: { opacity: "0.5", "font-style": "italic" } }
    const drawn = Svg.render({ title: "Styled", width: 100, height: 60, marks: [styled] })
    const [back] = read(drawn).marks
    expect([back?.opacity, back?.style]).toEqual([0.4, { "font-style": "italic" }])
    expect(Svg.render(read(drawn))).toBe(drawn)
  })

  it("is a reader of pictures that writes them back as Svg.render does", () => {
    const picture = read(file("figma"))
    expect(SvgReader.reader.format).toBe("svg")
    expect(SvgReader.reader.encode?.(picture)).toEqual(Result.succeed(Svg.render(picture)))
  })
})

describe("SvgReader, other tools' files", () => {
  it("reads a Figma-style file as a mark for each shape, named by its layers", () => {
    const picture = read(file("figma"))
    expect([picture.width, picture.height]).toEqual([360, 220])
    expect(picture.marks.map((mark) => [mark.id, mark.role, mark.of.join(" / ")])).toEqual([
      ["Card", "rect", "Parcel card"],
      ["Band", "rect", "Parcel card / Header"],
      ["Title", "text", "Parcel card / Header"],
      ["Route", "path", "Parcel card"],
      ["Origin", "circle", "Parcel card"],
      ["Curve", "path", "Parcel card"],
      ["Stamp frame", "rect", "Parcel card / Stamp"],
      ["Postmark", "path", "Parcel card / Stamp"],
      ["Tracking", "text", "Parcel card"]
    ])
    const of = (id: string): Mark.Mark | undefined => Picture.find(picture, id)
    expect(of("Card")).toMatchObject({ shape: { type: "box", x: 0.5, y: 0.5, width: 359, height: 219, radius: 11.5 }, fill: "#ffffff", stroke: "#E4E4E7" })
    expect(of("Band")?.fill).toBe("rgba(13, 153, 255, 0.12)")
    expect(of("Route")).toMatchObject({ stroke: "#000000", strokeWidth: 2 })
    expect(of("Route")?.fill).toBeUndefined()
    expect(of("Origin")?.shape).toEqual({ type: "ellipse", cx: 24, cy: 120, rx: 8, ry: 8 })
    expect(of("Curve")).toMatchObject({ dash: "dashed", style: { "stroke-dasharray": "4 4" } })
    expect(of("Stamp frame")).toMatchObject({ shape: { type: "path" }, opacity: 0.8 })
    expect(of("Postmark")?.style).toEqual({ "fill-rule": "evenodd" })
    const title = of("Title")
    expect(title?.words).toMatchObject({ size: 16, weight: 600, align: "start" })
    expect((title?.shape.type === "text" ? title.shape.y : 0) + (title?.words?.lines[0]?.baseline ?? 0)).toBeCloseTo(41.8182, 4)
    expect(of("Tracking")?.words?.mono).toBe(true)
  })

  it("reads an Inkscape-style file by its layers and labels, its transforms folded in", () => {
    const picture = read(file("inkscape"))
    expect([picture.width, picture.height]).toEqual([120, 80])
    expect(picture.marks.map((mark) => [mark.id, mark.of.join(" / ")])).toEqual([
      ["Parcel", "Layer 1"],
      ["path2", "Layer 1"],
      ["Route", "Layer 1"],
      ["text1", "Layer 1"],
      ["rect4", "Stamps / g4"],
      ["Triangle", "Stamps"]
    ])
    const of = (id: string): Mark.Mark | undefined => Picture.find(picture, id)
    expect(of("Parcel")).toMatchObject({ shape: { type: "box", x: 10, y: 10, width: 50, height: 25, radius: 3 }, fill: "#ffcc00", stroke: "#000000", strokeWidth: 0.5 })
    expect(of("path2")?.fill).toBe("rgba(51, 102, 255, 0.5)")
    expect(of("Route")).toMatchObject({ dash: "dotted", shape: { segments: [["M", 60, 22.5], ["L", 65, 22.5], ["L", 67.5, 22.5], ["C", 69.5, 22.5, 70.5, 20.5, 72, 20.5]] } })
    expect(of("text1")?.words).toMatchObject({ size: 6.35, lineHeight: 7.9 })
    expect(of("text1")?.words?.lines.map((line) => line.runs.map((run) => run.text).join(""))).toEqual(["Ship to", "Room 101"])
    expect(of("Triangle")?.shape).toEqual({ type: "path", segments: [["M", 20, 65], ["L", 14, 55], ["L", 26, 55], ["Z"]] })
  })

  it("reads an Illustrator-style file's paint from its style sheet's rules by class", () => {
    const picture = read(file("illustrator"))
    expect(picture.marks.map((mark) => [mark.id, mark.of.join(" / ")])).toEqual([
      ["Parcel:rect-1", "Parcel"],
      ["Parcel:rect-2", "Parcel"],
      ["Parcel:line-1", "Parcel"],
      ["Parcel:text-1", "Parcel"],
      ["Stamp area:circle-1", "Stamp area"],
      ["Stamp area:polygon-1", "Stamp area"]
    ])
    const of = (id: string): Mark.Mark | undefined => Picture.find(picture, id)
    expect(of("Parcel:rect-1")).toMatchObject({ fill: "#f7931e" })
    expect(of("Parcel:rect-2")).toMatchObject({ stroke: "#231f20" })
    expect(of("Parcel:rect-2")?.fill).toBeUndefined()
    expect(of("Parcel:line-1")).toMatchObject({ stroke: "#231f20", strokeWidth: 2 })
    expect(of("Parcel:text-1")).toMatchObject({ fill: "#231f20", words: { size: 14 } })
    expect(of("Stamp area:circle-1")).toMatchObject({ fill: "#0071bc", opacity: 0.5 })
  })

  it("takes a later rule over an earlier one, a rule over an attribute, and style over a rule, and only one class's rules", () => {
    const svg = `<svg viewBox="0 0 10 10"><style>/* .a{fill:#111} */ .a{fill:#f00} .b{fill:#00f} rect.c, svg .c, #d, .c .e{fill:#f00} @media print{.e{fill:#f00}}</style>`
      + `<rect class="b a" width="1" height="1"/><rect class="a" fill="#0f0" width="1" height="1"/><rect class="a" style="fill:#0f0" width="1" height="1"/><rect id="d" class="c e" width="1" height="1"/></svg>`
    expect(read(svg).marks.map((mark) => mark.fill)).toEqual(["#00f", "#f00", "#0f0", "#000000"])
  })

  it("names a shape with no name by its group's name, its tag and a count, and a name given twice with a count", () => {
    const svg = `<svg viewBox="0 0 10 10"><g id="L"><path d="M0 0L1 1"/><path d="M0 0L1 1"/><rect id="A" width="1" height="1"/><rect id="A" width="1" height="1"/></g><path d="M0 0L2 2"/><path id="L:path-1" d="M0 0L3 3"/><g style="display:none"><rect id="B" width="1" height="1"/></g><path d=""/></svg>`
    expect(read(svg).marks.map((mark) => mark.id)).toEqual(["L:path-1", "L:path-2", "A", "A-2", "path-1", "L:path-1-2"])
  })

  it("draws as resvg draws the file itself", () => {
    for (const [name, width] of [["figma", 480], ["inkscape", 480], ["illustrator", 480]] as const) {
      const svg = file(name)
      const { mean, far } = apart(shapesOnly(svg), shapesOnly(Svg.render(read(svg), { theme: "light" })), width)
      expect(mean, name).toBeLessThan(0.2)
      expect(far, name).toBeLessThan(1 / 5000)
    }
  })
})

describe("SvgReader, path data", () => {
  it("reads each command, relative and repeated, as moves, lines and cubic curves", () => {
    expect(SvgReader.segmentsOf("M10 10h30v20h-30z")).toEqual([["M", 10, 10], ["L", 40, 10], ["L", 40, 30], ["L", 10, 30], ["Z"]])
    expect(SvgReader.segmentsOf("m50 10 20 0 0 20-20 0z")).toEqual([["M", 50, 10], ["L", 70, 10], ["L", 70, 30], ["L", 50, 30], ["Z"]])
    expect(SvgReader.segmentsOf("M0 0Q10-30 30 0T60 0").map((segment) => segment.map((value) => (typeof value === "number" ? Math.round(value * 100) / 100 : value)))).toEqual([
      ["M", 0, 0],
      ["C", 6.67, -20, 16.67, -20, 30, 0],
      ["C", 43.33, 20, 53.33, 20, 60, 0]
    ])
    expect(SvgReader.segmentsOf("M0 0c10-20 30-20 40 0s30 20 40 0")).toEqual([["M", 0, 0], ["C", 10, -20, 30, -20, 40, 0], ["C", 50, 20, 70, 20, 80, 0]])
    const arc = SvgReader.segmentsOf("M0 0a5 5 0 0110 0")
    expect(arc.length).toBe(3)
    expect(arc[arc.length - 1]?.slice(-2)).toEqual([10, 0])
    expect(SvgReader.segmentsOf("M0 0L10 10L")).toEqual([["M", 0, 0], ["L", 10, 10]])
    expect(SvgReader.segmentsOf("M1e1 .5.5.5")).toEqual([["M", 10, 0.5], ["L", 0.5, 0.5]])
  })

  it("draws a path's arcs, packed flags and turned ellipses as resvg draws the path itself", () => {
    const d = "M10 10h30v20h-30zm50 0 20 0 0 20-20 0zM100 20a10 10 0 1 1 20 0 10 10 0 1 1-20 0M130 20q10-20 20 0t20 0M10 60c10-20 30-20 40 0s30 20 40 0M100 60a12 6 30 1 0 30 10zM140 50a5 5 0 016 6l1e1 0 0 1e1-1e1 0z"
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100" width="200" height="100"><path d="${d}" fill="#000" fill-rule="evenodd"/></svg>`
    const { mean } = apart(svg, Svg.render(read(svg), { theme: "light" }), 400)
    expect(mean).toBeLessThan(0.2)
  })
})

describe("SvgReader, problems", () => {
  it("points at where a text isn't XML or isn't SVG", () => {
    const broken = SvgReader.read("<svg>\n  <g>\n</svg>")
    expect(Result.isFailure(broken) && broken.failure.problems[0]).toMatchObject({ code: "svg-not-xml", what: "</svg> closes <g>", at: { line: 3, column: 1 } })
    const other = SvgReader.read("<html></html>")
    expect(Result.isFailure(other) && other.failure.problems[0]).toMatchObject({ code: "svg-root", at: { line: 1, column: 1 } })
  })
})
