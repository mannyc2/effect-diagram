// The radar as a preset of the chart grammar (REWRITE.md at f57f40e5a, step 4, item 16): drawn through stages, so a figure's look
// reaches its layout and its pieces, each axis's spoke and name naming the axis as their row, and its legend and its
// notes framed by the kit's frame, the legend lined up with the circle's middle. One fact for each, read off the
// figure's drawing.
import { describe, expect, it } from "@effect/vitest"
import { Result } from "effect"
import { Figure, type Look, Mark, Part, Picture } from "effect-diagram"
import { Radar } from "effect-diagram/types"
import { examples } from "./reading.ts"

// Five axes, so the names past the rim reach farther above the circle than below it.
const SKILLS = Radar.make({
  title: "Skills",
  axes: [{ id: "speed", label: "Speed" }, { id: "care", label: "Care" }, { id: "reach", label: "Reach" }, "range", "depth"],
  curves: [
    { id: "ana", label: "Ana", values: { speed: 4, care: 3, reach: 5, range: 2, depth: 4 } },
    { id: "ben", label: "Ben", values: { speed: 2, care: 4, reach: 3, range: 4, depth: 3 } }
  ]
})

const NAMES = ["Speed", "Care", "Reach", "range", "depth"]

/** What a mark's words say, its lines joined by a space. */
const said = (mark: Mark.Mark): string => mark.words?.lines.map((line) => line.runs.map((run) => run.text).join("")).join(" ") ?? ""

/** The middle of a mark's box. */
const middle = (mark: Mark.Mark): Mark.Point => {
  const box = Mark.bounds(mark)
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}

/** A figure of the radar drawn: its painted picture, and the circle's middle its layout names. */
const drawn = (look: Look.Look = {}): Readonly<{ picture: Mark.Picture; center: Mark.Point }> => {
  const staged = Figure.stages(Figure.make(Radar, look), SKILLS)
  if (Result.isFailure(staged)) throw new Error("The radar doesn't draw")
  const center = staged.success.layout?.anchors?.["center"]
  if (center === undefined) throw new Error("The radar's layout names no center")
  return { picture: staged.success.paint, center }
}

/** How far from the middle a spoke reaches: the rim. */
const rim = (picture: Mark.Picture, center: Mark.Point): number => {
  const spoke = Picture.withRole(picture, "axis")[0]!
  return Math.max(...(spoke.shape.type === "path" ? spoke.shape.segments.flatMap((segment) => (segment[0] === "Z" ? [] : [Math.hypot(segment[1] - center.x, segment[2] - center.y)])) : []))
}

/** How far from the middle a curve's outline reaches at its corners, the ends of its segments. */
const corners = (mark: Mark.Mark, center: Mark.Point): ReadonlyArray<number> =>
  mark.shape.type === "path" ? mark.shape.segments.flatMap((segment) => (segment[0] === "Z" ? [] : [Math.hypot((segment[segment.length - 2] as number) - center.x, (segment[segment.length - 1] as number) - center.y)])) : []

describe("the radar, as a preset", () => {
  it("draws through stages, its figure with no look as the type draws the model", () => {
    const staged = Figure.stages(Figure.make(Radar), SKILLS)
    if (Result.isFailure(staged)) throw new Error("The radar doesn't draw")
    expect(staged.success.layout).toBeDefined()
    expect(staged.success.paint).toEqual(Radar.type.draw(SKILLS))
  })

  it("names the axis each spoke and each axis's name draw as their row, and no other mark", () => {
    const picture = Radar.type.draw(SKILLS)
    expect(Picture.withRole(picture, "axis").map((mark) => mark.row)).toEqual(NAMES)
    expect(Picture.withRole(picture, "axis-label").map((mark) => mark.row)).toEqual(NAMES)
    expect(picture.marks.filter((mark) => mark.role !== "axis" && mark.role !== "axis-label").every((mark) => mark.row === undefined)).toBe(true)
  })

  it("leaves out a curve a figure's rule hides, from its shapes and the legend, and scales to the curves left", () => {
    const { picture, center } = drawn({ rules: [{ select: { curve: "ana" }, set: { hidden: true } }] })
    expect(Picture.withRole(picture, "curve").map((mark) => mark.id)).toEqual(["curve:ben"])
    expect(Picture.withRole(picture, "legend").map(said)).toEqual(["Ben"])
    expect(Math.max(...corners(Picture.find(picture, "curve:ben")!, center))).toBeCloseTo(rim(picture, center), 6)
  })

  it("writes the look's title in place of the model's, and draws no legend where the look hides it", () => {
    const { picture } = drawn({ guides: { title: { words: "Who does what" }, legend: { shown: false } } })
    expect(Picture.withRole(picture, "title").map(said)).toEqual(["Who does what"])
    expect(Picture.withRole(picture, "legend")).toEqual([])
    expect(Picture.withRole(picture, "legend-swatch")).toEqual([])
  })

  it("puts the legend below the circle, or left of it, where the look says", () => {
    const below = drawn({ guides: { legend: { at: "below" } } })
    expect(Picture.withRole(below.picture, "legend-swatch").every((mark) => Mark.bounds(mark).y > below.center.y + rim(below.picture, below.center))).toBe(true)
    const left = drawn({ guides: { legend: { at: "left" } } })
    expect(Picture.withRole(left.picture, "legend").every((mark) => Mark.bounds(mark).x + Mark.bounds(mark).width < left.center.x - rim(left.picture, left.center))).toBe(true)
  })

  it("writes each legend row's words from the look's template", () => {
    const { picture } = drawn({ guides: { legend: { words: "{label} ({id})" } } })
    expect(Picture.withRole(picture, "legend").map(said)).toEqual(["Ana (ana)", "Ben (ben)"])
  })

  it("writes a note at the anchor its layout names center, in the circle's middle", () => {
    const { picture, center } = drawn({ guides: { notes: [{ at: { anchor: "center" }, words: "2025" }] } })
    const notes = Picture.withRole(picture, "note")
    expect(notes.map(said)).toEqual(["2025"])
    expect(middle(notes[0]!).x).toBeCloseTo(center.x, 6)
    expect(middle(notes[0]!).y).toBeCloseTo(center.y, 6)
  })

  it("lines the legend beside it up with the circle's middle, not the middle of the names round it", () => {
    const picture = Radar.type.draw(SKILLS)
    const spoke = Picture.withRole(picture, "axis")[0]!
    const center = spoke.shape.type === "path" && spoke.shape.segments[0]?.[0] === "M" ? { x: spoke.shape.segments[0][1], y: spoke.shape.segments[0][2] } : { x: 0, y: 0 }
    const rows = Picture.withRole(picture, "legend-swatch").map((mark) => Mark.bounds(mark))
    expect((rows[0]!.y + rows.at(-1)!.y + rows.at(-1)!.height) / 2).toBeCloseTo(center.y, 6)
  })

  it("draws each legend row's swatch as its curve is drawn, filled faintly and outlined in its tone", () => {
    const picture = Radar.type.draw(SKILLS)
    for (const swatch of Picture.withRole(picture, "legend-swatch")) {
      expect(swatch.stroke).toBe(swatch.fill)
      expect(swatch.style).toEqual({ "fill-opacity": "0.4" })
    }
  })

  it("lays out the instances its Schema gives, so a look's rules pick what they name, on every example", () => {
    for (const { at, module, model } of examples("radar")) {
      const staged = Figure.stages(Figure.make(module), model)
      expect(Result.isSuccess(staged) && staged.success.parts, String(at)).toEqual(Part.instances(module.Model, model))
    }
  })
})
