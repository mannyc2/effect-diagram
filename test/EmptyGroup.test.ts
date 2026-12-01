/**
 * A group with nothing in it, in a type's wide drawing and in its narrow stack: the stack draws it as the wide
 * drawing does, with the same id and part. That is a frame with no card in it where the wide drawing frames it,
 * and the one box where the wide drawing draws one, at the end of the frame of the group it's in, since it holds
 * no card to stand in the column's order. So a reader finds it at any room, and a pin on the box holds.
 */
import { describe, expect, it } from "@effect/vitest"
import { Result } from "effect"
import { Mark } from "effect-diagram"
import { grammarOf } from "./reading.ts"

type Row = Readonly<{
  name: "state" | "c4" | "architecture" | "swimlane"
  text: string
  /** A room it stacks in. */
  room: number
  /** The empty group's part, and the id of the mark the wide drawing draws it as. */
  of: Mark.Of
  mark: string
  label: string
  /** The frame of the group it's in, and the cards in that frame before it. */
  around: string
  after: ReadonlyArray<string>
  /** An element taken out of the model as read, where the type's text can't write a group with nothing in it. */
  without?: string
}>

const ROWS: ReadonlyArray<Row> = [
  {
    name: "state",
    text: "stateDiagram-v2\n  a: Paid\n  a --> Outer\n  state Outer {\n    x: Inside\n    state Inner {\n    }\n  }",
    room: 120,
    of: ["states", 3],
    mark: "frame:Inner",
    label: "Inner",
    around: "frame:Outer",
    after: ["node:x"]
  },
  {
    name: "c4",
    text: 'C4Context\n  Person(a, "Ann")\n  Enterprise_Boundary(bank, "The bank") {\n    System(s, "Shop")\n    Boundary(e, "Empty") {\n      System(z, "Gone")\n    }\n  }\n  Rel(a, s, "uses")',
    room: 150,
    of: ["boundaries", 1],
    mark: "frame:e",
    label: "Empty",
    around: "frame:bank",
    after: ["node:s"],
    without: "z"
  },
  {
    name: "architecture",
    text: "architecture-beta\n  group g(cloud)[The cloud]\n  group e(cloud)[Empty] in g\n  service a(disk)[Paid]\n  service b(disk)[Points] in g\n  a:R -- L:b",
    room: 150,
    of: ["groups", 1],
    mark: "frame:e",
    label: "Empty",
    around: "frame:g",
    after: ["node:b"]
  },
  {
    name: "swimlane",
    text: "swimlane-beta LR\n  subgraph one\n    a[Order] --> b[Ship]\n  end\n  subgraph two\n    subgraph g[Packing]\n      c[Pack]\n      subgraph e[Returns]\n      end\n    end\n  end\n  b --> c\n  c --> e\n",
    room: 326,
    of: ["groups", 1],
    mark: "node:e",
    label: "Returns",
    around: "frame:g",
    after: ["node:c"]
  }
]

/** The marks that draw the part itself, a frame or a box, by id and role. */
const own = (picture: Mark.Picture, of: Mark.Of): ReadonlyArray<string> =>
  picture.marks.filter((mark) => (mark.role === "frame" || mark.role === "node") && JSON.stringify(mark.of) === JSON.stringify(of)).map((mark) => `${mark.id} ${mark.role}`)

const wordsOf = (picture: Mark.Picture, id: string): string | undefined =>
  picture.marks.find((mark) => mark.id === id)?.words?.lines.map((line) => line.runs.map((run) => run.text).join("")).join(" ")

const boxOf = (picture: Mark.Picture, id: string): Mark.Box => Mark.shapeBox(picture.marks.find((mark) => mark.id === id)?.shape ?? { type: "box", x: 0, y: 0, width: 0, height: 0 })

describe("a group with nothing in it, wide and stacked", () => {
  for (const row of ROWS) {
    it(`is drawn in ${row.name}'s stack as its wide drawing draws it, of the same id and part, at the end of the frame it's in`, () => {
      const grammar = grammarOf(row.name)
      const { type } = grammar
      const read = Result.getOrThrow(grammar.decode(row.text)) as { elements?: ReadonlyArray<{ id: string }> }
      const model = row.without === undefined ? read : { ...read, elements: (read.elements ?? []).filter((element) => element.id !== row.without) }
      const wide = type.draw(model)
      const narrow = type.draw(model, { room: row.room })
      expect(wide.width).toBeGreaterThan(row.room)
      expect(narrow.width).toBeLessThanOrEqual(row.room)
      expect(own(wide, row.of)).toEqual([`${row.mark} ${row.mark.startsWith("frame:") ? "frame" : "node"}`])
      expect(own(narrow, row.of)).toEqual(own(wide, row.of))
      expect([wordsOf(wide, `${row.mark}:label`), wordsOf(narrow, `${row.mark}:label`)]).toEqual([row.label, row.label])
      const [box, around] = [boxOf(narrow, row.mark), boxOf(narrow, row.around)]
      expect([box.x >= around.x, box.y >= around.y, box.x + box.width <= around.x + around.width, box.y + box.height <= around.y + around.height]).toEqual([true, true, true, true])
      expect(row.after.map((id) => box.y >= boxOf(narrow, id).y + boxOf(narrow, id).height)).toEqual(row.after.map(() => true))
    })
  }
})
