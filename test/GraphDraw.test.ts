/**
 * What the graph family's five types share where a line isn't a plain arrow between two boxes: the heads a
 * relation is written with, a line from a part back to itself, and a line between a composite state and a state
 * inside it, which a flowchart draws the same way for a subgraph. Each case says where the marks belong, so a
 * drawing that only comes out without a problem doesn't pass it. The last cases are the pill a line's words are
 * drawn in, which eight types share.
 */
import { describe, expect, it } from "@effect/vitest"
import { Result, Schema } from "effect"
import { Mark, Picture as Pictures, Problem, Type } from "effect-diagram"
import { TestFont, TestPicture } from "effect-diagram/testing"
import { Class, Flowchart, State, Usecase } from "effect-diagram/types"
import { renderMermaid } from "./reading.ts"

const drawn = (text: string): Mark.Picture => Result.getOrThrow(renderMermaid(text)).picture

const boxOf = (picture: Mark.Picture, id: string): Mark.Box => {
  const mark = picture.marks.find((item) => item.id === id)
  if (mark === undefined) throw new Error(`no mark ${id} among ${picture.marks.map((item) => item.id).join(", ")}`)
  return Mark.bounds(mark)
}

/** How far apart two boxes are: nothing where they touch or overlap. */
const gap = (a: Mark.Box, b: Mark.Box): number =>
  Math.hypot(Math.max(0, a.x - (b.x + b.width), b.x - (a.x + a.width)), Math.max(0, a.y - (b.y + b.height), b.y - (a.y + a.height)))

/** The heads drawn at a part: the marks at an end of a line that touch the part's box. */
const headsAt = (picture: Mark.Picture, id: string): number =>
  picture.marks.filter((mark) => (mark.role === "arrow" || mark.role === "end") && gap(Mark.bounds(mark), boxOf(picture, `node:${id}`)) < 1).length

describe("a relation's heads", () => {
  it.each([
    ["A --> B", { A: 0, B: 1 }],
    ["A <-- B", { A: 1, B: 0 }],
    ["A <--> B", { A: 1, B: 1 }],
    ["A -- B", { A: 0, B: 0 }],
    ["A <|-- B", { A: 1, B: 0 }],
    ["A --* B", { A: 0, B: 1 }]
  ])("a class diagram draws %s with a head only where one is written", (relation, heads) => {
    const picture = drawn(`classDiagram\n  class A\n  class B\n  ${relation}\n`)
    expect({ A: headsAt(picture, "A"), B: headsAt(picture, "B") }).toEqual(heads)
  })
})

/** What a mark's words say. */
const said = (mark: Mark.Mark): string => (mark.words?.lines ?? []).map((line) => line.runs.map((run) => run.text).join("")).join("\n")

/** A class diagram read in the direction given, with one relation from A to B that has a count at each end. */
const counted = (direction: string, end: string): Mark.Picture => drawn(`classDiagram\n  direction ${direction}\n  class A\n  class B\n  A "1" --> "${end}" B\n`)

/** The ends whose count is drawn no nearer its own class than the other one, in each of the four directions. */
const misplaced = (end: string): ReadonlyArray<string> =>
  ["TB", "BT", "LR", "RL"].flatMap((direction) => {
    const picture = counted(direction, end)
    const isByOwn = (id: string, own: string, other: string): boolean => gap(boxOf(picture, id), boxOf(picture, own)) < gap(boxOf(picture, id), boxOf(picture, other))
    return [
      ...(isByOwn("edge:A>B:start-label", "node:A", "node:B") ? [] : [`${direction} start`]),
      ...(isByOwn("edge:A>B:end-label", "node:B", "node:A") ? [] : [`${direction} end`])
    ]
  })

/** Points along a line's path, each of its curves cut into 64 pieces. */
const alongLine = (mark: Mark.Mark): ReadonlyArray<Mark.Point> => {
  const points: Array<Mark.Point> = []
  for (const segment of mark.shape.type === "path" ? mark.shape.segments : []) {
    const from = points[points.length - 1] ?? { x: 0, y: 0 }
    if (segment[0] === "M" || segment[0] === "L") points.push({ x: segment[1], y: segment[2] })
    if (segment[0] === "C") {
      const curve = { start: from, c1: { x: segment[1], y: segment[2] }, c2: { x: segment[3], y: segment[4] }, end: { x: segment[5], y: segment[6] } }
      points.push(...TestPicture.sample(curve, 64).slice(1))
    }
  }
  return points
}

/**
 * What each count in a picture is drawn on: a line that runs through its box, a class, a line's label or a
 * head its box overlaps, and a count it is on or less than 4 pixels beside, where the two read as one word.
 */
const collisions = (picture: Mark.Picture): ReadonlyArray<string> => {
  const counts = picture.marks.filter((mark) => mark.role === "end-label")
  const under: Readonly<Record<string, string>> = { node: "class", label: "label", arrow: "head", end: "head" }
  return counts.flatMap((count) => {
    const box = Mark.bounds(count)
    const beside = { ...box, x: box.x - 4, width: box.width + 8 }
    return [
      ...picture.marks.filter((mark) => mark.role === "line" && alongLine(mark).some((point) => TestPicture.inside(box, point))).map((line) => `${count.id} on the line ${line.id}`),
      ...picture.marks.filter((mark) => under[mark.role] !== undefined && TestPicture.overlaps(box, Mark.bounds(mark))).map((mark) => `${count.id} on the ${under[mark.role]} ${mark.id}`),
      ...counts.filter((other) => other !== count && TestPicture.overlaps(beside, Mark.bounds(other))).map((other) => `${count.id} on or by the count ${other.id}`)
    ]
  })
}

/** The counts in a picture that are no nearer their own class than the class at their line's other end. */
const strays = (picture: Mark.Picture): ReadonlyArray<string> =>
  picture.marks.flatMap((mark) => {
    const [, from = "", to = "", end = ""] = /^edge:(.+?)>(.+?)(?::\d+)?:(start|end)-label$/.exec(mark.id) ?? []
    if (end === "") return []
    const [own, other] = end === "start" ? [from, to] : [to, from]
    return gap(Mark.bounds(mark), boxOf(picture, `node:${own}`)) < gap(Mark.bounds(mark), boxOf(picture, `node:${other}`)) ? [] : [mark.id]
  })

describe("the counts at a relation's two ends", () => {
  it("each say their own end's, and name it in the model", () => {
    const counts = Pictures.marksOf(counted("TB", "0..*"), ["relations", 0]).filter((mark) => mark.role === "end-label")
    expect(counts.map((mark) => [mark.of.at(-1), said(mark)])).toEqual([["startLabel", "1"], ["endLabel", "0..*"]])
  })

  it.each(["*", "0..*", "1..*", "many"])("are each drawn by their own class, for %s", (end) => {
    expect(misplaced(end)).toEqual([])
  })

  it.each(["TB", "LR"])("are each set 8 pixels off their own line and from 4 to 6 off their own class, read %s", (direction) => {
    const picture = counted(direction, "0..*")
    const places = [["edge:A>B:start-label", "node:A"], ["edge:A>B:end-label", "node:B"]].map(([count = "", own = ""]) => ({
      line: gap(boxOf(picture, count), boxOf(picture, "edge:A>B")),
      own: gap(boxOf(picture, count), boxOf(picture, own))
    }))
    places.forEach((place) => {
      expect(place.line).toBeCloseTo(8)
      expect(place.own).toBeGreaterThanOrEqual(4)
      expect(place.own).toBeLessThan(6)
    })
  })

  it.each(["LR", "RL"])("have a line as long as the two of them need, with a count's room before, between and after them, in a diagram read %s", (direction) => {
    const picture = drawn(`classDiagram\n  direction ${direction}\n  A "1" --> "*" C\n  A "one or more of these" --> "exactly one of those" B\n`)
    const widths = boxOf(picture, "edge:A>B:start-label").width + boxOf(picture, "edge:A>B:end-label").width
    expect(widths).toBeGreaterThan(200)
    const [a, b] = [boxOf(picture, "node:A"), boxOf(picture, "node:B")]
    expect(Math.max(b.x - right(a), a.x - right(b))).toBeCloseTo(widths + 12)
    expect(collisions(picture)).toEqual([])
    expect(strays(picture)).toEqual([])
  })

  it.each([
    ["at its start", "start-label", `A "one or more of these" --> B`],
    ["at its end", "end-label", `A --> "exactly one of those" B`]
  ])("have a line as long as the one of them needs and a count's room before and after it, where a line has a count only %s", (_, name, relation) => {
    const picture = drawn(`classDiagram\n  direction LR\n  ${relation}\n`)
    const width = boxOf(picture, `edge:A>B:${name}`).width
    expect(width).toBeGreaterThan(100)
    expect(gap(boxOf(picture, "node:A"), boxOf(picture, "node:B"))).toBeCloseTo(width + 8)
    expect(collisions(picture)).toEqual([])
    expect(strays(picture)).toEqual([])
  })

  it("draw no count that is blank, and give it none of the line", () => {
    // The reader leaves a blank count out of what it reads, so this one is given to the model itself.
    const picture = Class.type.draw(Class.make({ direction: "LR", classes: { A: {}, B: {} }, relations: [{ from: "A", to: "B", startLabel: "   ", endLabel: " ".repeat(30) }] }))
    expect(picture.marks.filter((mark) => mark.role === "end-label")).toEqual([])
    expect(gap(boxOf(picture, "node:A"), boxOf(picture, "node:B"))).toBeCloseTo(48)
  })

  it.each([
    ["short counts in a diagram read across", `classDiagram\n  direction LR\n  A "1" --> "0..*" B\n`],
    ["long counts in a diagram read down, which a line runs past and not along", `classDiagram\n  A "one or more of these" --> "exactly one of those" B\n`],
    ["long counts in a diagram read up", `classDiagram\n  direction BT\n  A "one or more of these" --> "exactly one of those" B\n`]
  ])("leave a line the 48 pixels a flow gives it, for %s", (_, text) => {
    const picture = drawn(text)
    expect(gap(boxOf(picture, "node:A"), boxOf(picture, "node:B"))).toBeCloseTo(48)
    expect(collisions(picture)).toEqual([])
  })

  it.each([
    ["four leave one class in a diagram read down", `classDiagram\n  A "1" --> "*" B\n  A "1" --> "0..1" C\n  A "1" --> "1..*" D\n  A "1" --> "many" E\n`],
    ["four leave one class in a diagram read across", `classDiagram\n  direction LR\n  A "1" --> "*" B\n  A "1" --> "0..1" C\n  A "1" --> "1..*" D\n  A "1" --> "many" E\n`],
    ["three reach one class", `classDiagram\n  B "*" --> "1" A\n  C "0..1" --> "1" A\n  D "1..*" --> "1" A\n`],
    ["two run between one pair of classes and a third class has a line to each", `classDiagram\n  A "1" --> "many" B : owns\n  A "0..1" --> "1" B : rents\n  A "1" *-- "*" C\n  B "1" o-- "1..*" C\n`]
  ])("are on nothing else that is drawn, and each by its own class, where %s", (_, text) => {
    expect(collisions(drawn(text))).toEqual([])
    expect(strays(drawn(text))).toEqual([])
  })

  it.each([
    ["TB", "-->", ""],
    ["LR", "-->", ""],
    ["LR", "*--", ""],
    ["LR", "<|--", ""],
    ["TB", "-->", " : owns"],
    ["LR", "-->", " : owns"]
  ])("are on no class, label, head or other count where six lines leave or reach a class too close together for a count between them, read %s and written %s%s", (direction, line, label) => {
    const others = ["B", "C", "D", "E", "F", "G"]
    const leave = drawn(`classDiagram\n  direction ${direction}\n${others.map((other) => `  A "1" ${line} "0..1" ${other}${label}\n`).join("")}`)
    const reach = drawn(`classDiagram\n  direction ${direction}\n${others.map((other) => `  ${other} "1" ${line} "0..1" A${label}\n`).join("")}`)
    // A count between two of the lines has one of them under it, which is all it is on.
    expect([...collisions(leave), ...collisions(reach)].filter((found) => !found.includes(" on the line "))).toEqual([])
  })
})

describe("the picture's check of a class diagram's counts", () => {
  /** The counts the check says a line runs through, each with its line, as `collisions` writes them. */
  const reported = (picture: Mark.Picture): ReadonlyArray<string> =>
    Pictures.problems(picture).flatMap((problem) => {
      const [, count, line] = /^The words of "(.+)" are drawn on the line "(.+)"$/.exec(problem.what) ?? []
      return problem.code === "words-on-line" ? [`${count} on the line ${line}`] : []
    })

  it("reports the counts of the middle one of three lines between two classes, which have a line on each side and no room", () => {
    const picture = drawn(`classDiagram\n  A "1" --> "many" B\n  A "0..1" --> "1" B\n  A "2" --> "3" B\n`)
    expect(reported(picture)).toEqual(["edge:A>B:2:start-label on the line edge:A>B", "edge:A>B:2:end-label on the line edge:A>B"])
  })

  it.each([
    ["six lines leave a class in a diagram read across", `classDiagram\n  direction LR\n${["B", "C", "D", "E", "F", "G"].map((to) => `  A "1" --> "0..1" ${to}\n`).join("")}`],
    ["six lines with a diamond reach a class in a diagram read down", `classDiagram\n${["B", "C", "D", "E", "F", "G"].map((from) => `  ${from} "1" *-- "0..1" A\n`).join("")}`]
  ])("reports every count that a line runs through, and no other, where %s", (_, text) => {
    const picture = drawn(text)
    const under = collisions(picture).filter((found) => found.includes(" on the line "))
    expect(under).not.toEqual([])
    expect(reported(picture)).toEqual(under)
  })
})

/** The corners of a shape drawn with straight pieces: a path's points, or the four of the box around another shape. */
const cornersOf = (mark: Mark.Mark): ReadonlyArray<Mark.Point> => {
  const box = Mark.bounds(mark)
  return mark.shape.type === "path"
    ? mark.shape.segments.flatMap((segment) => (segment[0] === "M" || segment[0] === "L" ? [{ x: segment[1], y: segment[2] }] : []))
    : [{ x: box.x, y: box.y }, { x: right(box), y: box.y }, { x: right(box), y: bottom(box) }, { x: box.x, y: bottom(box) }]
}

/** How far a point is from the straight pieces that join the points given, each to the next. */
const offPieces = (points: ReadonlyArray<Mark.Point>, point: Mark.Point): number =>
  Math.min(...points.slice(1).map((to, index) => {
    const from = points[index] ?? to
    const length = (to.x - from.x) ** 2 + (to.y - from.y) ** 2
    const along = length === 0 ? 0 : Math.max(0, Math.min(1, ((point.x - from.x) * (to.x - from.x) + (point.y - from.y) * (to.y - from.y)) / length))
    return Math.hypot(point.x - (from.x + (to.x - from.x) * along), point.y - (from.y + (to.y - from.y) * along))
  }))

/** How far a point is from the outline a part is drawn with: an oval's curve, or the straight sides between its corners. */
const offOutline = (part: Mark.Mark, point: Mark.Point): number => {
  if (part.shape.type === "ellipse") {
    // With the oval scaled to a circle of radius 1 the point is this many radii from it, and the smaller radius is the most a radius measures.
    const { cx, cy, rx, ry } = part.shape
    return Math.abs(Math.hypot((point.x - cx) / rx, (point.y - cy) / ry) - 1) * Math.min(rx, ry)
  }
  const corners = cornersOf(part)
  return offPieces([...corners, ...corners.slice(0, 1)], point)
}

/**
 * Each type's smallest diagram with a line from a part back to itself: the part's mark, where the line is in
 * the model, what the line says, and whether it has a head. A relationship between entities has none.
 */
const SELF: ReadonlyArray<readonly [type: string, text: string, part: string, of: Mark.Of, label: string, head: boolean]> = [
  ["class", "classDiagram\n  class A\n  A --> A : again\n", "node:A", ["relations", 0], "again", true],
  ["class, for a link with no head,", "classDiagram\n  class A\n  A -- A : again\n", "node:A", ["relations", 0], "again", false],
  ["er", "erDiagram\n  A ||--o{ A : again\n", "node:A", ["relationships", 0], "again", false],
  ["requirement", "requirementDiagram\n  requirement r {\n    id: 1\n    text: it works\n  }\n  r - contains -> r\n", "node:r", ["relations", 0], "«contains»", true],
  ["state", "stateDiagram-v2\n  a --> a : again\n", "node:a", ["transitions", 0], "again", true],
  ["state, for a composite state,", "stateDiagram-v2\n  state Outer {\n    a --> b\n  }\n  Outer --> Outer : again\n", "frame:Outer", ["transitions", 1], "again", true],
  ["usecase", "usecase-beta\nactor A\nA -- \"again\" --> A\n", "node:A", ["relationships", 0], "again", true]
]

describe("a line from a part back to itself", () => {
  it.each(SELF)("%s draws it as a loop on the part", (_, text, part, of, label, head) => {
    const picture = drawn(text)
    const box = boxOf(picture, part)
    const marks = Pictures.marksOf(picture, of)
    const line = marks.find((mark) => mark.role === "line")
    if (line === undefined) throw new Error(`no line of ${of.join(".")} among ${picture.marks.map((mark) => mark.id).join(", ")}`)
    const loop = Mark.bounds(line)
    // The loop leaves the part's top and comes back to it, between the part's two sides.
    expect(gap(loop, box)).toBeLessThan(3)
    expect(loop.x).toBeGreaterThanOrEqual(box.x)
    expect(loop.x + loop.width).toBeLessThanOrEqual(box.x + box.width)
    expect(loop.y).toBeLessThan(box.y)
    expect(marks.map(said).filter((words) => words !== "")).toEqual([label])
    expect(marks.some((mark) => mark.role === "arrow")).toBe(head)
    // The words are on neither the part nor the loop's own line.
    const words = marks.filter((mark) => mark.role === "label").map((mark) => Mark.bounds(mark))
    expect(words.filter((pill) => gap(pill, box) === 0 || pointsOn(line).some((point) => TestPicture.inside(pill, point)))).toEqual([])
    expect(Pictures.problems(picture)).toEqual([])
  })

  it.each([
    ...SELF.map(([type, text, part, of]) => [type, text, part, of] as const),
    ["usecase, for a use case's oval,", "usecase-beta\nactor A\nU(\"Do it\")\nA --> U\nU -- \"again\" --> U\n", "node:U", ["relationships", 1]] as const,
    ["state, for a choice's diamond,", "stateDiagram-v2\n  state c <<choice>>\n  a --> c\n  c --> c : again\n", "node:c", ["transitions", 1]] as const
  ])("%s starts and ends the loop on the outline the part is drawn with", (_, text, part, of) => {
    // An actor's lines meet the box around its figure and its name, which is the mark its row names.
    const picture = drawn(text)
    const outline = picture.marks.find((mark) => mark.id === part)
    const marks = Pictures.marksOf(picture, of)
    const line = marks.find((mark) => mark.role === "line")
    if (outline === undefined || line === undefined) throw new Error(`no ${part} or no line of ${of.join(".")} among ${picture.marks.map((mark) => mark.id).join(", ")}`)
    const points = pointsOn(line)
    // A line stops at the base of its head, so the loop's end is the nearest corner of the head where it has one.
    const tips = [points.at(-1), ...marks.filter((mark) => mark.role === "arrow").flatMap(cornersOf)].flatMap((point) => (point === undefined ? [] : [point]))
    expect(points[0] === undefined ? Infinity : offOutline(outline, points[0])).toBeLessThan(0.75)
    expect(Math.min(...tips.map((point) => offOutline(outline, point)))).toBeLessThan(0.75)
  })

  it("is over the middle of a part too narrow for a loop by its right side, as a choice's diamond is", () => {
    // The diamond is 28 wide, and a loop's two ends are 24 apart and 10 in from a part's right side.
    const picture = drawn("stateDiagram-v2\n  state c <<choice>>\n  a --> c\n  c --> c\n")
    const box = boxOf(picture, "node:c")
    const marks = Pictures.marksOf(picture, ["transitions", 1])
    const loop = TestPicture.union(marks.map((mark) => Mark.bounds(mark)))
    const line = TestPicture.union(marks.filter((mark) => mark.role === "line").map((mark) => Mark.bounds(mark)))
    expect(loop.x).toBeGreaterThanOrEqual(box.x)
    expect(right(loop)).toBeLessThanOrEqual(right(box))
    expect(Math.abs(line.x - box.x - (right(box) - right(line)))).toBeLessThan(1)
  })

  /**
   * The line of a flowchart's one edge, from `a` to the part named, which is drawn with the kind and the style given.
   * The flowchart puts its loops back among its lines, where the graph family puts theirs after, and both draw them
   * with what draws every line's marks. The family's own relations come in fewer kinds of line, and none of a kind
   * or a style.
   */
  const lineTo = (to: string, edge: Partial<Flowchart.Model["edges"][number]>): Mark.Mark | undefined =>
    Flowchart.type.draw({ title: "", nodes: [{ id: "a", label: "a" }, { id: "b", label: "b" }], edges: [{ from: "a", to, ...edge }] }).marks.find((mark) => mark.role === "line")

  it.each(["solid", "dashed", "dotted", "thick"] as const)("is drawn with the same line as a %s line between two parts", (line) => {
    const between = lineTo("b", { line })
    const loop = lineTo("a", { line })
    expect(loop).toBeDefined()
    expect([loop?.dash, loop?.strokeWidth]).toEqual([between?.dash, between?.strokeWidth])
  })

  it.each(["-->", "..>"])("is drawn in a class diagram with the same line as a relation written %s between two classes", (relation) => {
    const lineOf = (to: string): Mark.Mark | undefined => drawn(`classDiagram\n  class a\n  class b\n  a ${relation} ${to}\n`).marks.find((mark) => mark.role === "line")
    const [between, loop] = [lineOf("b"), lineOf("a")]
    expect(loop).toBeDefined()
    expect([loop?.dash, loop?.strokeWidth]).toEqual([between?.dash, between?.strokeWidth])
  })

  it("is no more drawn than an invisible line between two parts is", () => {
    expect(lineTo("b", { line: "invisible" })).toBeUndefined()
    expect(lineTo("a", { line: "invisible" })).toBeUndefined()
  })

  it("can be pressed, and has a name, a kind and a style, as a line between two parts has", () => {
    const edge = { kind: "calls", style: { stroke: "#c00" } }
    const said = (mark: Mark.Mark | undefined) => [mark?.press, mark?.kind, mark?.style]
    expect(said(lineTo("a", edge))).toEqual(said(lineTo("b", edge)))
    // A line with no words is named by its two ends' for a screen reader, and one with words by them.
    expect(lineTo("a", edge)?.name).toBe("from a to a")
    expect(lineTo("a", { label: "again" })?.name).toBe("again")
  })

  /** The words of the one labelled transition of a state diagram of the state a, and b where it runs to it: how many lines they take, their pill, and a's box. */
  const wordsOf = (to: "a" | "b", label: string, options?: Type.Drawing): Readonly<{ lines: number; pill: Mark.Box; part: Mark.Box }> => {
    const model = to === "a"
      ? State.make({ states: { a: {} }, transitions: [{ from: "a", to: "a", label }] })
      : State.make({ states: { a: {}, b: {} }, transitions: [{ from: "a", to: "b", label }] })
    const picture = State.type.draw(model, options)
    const pill = picture.marks.find((mark) => mark.role === "label")
    if (pill === undefined) throw new Error(`no words among ${picture.marks.map((mark) => mark.id).join(", ")}`)
    return { lines: pill.words?.lines.length ?? 0, pill: Mark.bounds(pill), part: boxOf(picture, "node:a") }
  }

  /** Where a loop's words are from its part: their left side from the part's right side, and their foot from its top. */
  const cornerOf = ({ pill, part }: Readonly<{ pill: Mark.Box; part: Mark.Box }>): readonly [number, number] => [pill.x - right(part), bottom(pill) - part.y]

  const long = "a very long label that goes on and on and on and on for a long while indeed and more"

  it("keeps its words beside it where they wrap, on the lines a line between two parts gives them", () => {
    const [wrapped, between] = [wordsOf("a", long), wordsOf("b", long)]
    expect(between.lines).toBeGreaterThan(1)
    expect([wrapped.lines, wrapped.pill.width, wrapped.pill.height]).toEqual([between.lines, between.pill.width, between.pill.height])
    // The pill grows up and to the right from the corner a short word's has, so it stays off the part and by the loop.
    expect(cornerOf(wrapped)).toEqual(cornerOf(wordsOf("a", "again")))
  })

  it.each(["again", long])("keeps its words beside it where they hold an icon of the page's, for %s", (label) => {
    const icons = (): Readonly<{ path: string }> => ({ path: "M0 0h24v24H0z" })
    const [iconed, between] = [wordsOf("a", `fa:fa-user ${label}`, { icons }), wordsOf("b", `fa:fa-user ${label}`, { icons })]
    expect([iconed.lines, iconed.pill.width, iconed.pill.height]).toEqual([between.lines, between.pill.width, between.pill.height])
    expect(cornerOf(iconed)).toEqual(cornerOf(wordsOf("a", "again")))
  })

  it("has a head at each end where its relation has, as a class's <--> does", () => {
    expect(headsAt(drawn("classDiagram\n  class A\n  A <--> A\n"), "A")).toBe(2)
  })

  it("leaves the other parts' words as the page's measure and icons set them", () => {
    // Every letter 10 wide, and an icon as a path: neither is what a drawing gets with no options.
    const options: Type.Drawing = { measure: TestFont.fixed(10).measure, icons: () => ({ path: "M0 0h24v24H0z" }) }
    const wordsOf = (transitions: ReadonlyArray<Readonly<{ from: "a"; to: "a" | "b" }>>) =>
      State.type.draw(State.make({ states: { a: { label: "fa:fa-user wide words" }, b: {} }, transitions }), options).marks.find((mark) => mark.id === "node:a:label")?.words
    const alone = wordsOf([{ from: "a", to: "b" }])
    // " wide words" is eleven letters with its space, so 110 wide by this measure, after an icon 1.25 times the words' 14.
    expect(alone?.width).toBe(110 + 14 * 1.25)
    expect(alone?.lines.flatMap((line) => line.runs.map((run) => run.inline?.path))).toContain("M0 0h24v24H0z")
    expect(wordsOf([{ from: "a", to: "b" }, { from: "a", to: "a" }])).toEqual(alone)
  })

  it("is named as any line is, and leaves a line to its own composite state's far side its name", () => {
    // The marks are made again once the loop is among the lines, from a scene that names the far side's point for the state.
    const picture = drawn("stateDiagram-v2\n  state Outer {\n    a --> b\n  }\n  a --> Outer\n  b --> b\n")
    expect(picture.marks.filter((mark) => mark.role === "line").map((mark) => mark.id).sort()).toEqual(["edge:a>Outer", "edge:a>b", "edge:b>b"])
  })

  it("on a composite state is called by the state's words for a screen reader, as a loop on a part is by the part's", () => {
    // It was called by the state's id, "from Outer to Outer".
    const picture = drawn('stateDiagram-v2\n  state "Packing" as Outer {\n    a --> b\n  }\n  Outer --> Outer\n')
    expect(picture.marks.filter((mark) => mark.role === "line").map((mark) => [mark.id, mark.name])).toEqual([["edge:a>b", "from a to b"], ["edge:Outer>Outer", "from Packing to Packing"]])
  })

  it("leaves a line written after it its own place in the model and its own words", () => {
    const picture = drawn("classDiagram\n  class A\n  class B\n  A --> A : again\n  A \"1\" --> \"many\" B : has\n")
    const wordsOf = (of: Mark.Of): ReadonlyArray<string> => Pictures.marksOf(picture, of).map(said).filter((words) => words !== "").sort()
    expect(wordsOf(["relations", 0])).toEqual(["again"])
    expect(wordsOf(["relations", 1])).toEqual(["1", "has", "many"])
  })
})

/** A relation as its type writes it, to the part named: to B between two parts, to A as a loop. */
const RELATED: ReadonlyArray<readonly [type: string, written: (to: string) => string, of: Mark.Of]> = [
  ...["-->", "<--", "<-->", "--", "<|--", "--|>", "*--", "--*", "o--", "--o", "..>", "..|>"].map(
    (relation) => [`class ${relation}`, (to: string) => `classDiagram\n  class A\n  class B\n  A ${relation} ${to}\n`, ["relations", 0]] as const
  ),
  ...["||--o{", "}|--||", "|o--o|", "}o--|{"].map((relation) => [`er ${relation}`, (to: string) => `erDiagram\n  A ${relation} ${to} : has\n`, ["relationships", 0]] as const),
  ...["-->", "<--", "--", "--|>", "--o", "o--", "--x", "x--"].map((relation) => [`usecase ${relation}`, (to: string) => `usecase-beta\nactor A\nactor B\nA ${relation} ${to}\n`, ["relationships", 0]] as const),
  ...["contains", "copies", "derives", "satisfies", "verifies", "refines", "traces"].map(
    (relation) => [`requirement ${relation}`, (to: string) => `requirementDiagram\n  requirement A {\n    id: 1\n  }\n  requirement B {\n    id: 2\n  }\n  A - ${relation} -> ${to}\n`, ["relations", 0]] as const
  ),
  ["state -->", (to: string) => `stateDiagram-v2\n  A --> ${to}\n`, ["transitions", 0]]
]

/**
 * The marks at the two ends of a relation's line: which end each is at, what it looks like, and how far it is
 * from the part at that end, to the pixel.
 */
const endsOf = (picture: Mark.Picture, of: Mark.Of, from: string, to: string): ReadonlyArray<string> => {
  const marks = Pictures.marksOf(picture, of)
  const line = marks.find((mark) => mark.role === "line")
  if (line === undefined) throw new Error(`no line of ${of.join(".")} among ${picture.marks.map((mark) => mark.id).join(", ")}`)
  const points = pointsOn(line)
  const away = (mark: Mark.Mark, point: Mark.Point | undefined): number => (point === undefined ? Infinity : gap(Mark.bounds(mark), { ...point, width: 0, height: 0 }))
  return marks
    .filter((mark) => mark.role === "arrow" || mark.role === "end")
    .map((mark) => {
      const atStart = away(mark, points[0]) < away(mark, points.at(-1))
      const look = `${mark.shape.type}${mark.shape.type === "path" ? ` of ${mark.shape.segments.length}` : ""}, ${mark.fill ?? "no"} fill`
      return `${atStart ? "start" : "end"}: ${look}, ${Math.round(gap(Mark.bounds(mark), boxOf(picture, atStart ? from : to)))} away`
    })
    .sort()
}

describe("the marks at the ends of a line from a part back to itself", () => {
  it.each(RELATED)("%s are the marks the relation has between two parts, each as near its part", (_, written, of) => {
    const loop = drawn(written("A"))
    expect(endsOf(loop, of, "node:A", "node:A")).toEqual(endsOf(drawn(written("B")), of, "node:A", "node:B"))
    expect(Pictures.problems(loop)).toEqual([])
    // Each mark of the relation's own is on the loop's line: the middle of its corners is, to a pixel and a half.
    const marks = Pictures.marksOf(loop, of)
    const points = marks.filter((mark) => mark.role === "line").flatMap(pointsOn)
    const middle = (corners: ReadonlyArray<Mark.Point>): Mark.Point => ({
      x: corners.reduce((sum, corner) => sum + corner.x, 0) / corners.length,
      y: corners.reduce((sum, corner) => sum + corner.y, 0) / corners.length
    })
    const astray = marks.filter((mark) => mark.role === "end").filter((mark) => offPieces(points, middle(cornersOf(mark))) > 1.5)
    expect(astray.map((mark) => mark.id)).toEqual([])
    // The loop turns without a corner: where one piece of its line ends, the next sets out the same way.
    const pieces = marks.filter((mark) => mark.role === "line").flatMap(piecesOf)
    const corners = pieces.slice(1).map((next, index) => {
      const last = pieces[index] ?? next
      const [into, out] = [{ x: last.end.x - last.c2.x, y: last.end.y - last.c2.y }, { x: next.c1.x - next.start.x, y: next.c1.y - next.start.y }]
      return Math.abs(Math.atan2(into.x * out.y - into.y * out.x, into.x * out.x + into.y * out.y))
    })
    expect(corners.filter((turn) => turn > 0.01)).toEqual([])
  })

  it("are a diamond where an aggregation starts and a crow's foot where a relationship to many ends, as Mermaid writes them", () => {
    expect(endsOf(drawn("classDiagram\n  class A\n  A o-- A\n"), ["relations", 0], "node:A", "node:A")).toEqual(["start: path of 5, bg fill, 0 away"])
    expect(endsOf(drawn("erDiagram\n  A ||--o{ A : has\n"), ["relationships", 0], "node:A", "node:A").map((end) => end.split(":")[0])).toEqual(["end", "end", "start", "start"])
  })
})

describe("the counts at the two ends of a line from a class back to itself", () => {
  const LOOPS: ReadonlyArray<readonly [name: string, relations: string, start: string, end: string]> = [
    ["a loop with a head", `A "1" --> "*" A`, "1", "*"],
    ["a loop with words", `A "1" --> "0..*" A : knows`, "1", "0..*"],
    ["a loop that starts at a diamond", `A "1" *-- "many" A`, "1", "many"],
    ["a loop on a class with a line to another", `A "0..1" --> "1..*" A\n  A "1" --> "*" B`, "0..1", "1..*"],
    ["a loop on a class in a diagram read across", `direction LR\n  A "1" --> "*" A\n  A "1" --> "*" B`, "1", "*"]
  ]

  /** The class diagram with the relations given, and the marks of its first relation, which is the loop on A. */
  const looped = (relations: string): Readonly<{ picture: Mark.Picture; marks: ReadonlyArray<Mark.Mark> }> => {
    const picture = drawn(`classDiagram\n  class A\n  ${relations}\n`)
    return { picture, marks: Pictures.marksOf(picture, ["relations", 0]) }
  }

  it.each(LOOPS)("are both drawn for %s, each saying its own end's and naming it in the model", (_, relations, start, end) => {
    const counts = looped(relations).marks.filter((mark) => mark.role === "end-label")
    expect(counts.map((mark) => [mark.of, said(mark)])).toEqual([[["relations", 0, "startLabel"], start], [["relations", 0, "endLabel"], end]])
  })

  /** Where each count of a loop is: the end it is nearer, and how far it is off the loop's line. */
  const placesOf = (marks: ReadonlyArray<Mark.Mark>): ReadonlyArray<Readonly<{ end: string | number | undefined; nearer: string; line: number }>> => {
    const points = marks.filter((mark) => mark.role === "line").flatMap(alongLine)
    const [first, last] = [points[0], points.at(-1)]
    if (first === undefined || last === undefined) throw new Error("the loop has no line")
    const from = (mark: Mark.Mark, point: Mark.Point): number => gap(Mark.bounds(mark), { ...point, width: 0, height: 0 })
    return marks.filter((mark) => mark.role === "end-label").map((mark) => ({
      end: mark.of.at(-1),
      nearer: from(mark, first) < from(mark, last) ? "startLabel" : "endLabel",
      line: Math.min(...points.map((point) => from(mark, point)))
    }))
  }

  it.each(LOOPS)("are each beside the loop at its own end and on nothing that is drawn, for %s", (_, relations) => {
    const { picture, marks } = looped(relations)
    const places = placesOf(marks)
    expect(places.map((place) => [place.end, place.nearer])).toEqual([["startLabel", "startLabel"], ["endLabel", "endLabel"]])
    // A count is set 8 pixels off its line, which leaves its box as far as 8 times the root of 2 where the line turns, and never in its room of 4.
    places.forEach((place) => {
      expect(place.line).toBeGreaterThanOrEqual(4)
      expect(place.line).toBeLessThanOrEqual(8 * Math.SQRT2)
    })
    expect(collisions(picture)).toEqual([])
    expect(Pictures.problems(picture)).toEqual([])
  })

  it("are each at its own end of the loop where two lines into the class's top leave less room there than the loop's far end has", () => {
    const picture = drawn(`classDiagram\n  class A\n  B "1" --> "*" A\n  C "1" --> "*" A\n  A "1" --> "*" A\n`)
    expect(placesOf(Pictures.marksOf(picture, ["relations", 2])).map((place) => [place.end, place.nearer])).toEqual([["startLabel", "startLabel"], ["endLabel", "endLabel"]])
  })

  it("leave a line to another class the 48 pixels a flow gives it, however long the loop's counts are", () => {
    const { picture } = looped(`A "one or more of these" --> "exactly one of those" A\n  A --> B\n  direction LR`)
    expect(gap(boxOf(picture, "node:A"), boxOf(picture, "node:B"))).toBeCloseTo(48)
  })
})

/** A state diagram whose composite state Outer holds a and b, with one more transition. */
const composite = (written: string): Mark.Picture => drawn(`stateDiagram-v2\n  state Outer {\n    a --> b\n  }\n  ${written}\n`)

/** The same diagram with the transition written inside Outer's own braces, which Pele draws as the same line. */
const within = (written: string): Mark.Picture => drawn(`stateDiagram-v2\n  state Outer {\n    a --> b\n    ${written}\n  }\n`)

/** The line and the head of one of a state diagram's transitions. */
const transition = (picture: Mark.Picture, index: number): Readonly<{ line: Mark.Box; head: Mark.Box }> => {
  const marks = Pictures.marksOf(picture, ["transitions", index])
  const line = marks.find((mark) => mark.role === "line")
  const head = marks.find((mark) => mark.role === "arrow")
  if (line === undefined || head === undefined) throw new Error(`no line with a head for transition ${index} among ${picture.marks.map((mark) => mark.id).join(", ")}`)
  return { line: Mark.bounds(line), head: Mark.bounds(head) }
}

const bottom = (box: Mark.Box): number => box.y + box.height
const right = (box: Mark.Box): number => box.x + box.width

/** The pieces of a line's path, each from where the last one ended. */
const piecesOf = (mark: Mark.Mark): ReadonlyArray<TestPicture.Curve> => {
  const pieces: Array<TestPicture.Curve> = []
  let at: Mark.Point = { x: 0, y: 0 }
  for (const segment of mark.shape.type === "path" ? mark.shape.segments : []) {
    if (segment[0] === "Z") continue
    const end = segment[0] === "C" ? { x: segment[5], y: segment[6] } : { x: segment[1], y: segment[2] }
    if (segment[0] === "C") pieces.push({ start: at, c1: { x: segment[1], y: segment[2] }, c2: { x: segment[3], y: segment[4] }, end })
    else if (segment[0] === "L") pieces.push(TestPicture.straight(at, end))
    at = end
  }
  return pieces
}

/** Points along a line's path, from its start to its end, sixteen to each of its pieces. */
const pointsOn = (mark: Mark.Mark): ReadonlyArray<Mark.Point> =>
  piecesOf(mark).flatMap((piece, index) => [...(index === 0 ? [piece.start] : []), ...Array.from({ length: 16 }, (_, step) => TestPicture.pointAt(piece, (step + 1) / 16))])

/**
 * Each line that is drawn through a box of the role given: more than two pixels inside it, when the line
 * neither starts nor ends in there.
 */
const through = (picture: Mark.Picture, role: string): ReadonlyArray<string> =>
  picture.marks.filter((mark) => mark.role === "line").flatMap((line) => {
    const points = pointsOn(line)
    const isIn = (box: Mark.Box, point: Mark.Point | undefined): boolean => point !== undefined && TestPicture.inside(TestPicture.shrink(box, 2), point)
    return picture.marks
      .filter((mark) => mark.role === role)
      .filter((mark) => !isIn(Mark.bounds(mark), points[0]) && !isIn(Mark.bounds(mark), points.at(-1)) && points.some((point) => isIn(Mark.bounds(mark), point)))
      .map((mark) => `${line.id} through ${mark.id}`)
  })

const End = Schema.Literals(["a", "b", "c", "Outer", "Inner", "[*]"])

describe("a line between a composite state and a state inside it", () => {
  it.each<readonly [written: string, where: string, draw: (written: string) => Mark.Picture]>([
    ["a --> Outer", "after", composite],
    ["b --> Outer", "after", composite],
    ["a --> Outer", "inside", within],
    ["b --> Outer", "inside", within]
  ])("%s, written %s the composite's braces, runs from the state to the far side of the composite's frame", (written, _, draw) => {
    const picture = draw(written)
    const { line, head } = transition(picture, 1)
    expect(gap(line, boxOf(picture, `node:${written.at(0)}`))).toBeLessThan(1)
    expect(bottom(head)).toBeCloseTo(bottom(boxOf(picture, "frame:Outer")), 0)
    // The line stops where its head begins.
    expect(bottom(line)).toBeCloseTo(head.y, 0)
    expect(Pictures.problems(picture)).toEqual([])
  })

  it.each<readonly [written: string, where: string, draw: (written: string) => Mark.Picture]>([
    ["Outer --> a", "after", composite],
    ["Outer --> b", "after", composite],
    ["Outer --> a", "inside", within],
    ["Outer --> b", "inside", within]
  ])("%s, written %s the composite's braces, runs from under the composite's title to the state", (written, _, draw) => {
    const picture = draw(written)
    const { line, head } = transition(picture, 1)
    expect(line.y).toBeCloseTo(bottom(boxOf(picture, "frame:Outer:label")), 0)
    expect(gap(head, boxOf(picture, `node:${written.at(-1)}`))).toBeLessThan(1)
    expect(Pictures.problems(picture)).toEqual([])
  })

  it("runs the way the composite state reads: to the frame's right side and from its left where it reads left to right", () => {
    const picture = drawn("stateDiagram-v2\n  state Outer {\n    direction LR\n    a --> b\n  }\n  b --> Outer\n  Outer --> a\n")
    const frame = boxOf(picture, "frame:Outer")
    expect(gap(transition(picture, 1).line, boxOf(picture, "node:b"))).toBeLessThan(1)
    expect(right(transition(picture, 1).head)).toBeCloseTo(right(frame), 0)
    expect(transition(picture, 2).line.x).toBeCloseTo(frame.x, 0)
    expect(gap(transition(picture, 2).head, boxOf(picture, "node:a"))).toBeLessThan(1)
    expect(Pictures.problems(picture)).toEqual([])
  })

  it("draws both for a composite state that holds one state", () => {
    const picture = drawn("stateDiagram-v2\n  state Outer {\n    a\n  }\n  Outer --> a\n  a --> Outer\n")
    expect(transition(picture, 0).line.y).toBeCloseTo(bottom(boxOf(picture, "frame:Outer:label")), 0)
    expect(bottom(transition(picture, 1).head)).toBeCloseTo(bottom(boxOf(picture, "frame:Outer")), 0)
    expect(Pictures.problems(picture)).toEqual([])
  })

  it("calls each line by the composite state's words for a screen reader, and not by the point the layout ran it to", () => {
    // They were called by the points' ids: "from Outer to a", and "from b to Outer::out" for the line back to the composite state.
    const picture = drawn('stateDiagram-v2\n  state "Packing" as Outer {\n    a --> b\n  }\n  Outer --> a\n  b --> Outer\n')
    expect(picture.marks.filter((mark) => mark.role === "line").map((mark) => [mark.id, mark.name])).toEqual([["edge:a>b", "from a to b"], ["edge:Outer>a", "from Packing to a"], ["edge:b>Outer", "from b to Packing"]])
  })

  it("calls a line to or from the composite state from outside it by the composite state's words, though the layout runs it to a state inside", () => {
    // The layout runs the line to Outer to a, its first state, and the line from Outer from b, its last, and they
    // were called by those: "from c to a" and "from b to d".
    const picture = drawn('stateDiagram-v2\n  state "Packing" as Outer {\n    a --> b\n  }\n  c --> Outer\n  Outer --> d\n  c --> a\n')
    expect(picture.marks.filter((mark) => mark.role === "line").map((mark) => [mark.id, mark.name])).toEqual([["edge:a>b", "from a to b"], ["edge:c>Outer", "from c to Packing"], ["edge:Outer>d", "from Packing to d"], ["edge:c>a", "from c to a"]])
  })

  it("ends at the frame named, for a state two composite states deep and for the composite state between", () => {
    const picture = drawn("stateDiagram-v2\n  state Outer {\n    state Inner {\n      a --> b\n    }\n  }\n  a --> Outer\n  Inner --> Outer\n  Outer --> Inner\n")
    const outer = boxOf(picture, "frame:Outer")
    const inner = boxOf(picture, "frame:Inner")
    expect(bottom(transition(picture, 1).head)).toBeCloseTo(bottom(outer), 0)
    expect(gap(transition(picture, 2).line, inner)).toBeLessThan(1)
    expect(bottom(transition(picture, 2).head)).toBeCloseTo(bottom(outer), 0)
    expect(transition(picture, 3).line.y).toBeCloseTo(bottom(boxOf(picture, "frame:Outer:label")), 0)
    expect(gap(transition(picture, 3).head, inner)).toBeLessThan(1)
    expect(Pictures.problems(picture)).toEqual([])
  })

  it("ends at the outer frame, for a transition to it written two composite states deep", () => {
    const picture = drawn("stateDiagram-v2\n  state Outer {\n    state Inner {\n      a --> b\n      b --> Outer\n    }\n  }\n")
    const outer = boxOf(picture, "frame:Outer")
    const inner = boxOf(picture, "frame:Inner")
    // Outer still holds Inner, and Inner the two states.
    expect(TestPicture.within(outer, inner)).toBe(true)
    expect(TestPicture.within(inner, boxOf(picture, "node:a"))).toBe(true)
    expect(TestPicture.within(inner, boxOf(picture, "node:b"))).toBe(true)
    expect(gap(transition(picture, 1).line, boxOf(picture, "node:b"))).toBeLessThan(1)
    expect(bottom(transition(picture, 1).head)).toBeCloseTo(bottom(outer), 0)
    expect(Pictures.problems(picture)).toEqual([])
  })

  it.each(["Outer --> a", "b --> Outer"])("%s takes room along the way the composite state reads, and none across it", (written) => {
    expect(boxOf(composite(written), "frame:Outer").width).toBe(boxOf(composite("a --> b"), "frame:Outer").width)
  })

  it.each([
    // Each was drawn through a state when the point its line runs to wasn't held before, or after, all the composite state holds.
    ["Outer --> a", "b --> d\n    d --> a\n    e --> b\n    c --> b\n    a --> b"],
    ["a --> Outer", "a --> b\n    b --> d\n    b --> e"],
    ["d --> Outer", "d --> c\n    c --> b\n    c --> a"]
  ])("%s is drawn through no state on its way", (written, held) => {
    const picture = drawn(`stateDiagram-v2\n  state Outer {\n    ${held}\n  }\n  ${written}\n`)
    expect(through(picture, "node")).toEqual([])
    expect(Pictures.problems(picture)).toEqual([])
  })

  it("leaves a line from outside at the frame, for a composite state whose states run in a ring", () => {
    const picture = drawn("stateDiagram-v2\n  state Outer {\n    a --> b\n    b --> a\n  }\n  c --> Outer\n  Outer --> d\n")
    const frame = boxOf(picture, "frame:Outer")
    // The line in ends on the frame's top side and the line out starts on its bottom side: neither runs on inside.
    expect(gap(transition(picture, 2).line, boxOf(picture, "node:c"))).toBeLessThan(1)
    expect(bottom(transition(picture, 2).head)).toBeCloseTo(frame.y, 0)
    expect(transition(picture, 3).line.y).toBeCloseTo(bottom(frame), 0)
    expect(gap(transition(picture, 3).head, boxOf(picture, "node:d"))).toBeLessThan(1)
    expect(Pictures.problems(picture)).toEqual([])
  })

  it("keeps each head at its own end, for a line with a head at both", () => {
    // No relation of the graph family has a head at both ends and a group at one, so the flowchart's line says it,
    // drawn on to the group's frame as the family's are.
    const picture = Flowchart.type.draw({
      title: "",
      nodes: [{ id: "a", label: "a", group: "G" }, { id: "b", label: "b", group: "G" }],
      edges: [{ from: "a", to: "b" }, { from: "a", to: "G", arrow: "both" }],
      groups: [{ id: "G", label: "G" }]
    })
    // A diagram with no direction of its own reads left to right, so the group's far side is its right.
    expect(right(boxOf(picture, "edge:a>G:arrow:0"))).toBeCloseTo(right(boxOf(picture, "frame:G")), 0)
    expect(gap(boxOf(picture, "edge:a>G:arrow:1"), boxOf(picture, "node:a"))).toBeLessThan(1)
  })

  it("names every mark of a line from a group for the group, the mark at the line's own end too", () => {
    // G's two use cases run in a ring, so the line out starts at a point in G, which the marks must not be named for.
    // A generalization from the boundary G ends in a triangle of its own.
    const picture = Usecase.type.draw(Usecase.make({
      boundaries: { G: { label: "G" } },
      useCases: { a: { parent: "G" }, b: { parent: "G" }, c: {} },
      relationships: [{ from: "a", to: "b" }, { from: "b", to: "a" }, { from: "G", to: "c", type: "generalization" }]
    }))
    const ids = Pictures.marksOf(picture, ["relationships", 2]).map((mark) => mark.id)
    // The line and the triangle at its end.
    expect(ids.length).toBe(2)
    expect(ids.filter((id) => id !== "edge:G>c" && !id.startsWith("edge:G>c:"))).toEqual([])
  })

  it("names a line written between two states as it's written, where a line to the composite state around one comes first", () => {
    // The layout runs the line to G to b, G's first state, as the line written `a --> b` runs: each keeps its own name.
    const picture = State.type.draw(State.make({
      states: { a: {}, G: { kind: "composite" }, b: { parent: "G" }, c: { parent: "G" } },
      transitions: [{ from: "a", to: "G" }, { from: "b", to: "c" }, { from: "a", to: "b" }]
    }))
    expect([0, 1, 2].map((at) => Pictures.marksOf(picture, ["transitions", at]).map((mark) => mark.id))).toEqual([["edge:a>G", "edge:a>G:arrow:0"], ["edge:b>c", "edge:b>c:arrow:0"], ["edge:a>b", "edge:a>b:arrow:0"]])
  })

  it("runs a line to a class and not to the namespace of the same name", () => {
    const picture = drawn("classDiagram\n  namespace Shapes {\n    class Shapes\n    class Circle\n  }\n  Circle --> Shapes\n")
    expect(headsAt(picture, "Shapes")).toBe(1)
    expect(gap(Mark.bounds(Pictures.marksOf(picture, ["relations", 0]).find((mark) => mark.role === "line") ?? picture.marks[0]!), boxOf(picture, "node:Circle"))).toBeLessThan(1)
  })

  it.prop("draws every transition of a state diagram, whatever its two ends are", { transitions: Schema.Array(Schema.Tuple([End, End])) }, ({ transitions }) => {
    const written = transitions.slice(0, 8)
    const text = ["stateDiagram-v2", "  state Outer {", "    a", "    state Inner {", "      b", "    }", "  }", "  c", ...written.map(([from, to]) => `  ${from} --> ${to}`)].join("\n")
    const picture = drawn(text)
    const missing = written.flatMap(([from, to], index) => (Pictures.marksOf(picture, ["transitions", index]).some((mark) => mark.role === "line") ? [] : [`${from} --> ${to}`]))
    expect(missing, text).toEqual([])
    expect(through(picture, "node"), text).toEqual([])
    expect(Pictures.problems(picture).filter((problem) => problem.severity === "error" || problem.code === "off-picture"), text).toEqual([])
  }, { arbitrary: { runs: 300 } })
})

/** A flowchart whose subgraph S holds a and b, with one more line. */
const subgraph = (written: string, direction = "TB"): Mark.Picture => drawn(`flowchart ${direction}\n  subgraph S\n    a --> b\n  end\n  ${written}\n`)

/** The line and the head of one of a flowchart's lines. */
const lineOf = (picture: Mark.Picture, index: number): Readonly<{ line: Mark.Box; head: Mark.Box }> => {
  const marks = Pictures.marksOf(picture, ["edges", index])
  const line = marks.find((mark) => mark.role === "line")
  const head = marks.find((mark) => mark.role === "arrow")
  if (line === undefined || head === undefined) throw new Error(`no line with a head for line ${index} among ${picture.marks.map((mark) => mark.id).join(", ")}`)
  return { line: Mark.bounds(line), head: Mark.bounds(head) }
}

const Part = Schema.Literals(["a", "b", "c", "d", "S", "T"])

describe("a line between a flowchart's subgraph and a node inside it", () => {
  it.each(["S --> a", "S --> b"])("%s runs from under the subgraph's title to the node", (written) => {
    const picture = subgraph(written)
    const { line, head } = lineOf(picture, 1)
    expect(line.y).toBeCloseTo(bottom(boxOf(picture, "frame:S:label")), 0)
    expect(gap(head, boxOf(picture, `node:${written.at(-1)}`))).toBeLessThan(1)
    expect(Pictures.problems(picture)).toEqual([])
  })

  it.each(["a --> S", "b --> S"])("%s runs from the node to the far side of the subgraph's frame", (written) => {
    const picture = subgraph(written)
    const { line, head } = lineOf(picture, 1)
    expect(gap(line, boxOf(picture, `node:${written.at(0)}`))).toBeLessThan(1)
    expect(bottom(head)).toBeCloseTo(bottom(boxOf(picture, "frame:S")), 0)
    // The line stops where its head begins.
    expect(bottom(line)).toBeCloseTo(head.y, 0)
    expect(Pictures.problems(picture)).toEqual([])
  })

  it("runs the way the flowchart reads: to the frame's right side and from its left where it reads left to right", () => {
    const to = subgraph("b --> S", "LR")
    expect(gap(lineOf(to, 1).line, boxOf(to, "node:b"))).toBeLessThan(1)
    expect(right(lineOf(to, 1).head)).toBeCloseTo(right(boxOf(to, "frame:S")), 0)
    const from = subgraph("S --> a", "LR")
    expect(lineOf(from, 1).line.x).toBeCloseTo(boxOf(from, "frame:S").x, 0)
    expect(gap(lineOf(from, 1).head, boxOf(from, "node:a"))).toBeLessThan(1)
  })

  it("draws both for a subgraph that holds one node", () => {
    const picture = drawn("flowchart TB\n  subgraph S\n    a\n  end\n  S --> a\n  a --> S\n")
    expect(lineOf(picture, 0).line.y).toBeCloseTo(bottom(boxOf(picture, "frame:S:label")), 0)
    expect(bottom(lineOf(picture, 1).head)).toBeCloseTo(bottom(boxOf(picture, "frame:S")), 0)
    expect(Pictures.problems(picture)).toEqual([])
  })

  it("ends at the frame named, for a node two subgraphs deep and for the subgraph between", () => {
    const picture = drawn("flowchart TB\n  subgraph Outer\n    subgraph Inner\n      a --> b\n    end\n  end\n  a --> Outer\n  Inner --> Outer\n  Outer --> Inner\n")
    const outer = boxOf(picture, "frame:Outer")
    const inner = boxOf(picture, "frame:Inner")
    expect(bottom(lineOf(picture, 1).head)).toBeCloseTo(bottom(outer), 0)
    expect(gap(lineOf(picture, 2).line, inner)).toBeLessThan(1)
    expect(bottom(lineOf(picture, 2).head)).toBeCloseTo(bottom(outer), 0)
    expect(lineOf(picture, 3).line.y).toBeCloseTo(bottom(boxOf(picture, "frame:Outer:label")), 0)
    expect(gap(lineOf(picture, 3).head, inner)).toBeLessThan(1)
    expect(Pictures.problems(picture)).toEqual([])
  })

  it("names each line for the subgraph, and draws nothing for the point the layout ran it to", () => {
    const picture = drawn("flowchart TB\n  subgraph S\n    a --> b\n  end\n  S --> a\n  b --> S\n")
    expect(picture.marks.filter((mark) => mark.role === "line" || mark.role === "arrow").map((mark) => mark.id)).toEqual([
      "edge:a>b", "edge:a>b:arrow:0", "edge:S>a", "edge:S>a:arrow:0", "edge:b>S", "edge:b>S:arrow:0"
    ])
    // A node's marks are a's and b's, and nothing else is as small as a point.
    expect(picture.marks.filter((mark) => mark.role.startsWith("node")).map((mark) => mark.of[1])).toEqual([0, 0, 1, 1])
  })

  it("calls each line by the subgraph's words for a screen reader, and not by the point the layout ran it to", () => {
    // They were called by the points' ids: "from S to a", and "from b to S::out" for the line back to the subgraph.
    const picture = drawn("flowchart TB\n  subgraph S [Packing]\n    a --> b\n  end\n  S --> a\n  b --> S\n")
    expect(picture.marks.filter((mark) => mark.role === "line").map((mark) => [mark.id, mark.name])).toEqual([["edge:a>b", "from a to b"], ["edge:S>a", "from Packing to a"], ["edge:b>S", "from b to Packing"]])
  })

  /** A subgraph S that holds a and b, with a line from S to a and one from b to S. */
  const held = (label: string): Flowchart.Model => ({
    title: "",
    nodes: [{ id: "a", label: "a", group: "S" }, { id: "b", label, group: "S" }],
    edges: [{ from: "a", to: "b", source: "x" }, { from: "S", to: "a", source: "x" }, { from: "b", to: "S", source: "x" }],
    groups: [{ id: "S", label: "S" }]
  })

  it("says nothing of the points in the flowchart's check, and still says what is wrong with the diagram's own parts", () => {
    expect(Flowchart.type.check(held("b"))).toEqual([])
    // A point has no label either, and comes after b in what the layout places.
    expect(found(Flowchart.type.check(held("")))).toEqual([["empty-label", "warning", "nodes[1].label"]])
    // The lines that hold a point in place have no source, and a step is neither a node nor a line.
    expect(found(Flowchart.type.check({ ...held("b"), sources: "required", steps: [{ nodes: ["a"], note: "First a." }] }))).toEqual([["missing-source", "warning", "steps[0].source"]])
  })

  it("refuses a flowchart that its drawing fails on, where the check finds nothing wrong with the diagram's own parts", () => {
    // The line from b to S ends at a point the type names `S::out`. A node of that id gives the drawing two parts of one id.
    const diagram: Flowchart.Model = { ...held("b"), nodes: [...held("b").nodes, { id: "S::out", label: "other" }] }
    expect(Flowchart.type.draw(diagram).marks).toEqual([])
    expect(found(Flowchart.type.check(diagram)).filter(([, severity]) => severity === "error").map(([code]) => code)).toEqual(["duplicate-id"])
  })

  it("gives the drawing the diagram's own nodes and lines, with each line's ends as the diagram names them", () => {
    const drawing = Result.getOrThrow(Flowchart.drawing(held("b")))
    expect(drawing.diagram.nodes.map((node) => node.id)).toEqual(["a", "b"])
    expect(drawing.scene.nodes.map((node) => node.id)).toEqual(["a", "b"])
    const ends = [["a", "b"], ["S", "a"], ["b", "S"]]
    expect(drawing.diagram.edges.map((edge) => [edge.from, edge.to])).toEqual(ends)
    // The scene names them the same way, so marks made from it again are named as its own are.
    expect(drawing.scene.edges.map((edge) => [edge.from, edge.to])).toEqual(ends)
  })

  it("makes less room for the line than a node would take", () => {
    // S with the line from S to a is a short of S with a third node before a, by what that node is taller than the line's start.
    const lined = boxOf(subgraph("S --> a"), "frame:S")
    const noded = boxOf(drawn("flowchart TB\n  subgraph S\n    c --> a --> b\n  end\n"), "frame:S")
    expect(lined.height).toBeLessThan(noded.height)
    expect(lined.width).toBe(noded.width)
  })

  it("makes up no point where the layout is no flow, which has no pin for one", () => {
    // Off a flow the line still runs to the subgraph's first node, as it did.
    const pinned: Flowchart.Model = { ...held("b"), edges: [{ from: "a", to: "b" }, { from: "b", to: "S" }], layout: { type: "pinned", at: { a: { x: 100, y: 100 }, b: { x: 100, y: 260 } } } }
    expect(found(Flowchart.type.check(pinned)).filter(([, severity]) => severity === "error")).toEqual([])
  })

  it.prop("draws every line of a flowchart, whatever its two ends are", { lines: Schema.Array(Schema.Tuple([Part, Part])) }, ({ lines }) => {
    // A line from a part back to itself is refused, as the flowchart's check says.
    const written = lines.filter(([from, to]) => from !== to).slice(0, 8)
    const text = ["flowchart TB", "  subgraph S", "    a", "    subgraph T", "      b", "      c", "    end", "  end", "  d", ...written.map(([from, to]) => `  ${from} --> ${to}`)].join("\n")
    const picture = drawn(text)
    const missing = written.flatMap(([from, to], index) => (Pictures.marksOf(picture, ["edges", index]).some((mark) => mark.role === "line") ? [] : [`${from} --> ${to}`]))
    expect(missing, text).toEqual([])
    expect(through(picture, "node"), text).toEqual([])
    expect(Pictures.problems(picture).filter((problem) => problem.severity === "error" || problem.code === "off-picture"), text).toEqual([])
  }, { arbitrary: { runs: 300 } })
})

/** The path of the part of the model a mark draws, by the mark's id. */
const partAt = (picture: Mark.Picture, id: string): Mark.Of => {
  const mark = picture.marks.find((item) => item.id === id)
  if (mark === undefined) throw new Error(`no mark ${id} among ${picture.marks.map((item) => item.id).join(", ")}`)
  return mark.of
}

/** What the line of a part of the model joins. */
const joinsOf = (picture: Mark.Picture, of: Mark.Of): ReadonlyArray<Mark.Of> | undefined => Pictures.marksOf(picture, of).find((mark) => mark.role === "line")?.joins

describe("a line whose label is an icon alone", () => {
  // A label's icon is drawn only where the page gives icons, and a screen reader hears no icon, so a label of an icon
  // alone has no words to call its line by.
  const namesOf = (picture: Mark.Picture): ReadonlyArray<string | undefined> => picture.marks.filter((mark) => mark.role === "line").map((mark) => mark.name)
  /** A state diagram of a transition from Paid to the state named, with the label given, which the model keeps as given where the reader trims it. */
  const paid = (label: string | undefined, node = "Points"): Mark.Picture =>
    State.type.draw(State.make({ states: { a: { label: "Paid" }, b: { label: node } }, transitions: [{ from: "a", to: "b", ...(label === undefined ? {} : { label }) }] }))

  it("is called by its ends' words for a screen reader, as a line with no label is, and a line with words by the words beside the icon", () => {
    expect(["fa:fa-box", " fa:fa-box ", "fa:fa-box ships"].map((label) => namesOf(paid(label)))).toEqual([["from Paid to Points"], ["from Paid to Points"], ["ships"]])
    expect(namesOf(drawn("stateDiagram-v2\n  a: Paid\n  b: Points\n  a --> b : fa:fa-box"))).toEqual(["from Paid to Points"])
    // A line to a composite state, which the layout runs to a state inside it, is called by the composite state too.
    expect(namesOf(drawn('stateDiagram-v2\n  state "Packing" as Outer {\n    b: Points\n  }\n  a: Paid\n  a --> Outer : fa:fa-box'))).toEqual(["from Paid to Packing"])
  })

  it("is drawn as a line with no label where the page gives no icons, as the flowchart draws it, and words beside an icon as those words alone", () => {
    const marksOf = (label: string | undefined, node = "Points"): Mark.Picture["marks"] => paid(label, node).marks
    expect(marksOf("fa:fa-box")).toEqual(marksOf(undefined))
    expect(marksOf("fa:fa-box ships", "fa:fa-user Points")).toEqual(marksOf("ships"))
    // A state's transition and a state's name, as the graph family draws them.
    expect(drawn("stateDiagram-v2\n  a: Paid\n  b: fa:fa-user Points\n  a --> b : fa:fa-box").marks).toEqual(drawn("stateDiagram-v2\n  a: Paid\n  b: Points\n  a --> b").marks)
  })
})

describe("the parts a line joins", () => {
  it("are the nodes at its two ends, its start's first, by their places in the model", () => {
    expect(joinsOf(drawn("flowchart LR\n  a --> b\n  c --> a\n"), ["edges", 1])).toEqual([["nodes", 2], ["nodes", 0]])
  })

  it("read back from the picture's JSON as they were written", () => {
    const json = Schema.encodeSync(Schema.fromJsonString(Pictures.Picture))(drawn("flowchart LR\n  a --> b\n"))
    expect(joinsOf(Schema.decodeSync(Schema.fromJsonString(Pictures.Picture))(json), ["edges", 0])).toEqual([["nodes", 0], ["nodes", 1]])
  })

  it("are the type's own parts, for a type drawn as a graph", () => {
    const picture = drawn("stateDiagram-v2\n  A --> B\n  B --> C\n")
    expect(joinsOf(picture, ["transitions", 1])).toEqual([partAt(picture, "node:B"), partAt(picture, "node:C")])
  })

  it.each(SELF)("are the one part twice, for %s line back to it", (_, text, part, of) => {
    const picture = drawn(text)
    expect(joinsOf(picture, of)).toEqual([partAt(picture, part), partAt(picture, part)])
  })

  it.each([
    ["x --> Outer", ["node:x", "frame:Outer"]],
    ["Outer --> x", ["frame:Outer", "node:x"]],
    ["b --> Outer", ["node:b", "frame:Outer"]],
    ["Outer --> a", ["frame:Outer", "node:a"]]
  ])("are the composite state at the end drawn to its frame, for %s", (written, ends) => {
    const picture = composite(written)
    expect(joinsOf(picture, ["transitions", 1])).toEqual(ends.map((id) => partAt(picture, id)))
  })

  it.each([
    ["b --> S", ["node:b", "frame:S"]],
    ["S --> a", ["frame:S", "node:a"]],
    // A line from outside is drawn to the first node inside, and is the subgraph's all the same: it's named
    // `edge:x>S`, as it's written, and joins S, as a composite state's line does and as the narrow forms draw it.
    ["x --> S", ["node:x", "frame:S"]]
  ])("are the subgraph at the end, whether drawn to its frame from inside it or to its first node from outside, for %s", (written, ends) => {
    const picture = subgraph(written)
    expect(joinsOf(picture, ["edges", 1])).toEqual(ends.map((id) => partAt(picture, id)))
    expect(picture.marks.find((mark) => mark.role === "line" && mark.of[1] === 1)?.id).toBe(`edge:${written.replace(" --> ", ">")}`)
  })
})

const found = (problems: ReadonlyArray<Problem.Problem>) => problems.map((problem) => [problem.code, problem.severity, problem.path])

describe("a graph's words", () => {
  it("are its type's own, for each type of the graph family, as it draws them and in the picture drawn through it", () => {
    const pictured = (text: string): Readonly<{ drawn: string | undefined; said: string | undefined; own: string }> => {
      const { type, model, picture } = Result.getOrThrow(renderMermaid(text))
      return { drawn: type.draw(model).description, said: picture.description, own: type.describe(model) }
    }
    const texts = [
      "classDiagram\n  class A\n  class B\n  A --> B\n",
      "erDiagram\n  A ||--o{ B : has\n",
      "requirementDiagram\n  requirement A {\n    id: 1\n  }\n  requirement B {\n    id: 2\n  }\n  A - contains -> B\n",
      "stateDiagram-v2\n  A --> B\n",
      "usecase-beta\nactor A\nactor B\nA --> B\n"
    ]
    texts.forEach((text) => {
      const { drawn, said, own } = pictured(text)
      expect([drawn, said], text).toEqual([own, own])
    })
  })
})

describe("a graph the layout can't place", () => {
  it("draws a line from a part it doesn't have back to that part as it draws a line between two such parts: as nothing, drawn against its check", () => {
    // Relations from "bb" back to itself and from "bb" to "cc", where the one class is "a". The class diagram's own
    // check refuses both ends of each. Drawn anyway, the loop is left for the layout to refuse, as the line between
    // two missing classes is, and isn't drawn as a loop beside the class the diagram has.
    const made = Class.make({ title: "Its title", classes: { a: {} }, relations: [{ from: "a", to: "a" }] })
    const astray = (from: string, to: string): Class.Model => ({ ...made, relations: made.relations.map((relation) => ({ ...relation, from, to })) })
    for (const [from, to] of [["bb", "cc"], ["bb", "bb"]] as const) {
      expect(found(Class.type.check(astray(from, to))), `${from} to ${to}`).toEqual([["missing-class", "error", "relations[0].from"], ["missing-class", "error", "relations[0].to"]])
      expect(Class.type.draw(astray(from, to)), `${from} to ${to}`).toEqual({ title: "Its title", width: 0, height: 0, marks: [] })
    }
  })

  it("is said of the part as the model counts it, and so is the change it offers, where the graph's list is the model's own (`Picture.inModel`)", () => {
    // A line to "bb" after a loop, which is taken out before the layout sees the graph: the layout refuses it as the
    // line it counts first, with the id nearest "bb" offered, where the model counts it second.
    const refused = Problem.make({
      code: "missing-node",
      path: "edges[0].to",
      what: `No node has the id "bb"`,
      why: "A line must join two nodes",
      fix: `Use "b"`,
      change: Problem.set("edges[0].to", "b")
    })
    const afterLoop = (list: string, index: number): Mark.Of | undefined => (list === "edges" ? ["edges", index + 1] : undefined)
    expect(Pictures.inModel(refused, afterLoop)).toEqual({ ...refused, path: "edges[1].to", change: Problem.set("edges[1].to", "b") })
    // A line the type made from a part of a list of its own, as a class diagram's relation, has fields of its own, so
    // the problem is at that part, and its change, in the graph's terms, goes.
    const fromRelations = (list: string, index: number): Mark.Of | undefined => (list === "edges" ? ["relations", index + 1] : undefined)
    const { change: _change, ...unchanged } = refused
    expect(Pictures.inModel(refused, fromRelations)).toEqual({ ...unchanged, path: "relations[1]" })
    // A part the type doesn't place stays where the graph has it.
    expect(Pictures.inModel(refused, () => undefined)).toEqual(refused)
  })

  it("adds nothing to what its type's own check refuses, and nothing for a graph the layout places", () => {
    // A relation to "bb", which no class has, from a class whose id the first note's is: the layout refuses both
    // the note's id and the line, and the class diagram's own check the line alone.
    const made = Class.make({ title: "Its title", classes: { note0: {}, bb: {} }, notes: [{ text: "hello" }], relations: [{ from: "note0", to: "bb" }] })
    const astrayClass: Class.Model = { ...made, classes: made.classes.filter((box) => box.id !== "bb") }
    expect(found(Class.type.check(astrayClass))).toEqual([["missing-class", "error", "relations[0].to"]])
    // A warning of the type's own keeps no layout's problem back, and stays beside it: a state's direction where it
    // holds no states, and a state with the id the layout gives the first one's note.
    const warned = State.make({ states: { a: { note: { text: "Paid", position: "right" } }, "a-note": { direction: "LR" } } })
    expect(found(State.type.check(warned))).toEqual([["direction-unused", "warning", "states[1].direction"], ["duplicate-id", "error", "states[0].note"]])
    // Drawn against its check, it is the empty picture every type gives, under its title.
    expect(Class.type.draw(astrayClass)).toEqual({ title: "Its title", width: 0, height: 0, marks: [] })
    const sound = Class.make({ classes: { a: {}, b: {} }, relations: [{ from: "a", to: "b" }] })
    expect(Class.type.check(sound)).toEqual([])
    expect(Class.type.draw(sound).marks.filter((mark) => mark.role === "node").map((mark) => mark.id)).toEqual(["node:a", "node:b"])
  })

  it("refuses a class diagram whose note has a class's id, where it drew as nothing", () => {
    // Class.make numbers its notes note0, note1 and so on, so a class called note0 shares the first note's id.
    const model = Class.make({ classes: { note0: {} }, notes: [{ text: "hello" }] })
    expect(found(Class.type.check(model))).toEqual([["duplicate-id", "error", "notes[0]"]])
    expect(Result.isFailure(Type.render(Class.type, model))).toBe(true)
  })
})

/** Each type that draws a line's words in the shared pill, with its smallest diagram of a line from A to B that says "i". */
const LABELLED: ReadonlyArray<readonly [type: string, text: string]> = [
  ["block", "block\n  A space:2 B\n  A-- \"i\" -->B\n"],
  ["c4", "C4Context\n  Person(A, \"A\")\n  System(B, \"B\")\n  Rel(A, B, \"i\")\n"],
  ["class", "classDiagram\n  class A\n  class B\n  A --> B : i\n"],
  ["er", "erDiagram\n  A ||--o{ B : i\n"],
  ["flowchart", "flowchart LR\n  A -->|i| B\n"],
  ["state", "stateDiagram-v2\n  A --> B : i\n"],
  ["swimlane", "swimlane-beta LR\n  subgraph One\n    A[A]\n  end\n  subgraph Two\n    B[B]\n  end\n  A -->|i| B\n"],
  ["usecase", "usecase-beta\nactor A\nB(\"B\")\nA -- \"i\" --> B\n"]
]

describe("a card a page measured", () => {
  // Each type that draws its nodes as cards takes the least size a page measured each card at, by its mark's id. Block
  // and agentflow don't yet: either would go over its entry's budget in bytes (block 68,714 of 68,684, agentflow
  // 68,338 of 68,231).
  it.each(LABELLED.filter(([type]) => type !== "block"))("%s draws node A's box at least as tall as its card measured", (name, text) => {
    const { type, model } = Result.getOrThrow(renderMermaid(text))
    const height = (picture: Mark.Picture): number => boxOf(picture, "node:A").height
    expect(height(type.draw(model))).toBeLessThan(150)
    expect(height(type.draw(model, { sizes: { "node:A": { height: 150 } } }))).toBeGreaterThanOrEqual(150)
    // Another card measured taller leaves A as it was, but in C4, which keeps a row's boxes even.
    expect(height(type.draw(model, { sizes: { "node:B": { height: 150 } } }))).toBe(name === "c4" ? 150 : height(type.draw(model)))
  })
})

describe("a line's words of one narrow letter", () => {
  // The letter is 3.36 pixels wide at 12 and the pill pads it by 18, which is 21.36: under the 24 a finger presses.
  it.each(LABELLED)("%s draws them in a pill 24 pixels across and down, the least a finger presses", (_, text) => {
    const picture = drawn(text)
    const pill = boxOf(picture, "edge:A>B:label")
    expect({ width: pill.width, height: pill.height }).toEqual({ width: 24, height: 24 })
    expect(Pictures.problems(picture).filter((problem) => problem.code === "target-size")).toEqual([])
  })

  it("a flowchart draws two such lines of words in a pill as wide, and taller", () => {
    const pill = boxOf(drawn("flowchart LR\n  A -->|\"i<br>i\"| B\n"), "edge:A>B:label")
    expect(pill.width).toBe(24)
    expect(pill.height).toBeGreaterThan(24)
  })

  it("a flowchart draws two lines of longer words in a pill as wide as the words and its padding", () => {
    // Chrome draws "owns" 30 pixels wide, and the pill pads it by 18.
    const pill = boxOf(drawn("flowchart LR\n  A -->|\"owns<br>owns\"| B\n"), "edge:A>B:label")
    expect(Math.abs(pill.width - 48)).toBeLessThan(3)
  })
})
