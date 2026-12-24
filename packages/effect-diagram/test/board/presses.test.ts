/** What the board is told of the pointers its box hears, by hand: `presses.ts`'s table row by row, with no DOM. */
import { describe, expect, it } from "@effect/vitest"
import type * as Board from "effect-diagram/Board"
import * as Drag from "effect-diagram/Drag"
import * as Array from "effect/Array"
import * as Presses from "../../../board/src/ui/board/presses.ts"

/** The mouse is pointer 1; a finger any other. */
const MOUSE = 1

/** A thing heard at a point of the screen: on a plugin's own part (`owned`), where the page may take a touch (`page`). */
const heard =
  (_tag: Presses.Heard["_tag"]) => (pointer: number, x: number, y: number, on?: "owned" | "page"): Presses.Heard => ({
    _tag,
    pointer,
    at: { x, y },
    finger: pointer === MOUSE ? undefined : { x, y },
    sample: () => Drag.sample({ x, y }, 0, 0),
    owned: on === "owned",
    pageMay: () => on === "page"
  })
const down = heard("Down")
const move = heard("Move")
const up = heard("Up")
const cancel = heard("Cancel")
const lost = heard("Lost")
const leave = heard("Leave")

/** An input as words: `Down 2 10,20`, or `Pinch 100,0 ×2`. */
const words = (input: Board.Input): string => {
  if ("scale" in input) return `Pinch ${input.at.x},${input.at.y} ×${input.scale}`
  return "sample" in input ? `${input._tag} ${input.pointer} ${input.sample.at.x},${input.sample.at.y}` : input._tag
}

/** What the board is told, in order. */
const told = (...things: ReadonlyArray<Presses.Heard>): ReadonlyArray<string> =>
  Array.reduce(things, { now: Presses.none, out: Array.empty<string>() }, ({ now, out }, thing) => {
    const [next, inputs] = Presses.step(now, thing, (screen) => screen)
    return { now: next, out: [...out, ...Array.map(inputs, words)] }
  }).out

describe("what the board is told of a mouse", () => {
  it("is all it does: a hover, a press, its moves and its end, and that it left while nothing is down", () => {
    expect(told(move(1, 5, 5), down(1, 5, 5), move(1, 9, 5), up(1, 9, 5), leave(1, 9, 5))).toEqual([
      "Move 1 5,5",
      "Down 1 5,5",
      "Move 1 9,5",
      "Up 1 9,5",
      "Cancel 1 0,0"
    ])
    expect(told(down(1, 5, 5), leave(1, 5, 5))).toEqual(["Down 1 5,5"])
  })

  it("is a cancel where its capture is lost while it is down, and nothing where it is not", () => {
    expect(told(down(1, 5, 5), lost(1, 5, 5))).toEqual(["Down 1 5,5", "Cancel 1 5,5"])
    expect(told(lost(1, 5, 5))).toEqual([])
  })

  it("is nothing on a plugin's own part, but for the end of a press begun off it", () => {
    expect(told(move(1, 5, 5, "owned"), down(1, 5, 5, "owned"), up(1, 5, 5, "owned"))).toEqual([])
    expect(told(down(1, 5, 5), move(1, 6, 5, "owned"), up(1, 6, 5, "owned"))).toEqual(["Down 1 5,5", "Up 1 6,5"])
  })
})

describe("what the board is told of a finger", () => {
  it("waits till the press is known: with its first move, or as it lifts", () => {
    expect(told(down(2, 5, 5))).toEqual([])
    expect(told(down(2, 5, 5), up(2, 5, 5))).toEqual(["Down 2 5,5", "Up 2 5,5"])
    expect(told(down(2, 5, 5), move(2, 9, 5), move(2, 12, 5))).toEqual(["Down 2 5,5", "Move 2 9,5", "Move 2 12,5"])
  })

  it("is nothing where the page takes the touch for its scroll, and a tap where it does not", () => {
    expect(told(down(2, 5, 5, "page"), move(2, 5, 30), cancel(2, 5, 30), move(2, 5, 40), leave(2, 5, 40))).toEqual([])
    expect(told(down(2, 5, 5, "page"), move(2, 5, 6), up(2, 5, 6))).toEqual(["Down 2 5,5", "Up 2 5,6"])
  })

  it("is nothing for one that lands while the mouse holds a press, till it lifts", () => {
    expect(told(down(1, 5, 5), down(2, 50, 5), move(2, 60, 5), up(2, 60, 5), move(1, 6, 5))).toEqual([
      "Down 1 5,5",
      "Move 1 6,5"
    ])
  })

  it("does not keep the mouse's hover: it is let go as the mouse leaves, though such a finger still lies there", () => {
    expect(told(down(1, 5, 5), down(2, 50, 5), up(1, 5, 5), leave(1, 5, 5))).toEqual([
      "Down 1 5,5",
      "Up 1 5,5",
      "Cancel 1 0,0"
    ])
  })
})

describe("what the board is told of two fingers", () => {
  it("is a pinch about their middle, by how far they went apart, and no press", () => {
    // 100 px apart, then 200: twice as far, about x 100; then 100 again.
    expect(told(down(2, 0, 0), down(3, 100, 0), move(3, 200, 0), move(2, 100, 0), up(2, 100, 0), up(3, 200, 0)))
      .toEqual([
        "Pinch 100,0 ×2",
        "Pinch 150,0 ×0.5"
      ])
  })

  it("cancels the first's press where the board has it, and takes no third", () => {
    expect(told(down(2, 0, 0), move(2, 10, 0), down(3, 110, 0), down(4, 50, 50), move(4, 60, 60), move(3, 210, 0)))
      .toEqual(["Down 2 0,0", "Move 2 10,0", "Cancel 2 0,0", "Pinch 110,0 ×2"])
  })

  it("is nothing more from a finger left over, till it lifts and presses again", () => {
    const pinched = [down(2, 0, 0), down(3, 100, 0), up(3, 100, 0), leave(3, 100, 0), move(2, 30, 0), up(2, 30, 0)]
    expect(told(...pinched)).toEqual([])
    expect(told(...pinched, leave(2, 30, 0), down(2, 1, 1), up(2, 1, 1))).toEqual(["Down 2 1,1", "Up 2 1,1"])
  })
})
