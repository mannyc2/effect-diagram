/**
 * A drawing keeps to the room it is given. `room` is the width a page has for the drawing, such as a phone's
 * 360 pixels, and `Type.At` says a type that can draw narrower does. So every documented example is
 * drawn in a room of 360. Its picture is no wider than the room, holds every mark it draws, and sets no words
 * over other words to get there.
 *
 * `test/corpus/drawn.json` holds the drawings at their default width, with no room given. This holds the
 * narrow ones to their width, not to how they look.
 */
import { describe, expect, it } from "@effect/vitest"
import { Option, Result } from "effect"
import { readdirSync } from "node:fs"
import { Mark, Picture, Type } from "effect-diagram"
import { Board } from "effect-diagram/board"
import { Where } from "effect-diagram/examples"
import { Flowchart } from "effect-diagram/types"
import { corpus, ladder } from "./harness.ts"
import { counterfeit, lanes, ship } from "./guide.ts"
import { readMermaid, renderMermaid } from "./reading.ts"

const ROOM = 360

/** kace's own flowcharts: the record drawing, and the guide's counterfeit labels, lanes and shipping. */
const KACE = { everyRecord: Where.everyRecord, counterfeit, lanes, ship } as const

/** The eight steps of apps/sketches/diagram-docs/examples/fit.ts. */
const EIGHT = "flowchart LR\n  a[Write the label] --> b[Weigh the box] --> c[Pay the postage] --> d[Print the label]\n  d --> e[Drop it off] --> f[Scan at the hub] --> g[Out for delivery] --> h[Delivered]"

const ENDING = "-docs.json"

/** The corpus's files, each named for the type its examples are of. */
const names = readdirSync(new URL("./corpus/", import.meta.url))
  .filter((name) => name.endsWith(ENDING))
  .map((name) => name.slice(0, -ENDING.length))
  .sort()

/**
 * The examples still drawn wider than the room, by the corpus file they are in. A list here only gets shorter.
 *
 * Six types take no room at all, and a graph of theirs is as wide as its layout: agentflow, block, class, er,
 * requirement and usecase. A git graph turned to run down the page still sets its branches side by
 * side, each under its name, and a sequence diagram its participants. A gantt chart whose author gave it no
 * padding on the right hangs its last date over the plot's end. A packet keeps each bit 14 pixels wide at
 * least, and a row of 32 passes the room. A wardley map takes what hangs over off its plot three times at
 * most, and is a pixel or three over after the third.
 */
const WIDER: Readonly<Record<string, ReadonlyArray<number>>> = {
  agentflow: [1, 2, 3, 4, 6, 8, 9, 11],
  block: [0, 5, 15, 17, 19, 21, 22, 26],
  class: [0, 11, 12, 19, 20, 21, 22, 27, 28, 31],
  er: [8, 11, 13, 14, 19, 21],
  gantt: [10],
  git: [8, 9, 10, 11, 12, 14, 22, 23, 24, 25, 26],
  packet: [1, 3],
  requirement: [1, 2, 4, 5, 6, 7, 8],
  sequence: [16, 31, 35],
  usecase: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23],
  wardley: [0, 7, 16]
}

/**
 * The examples whose drawing in the room sets a mark outside the picture, by the corpus file they are in: a
 * flowchart's rail, which a room of 360 draws, bends its line at a turn past the picture's edge. A list here only
 * gets shorter.
 */
const OFF: Readonly<Record<string, ReadonlyArray<number>>> = {
  flowchart: [82, 97, 99, 100, 102, 109]
}

/**
 * The examples whose narrow drawing sets words over other words where the wide one doesn't. A quadrant chart's
 * and a wardley map's points are named where they fall, and a sankey chart's bands where they end, however
 * close two come. A cynefin diagram names a move at the middle of its line, which narrow quarters leave no
 * room beside. A list here only gets shorter.
 */
const OVER: Readonly<Record<string, ReadonlyArray<number>>> = {
  cynefin: [1],
  quadrant: [2],
  sankey: [0],
  wardley: [10, 14, 18]
}

type Drawn = Readonly<{ index: number; narrow: Mark.Picture; wide: () => Mark.Picture }>

/** Each example of a corpus file drawn in a room, with its place in the file. An example the library doesn't read is left out. */
const drawn = (name: string, room = ROOM): ReadonlyArray<Drawn> =>
  corpus(name).flatMap((text, index): ReadonlyArray<Drawn> => {
    const [entry] = readMermaid(text).entries
    if (entry === undefined) return []
    const { type, model } = entry
    return [{ index, narrow: type.draw(model, { room }), wide: () => type.draw(model, {}) }]
  })

const count = (picture: Mark.Picture, code: string): number => Picture.problems(picture).filter((found) => found.code === code).length

/** The examples of a corpus file whose narrow drawing sets words over other words where its wide one doesn't. */
const over = (examples: ReadonlyArray<Drawn>): ReadonlyArray<number> =>
  examples.flatMap(({ index, narrow, wide }) => {
    const now = count(narrow, "words-overlap")
    return now > 0 && now > count(wide(), "words-overlap") ? [index] : []
  })

/** Every word a picture draws, in order of spelling: its lines of words split at their spaces. */
const wordsOf = (picture: Mark.Picture): ReadonlyArray<string> =>
  picture.marks
    .flatMap((mark) => (mark.words === undefined ? [] : mark.words.lines.flatMap((line) => line.runs.map((run) => run.text).join("").split(/\s+/))))
    .filter((word) => word !== "")
    .sort()

describe("a drawing in a room of 360", () => {
  it.each(names)("%s draws each documented example no wider than the room", (name) => {
    expect(drawn(name).flatMap(({ index, narrow }) => (narrow.width > ROOM ? [`${index}: ${narrow.width} wide`] : []))).toEqual(
      (WIDER[name] ?? []).map((index) => expect.stringMatching(new RegExp(`^${index}: `)))
    )
  })

  it.each(names)("%s keeps every mark on the picture", (name) => {
    const off = drawn(name).flatMap(({ index, narrow }) => Picture.problems(narrow).flatMap((found) => (found.code === "off-picture" ? [`${index}: ${found.what}`] : [])))
    expect(off).toEqual((OFF[name] ?? []).map((index) => expect.stringMatching(new RegExp(`^${index}: `))))
  })

  it.each(names)("%s sets no words over other words that the wide drawing keeps apart", (name) => {
    expect(over(drawn(name))).toEqual(OVER[name] ?? [])
  })
})

/**
 * Three types shrink a drawing to its room: a cynefin diagram's quarters, a radar chart's rim and a venn
 * diagram's circles. Each gives up only the width its room lacks, and stops at a least size. A room can be
 * narrower than that: a page asks for a drawing in a room of 5, and gets one wider than its room that is
 * still read.
 */
describe.each(["cynefin", "radar", "venn"])("%s, which shrinks its drawing to its room", (name) => {
  it("draws each example that is wider with no room exactly as wide as a room of 360", () => {
    for (const { index, narrow, wide } of drawn(name)) expect(narrow.width, `${name} ${index}`).toBe(Math.min(ROOM, wide().width))
  })

  it("is no wider than its room in any room from 344 to 440", () => {
    const wider: Array<string> = []
    for (let room = 344; room <= 440; room++) {
      for (const { index, narrow } of drawn(name, room)) if (narrow.width > room) wider.push(`${index} in ${room}: ${narrow.width} wide`)
    }
    expect(wider).toEqual([])
  })

  it("draws as it does with no room in a room of 2000, more than it needs", () => {
    for (const { index, narrow, wide } of drawn(name, 2000)) expect(narrow, `${name} ${index}`).toEqual(wide())
  })

  describe("in a room of 5, narrower than it can be drawn", () => {
    const examples = drawn(name, 5)

    it("breaks no word in two", () => {
      for (const { index, narrow, wide } of examples) expect(wordsOf(narrow), `${name} ${index}`).toEqual(wordsOf(wide()))
    })

    it("keeps every mark on the picture, at a place that is a number", () => {
      const found = examples.flatMap(({ index, narrow }) =>
        Picture.problems(narrow).flatMap((problem) => (problem.code === "off-picture" || problem.code === "not-a-number" ? [`${index}: ${problem.what}`] : []))
      )
      expect(found).toEqual([])
    })

    it("sets no words over other words that the wide drawing keeps apart", () => {
      expect(over(examples)).toEqual(OVER[name] ?? [])
    })
  })
})

/**
 * A flowchart's forms with its rail left out are the ladder a board took before them (test/harness.ts, `ladder`):
 * across, in rows, down, and down with its words wrapped narrower, so `--room`, MCP's `room` and a still draw it in
 * each as a board that scrolls does.
 */
describe("a flowchart in a room, in the forms the ladder had", () => {
  const flowchart = (text: string): Flowchart.Model => Result.getOrThrow(renderMermaid(text)).model as Flowchart.Model
  const at = (diagram: Flowchart.Model, room?: number): Mark.Picture => Flowchart.type.draw(diagram, { ...(room === undefined ? {} : { room }), forms: ladder(diagram) })
  const ids = (picture: Mark.Picture): ReadonlyArray<string> => picture.marks.map((mark) => mark.id).sort()
  const examples = corpus("flowchart").map(flowchart)

  it("draws one written to run across that fits its room as it draws with no room", () => {
    const across = examples.filter((diagram) => {
      const layout = diagram.layout
      return (layout === undefined || (layout.type === "flow" && (layout.direction ?? "right") === "right")) && at(diagram).width <= 2000
    })
    expect(across.length).toBeGreaterThan(40)
    for (const diagram of across) expect(at(diagram, 2000), diagram.title).toEqual(at(diagram))
  })

  it("runs a flow across, in rows, wherever its rows fit the room, as the board draws it, and down only where they don't", () => {
    // The eight steps of apps/sketches/diagram-docs/examples/fit.ts: 1,413 pixels in one row, 763 in two rows of four,
    // 584 in rows of three. The ladder refused rows in any room under 928 pixels, what three of the widest boxes a
    // flowchart draws (236 pixels) take with their gaps, margins and turns, though these boxes are narrower, so it drew
    // the flow down at 900.
    const chain = flowchart(
      "flowchart LR\n  a[Write the label] --> b[Weigh the box] --> c[Pay the postage] --> d[Print the label]\n  d --> e[Drop it off] --> f[Scan at the hub] --> g[Out for delivery] --> h[Delivered]"
    )
    const bounds = (picture: Mark.Picture, id: string): Mark.Box => {
      const found = picture.marks.find((mark) => mark.id === id)
      return found === undefined ? { x: NaN, y: NaN, width: NaN, height: NaN } : Mark.bounds(found)
    }
    const runsAcross = (picture: Mark.Picture): boolean => bounds(picture, "node:b").x >= bounds(picture, "node:a").x + bounds(picture, "node:a").width
    const runsDown = (picture: Mark.Picture): boolean => bounds(picture, "node:b").y >= bounds(picture, "node:a").y + bounds(picture, "node:a").height
    expect(at(chain, at(chain).width)).toEqual(at(chain))
    const rows = Result.getOrThrow(Type.render(Flowchart.type, chain, { room: 900 }))
    expect(rows.width).toBeLessThanOrEqual(900)
    expect(runsAcross(rows)).toBe(true)
    // The board draws its type's drawing for its room, so it runs the flow the same way.
    const board: Board.Of<Flowchart.Model> = { type: Flowchart.type, state: chain }
    const [measured] = Board.update(Board.init({ id: "fit" }), { _tag: "Measured", width: 900, sizes: {} }, board)
    expect(Board.drawn(measured, board)).toEqual(rows)
    // Where no row of three fits, the flow runs down.
    expect(runsDown(at(chain, 390))).toBe(true)
  })

  it("keeps every mark of each documented example in a room of 360, each on the picture", () => {
    for (const [index, diagram] of examples.entries()) {
      expect(ids(at(diagram, 360)), String(index)).toEqual(ids(at(diagram)))
      expect(Picture.problems(at(diagram, 360)).filter((found) => found.code === "off-picture"), String(index)).toEqual([])
    }
  })

  it("splits no word to narrow a box", () => {
    // In a room too narrow for it, a box narrows to its widest word, at a node label's size and weight, and no further:
    // it is as wide as the box that word draws alone with no room given.
    const box = (label: string, room?: number): number => {
      const found = at(flowchart(`flowchart TD\n  a[${label}]`), room).marks.find((mark) => mark.id === "node:a")
      return found === undefined ? Number.NaN : Mark.bounds(found).width
    }
    expect(box("Internationalization company offices us", 5)).toBe(box("Internationalization"))
    const ties = flowchart("flowchart TD\n  a[Faheem Akram] --> b[A cloud hosting company] --> c[LabelsBank.com] --> d[labelsbank.com]\n  a --> e[Crypto exchange wallet]\n  a --> f[Pakistan bank account]\n  a --> c")
    expect(at(ties, 576).width).toBeLessThanOrEqual(576)
    expect(wordsOf(at(ties, 576))).toEqual(wordsOf(at(ties)))
    for (const [index, diagram] of examples.entries()) expect(wordsOf(at(diagram, 360)), String(index)).toEqual(wordsOf(at(diagram)))
  })

  it("draws a loop, and a line that ends on a group, in a narrow room", () => {
    const grouped = flowchart("flowchart LR\n  subgraph g[Group]\n    a[Alpha] --> b[Beta]\n  end\n  start[Start] --> g\n  c --> c\n  b --> c[Gamma] --> d[Delta] --> e[Epsilon]")
    const narrow = at(grouped, 390)
    expect(at(grouped).width).toBeGreaterThan(390)
    expect(narrow.width).toBeLessThanOrEqual(390)
    expect(ids(narrow)).toEqual(ids(at(grouped)))
    expect(ids(narrow)).toEqual(expect.arrayContaining(["edge:c>c", "edge:start>g", "frame:g"]))
    expect(Picture.problems(narrow)).toEqual([])
  })

  it("narrows a box by wrapping its words, where neither way fits", () => {
    // Three ways out of Start that meet at End: 784 wide down and 513 across, so a room of 500 takes neither.
    const ways = flowchart(
      "flowchart TD\n  a[Start] --> b[A box whose words run long] --> e[End]\n  a --> c[Another box whose words run long] --> e\n  a --> d[A third box whose words run long] --> e"
    )
    const lines = (picture: Mark.Picture): number => picture.marks.find((mark) => mark.id === "node:b:label")?.words?.lines.length ?? 0
    expect(at(ways, 500).width).toBeLessThanOrEqual(500)
    expect(lines(at(ways))).toBe(1)
    expect(lines(at(ways, 500))).toBe(2)
  })

  it("keeps one written right to left running left, and one written bottom to top running up", () => {
    const chain = (direction: string): Flowchart.Model =>
      flowchart(`flowchart ${direction}\n${Array.from({ length: 9 }, (_, index) => `  n${index}[Step ${index}] --> n${index + 1}[Step ${index + 1}]`).join("\n")}`)
    const box = (picture: Mark.Picture, id: string) => {
      const found = picture.marks.find((mark) => mark.id === id)
      return found === undefined ? { x: NaN, y: NaN } : Mark.bounds(found)
    }
    const left = at(chain("RL"), 1200)
    expect(left.width).toBeLessThanOrEqual(1200)
    expect(box(left, "node:n0").x).toBeGreaterThan(box(left, "node:n1").x)
    const up = at(chain("BT"), 390)
    expect(box(up, "node:n0").y).toBeGreaterThan(box(up, "node:n1").y)
  })
})

/**
 * A still in a room is what a page's still board draws there, by one rule (`Type.still`): the type's drawing in
 * the form that room takes, a flowchart's rail under 600 and wherever no drawing fits the room, with every way of a
 * fork drawn. `Type.render` and `Type.checked` draw by it, and so do the command line's `draw --room` and MCP's
 * `look`, `draw` and `marks`, which draw through `Type.checked`.
 */
describe("a still in a room, which is what a still board draws there", () => {
  const ROOMS = [1200, 700, 600, 599, 390] as const
  const onStill = (diagram: Flowchart.Model, room: number): Mark.Picture =>
    Board.drawn({ ...Board.init({ id: "still" }), width: Option.some(room) }, { type: Flowchart.type, state: diagram })
  const still = (diagram: Flowchart.Model, room: number): Mark.Picture => Result.getOrThrow(Type.render(Flowchart.type, diagram, { room }))
  const isRail = (picture: Mark.Picture): boolean => picture.marks.some((mark) => mark.role === "rail")

  it("is a still board's drawing in each room, for each of Mermaid's documented flowcharts and kace's own", () => {
    const flowcharts = corpus("flowchart").flatMap((text) => {
      const read = renderMermaid(text)
      return Result.isSuccess(read) && read.success.type.name === "flowchart" ? [read.success.model as Flowchart.Model] : []
    })
    const rails: Array<string> = []
    for (const [name, diagram] of [...flowcharts.map((each, index) => [String(index), each] as const), ...Object.entries(KACE)]) {
      for (const room of ROOMS) {
        const drawn = still(diagram, room)
        expect(drawn, `${name} in ${room}`).toEqual(onStill(diagram, room))
        if (isRail(drawn)) rails.push(`${name} in ${room}`)
      }
    }
    // A still drew no rail before. Now it draws the board's, in rooms under 600 pixels and none in a room of 1,200.
    expect([" in 599", " in 390"].map((room) => rails.some((each) => each.endsWith(room)))).toEqual([true, true])
    expect(rails.filter((each) => each.endsWith(" in 1200"))).toEqual([])
  })

  it("draws the eight steps on their rail in a phone's room, and every way of a fork, as no reader picks one", () => {
    const chain = Result.getOrThrow(renderMermaid(EIGHT)).model as Flowchart.Model
    expect(isRail(still(chain, 390))).toBe(true)
    expect(isRail(still(chain, 900))).toBe(false)
    const fork = Result.getOrThrow(renderMermaid("flowchart TD\n  a[Weigh it] --> b{Fits?}\n  b -->|yes| c[Pay online]\n  b -->|no| d[Pay at the counter]\n  c --> e[Ship]\n  d --> e\n")).model as Flowchart.Model
    const stops = still(fork, 390).marks.filter((mark) => mark.role === "stop").map((mark) => mark.id)
    expect(stops).toEqual(expect.arrayContaining(["node:c", "node:d"]))
  })

  it("draws a rail where the drawing is wider than its room, though the room is wider than a phone's, and keeps a drawing that fits where its rail would leap", () => {
    // The record drawing's columns are 1,040 pixels across in any room.
    expect(isRail(still(KACE.everyRecord, 700))).toBe(true)
    expect(isRail(still(KACE.everyRecord, 1200))).toBe(false)
    // The counterfeit guide's rail names a stop drawn elsewhere, so its drawing, 373 pixels across, stays in a phone's room.
    expect(isRail(still(KACE.counterfeit, 390))).toBe(false)
  })
})
