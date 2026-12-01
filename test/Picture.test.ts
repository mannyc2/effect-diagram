/**
 * What the picture's check says of the words at a line's end, such as a relation's count. Each mark here is
 * made by hand and set a known number of pixels on or off what it is by, so the test says where the check's
 * edge is and not only that it finds something.
 */
import { describe, expect, it } from "@effect/vitest"
import { type Mark, Picture } from "effect-diagram"

/** The size of a count's words: `1` is 4.6 pixels wide and 15.6 high. */
const sizeOf = (text: string): Mark.Words => Picture.words(text, { size: 12, align: "start" })

/** The words at one end of a relation, their box's corner at a point. */
const count = (id: string, x: number, y: number, text = "1", of: Mark.Of = ["relations", id, "startLabel"]): Mark.Mark => {
  const words = sizeOf(text)
  return { id, role: "end-label", of, shape: { type: "text", x, y, width: words.width, height: words.height }, fill: "muted", words }
}

const line = (id: string, segments: ReadonlyArray<Mark.Segment>): Mark.Mark => ({ id, role: "line", of: ["relations", id], shape: { type: "path", segments }, stroke: "line" })

const node = (id: string, x: number, y: number): Mark.Mark => ({ id, role: "node", of: ["classes", id], shape: { type: "box", x, y, width: 48, height: 43 }, fill: "bg", stroke: "line" })

/** What the check says of the marks, each problem as its code, the part of the model it is at and what it says. */
const said = (marks: ReadonlyArray<Mark.Mark>): ReadonlyArray<string> =>
  Picture.problems({ title: "Counts", width: 400, height: 400, marks }).map((problem) => `${problem.code} at ${problem.path}: ${problem.what}`)

const WIDTH = sizeOf("1").width
const HEIGHT = sizeOf("1").height

describe("the picture's check of the words at a line's end", () => {
  const down = line("down", [["M", 100, 0], ["L", 100, 200]])

  it("reports the words a straight line runs through, and names the line", () => {
    expect(said([down, count("a", 98, 50)])).toEqual(['words-on-line at relations.a.startLabel: The words of "a" are drawn on the line "down"'])
  })

  it("reports the words that only the last half pixel of a line reaches", () => {
    expect(said([down, count("a", 98, 199.5)])).toEqual(['words-on-line at relations.a.startLabel: The words of "a" are drawn on the line "down"'])
  })

  it("finds nothing wrong with words between the picture's corner and the point a line starts from", () => {
    expect(said([line("away", [["M", 100, 100], ["L", 200, 100]]), count("a", 50, 45)])).toEqual([])
  })

  it.each([
    ["a pixel to the line's right", 101, 50],
    ["a pixel to the line's left", 99 - WIDTH, 50],
    ["a pixel past the line's end", 98, 201]
  ])("finds nothing wrong with the words %s", (_, x, y) => {
    expect(said([down, count("a", x, y)])).toEqual([])
  })

  it("reports the words a curve runs through, and not words the curve bends around", () => {
    // The curve leaves to the right and turns down: halfway along it is at 87.5 across and 12.5 down.
    const bend = line("bend", [["M", 0, 0], ["C", 100, 0, 100, 0, 100, 100]])
    expect(said([bend, count("on", 86, 6)])).toEqual(['words-on-line at relations.on.startLabel: The words of "on" are drawn on the line "bend"'])
    expect(said([bend, count("inside", 40, 40)])).toEqual([])
  })

  it("reports the words once for each line that runs through them", () => {
    const across = line("across", [["M", 0, 55], ["L", 200, 55]])
    expect(said([down, across, count("a", 98, 50)])).toEqual([
      'words-on-line at relations.a.startLabel: The words of "a" are drawn on the line "down"',
      'words-on-line at relations.a.startLabel: The words of "a" are drawn on the line "across"'
    ])
  })

  it("leaves a line's own label on its line, since the label has a ground of its own", () => {
    const label: Mark.Mark = { id: "label", role: "label", of: ["relations", "down", "label"], shape: { type: "box", x: 80, y: 90, width: 40, height: 20 }, fill: "bg", words: sizeOf("owns") }
    expect(said([down, label])).toEqual([])
  })

  it("reports the words on a node by so much as a pixel, and not the words a pixel off it", () => {
    const box = node("A", 0, 0)
    expect(said([box, count("a", 47, 10)])).toEqual(['words-on-node at relations.a.startLabel: The words of "a" are drawn on "A"'])
    expect(said([box, count("a", 49, 10)])).toEqual([])
    expect(said([box, count("a", 10, 44)])).toEqual([])
  })

  it("reports the counts at the two ends of one line when they are drawn on each other", () => {
    const start = count("line:start", 50, 50, "0..1", ["relations", 0, "startLabel"])
    const end = count("line:end", 60, 55, "many", ["relations", 0, "endLabel"])
    expect(said([start, end])).toEqual(['words-overlap at relations[0].endLabel: The words of "line:start" and "line:end" are drawn on each other'])
  })

  it("reports a count drawn on the words of its own line's label", () => {
    const label: Mark.Mark = { id: "line:label", role: "label", of: ["relations", 0, "label"], shape: { type: "box", x: 40, y: 40, width: 60, height: 24 }, fill: "bg", words: sizeOf("owns") }
    const start = count("line:start", 50, 48, "1", ["relations", 0, "startLabel"])
    expect(said([label, start])).toEqual(['words-overlap at relations[0].startLabel: The words of "line:label" and "line:start" are drawn on each other'])
  })

  it("leaves the words of two nodes a pixel apart alone, since each has its node around it", () => {
    const named = (id: string, x: number): Mark.Mark => ({ ...count(id, x, 50, "1", ["classes", id, "label"]), role: "node-label" })
    expect(said([named("A", 100), named("B", 100 + WIDTH + 1)])).toEqual([])
  })

  it("reports two counts of 1 set 0.6 pixels apart, which read as 11", () => {
    expect(said([count("a", 100, 50), count("b", 100 + WIDTH + 0.6, 50)])).toEqual([
      'words-run-together at relations.b.startLabel: The words of "a" and "b" are 0.6 pixels apart on one line'
    ])
  })

  it.each([
    ["a space apart, 4 pixels at their size", WIDTH + 4, 0],
    ["one above the other", 0, HEIGHT + 0.6],
    ["set 0.6 pixels apart across and more than half their height apart down", WIDTH + 0.6, HEIGHT / 2 + 1]
  ])("finds nothing wrong with two counts %s", (_, dx, dy) => {
    expect(said([count("a", 100, 50), count("b", 100 + dx, 50 + dy)])).toEqual([])
  })

  it("reports two counts 3.9 pixels apart that share more than half their height, and so one line of text", () => {
    expect(said([count("a", 100, 50), count("b", 100 + WIDTH + 3.9, 50 + HEIGHT / 2 - 1)]).map((problem) => problem.split(" ")[0])).toEqual(["words-run-together"])
  })

  it("says each of these as a warning, with what to do", () => {
    const problems = Picture.problems({ title: "Counts", width: 400, height: 400, marks: [down, node("A", 0, 0), count("a", 98, 50), count("b", 47, 10), count("c", 47 + WIDTH + 1, 10)] })
    expect(problems.map((problem) => [problem.code, problem.severity])).toEqual([["words-run-together", "warning"], ["words-on-line", "warning"], ["words-on-node", "warning"]])
    expect(problems.map((problem) => problem.fix)).toEqual([
      "Set them a space apart, 4 pixels at their size, or one above the other",
      "Place them beside their own line, clear of every other",
      "Place them outside it, beside their own line"
    ])
  })
})
