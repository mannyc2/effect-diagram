// The quadrant chart as a preset of the chart grammar (REWRITE.md at f57f40e5a, step 4, item 17): drawn through stages, so a
// figure's look reaches its layout and its pieces, each point's dot and words naming the point as their row, its
// points placed on the square by their two values, and its title and its notes framed by the kit's frame, a note at
// the anchor of a quadrant. One fact for each, read off the figure's drawing.
import { describe, expect, it } from "@effect/vitest"
import { Result } from "effect"
import { Figure, type Look, Mark, Part, Picture } from "effect-diagram"
import { Quadrant } from "effect-diagram/types"
import { examples } from "./reading.ts"

const PLAN = Quadrant.make({
  title: "Where to spend",
  xAxis: { low: "Low reach", high: "High reach" },
  yAxis: { low: "Low pull", high: "High pull" },
  quadrants: { topRight: "Grow", topLeft: "Watch", bottomLeft: "Drop", bottomRight: "Keep" },
  points: [
    { label: "Ads", x: 0.8, y: 0.7 },
    { label: "Mail", x: 0.3, y: 0.6 },
    { label: "Radio", x: 0.2, y: 0.2 }
  ]
})

const NAMES = ["Ads", "Mail", "Radio"]

/** What a mark's words say, its lines joined by a space. */
const said = (mark: Mark.Mark): string => mark.words?.lines.map((line) => line.runs.map((run) => run.text).join("")).join(" ") ?? ""

/** The middle of a mark's box. */
const middle = (mark: Mark.Mark): Mark.Point => {
  const box = Mark.bounds(mark)
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}

/** The figure of the chart drawn with a look: its painted picture, and the anchors its layout names. */
const drawn = (look: Look.Look = {}): Readonly<{ picture: Mark.Picture; anchors: Readonly<Record<string, Mark.Point>> }> => {
  const staged = Figure.stages(Figure.make(Quadrant, look), PLAN)
  if (Result.isFailure(staged)) throw new Error("The quadrant chart doesn't draw")
  return { picture: staged.success.paint, anchors: staged.success.layout?.anchors ?? {} }
}

/** The square the four quadrants fill, the gaps between them included. */
const square = (picture: Mark.Picture): Mark.Box => {
  const tiles = Picture.withRole(picture, "quadrant").map((mark) => Mark.bounds(mark))
  const [x, y] = [Math.min(...tiles.map((box) => box.x)), Math.min(...tiles.map((box) => box.y))]
  return { x, y, width: Math.max(...tiles.map((box) => box.x + box.width)) - x, height: Math.max(...tiles.map((box) => box.y + box.height)) - y }
}

/** Whether two boxes overlap, touching not. */
const overlap = (a: Mark.Box, b: Mark.Box): boolean => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height

describe("the quadrant chart, as a preset", () => {
  it("draws through stages, its figure with no look as the type draws the model", () => {
    const staged = Figure.stages(Figure.make(Quadrant), PLAN)
    if (Result.isFailure(staged)) throw new Error("The quadrant chart doesn't draw")
    expect(staged.success.layout).toBeDefined()
    expect(staged.success.paint).toEqual(Quadrant.type.draw(PLAN))
  })

  it("names the point each dot and each point's words draw as their row, and no other mark", () => {
    const picture = Quadrant.type.draw(PLAN)
    expect(Picture.withRole(picture, "point").map((mark) => mark.row)).toEqual(NAMES)
    expect(Picture.withRole(picture, "point-label").map((mark) => mark.row)).toEqual(NAMES)
    expect(picture.marks.filter((mark) => mark.role !== "point" && mark.role !== "point-label").every((mark) => mark.row === undefined)).toBe(true)
  })

  it("leaves out a point a figure's rule hides, its dot and its words", () => {
    const { picture } = drawn({ rules: [{ select: { point: "Mail" }, set: { hidden: true } }] })
    expect(Picture.withRole(picture, "point").map((mark) => mark.id)).toEqual(["point:Ads", "point:Radio"])
    expect(Picture.withRole(picture, "point-label").map(said)).toEqual(["Ads", "Radio"])
  })

  it("draws a point a rule grows that much bigger", () => {
    const { picture } = drawn({ rules: [{ select: { point: "Ads" }, set: { grow: 2 } }] })
    expect(Picture.withRole(picture, "point").map((mark) => (mark.shape.type === "ellipse" ? mark.shape.rx : 0))).toEqual([10, 5, 5])
  })

  it("writes the look's title in place of the model's, and none where the look hides it", () => {
    expect(Picture.withRole(drawn({ guides: { title: { words: "Spend" } } }).picture, "title").map(said)).toEqual(["Spend"])
    expect(Picture.withRole(drawn({ guides: { title: { shown: false } } }).picture, "title")).toEqual([])
  })

  it("writes each point's words from the look's label template, and none where the look hides them", () => {
    expect(Picture.withRole(drawn({ guides: { label: { words: "{label} ({x}, {y})" } } }).picture, "point-label").map(said)).toEqual(["Ads (0.8, 0.7)", "Mail (0.3, 0.6)", "Radio (0.2, 0.2)"])
    expect(Picture.withRole(drawn({ guides: { label: { shown: false } } }).picture, "point-label")).toEqual([])
  })

  it("writes a note at the anchor of a quadrant, in the middle of its tile", () => {
    const { picture, anchors } = drawn({ guides: { notes: [{ at: { anchor: "topLeft" }, words: "Start here" }] } })
    const [note, tile] = [Picture.withRole(picture, "note")[0]!, Picture.find(picture, "quadrant:topLeft")!]
    expect(said(note)).toBe("Start here")
    expect(Object.keys(anchors)).toEqual(["topRight", "topLeft", "bottomLeft", "bottomRight"])
    expect(middle(note).x).toBeCloseTo(middle(tile).x, 6)
    expect(middle(note).y).toBeCloseTo(middle(tile).y, 6)
  })

  it("places each point by its two values on the square the quadrants fill", () => {
    const picture = Quadrant.type.draw(PLAN)
    const box = square(picture)
    PLAN.points.forEach((point, at) => {
      const dot = middle(Picture.withRole(picture, "point")[at]!)
      expect(dot.x).toBeCloseTo(box.x + point.x * box.width, 6)
      expect(dot.y).toBeCloseTo(box.y + (1 - point.y) * box.height, 6)
    })
  })

  it("keeps each point's words inside the square and clear of the dots, the quadrants' names and each other", () => {
    const picture = Quadrant.type.draw(PLAN)
    const box = square(picture)
    const words = Picture.withRole(picture, "point-label").map((mark) => Mark.bounds(mark))
    const others = [...Picture.withRole(picture, "point"), ...Picture.withRole(picture, "quadrant-label")].map((mark) => Mark.bounds(mark))
    words.forEach((each, at) => {
      expect(each.x >= box.x && each.y >= box.y && each.x + each.width <= box.x + box.width && each.y + each.height <= box.y + box.height).toBe(true)
      expect([...others, ...words.filter((_, other) => other !== at)].some((other) => overlap(each, other))).toBe(false)
    })
  })

  it("keeps the size its model gives, however tall its title", () => {
    const picture = Quadrant.type.draw(Quadrant.make({ title: "A heading long enough to take more lines than a chart this small is tall", width: 100, height: 100, points: [{ label: "A", x: 0.5, y: 0.5 }] }))
    expect([picture.width, picture.height]).toEqual([100, 100])
  })

  it("slides a point's words along the square's edge to keep them under the point", () => {
    const picture = Quadrant.type.draw(Quadrant.make({ points: [{ label: "Edge words", x: 0, y: 0.5 }] }))
    const [dot, words] = [Picture.find(picture, "point:Edge words")!, Picture.find(picture, "point:Edge words:label")!]
    expect(Mark.bounds(words).x).toBeCloseTo(square(picture).x, 6)
    expect(middle(words).y).toBeGreaterThan(middle(dot).y)
  })

  it("writes a point's words below it over the place a quadrant with no name would write its name", () => {
    // The bottom left quadrant's name, had it one, would be at (128, 257); the point's words below it cross there.
    const picture = Quadrant.type.draw(Quadrant.make({ points: [{ label: "P", x: 120 / 484, y: 247 / 484 }] }))
    expect(middle(Picture.find(picture, "point:P:label")!).y).toBeGreaterThan(middle(Picture.find(picture, "point:P")!).y)
  })

  it("writes a point's words under its own quadrant's name where its name takes the spots round the point", () => {
    // The top left's name takes more lines than the top right's, so words under the wrong name sit lower.
    const quadrants = { topRight: "Grow it", topLeft: "A name for the top left quadrant long enough to take three lines or so" }
    const picture = Quadrant.type.draw(Quadrant.make({ quadrants, points: [{ label: "Ad", x: 0.75, y: 0.98 }] }))
    const name = Mark.bounds(Picture.find(picture, "quadrant:topRight:label")!)
    expect(Mark.bounds(Picture.find(picture, "point:Ad:label")!).y).toBeCloseTo(name.y + name.height + 5, 6)
  })

  it("lays out the instances its Schema gives, so a look's rules pick what they name, on every example", () => {
    for (const { at, module, model } of examples("quadrant")) {
      const staged = Figure.stages(Figure.make(module), model)
      expect(Result.isSuccess(staged) && staged.success.parts, String(at)).toEqual(Part.instances(module.Model, model))
    }
  })
})
