/**
 * What a type's words are written with (src/internal/text/Prose.ts): one title, the diagram's own where it says
 * something in words and the type's name where it doesn't, each type reading its title and its accessible title in
 * its own order, one way to write a number, and a chart's description written whole, from its heading down. Held
 * through each type's `title`, its description and its marks' titles, as a picture and a reader take them.
 */
import { describe, expect, it } from "@effect/vitest"
import { Result } from "effect"
import type { Picture } from "effect-diagram"
import { XyChart } from "effect-diagram/types"
import { corpus } from "./harness.ts"
import { grammarOf } from "./reading.ts"

/** The first of a type's documented examples it reads, with its type, and with no accessible title. */
const first = (file: string, grammar: string) => {
  const read = corpus(file).map((text) => grammarOf(grammar).decode(text)).find(Result.isSuccess)
  if (read === undefined) throw new Error(`No example of ${file} is read`)
  const { accTitle: _accTitle, ...model } = read.success as Readonly<Record<string, unknown>>
  return { type: grammarOf(grammar).type, model }
}

describe("a type's title", () => {
  it.each<readonly [file: string, name: string, grammar: string]>([
    ["agentflow", "Agent flow", "agentflow"],
    ["architecture", "Architecture diagram", "architecture"],
    ["block", "Block diagram", "block"],
    ["c4", "C4 system context diagram", "c4"],
    ["class", "Class diagram", "class"],
    ["cynefin", "Cynefin framework", "cynefin"],
    ["er", "Entity-relationship diagram", "er"],
    ["flowchart", "Flowchart", "flowchart"],
    ["git", "Git graph", "gitGraph"],
    ["info", "Info", "info"],
    ["kanban", "Kanban board", "kanban"],
    ["mindmap", "Mind map", "mindmap"],
    ["packet", "Packet", "packet"],
    ["pie", "Pie chart", "pie"],
    ["quadrant", "Quadrant chart", "quadrantChart"],
    ["radar", "Radar chart", "radar"],
    ["requirement", "Requirement diagram", "requirement"],
    ["sankey", "Sankey diagram", "sankey"],
    ["sequence", "Sequence diagram", "sequence"],
    ["state", "State diagram", "state"],
    ["swimlane", "Swimlane diagram", "swimlane"],
    ["treemap", "Treemap", "treemap"],
    ["usecase", "Use case diagram", "usecase"],
    ["venn", "Venn diagram", "venn"],
    ["wardley", "Wardley map", "wardley"],
    ["xychart", "Chart", "xychart"]
  ])("titles %s by its own title, its codes and breaks read, and by '%s' where that says nothing in words", (file, name, grammar) => {
    const { type, model } = first(file, grammar)
    const titled = (title: string): string => type.title({ ...model, title })
    expect(["", "  ", "fa:fa-box", "Ship #amp; pay", "Ship<br>pay", "Ship it"].map(titled)).toEqual([name, name, name, "Ship & pay", "Ship\npay", "Ship it"])
  })

  it.each<readonly [file: string, name: string, grammar: string, accessible: "first" | "second"]>([
    ["pie", "Pie chart", "pie", "first"],
    ["quadrant", "Quadrant chart", "quadrantChart", "first"],
    ["radar", "Radar chart", "radar", "first"],
    ["treemap", "Treemap", "treemap", "first"],
    ["xychart", "Chart", "xychart", "first"],
    ["cynefin", "Cynefin framework", "cynefin", "second"],
    ["gantt", "Gantt chart", "gantt", "second"],
    ["info", "Info", "info", "second"],
    ["wardley", "Wardley map", "wardley", "second"]
  ])("titles %s by its accessible title where its own says nothing, and by '%s' where neither says anything", (file, name, grammar, accessible) => {
    const { type, model } = first(file, grammar)
    const titled = (title: string, accTitle: string): string => type.title({ ...model, title, accTitle })
    expect([titled("Its own", "Read aloud"), titled("", "Read aloud"), titled("fa:fa-box", "Read #amp; aloud"), titled("Its own", " "), titled(" ", "")]).toEqual([
      accessible === "first" ? "Read aloud" : "Its own",
      "Read aloud",
      "Read & aloud",
      "Its own",
      name
    ])
  })
})

/** A type's diagram read from Mermaid, its picture and its words. */
const said = (grammar: string, text: string) => {
  const { type } = grammarOf(grammar)
  const model = Result.getOrThrow(grammarOf(grammar).decode(text))
  return { picture: type.draw(model), words: type.describe(model) }
}

/** The titles of a picture's marks of a role, in order. */
const titles = (picture: Picture.Picture, role: string): ReadonlyArray<string | undefined> => picture.marks.filter((mark) => mark.role === role).map((mark) => mark.title)

describe("a number written for a reader", () => {
  it("has at most two digits after the point and no zeros after its last, as a pie, a quadrant chart and a Sankey diagram write their values", () => {
    const pie = said("pie", 'pie showData\n  "Dogs" : 386.5\n  "Fish" : 0.5\n  "Cats" : 613\n  "None" : 0\n')
    expect(pie.words).toContain("A pie chart of 4 slices, 1000 in all.")
    expect(pie.words).toContain("| Dogs | 386.5 | 39% |\n| Fish | 0.5 | <1% |\n| Cats | 613 | 61% |\n| None | 0 | 0% |")
    expect(titles(pie.picture, "slice")).toEqual(["Dogs: 386.5 (39%)", "Fish: 0.5 (<1%)", "Cats: 613 (61%)"])
    const quadrant = said("quadrantChart", "quadrantChart\n  A: [0.125, 1]\n  B: [0.5, 0.333333]\n  C: [0, 0.07]\n")
    expect(quadrant.words).toContain("| A | 0.13 | 1 |")
    expect(quadrant.words).toContain("| B | 0.5 | 0.33 |")
    expect(quadrant.words).toContain("| C | 0 | 0.07 |")
    expect(titles(quadrant.picture, "point")).toEqual(["A: 0.13, 1", "B: 0.5, 0.33", "C: 0, 0.07"])
    const sankey = said("sankey", "sankey\n\nA,B,2.5\nA,C,1234.5678\n")
    expect(sankey.words).toContain("| A | B | 2.5 |\n| A | C | 1234.57 |")
  })

  it("has six digits after the point on an xy chart, and a negative one its sign", () => {
    const chart = said("xychart", "xychart\n  x-axis [a, b, c, d]\n  bar [-2.5, 3, 1.23456789, 1000000]\n")
    expect(chart.words).toContain("| a | -2.5 |\n| b | 3 |\n| c | 1.234568 |\n| d | 1000000 |")
    expect(titles(chart.picture, "bar")).toEqual(["Bar, a: -2.5", "Bar, b: 3", "Bar, c: 1.234568", "Bar, d: 1000000"])
  })

  it("is whole and a percentage where a Wardley map places a part on its scales from 0 to 100", () => {
    const { type, model } = first("wardley", "wardley")
    const map = model as Readonly<{ nodes: ReadonlyArray<Readonly<Record<string, unknown>>>; trends: ReadonlyArray<Readonly<Record<string, unknown>>> }>
    const placed = {
      ...map,
      nodes: map.nodes.map((node, index) => (index === 0 ? { ...node, visibility: 33.5, evolution: 0.4 } : node)),
      trends: map.trends.map((trend, index) => (index === 0 ? { ...trend, evolution: 99.5 } : trend))
    }
    const words = type.describe(placed)
    expect(words).toContain("- Business: visibility 34%, evolution 0%; an anchor")
    expect(words).toContain("- Kettle is evolving towards 100%.")
    expect(titles(type.draw(placed), "target")[0]).toBe("Kettle evolves to 100%")
  })
})

describe("a chart's description, written whole", () => {
  const about = "accDescr: Read #amp; aloud"

  it("is its heading, its accessible description with its codes read and its summary, each a paragraph, and then its table", () => {
    expect(said("pie", `pie title Pets\n  ${about}\n  "Dogs" : 3\n  "Cats" : 1\n`).words.split("\n")).toEqual([
      "# Pets",
      "",
      "Read & aloud",
      "",
      "A pie chart of 2 slices, 4 in all.",
      "",
      "| Slice | Value | Share |",
      "| --- | --- | --- |",
      "| Dogs | 3 | 75% |",
      "| Cats | 1 | 25% |"
    ])
    expect(said("radar", `radar-beta\n  ${about}\n  axis a, b, c\n  curve x{1, 2, 3}\n`).words.split("\n")).toEqual([
      "# Radar chart",
      "",
      "Read & aloud",
      "",
      "A radar chart of 1 curve on 3 axes, scaled from 0 at the middle to 3 at the edge.",
      "",
      "|  | x |",
      "| --- | --- |",
      "| a | 1 |",
      "| b | 2 |",
      "| c | 3 |"
    ])
  })

  it("ends with its last paragraph and a line break where it has nothing to list, and leaves out a blank accessible description", () => {
    expect(said("pie", "pie title Pets\n").words).toBe("# Pets\n\nA pie chart of 0 slices, none with a value.\n")
    expect(XyChart.type.describe({ series: [], accDescr: " " })).toBe("# Chart\n\nA chart of 0 bar series and 0 line series.\n")
    expect(said("quadrantChart", "quadrantChart\n  quadrant-1 Do\n").words).toBe("# Quadrant chart\n\nA quadrant chart of 0 points.\n\n| Quadrant | Name |\n| --- | --- |\n| Top right | Do |\n")
  })

  it("puts a blank line between its tables and lists, and none after the last", () => {
    const chart = said("xychart", 'xychart\n  x-axis [a, b]\n  line [1, 2]\n')
    expect(chart.words.endsWith("| b | 2 |")).toBe(true)
    const named = XyChart.type.describe({ xAxis: { categories: ["a", "b"] }, series: [{ kind: "line", values: [1, 2], labels: ["low", ""] }] })
    expect(named.split("\n").slice(-3)).toEqual(["| b | 2 |", "", "Points named: low: 1."])
    const quadrant = said("quadrantChart", "quadrantChart\n  quadrant-1 Do\n  A: [0.75, 0.75]\n").words.split("\n")
    expect(quadrant.slice(4)).toEqual(["| Quadrant | Name |", "| --- | --- |", "| Top right | Do |", "", "| Point | Across | Up | Quadrant |", "| --- | --- | --- | --- |", "| A | 0.75 | 0.75 | top right |"])
  })
})
