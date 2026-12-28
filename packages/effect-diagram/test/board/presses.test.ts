/**
 * What the board is told of the pointers its box hears, by hand: `presses.ts`'s table row by row, with no DOM; and what
 * is left of a pointer once a browser ends it or takes it away, in the orders a browser tells of it (Pointer Events 3).
 */
import { describe, expect, it } from "@effect/vitest"
import type * as Board from "effect-diagram/Board"
import * as Drag from "effect-diagram/Drag"
import * as Array from "effect/Array"
import * as HashMap from "effect/HashMap"
import * as Presses from "../../../board/src/ui/board/presses.ts"

/** The mouse is pointer 1 and the pen 9; a finger any other. */
const MOUSE = 1
const PEN = 9

/** A thing heard at a point of the screen: on a plugin's own part (`owned`), where the page may take a touch (`page`). */
const heard =
  (_tag: Presses.Heard["_tag"]) => (pointer: number, x: number, y: number, on?: "owned" | "page"): Presses.Heard => ({
    _tag,
    pointer,
    at: { x, y },
    finger: pointer === MOUSE || pointer === PEN ? undefined : { x, y },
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
/** The listener's word for a press of another button than the first, and for a mouse that comes onto the box. */
const over = heard("Over")

/** An input as words: `Down 2 10,20`, or `Pinch 100,0 ×2`. */
const words = (input: Board.Input): string => {
  if ("scale" in input) return `Pinch ${input.at.x},${input.at.y} ×${input.scale}`
  return "sample" in input ? `${input._tag} ${input.pointer} ${input.sample.at.x},${input.sample.at.y}` : input._tag
}

/** What the board is told, in order; and what is left after: each pointer still followed, and the mouse's point. */
const played = (...things: ReadonlyArray<Presses.Heard>) => {
  const end = Array.reduce(things, { now: Presses.none, out: Array.empty<string>() }, ({ now, out }, thing) => {
    const [next, inputs] = Presses.step(now, thing, (screen) => screen)
    return { now: next, out: [...out, ...Array.map(inputs, words)] }
  })
  const left = Array.map(HashMap.toEntries(end.now.phases), ([pointer, phase]) => `${pointer} ${phase._tag}`)
  return { told: end.out, left, mouse: end.now.mouse?.at }
}
/** Nothing left: no pointer down or spent, and no mouse on the box. */
const GONE = { left: [], mouse: undefined }

/** What the board is told, in order. */
const told = (...things: ReadonlyArray<Presses.Heard>): ReadonlyArray<string> => played(...things).told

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

  // 3.0 told the move alone here, and the board kept its hover with no mouse on it.
  it("does not keep the mouse's hover where it is a third finger either, the pinch beside it lifted", () => {
    const third = [down(2, 0, 0), down(3, 100, 0), down(4, 50, 50)]
    const lifted = [up(2, 0, 0), leave(2, 0, 0), up(3, 100, 0), leave(3, 100, 0)]
    const mouse = [move(1, 5, 5), leave(1, 5, 5)]
    const hovered = ["Move 1 5,5", "Cancel 1 0,0"]
    expect(played(...third, ...lifted, ...mouse)).toEqual({ told: hovered, left: ["4 Spent"], mouse: undefined })
    expect(played(...third, ...lifted, ...mouse, up(4, 50, 50), leave(4, 50, 50))).toEqual({ told: hovered, ...GONE })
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

  it("is nothing of a finger that landed elsewhere and comes onto the box, till one of the two lifts", () => {
    const pinch = [down(2, 0, 0), down(3, 100, 0)]
    expect(told(...pinch, move(4, 50, 50), up(4, 50, 50), leave(4, 50, 50))).toEqual([])
    expect(told(...pinch, move(4, 50, 50), cancel(4, 50, 50), leave(4, 50, 50))).toEqual([])
    expect(told(...pinch, up(3, 100, 0), move(4, 50, 50))).toEqual(["Move 4 50,50"])
    // The mouse is no finger: it hovers beside a pinch.
    expect(told(...pinch, move(1, 5, 5))).toEqual(["Move 1 5,5"])
  })

  it("is nothing more from a finger left over, till it lifts and presses again", () => {
    const pinched = [down(2, 0, 0), down(3, 100, 0), up(3, 100, 0), leave(3, 100, 0), move(2, 30, 0), up(2, 30, 0)]
    expect(told(...pinched)).toEqual([])
    expect(told(...pinched, leave(2, 30, 0), down(2, 1, 1), up(2, 1, 1))).toEqual(["Down 2 1,1", "Up 2 1,1"])
  })

  it("is the pinch again where one lifts and another lands in its place", () => {
    // 50 px apart as the new one lands, then 100: twice as far, about x 50.
    const again = [down(2, 0, 0), down(3, 100, 0), up(3, 100, 0), leave(3, 100, 0), down(4, 50, 0), move(4, 100, 0)]
    expect(played(...again, up(4, 100, 0), leave(4, 100, 0), up(2, 0, 0), leave(2, 0, 0))).toEqual({
      told: ["Pinch 50,0 ×2"],
      ...GONE
    })
  })
})

// A browser's own cancel comes at the page's (0, 0), then the capture's loss and the pointer's leave.
describe("what is left of a pointer that the browser ends or takes away", () => {
  it("is nothing after a second finger ended the first's press, and both lifted", () => {
    const joined = [down(2, 0, 0), move(2, 10, 0), down(3, 110, 0)]
    const lifted = [up(2, 10, 0), leave(2, 10, 0), move(3, 120, 0), up(3, 120, 0), leave(3, 120, 0)]
    expect(played(...joined, ...lifted)).toEqual({ told: ["Down 2 0,0", "Move 2 10,0", "Cancel 2 0,0"], ...GONE })
  })

  it("is nothing after a mouse's press is cancelled", () => {
    expect(played(down(1, 5, 5), move(1, 9, 5), cancel(1, 9, 5), lost(1, 9, 5), leave(1, 9, 5))).toEqual({
      told: ["Down 1 5,5", "Move 1 9,5", "Cancel 1 9,5", "Cancel 1 0,0"],
      ...GONE
    })
  })

  it("is nothing after a finger's press that the board has is cancelled", () => {
    expect(played(down(2, 5, 5), move(2, 9, 5), cancel(2, 0, 0), lost(2, 0, 0), leave(2, 0, 0))).toEqual({
      told: ["Down 2 5,5", "Move 2 9,5", "Cancel 2 0,0", "Cancel 2 0,0"],
      ...GONE
    })
  })

  it("is nothing, and nothing was told, where the page's scroll takes a finger over", () => {
    expect(played(down(2, 5, 5, "page"), move(2, 5, 30), cancel(2, 0, 0), lost(2, 0, 0), leave(2, 0, 0))).toEqual({
      told: [],
      ...GONE
    })
  })

  it("is nothing after a pinch's fingers are cancelled one after the other, the pinch over with the first", () => {
    const pinch = [down(2, 0, 0), down(3, 100, 0), cancel(2, 0, 0), move(3, 200, 0), cancel(3, 0, 0)]
    expect(played(...pinch, leave(2, 0, 0), leave(3, 0, 0))).toEqual({ told: [], ...GONE })
  })

  it("is one cancel of a press whose capture is lost, heard at the box and again at the document", () => {
    const pressed = [down(1, 5, 5), move(1, 9, 5), lost(1, 9, 5)]
    const ended = ["Down 1 5,5", "Move 1 9,5", "Cancel 1 9,5"]
    expect(played(...pressed, lost(1, 9, 5))).toEqual({ told: ended, left: [], mouse: { x: 9, y: 5 } })
  })

  it("is nothing told of a capture lost after the release, heard twice", () => {
    expect(played(down(1, 5, 5), up(1, 5, 5), lost(1, 5, 5), lost(1, 5, 5))).toEqual({
      told: ["Down 1 5,5", "Up 1 5,5"],
      left: [],
      mouse: { x: 5, y: 5 }
    })
  })

  it("is a spent finger where its box was taken out before its press was known, and the next's tap is a tap", () => {
    // The box is out of the document, so no leave of finger 2 follows.
    expect(played(down(2, 5, 5), lost(2, 5, 5), down(3, 50, 5), up(3, 50, 5), leave(3, 50, 5))).toEqual({
      told: ["Down 3 50,5", "Up 3 50,5", "Cancel 3 0,0"],
      left: ["2 Spent"],
      mouse: undefined
    })
  })

  it("is a pen's hover before its press and after it, till it goes out of reach", () => {
    const pen = [over(PEN, 5, 5), move(PEN, 5, 5), down(PEN, 5, 5), move(PEN, 9, 5), up(PEN, 9, 5), move(PEN, 12, 5)]
    const heardOfIt = ["Move 9 5,5", "Down 9 5,5", "Move 9 9,5", "Up 9 9,5", "Move 9 12,5"]
    expect(played(...pen)).toEqual({ told: heardOfIt, left: [], mouse: { x: 12, y: 5 } })
    expect(played(...pen, leave(PEN, 12, 5))).toEqual({ told: [...heardOfIt, "Cancel 9 0,0"], ...GONE })
  })

  it("is a hover alone after a press of another button, whose release is told and no press", () => {
    expect(played(over(1, 5, 5), move(1, 6, 5), up(1, 6, 5))).toEqual({
      told: ["Move 1 6,5", "Up 1 6,5"],
      left: [],
      mouse: { x: 6, y: 5 }
    })
  })

  it("is a press at a finger's first move, however short, and none at any move of one the page may take", () => {
    // No threshold here: how far a press moves before it drags is the board's (`SLOP`; `../ui/pressEnds.test.ts`).
    expect(played(down(2, 5, 5), move(2, 5, 5))).toEqual({
      told: ["Down 2 5,5", "Move 2 5,5"],
      left: ["2 Pressed"],
      mouse: undefined
    })
    expect(played(down(2, 5, 5, "page"), move(2, 5, 400))).toEqual({ told: [], left: ["2 Waiting"], mouse: undefined })
  })
})
