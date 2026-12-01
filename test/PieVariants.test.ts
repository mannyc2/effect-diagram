// Round 2's ten pie variants (the looks page's proto/gallery.ts, after shadcn's pie gallery), each drawn as a figure
// of the pie (REWRITE.md at f57f40e5a, step 4's Gate): a look of layout options, guides and rules over `Pie.type`, and no code of
// the pie's own. One fact for each, read off the figure's placement and its painted picture.
import { describe, expect, it } from "@effect/vitest"
import { Result } from "effect"
import { Figure, type Look, Mark, Part, Picture } from "effect-diagram"
import { Pie } from "effect-diagram/types"
import { examples } from "./reading.ts"

const FOOD = Pie.make({
  title: "Where 2025's food came from",
  slices: [["Grocery rescue", 1_250_000], ["USDA commodities", 500_000], ["Food drives", 430_000], ["Bought", 220_000]]
})

const NO_LEGEND = { legend: { shown: false } } as const
const DONUT = { layout: { ring: 0.6 }, guides: { label: { shown: false } } } as const

/** Each variant's look, by round 2's names for them. */
const VARIANTS = {
  pie: {},
  "separator-none": { rules: [{ select: "slice", set: { width: 0 } }] },
  label: { guides: { ...NO_LEGEND, label: { place: "outside", words: "{value}" } } },
  "custom-label": { guides: { ...NO_LEGEND, label: { place: "outside", words: "{label} {share}" } } },
  "label-list": { guides: { ...NO_LEGEND, label: { place: "inside", words: "{label}" } } },
  legend: { guides: { legend: { at: "below" }, label: { shown: false } } },
  donut: DONUT,
  "donut-active": { ...DONUT, rules: [{ select: { slice: "Grocery rescue" }, set: { grow: 1.08 } }] },
  "donut-text": { ...DONUT, guides: { ...DONUT.guides, notes: [{ at: { anchor: "center" }, words: "2.4M lb" }] } },
  "grey-but-one": { ...DONUT, rules: [{ select: "slice", set: { fill: "bar" } }, { select: { slice: "Grocery rescue" }, set: { fill: "accent" } }] }
} satisfies Readonly<Record<string, Look.Look>>

type Variant = keyof typeof VARIANTS

/** A variant drawn as a figure of the pie: its painted picture, and the middle its layout names. */
const drawn = (name: Variant): Readonly<{ picture: Mark.Picture; center: Mark.Point }> => {
  const staged = Figure.stages(Figure.make(Pie, VARIANTS[name]), FOOD)
  if (Result.isFailure(staged)) throw new Error(`${name} doesn't draw`)
  const center = staged.success.layout?.anchors?.["center"]
  if (center === undefined) throw new Error(`${name}'s layout names no center`)
  return { picture: staged.success.paint, center }
}

const far = (point: Mark.Point, center: Mark.Point): number => Math.hypot(point.x - center.x, point.y - center.y)

/** How near the middle and how far from it a slice's outline reaches, by the ends of its segments. */
const reach = (mark: Mark.Mark, center: Mark.Point): Readonly<{ least: number; most: number }> => {
  const ends = mark.shape.type === "path" ? mark.shape.segments.flatMap((segment) => (segment[0] === "Z" ? [] : [{ x: segment[segment.length - 2] as number, y: segment[segment.length - 1] as number }])) : []
  const reaches = ends.map((point) => far(point, center))
  return { least: Math.min(...reaches), most: Math.max(...reaches) }
}

/** The middle of a mark's box. */
const middle = (mark: Mark.Mark): Mark.Point => {
  const box = Mark.bounds(mark)
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}

/** What a mark's words say, its lines joined by a space. */
const said = (mark: Mark.Mark): string => mark.words?.lines.map((line) => line.runs.map((run) => run.text).join("")).join(" ") ?? ""

const slices = (picture: Mark.Picture) => Picture.withRole(picture, "slice")
const labels = (picture: Mark.Picture) => Picture.withRole(picture, "slice-label")
const legend = (picture: Mark.Picture) => picture.marks.filter((mark) => mark.role === "legend" || mark.role === "legend-swatch")
const radius = (picture: Mark.Picture, center: Mark.Point): number => Math.max(...slices(picture).map((mark) => reach(mark, center).most))

const SHARES = ["52%", "21%", "18%", "9%"]

describe("round 2's pie variants, as figures", () => {
  it("pie: draws the defaults, the shares inside and a legend at the right, as Pie.type draws the model", () => {
    const { picture, center } = drawn("pie")
    expect(picture).toEqual(Pie.type.draw(FOOD))
    expect(labels(picture).map(said)).toEqual(SHARES)
    expect(labels(picture).every((mark) => far(middle(mark), center) < radius(picture, center))).toBe(true)
    expect(Picture.withRole(picture, "legend").map(said)).toEqual(FOOD.slices.map((slice) => slice.label))
    expect(legend(picture).every((mark) => Mark.bounds(mark).x > center.x + radius(picture, center))).toBe(true)
  })

  it("separator-none: draws every slice with no outline", () => {
    const { picture } = drawn("separator-none")
    expect(slices(picture).map((mark) => mark.strokeWidth)).toEqual([0, 0, 0, 0])
  })

  it("label: draws no legend, and each label outside the pie, saying its slice's value", () => {
    const { picture, center } = drawn("label")
    expect(legend(picture)).toEqual([])
    expect(labels(picture).map(said)).toEqual(["1250000", "500000", "430000", "220000"])
    expect(labels(picture).every((mark) => far(middle(mark), center) > radius(picture, center))).toBe(true)
  })

  it("custom-label: draws each label outside the pie, saying its slice's name and share", () => {
    const { picture, center } = drawn("custom-label")
    expect(legend(picture)).toEqual([])
    expect(labels(picture).map(said)).toEqual(FOOD.slices.map((slice, at) => `${slice.label} ${SHARES[at]}`))
    expect(labels(picture).every((mark) => far(middle(mark), center) > radius(picture, center))).toBe(true)
  })

  it("label-list: draws each slice's name inside it, and no legend", () => {
    const { picture, center } = drawn("label-list")
    expect(legend(picture)).toEqual([])
    expect(labels(picture).map(said)).toEqual(FOOD.slices.map((slice) => slice.label))
    expect(labels(picture).every((mark) => far(middle(mark), center) < radius(picture, center))).toBe(true)
  })

  it("legend: draws the legend's rows below the pie, and no share on a slice", () => {
    const { picture, center } = drawn("legend")
    expect(labels(picture)).toEqual([])
    expect(Picture.withRole(picture, "legend")).toHaveLength(4)
    expect(legend(picture).every((mark) => Mark.bounds(mark).y > center.y + radius(picture, center))).toBe(true)
  })

  it("donut: draws each slice from 0.6 of the radius out to it", () => {
    const { picture, center } = drawn("donut")
    for (const mark of slices(picture)) {
      const { least, most } = reach(mark, center)
      expect(least / most, mark.id).toBeCloseTo(0.6, 6)
    }
  })

  it("donut-active: draws Grocery rescue out past the other slices, by a rule that grows it", () => {
    const { picture, center } = drawn("donut-active")
    const [grown, ...rest] = slices(picture).map((mark) => reach(mark, center).most)
    expect(Picture.find(picture, "slice:Grocery rescue")).toBe(slices(picture)[0])
    for (const other of rest) expect(grown).toBeGreaterThan(other)
    expect(grown).toBeCloseTo((rest[0] ?? 0) * 1.08, 6)
  })

  it("donut-text: writes a note in the middle, at the anchor the layout names center", () => {
    const { picture, center } = drawn("donut-text")
    const notes = Picture.withRole(picture, "note")
    expect(notes.map(said)).toEqual(["2.4M lb"])
    expect(middle(notes[0]!).x).toBeCloseTo(center.x, 6)
    expect(middle(notes[0]!).y).toBeCloseTo(center.y, 6)
  })

  it("grey-but-one: paints every slice and swatch bar, but Grocery rescue's, which is accent", () => {
    const { picture } = drawn("grey-but-one")
    const fills = (role: string) => Picture.withRole(picture, role).map((mark) => mark.fill)
    expect(fills("slice")).toEqual(["accent", "bar", "bar", "bar"])
    expect(fills("legend-swatch")).toEqual(["accent", "bar", "bar", "bar"])
  })

  it("draws none of the ten with a problem in its drawing", () => {
    for (const name of Object.keys(VARIANTS) as ReadonlyArray<Variant>) expect(Picture.problems(drawn(name).picture), name).toEqual([])
  })

  it("lays out the instances its Schema gives, so a look's rules pick what they name, on every example", () => {
    for (const { at, module, model } of examples("pie")) {
      const staged = Figure.stages(Figure.make(module), model)
      expect(Result.isSuccess(staged) && staged.success.parts, String(at)).toEqual(Part.instances(module.Model, model))
    }
  })
})
