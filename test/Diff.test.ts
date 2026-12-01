/**
 * What changed from one drawing to the next: what came, what went, what moved and how far, in words and as one
 * picture of both. Each drawing here is made by hand, so each move is worked out from the boxes.
 */
import { describe, expect, it } from "@effect/vitest"
import { Diff, Mark, Motion } from "effect-diagram"

const box = (id: string, x: number, y: number, width = 20, height = 10, fill = "bg"): Mark.Mark => ({
  id,
  role: "node",
  of: [],
  shape: { type: "box", x, y, width, height },
  fill,
  stroke: "line"
})

const picture = (...marks: ReadonlyArray<Mark.Mark>): Mark.Picture => ({ title: "A walk", width: 200, height: 100, marks })

const LINEAR: Motion.Transition = { duration: 100, easing: "linear" }

// a stays put, its label's fill changes in place, b and its label move 120 right and 40 down, gone goes, and new comes.
const BEFORE = picture(box("node:a", 0, 0), box("node:a:label", 2, 2, 16, 6, "fg"), box("node:b", 50, 0), { ...box("node:b:label", 52, 2, 16, 6), opacity: 0.5 }, box("node:gone", 0, 40))
const AFTER = picture(
  box("node:a", 0, 0),
  box("node:a:label", 2, 2, 16, 6, "muted"),
  box("node:b", 170, 40),
  { ...box("node:b:label", 172, 42, 16, 6), opacity: 0.5 },
  box("node:new", 100, 80),
  box("node:new:label", 102, 82, 16, 6),
  // Drawn by its fill alone, as an arrowhead is, its outline left out or none.
  { ...box("node:new:tip", 120, 82, 4, 6, "line"), stroke: undefined },
  { ...box("node:new:dot", 126, 82, 4, 6, "line"), stroke: "none" }
)

const PLAN = Motion.plan(BEFORE, AFTER, LINEAR)

describe("what changed from one drawing to the next", () => {
  it("names what came, what went, what moved and how far, and what changed in place, each part once", () => {
    expect(Diff.changes(PLAN)).toEqual({
      came: ["node:new"],
      went: ["node:gone"],
      moved: [{ id: "node:b", right: 120, down: 40 }],
      changed: ["node:a:label"]
    })
  })

  it("says it in words", () => {
    expect(Diff.words(PLAN)).toBe("Came: node:new.\nWent: node:gone.\nMoved: node:b 120 right and 40 down.\nChanged: node:a:label.")
  })

  it("says a move left or up, and a move along one way alone, to the nearest pixel", () => {
    // x's middle goes from 110 to 80.4, 29.6 to the left.
    const moved = Motion.plan(picture(box("x", 100, 50), box("y", 0, 0)), picture(box("x", 70.4, 50), box("y", 0, -15)), LINEAR)
    expect(Diff.words(moved)).toBe("Moved: x 30 left; y 15 up.")
  })

  it("names each of a kind in the order drawn", () => {
    // xy starts with x, but it isn't one of x's own marks, which are x:label and the like.
    const swapped = Motion.plan(picture(box("p", 0, 0), box("q", 0, 20)), picture(box("x", 0, 0), box("xy", 0, 20)), LINEAR)
    expect(Diff.words(swapped)).toBe("Came: x, xy.\nWent: p, q.")
  })

  it("names a part's own mark apart from the part where it moved another way", () => {
    const moved = Motion.plan(picture(box("n", 0, 0), box("n:label", 0, 0)), picture(box("n", 10, 0), box("n:label", 0, 10)), LINEAR)
    expect(Diff.changes(moved).moved).toEqual([{ id: "n", right: 10, down: 0 }, { id: "n:label", right: 0, down: 10 }])
    // n changes its fill where it is, and a badge comes on it: neither moved, but they changed in two ways.
    const badged = Motion.plan(picture(box("n", 0, 0)), picture(box("n", 0, 0, 20, 10, "accent"), box("n:badge", 0, 0)), LINEAR)
    expect([Diff.changes(badged).came, Diff.changes(badged).changed]).toEqual([["n:badge"], ["n"]])
  })

  it("takes a line's arrowhead and words as the line's where they went no further than its ends did", () => {
    // The line's far end goes 40 right: its arrowhead goes with it, and its words, at its middle, half as far.
    const line = (to: number): Mark.Mark => ({ id: "edge:a>b", role: "line", of: [], shape: Mark.Path.line([{ x: 0, y: 0 }, { x: to, y: 0 }]), stroke: "line" })
    const tip = (x: number, y = 0): Mark.Mark => ({ ...box("edge:a>b:arrow:0", x - 8, y - 4, 8, 8, "line"), role: "arrow", stroke: undefined })
    const words = (x: number): Mark.Mark => ({ ...box("edge:a>b:label", x - 10, -5), role: "label" })
    const was = picture(line(40), tip(40), words(20))
    expect(Diff.words(Motion.plan(was, picture(line(80), tip(80), words(40)), LINEAR))).toBe("Changed: edge:a>b.")
    // An arrowhead that went 10 down, where neither of its line's ends went down, did something of its own.
    expect(Diff.words(Motion.plan(was, picture(line(80), tip(80, 10), words(40)), LINEAR))).toBe("Moved: edge:a>b:arrow:0 40 right and 10 down.\nChanged: edge:a>b.")
  })

  it("counts five or more marks that moved the same way where the first of them is drawn, and names the rest", () => {
    // A node put higher in a long chain moves every node under it the same way: here six go 120 right, four go 10
    // down, too few to count, and x goes 30 left.
    const column = (name: string, count: number, x: number, y: number) => Array.from({ length: count }, (_, at) => box(`${name}${at}`, x, y + at * 20))
    const before = picture(box("x", 100, 0), ...column("a", 6, 0, 0), ...column("b", 4, 50, 0))
    const after = picture(box("x", 70, 0), ...column("a", 6, 120, 0), ...column("b", 4, 50, 10))
    const plan = Motion.plan(before, after, LINEAR)
    expect(Diff.words(plan)).toBe("Moved: x 30 left; 6 marks 120 right; b0 10 down; b1 10 down; b2 10 down; b3 10 down.")
    // The changes still name every one.
    expect(Diff.changes(plan).moved).toHaveLength(11)
  })

  it("takes a mark whose `of` or `joins` alone changed as the same, since a node written elsewhere in the list renumbers both", () => {
    const placed = (of: Mark.Of): Mark.Mark => ({ ...box("node:a", 0, 0), of })
    expect(Diff.words(Motion.plan(picture(placed(["node", 0])), picture(placed(["node", 3])), LINEAR))).toBe("Nothing changed.")
    const line = (at: number): Mark.Mark => ({ id: "edge:a>b", role: "line", of: ["edges", at], joins: [["nodes", at], ["nodes", at + 1]], shape: Mark.Path.line([{ x: 0, y: 0 }, { x: 40, y: 0 }]), stroke: "line" })
    expect(Diff.words(Motion.plan(picture(line(0)), picture(line(3)), LINEAR))).toBe("Nothing changed.")
    // Moved, it is named as it was.
    expect(Diff.words(Motion.plan(picture(placed(["node", 0])), picture({ ...placed(["node", 3]), shape: { type: "box", x: 0, y: 30, width: 20, height: 10 } }), LINEAR))).toBe("Moved: node:a 30 down.")
  })

  it("stores a way it moved less than half a pixel back along as 0, never -0", () => {
    // Math.round(-0.4) is -0, which JSON writes as 0, but a compare such as toEqual tells from it.
    const up = Motion.plan(picture(box("x", 0, 0)), picture(box("x", 10, -0.4)), LINEAR)
    const left = Motion.plan(picture(box("x", 0, 0)), picture(box("x", -0.3, 10)), LINEAR)
    expect([...Diff.changes(up).moved, ...Diff.changes(left).moved]).toEqual([{ id: "x", right: 10, down: 0 }, { id: "x", right: 0, down: 10 }])
  })

  it("counts a mark that grows about its middle as changed where it was", () => {
    expect(Diff.words(Motion.plan(picture(box("x", 0, 0, 20, 10)), picture(box("x", -10, -5, 40, 20)), LINEAR))).toBe("Changed: x.")
  })

  it("counts a mark that grows from one side as changed where it was, and one that moves and grows as moved as far as both its sides went", () => {
    // x grows 30 to the right and 10 down, its left and top where they were, as a box grows when its words get longer.
    expect(Diff.words(Motion.plan(picture(box("x", 0, 0, 20, 10)), picture(box("x", 0, 0, 50, 20)), LINEAR))).toBe("Changed: x.")
    // y's left goes 10 right and its right 40, so it moved 10 and grew 30; its top and bottom go 5 up and 15 up.
    expect(Diff.words(Motion.plan(picture(box("y", 0, 20, 20, 10)), picture(box("y", 10, 5, 50, 20)), LINEAR))).toBe("Moved: y 10 right and 5 up.")
  })

  it("says so when nothing changed, and counts a move under half a pixel as none", () => {
    expect(Diff.words(Motion.plan(BEFORE, BEFORE, LINEAR))).toBe("Nothing changed.")
    expect(Diff.words(Motion.plan(picture(box("x", 0, 0)), picture(box("x", 0.4, -0.4)), LINEAR))).toBe("Changed: x.")
  })

  it("draws both as one: where a moved part was, faded under the rest, what came in its tone, and what went where it was, dashed, over it all", () => {
    const drawn = Diff.picture(PLAN)
    const at = (id: string) => drawn.marks.find((mark) => mark.id === id)
    expect(drawn.marks.map((mark) => mark.id)).toEqual([
      "was:node:b",
      "was:node:b:label",
      "node:a",
      "node:a:label",
      "node:b",
      "node:b:label",
      "node:new",
      "node:new:label",
      "node:new:tip",
      "node:new:dot",
      "node:gone"
    ])
    // Where b was is grey, in the muted tone that shows faded on a dark page as on a light one.
    expect([at("was:node:b")?.shape, at("was:node:b")?.opacity, at("was:node:b")?.stroke]).toEqual([{ type: "box", x: 50, y: 0, width: 20, height: 10 }, 0.2, "muted"])
    // A mark already faded fades further: b's label shows half, so where it was shows a tenth.
    expect(at("was:node:b:label")?.opacity).toBe(0.1)
    // A mark's outline takes the tone, or its fill where it has no outline, and its words: green for what came, red for what went.
    expect([at("node:gone")?.stroke, at("node:new")?.stroke, at("node:new:label")?.stroke, at("node:b")?.stroke]).toEqual(["series-4", "series-3", "series-3", "line"])
    expect([at("node:new")?.fill, at("node:new:tip")?.fill, at("node:new:tip")?.stroke, at("node:new:dot")?.fill, at("node:new:dot")?.stroke]).toEqual(["bg", "series-3", undefined, "series-3", "none"])
    expect([at("node:gone")?.ink, at("node:new:label")?.ink, at("node:b")?.ink]).toEqual(["series-4", "series-3", undefined])
    // What went is dashed and hollow, so a line that came along the same path shows in its gaps, and a box that came where it was shows through.
    expect([at("node:gone")?.dash, at("node:gone")?.fill, at("node:new")?.dash]).toEqual(["dashed", "none", undefined])
    expect(drawn.title).toBe("A walk")
  })

  it("draws where a line whose end moved ran, as it draws where a moved part was, and nothing behind a mark that changed only its tone", () => {
    const line = (to: number, stroke: Mark.Tone = "line"): Mark.Mark => ({ id: "edge:a>b", role: "line", of: [], shape: Mark.Path.line([{ x: 0, y: 0 }, { x: to, y: 0 }]), stroke })
    const stretched = Diff.picture(Motion.plan(picture(line(40)), picture(line(80)), LINEAR))
    expect(stretched.marks.map((mark) => [mark.id, mark.opacity])).toEqual([["was:edge:a>b", 0.2], ["edge:a>b", undefined]])
    expect(Diff.picture(Motion.plan(picture(line(40)), picture(line(40, "accent")), LINEAR)).marks.map((mark) => mark.id)).toEqual(["edge:a>b"])
  })

  it("draws what went in place of what came under it, without words over the new words, and an arrowhead that went as a solid outline", () => {
    // b renamed s where it was, with the same words, as a renamed id draws it; its line's arrowhead, drawn by its fill, went with it.
    const named = (id: string): Mark.Mark => ({ ...box(id, 50, 0), words: { size: 14, lineHeight: 20, align: "middle", lines: [{ runs: [{ text: "Site" }], width: 24, baseline: 14 }], width: 24, height: 20 } })
    const tip = (id: string): Mark.Mark => ({ ...box(id, 40, 2, 8, 6, "line"), role: "arrow", stroke: undefined })
    const drawn = Diff.picture(Motion.plan(picture(named("node:b"), tip("edge:a>b:arrow:0"), box("node:far", 150, 80)), picture(named("node:s"), tip("edge:a>s:arrow:0")), LINEAR))
    const at = (id: string) => drawn.marks.find((mark) => mark.id === id)
    expect([at("node:b")?.words, at("node:b")?.stroke, at("node:b")?.fill, at("node:s")?.words?.lines[0]?.runs[0]?.text]).toEqual([undefined, "series-4", "none", "Site"])
    expect([at("edge:a>b:arrow:0")?.stroke, at("edge:a>b:arrow:0")?.fill, at("edge:a>b:arrow:0")?.dash]).toEqual(["series-4", "none", undefined])
    // Words that went where no words came keep them.
    expect(Diff.picture(Motion.plan(picture(named("node:b")), picture(box("node:s", 150, 80)), LINEAR)).marks.find((mark) => mark.id === "node:b")?.words).toBeDefined()
  })

  it("is as wide and as tall as the larger of the two each way", () => {
    const wide = { ...picture(), width: 300, height: 50 }
    const both = [Diff.picture(Motion.plan(wide, picture(), LINEAR)), Diff.picture(Motion.plan(picture(), wide, LINEAR))]
    expect(both.map((drawn) => [drawn.width, drawn.height])).toEqual([[300, 100], [300, 100]])
  })
})
