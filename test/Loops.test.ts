/**
 * A line from a part back to itself in a flowchart and a block diagram, written as Mermaid writes one. No layout
 * runs it: the type takes it out before its layout and draws it after as a loop on one side of its part, at the
 * index its edge has. Each test reads the drawing it makes, mark by mark, rather than the problems it reports.
 */
import { describe, expect, it } from "@effect/vitest"
import { Result } from "effect"
import { Mark, Type } from "effect-diagram"
import { Mermaid } from "effect-diagram/mermaid"
import { TestPicture } from "effect-diagram/testing"
import { Block, Flowchart } from "effect-diagram/types"
import { readMermaid, renderMermaid } from "./reading.ts"

/**
 * What the type its first line names says is wrong with the text, check and drawing both, as `severity code path`;
 * the test fails with what kept the text from being read where it isn't.
 */
const problemsOf = (text: string): ReadonlyArray<string> => {
  const { entries: [entry], problems } = readMermaid(text)
  if (entry === undefined) throw new Error(`unread: ${problems.map((problem) => problem.what).join("; ")}`)
  return Type.problems(entry.type, entry.model).map((problem) => `${problem.severity} ${problem.code} ${problem.path}`)
}

/** The text's drawing, as a host page draws what its readers type; the test fails with the problems where it draws none. */
const drawn = (text: string): Mark.Picture => Result.getOrThrow(renderMermaid(text)).picture

const boxOf = (picture: Mark.Picture, id: string): Mark.Box => {
  const mark = picture.marks.find((each) => each.id === id)
  if (mark === undefined) throw new Error(`no mark ${id}`)
  return Mark.bounds(mark)
}

/** Whether two boxes overlap or meet at an edge: a loop that meets the next box reads as a line to it. */
const touches = (a: Mark.Box, b: Mark.Box): boolean => a.x <= b.x + b.width && b.x <= a.x + a.width && a.y <= b.y + b.height && b.y <= a.y + a.height

/** Each mark as what a reader sees of it: its id, role, the part it's of, and its box to a hundredth. */
const seen = (marks: ReadonlyArray<Mark.Mark>) =>
  marks.map((mark) => {
    const box = Mark.bounds(mark)
    return [mark.id, mark.role, mark.of.join("."), [box.x, box.y, box.width, box.height].map((value) => Math.round(value * 100) / 100).join(" ")]
  })

/**
 * The marks of the loop's own edge, and every other, with each other line's index as the diagram without the loop
 * would give it: in the list of the model the loop's marks name, a flowchart's edges or a block diagram's links.
 */
const apart = (picture: Mark.Picture, loop: string, at: number) => {
  const own = picture.marks.filter((mark) => mark.id === loop || mark.id.startsWith(`${loop}:`))
  const list = own[0]?.of[0]
  if (list === undefined) throw new Error(`no mark ${loop}`)
  const rest = picture.marks.filter((mark) => !own.includes(mark)).map((mark) =>
    mark.of[0] === list && typeof mark.of[1] === "number" && mark.of[1] > at ? { ...mark, of: [list, mark.of[1] - 1, ...mark.of.slice(2)] } : mark
  )
  return { own, rest }
}

// Room enough between boxes side by side for any loop here, so the drawings with and without one share their gap.
const SPACED = "---\nconfig:\n  flowchart:\n    nodeSpacing: 80\n---\n"
const LINES = ["A --> B", "A --> C", "B --> D"]
// The boxes are named first, so a loop written before the lines that name them leaves them in the same order.
const flow = (lines: ReadonlyArray<string>): string => `${SPACED}flowchart LR\n  A\n  B\n  C\n  D\n${lines.map((line) => `  ${line}\n`).join("")}`

describe("a flowchart's loop", () => {
  it("is no problem: the type's check and its drawing's find nothing in a box with a line back to itself", () => {
    expect(problemsOf("flowchart LR\n  A --> A\n  A --> B\n")).toEqual([])
    expect(problemsOf("flowchart TD\n  A --> B\n  B -->|again| B\n  B --> C\n")).toEqual([])
  })

  it.each([
    { where: "first", at: 0 },
    { where: "in the middle", at: 1 },
    { where: "last", at: 3 }
  ])("is one line more, written $where: every other mark is drawn as the flowchart without it draws it, each line's at its own index", ({ at }) => {
    const without = drawn(flow(LINES))
    const withLoop = drawn(flow([...LINES.slice(0, at), "B --> B", ...LINES.slice(at)]))
    const { own, rest } = apart(withLoop, "edge:B>B", at)
    expect(seen(rest)).toEqual(seen(without.marks))
    expect(own.map((mark) => [mark.role, mark.of.join(".")])).toEqual([["line", `edges.${at}`], ["arrow", `edges.${at}`]])
  })

  it.each([
    { direction: "LR", side: "under" },
    { direction: "RL", side: "under" },
    { direction: "TD", side: "right of" },
    { direction: "BT", side: "right of" }
  ])("in a flow written $direction, is $side its box, the side no line of the flow runs to, its words past the loop's middle", ({ direction, side }) => {
    const picture = drawn(`flowchart ${direction}\n  A --> B\n  B -->|again| B\n  B --> C\n`)
    const box = boxOf(picture, "node:B")
    const loop = boxOf(picture, "edge:B>B")
    const words = boxOf(picture, "edge:B>B:label")
    if (side === "under") {
      expect(loop.y).toBeGreaterThanOrEqual(box.y + box.height - 0.5)
      expect([loop.x >= box.x, loop.x + loop.width <= box.x + box.width + 1]).toEqual([true, true])
      expect(words.y).toBeGreaterThan(loop.y + loop.height / 2)
    } else {
      expect(loop.x).toBeGreaterThanOrEqual(box.x + box.width - 0.5)
      expect([loop.y >= box.y, loop.y + loop.height <= box.y + box.height + 1]).toEqual([true, true])
      expect(words.x).toBeGreaterThan(loop.x + loop.width / 2)
    }
  })

  it.each([
    { direction: "LR", on: "B" },
    { direction: "LR", on: "C" },
    { direction: "TD", on: "B" },
    { direction: "TD", on: "C" }
  ])("in a flow written $direction, leaves room between boxes side by side for a loop on $on and its words, so neither covers nor meets another box", ({ direction, on }) => {
    const text = `flowchart ${direction}\n  A --> B\n  A --> C\n  ${on} -->|try again| ${on}\n`
    const picture = drawn(text)
    const loop = [boxOf(picture, `edge:${on}>${on}`), boxOf(picture, `edge:${on}>${on}:label`)]
    const others = ["A", "B", "C"].filter((id) => id !== on).map((id) => boxOf(picture, `node:${id}`))
    expect(loop.flatMap((part) => others.filter((box) => touches(part, box)))).toEqual([])
    expect(problemsOf(text)).toEqual([])
  })

  it.each([
    ["a box taller than its own", "flowchart LR\n  A --> B[\"one<br>two<br>three\"]\n  A -->|try once more| A\n", ["node:B"]],
    ["a group's frame and the box in it", "flowchart LR\n  A --> g\n  subgraph g\n    direction TB\n    t --> b\n  end\n  A -->|try once more| A\n", ["frame:g", "node:t", "node:b"]]
  ])("under its box in a flow written across, keeps its words, which grow right, clear of the next step: %s", (_, text, next) => {
    const picture = drawn(text)
    const words = boxOf(picture, "edge:A>A:label")
    expect(next.filter((id) => touches(words, boxOf(picture, id)))).toEqual([])
    expect(problemsOf(text)).toEqual([])
  })

  it("beside its box in a flow written down, leaves the steps as far apart as they were, its words beside it and not along the flow", () => {
    const y = (text: string): number => boxOf(drawn(text), "node:B").y
    expect(y("flowchart TD\n  A --> B\n  B -->|try once more| B\n")).toBe(y("flowchart TD\n  A --> B\n"))
  })

  it("makes the drawing big enough for a loop and its words by its edge, where the layout left no room for them", () => {
    const text = "flowchart LR\n  A --> B\n  B -->|try once more| B\n"
    const picture = drawn(text)
    const words = boxOf(picture, "edge:B>B:label")
    expect(picture.height).toBeGreaterThanOrEqual(words.y + words.height)
    expect(picture.height).toBeGreaterThan(drawn("flowchart LR\n  A --> B\n").height)
    expect(problemsOf(text)).toEqual([])
  })

  it("draws a loop on a group on the group's frame, under it", () => {
    const picture = drawn("flowchart LR\n  subgraph g [Group]\n    a --> b\n  end\n  g --> g\n")
    const frame = boxOf(picture, "frame:g")
    const loop = boxOf(picture, "edge:g>g")
    expect(loop.y).toBeGreaterThanOrEqual(frame.y + frame.height - 0.5)
    expect(TestPicture.overlaps(loop, boxOf(picture, "node:b"))).toBe(false)
  })

  it.each([
    ["a box inside a group, whose frame leaves no room beside it", "flowchart LR\n  subgraph g [Group]\n    a --> b\n  end\n  b --> b\n", "error self-edge edges[1]"],
    ["a group inside a group", "flowchart LR\n  subgraph outer\n    subgraph inner\n      a\n    end\n  end\n  inner --> inner\n", "error self-edge edges[0]"]
  ])("is refused as it was on %s", (_, text, refused) => {
    expect(problemsOf(text)).toEqual([refused])
  })

  it("is refused as it was in a swimlane, whose lanes leave no room beside a box", () => {
    expect(problemsOf("swimlane-beta LR\n  subgraph one\n    a --> a\n    a --> b\n  end\n")).toEqual(["error self-edge edges[0]"])
  })

  it("is drawn past the lines a collapsed group leaves out, which the layout is never given", () => {
    const collapsed = "flowchart LR\n  subgraph g\n    a --> b\n  end\n  g@{ view: collapsed }\n"
    expect(problemsOf(`${collapsed}  C --> C\n  C --> D\n`)).toEqual(problemsOf(`${collapsed}  C --> D\n`))
    expect(drawn(`${collapsed}  C --> C\n  C --> D\n`).marks.filter((mark) => mark.role === "line").map((mark) => mark.id)).toEqual(["edge:C>C", "edge:C>D"])
  })

  it("leaves a line after it to a group drawn to the group's frame, as the flowchart without the loop draws it", () => {
    const grouped = (lines: ReadonlyArray<string>): string => `${SPACED}flowchart LR\n  A\n  subgraph g [Group]\n    x\n  end\n${lines.map((line) => `  ${line}\n`).join("")}`
    const { rest } = apart(drawn(grouped(["A --> A", "A --> g"])), "edge:A>A", 0)
    expect(seen(rest)).toEqual(seen(drawn(grouped(["A --> g"])).marks))
  })

  it("leaves the room a flow's layout gives a later line's words with that line", () => {
    const room = { width: 160, height: 60 }
    const flow = (edges: Flowchart.Model["edges"], at: string): Flowchart.Model => ({
      title: "",
      nodes: [{ id: "a", label: "A" }, { id: "b", label: "B" }],
      edges,
      layout: { type: "flow", labels: { [at]: room } }
    })
    const wordsOf = (diagram: Flowchart.Model): Mark.Box => boxOf(Flowchart.type.draw(diagram, {}), "edge:a>b:label")
    const looped = wordsOf(flow([{ from: "a", to: "a" }, { from: "a", to: "b", label: "go" }], "1"))
    const alone = wordsOf(flow([{ from: "a", to: "b", label: "go" }], "0"))
    expect([looped.width, looped.height]).toEqual([alone.width, alone.height])
  })

  it.each(["along", "pinned"] as const)("on a group, in a layout written %s, is drawn on the group's frame as a flow draws it", (kind) => {
    const flow: Flowchart.Model = {
      title: "",
      nodes: [{ id: "a", label: "A", group: "g" }, { id: "b", label: "B", group: "g" }, { id: "c", label: "C" }],
      groups: [{ id: "g", label: "G" }],
      edges: [{ from: "c", to: "a" }, { from: "g", to: "g" }, { from: "a", to: "b" }]
    }
    const diagram: Flowchart.Model = {
      ...flow,
      layout: kind === "along" ? { type: "along", track: "right" } : { type: "pinned", at: { a: { x: 100, y: 100 }, b: { x: 300, y: 100 }, c: { x: 500, y: 300 } } }
    }
    // The loop's marks, each by the frame's bottom right corner.
    const byFrame = (picture: Mark.Picture) => {
      const frame = boxOf(picture, "frame:g")
      return picture.marks.filter((mark) => mark.id.startsWith("edge:g>g")).map((mark) => {
        const box = Mark.bounds(mark)
        return [mark.id, [box.x - frame.x - frame.width, box.y - frame.y - frame.height, box.width, box.height].map((value) => Math.round(value * 100) / 100).join(" ")]
      })
    }
    expect(byFrame(Flowchart.type.draw(diagram, {}))).toEqual(byFrame(Flowchart.type.draw(flow, {})))
    expect(byFrame(Flowchart.type.draw(flow, {})).map(([id]) => id)).toEqual(["edge:g>g", "edge:g>g:arrow:0"])
    expect(Type.problems(Flowchart.type, diagram).filter((problem) => problem.path.startsWith("edges[1]"))).toEqual([])
  })

  it("refused, is said beside another problem of the model, as it was", () => {
    const diagram: Flowchart.Model = {
      title: "",
      nodes: [{ id: "a", label: "A", group: "g" }, { id: "b", label: "B", group: "g" }],
      groups: [{ id: "g", label: "G" }],
      edges: [{ from: "a", to: "b" }, { from: "b", to: "b" }, { from: "a", to: "nowhere" }]
    }
    expect(Type.problems(Flowchart.type, diagram).map((problem) => `${problem.severity} ${problem.code} ${problem.path}`)).toEqual(["error self-edge edges[1]", "error missing-node edges[2].to"])
  })

  it.each([
    { where: "first", at: 0 },
    { where: "last", at: 1 }
  ])("says what its words cover at the loop's own index, written $where, where its layout pins the box under it close", ({ at }) => {
    const loop = { from: "a", to: "a", label: "again and again" }
    const line = { from: "a", to: "b" }
    const diagram: Flowchart.Model = {
      title: "",
      nodes: [{ id: "a", label: "A" }, { id: "b", label: "B" }],
      edges: at === 0 ? [loop, line] : [line, loop],
      layout: { type: "pinned", at: { a: { x: 100, y: 100 }, b: { x: 100, y: 160 } } }
    }
    expect(Type.problems(Flowchart.type, diagram).map((problem) => `${problem.severity} ${problem.code} ${problem.path}`)).toEqual([`warning label-covers-node edges[${at}].label`])
  })
})

describe("a block diagram's loop", () => {
  const GRID = "block\n  columns 3\n  a b c\n  d e f\n  b -- \"calls\" --> e\n"

  it("is no problem, and is drawn under its block, clear of the block under that", () => {
    const text = "block\n  columns 3\n  a b c\n  d e f\n  a --> a\n  b --> e\n"
    expect(problemsOf(text)).toEqual([])
    const picture = drawn(text)
    const a = boxOf(picture, "node:a")
    const loop = boxOf(picture, "edge:a>a")
    expect(loop.y).toBeGreaterThanOrEqual(a.y + a.height - 0.5)
    expect(touches(loop, boxOf(picture, "node:d"))).toBe(false)
  })

  it("is one line more: every other mark is drawn as the block diagram without it draws it, each line's at its own index", () => {
    const without = drawn(GRID)
    const { own, rest } = apart(drawn(`${GRID}  a --> a\n`), "edge:a>a", 1)
    expect(seen(rest)).toEqual(seen(without.marks))
    expect(own.map((mark) => [mark.role, mark.of.join(".")])).toEqual([["line", "links.1"], ["arrow", "links.1"]])
  })

  it("written before a line to a group, leaves that line drawn to the group's frame, as the block diagram without it draws it", () => {
    // Words on a line make room under the blocks for the loop, so the drawings with and without it share their gap.
    const grid = (links: ReadonlyArray<string>): string => `block\n  columns 2\n  block:g\n    x y\n  end\n  z\n  w\n  x -- "a line long enough for room" --> y\n${links.map((link) => `  ${link}\n`).join("")}`
    const { rest } = apart(drawn(grid(["w --> w", "z --> g", "z --> w"])), "edge:w>w", 1)
    expect(seen(rest)).toEqual(seen(drawn(grid(["z --> g", "z --> w"])).marks))
  })

  it("is drawn past a link the grid draws no line for, one to a group with nothing in it", () => {
    // Mermaid's text can't write a group with nothing in it, so the model has its one block taken out.
    const text = "block\n  columns 2\n  block:e\n    q\n  end\n  z\n  w\n  z --> e\n  w --> w\n  z --> w\n"
    const type: Type.Any = Block.type
    const model: unknown = Result.getOrThrow(Mermaid.Block.decode(text))
    if (typeof model !== "object" || model === null || !("items" in model) || !Array.isArray(model.items)) throw new Error("no block model")
    const empty = { ...model, items: model.items.map((item: unknown) => (typeof item === "object" && item !== null && "type" in item && item.type === "group" ? { ...item, items: [] } : item)) }
    expect(Type.problems(type, empty)).toEqual([])
    expect(type.draw(empty, {}).marks.filter((mark) => mark.role === "line").map((mark) => mark.id)).toEqual(["edge:w>w", "edge:z>w"])
  })

  it("leaves room under its block for its words on as many lines as the drawing wraps them onto", () => {
    const text = "block\n  columns 2\n  a b\n  c d\n  a -- \"a label long enough to wrap onto more lines than one\" --> a\n"
    const picture = drawn(text)
    const words = boxOf(picture, "edge:a>a:label")
    expect(words.height).toBeGreaterThan(30)
    expect(["node:b", "node:c", "node:d"].filter((id) => touches(words, boxOf(picture, id)))).toEqual([])
    expect(problemsOf(text)).toEqual([])
  })

  it("makes the drawing big enough for a loop's words on the bottom row", () => {
    const text = "block\n  columns 2\n  a b\n  c d\n  d -- \"again\" --> d\n"
    const picture = drawn(text)
    const words = boxOf(picture, "edge:d>d:label")
    expect(picture.height).toBeGreaterThanOrEqual(words.y + words.height)
    expect(problemsOf(text)).toEqual([])
  })

  it("draws a loop on a group on its frame, and refuses as it did a link from a group to the block inside it, which is no loop", () => {
    const picture = drawn("block\n  columns 2\n  block:g\n    x y\n  end\n  z\n  g --> g\n")
    const frame = boxOf(picture, "frame:g")
    expect(boxOf(picture, "edge:g>g").y).toBeGreaterThanOrEqual(frame.y + frame.height - 0.5)
    expect(problemsOf("block\n  columns 2\n  block:g\n    x y\n  end\n  z\n  g --> x\n")).toContain("error self-edge links[0]")
    expect(problemsOf("block\n  columns 2\n  block:g\n    x y\n  end\n  z\n  x --> x\n")).toContain("error self-edge links[0]")
  })
})

describe("one loop, one line", () => {
  // The flowchart and the block diagram draw their loops with the code the graphs drew theirs with; none draws one twice.
  it.each([
    ["a flowchart", "flowchart LR\n  A --> A\n  A --> B\n", "edge:A>A"],
    ["a block diagram", "block\n  a b\n  a --> a\n  a --> b\n", "edge:a>a"],
    ["a state diagram", "stateDiagram-v2\n  s1 --> s1\n  s1 --> s2\n", "edge:s1>s1"],
    ["a class diagram", "classDiagram\n  A --> A\n  A --> B\n", "edge:A>A"]
  ])("%s draws one line for its loop, and one for each other line", (_, text, loop) => {
    const lines = drawn(text).marks.filter((mark) => mark.role === "line")
    expect(lines.filter((mark) => mark.id === loop)).toHaveLength(1)
    expect(lines).toHaveLength(2)
  })
})
