/**
 * Where a diagram's direction puts its parts. Mermaid names four: top to bottom, bottom to top, left to right
 * and right to left. In each, the part a line leaves comes first along the way the diagram reads, so under
 * `direction RL` it is drawn to the right of the part the line reaches. The graph family shares one flow layout,
 * and this holds every type that draws through it to all four.
 */
import { describe, expect, it } from "@effect/vitest"
import { Result } from "effect"
import { Mark } from "effect-diagram"
import { Mermaid } from "effect-diagram/mermaid"
import { Agentflow, Class, Er, Requirement, State, Usecase } from "effect-diagram/types"

type Direction = "TB" | "BT" | "LR" | "RL"

/** One type's smallest diagram with a line from one part to another, written in a direction, and drawn. */
type Case = Readonly<{ type: string; from: string; to: string; draw: (direction: Direction) => Mark.Picture }>

const drawn = <Model>(reader: { decode: (text: string) => Result.Result<Model, unknown> }, draw: (model: Model) => Mark.Picture, text: string): Mark.Picture =>
  draw(Result.getOrThrow(reader.decode(text)))

const CASES: ReadonlyArray<Case> = [
  {
    type: "state",
    from: "A",
    to: "B",
    draw: (direction) => drawn(Mermaid.State, State.type.draw, `stateDiagram-v2\n  direction ${direction}\n  A --> B\n`)
  },
  {
    type: "class",
    from: "A",
    to: "B",
    draw: (direction) => drawn(Mermaid.Class, Class.type.draw, `classDiagram\n  direction ${direction}\n  class A\n  class B\n  A --> B\n`)
  },
  {
    type: "er",
    from: "A",
    to: "B",
    draw: (direction) => drawn(Mermaid.Er, Er.type.draw, `erDiagram\n  direction ${direction}\n  A ||--o{ B : has\n`)
  },
  {
    type: "requirement",
    from: "part",
    to: "need",
    draw: (direction) =>
      drawn(
        Mermaid.Requirement,
        Requirement.type.draw,
        `requirementDiagram\n\ndirection ${direction}\n\nrequirement need {\nid: 1\ntext: it works\n}\n\nelement part {\ntype: code\n}\n\npart - satisfies -> need\n`
      )
  },
  {
    type: "usecase",
    from: "A",
    to: "B",
    draw: (direction) => drawn(Mermaid.Usecase, Usecase.type.draw, `usecase-beta\ndirection ${direction}\nactor A\nactor B\nA --> B\n`)
  },
  {
    type: "agentflow",
    from: "a",
    to: "b",
    draw: (direction) => drawn(Mermaid.Agentflow, Agentflow.type.draw, `agentflow-beta ${direction}\n  a["A"]\n  b["B"]\n  a --> b\n`)
  }
]

const boxOf = (picture: Mark.Picture, id: string): Mark.Box => {
  const mark = picture.marks.find((item) => item.id === `node:${id}`)
  if (mark === undefined) throw new Error(`no mark node:${id} among ${picture.marks.map((item) => item.id).join(", ")}`)
  return Mark.bounds(mark)
}

/** Which side of the part a line reaches the part it leaves is drawn on. */
const sideOf = (from: Mark.Box, to: Mark.Box): "above" | "below" | "left" | "right" | "over" =>
  from.y + from.height <= to.y ? "above" : to.y + to.height <= from.y ? "below" : from.x + from.width <= to.x ? "left" : to.x + to.width <= from.x ? "right" : "over"

const SIDE: Readonly<Record<Direction, string>> = { TB: "above", BT: "below", LR: "left", RL: "right" }

describe("a diagram's direction", () => {
  for (const item of CASES) {
    it.each(Object.keys(SIDE) as ReadonlyArray<Direction>)(`${item.type} draws %s with a line's start before its end along that way`, (direction) => {
      const picture = item.draw(direction)
      expect(sideOf(boxOf(picture, item.from), boxOf(picture, item.to))).toBe(SIDE[direction])
    })
  }
})
