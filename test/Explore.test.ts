import { describe, expect, it } from "@effect/vitest"
import type { Mark } from "effect-diagram"
import { Drag, Explore } from "effect-diagram/drag"
import { EXAMPLES } from "effect-diagram/examples"

// The explorer walks every drag of every example, as dragology's fuzzer does: no step throws, no press moves the
// part held, and every release drops a state the example's check passes. A walk here is capped at 300 drags an
// example to keep the suite quick; at 2,000 each the same walk runs 13,098 drags through 6,121 states, and finds
// nothing either.

describe("the explorer", () => {
  for (const example of EXAMPLES) {
    it(`walks every drag of ${example.title} and finds no trouble`, () => {
      const report = Explore.walk(example, { actions: 300 })
      expect(report.troubles.map(Explore.describe)).toEqual([])
      expect(report.drops).toBeGreaterThan(0)
      expect(report.steps).toBeGreaterThanOrEqual(report.drops * 4)
    })
  }

  type Dot = Readonly<{ x: number }>
  const draw = (state: Dot): Mark.Picture => {
    if (state.x > 150) throw new Error("drawn off the page")
    return {
      title: "",
      width: 300,
      height: 100,
      marks: [{ id: "dot", role: "dot", of: [], shape: { type: "box", x: state.x - 12, y: 38, width: 24, height: 24 }, press: true }]
    }
  }

  it("finds a draw that throws, with the drag that reached it", () => {
    const report = Explore.walk({ initial: { x: 50 }, draw, drag: (state) => Drag.vary(state, [["x"]]) })
    expect(report.troubles.length).toBeGreaterThan(0)
    expect(report.troubles[0]?.kind).toBe("threw")
    expect(Explore.describe(report.troubles[0]!)).toMatch(/dragging dot from .*: threw: drawn off the page/)
  })

  it("finds a press that moves the part held", () => {
    // A closest that leaves out the state as it stands jumps at the press.
    const report = Explore.walk({ initial: { x: 50 }, draw, drag: () => Drag.closest([{ x: 20 }, { x: 120 }]) })
    expect(report.troubles.some((trouble) => trouble.kind === "moves at the press")).toBe(true)
  })

  it("walks the same each time from the same seed", () => {
    const example = EXAMPLES.find((each) => each.id === "timeline")!
    const a = Explore.walk(example, { actions: 60 })
    const b = Explore.walk(example, { actions: 60 })
    expect(a).toEqual(b)
  })

  // States numbered as a tree, each n with the children 2n + 1 and 2n + 2, its dot at 100 + 20n. A drag of the dot
  // floats it at the pointer, so a press never moves it, and drops whichever child's dot is nearer the pointer:
  // the left child for a move left or none, and for a move right from any of the first four states, the right
  // child. With no nudge but 100 each way and no place tried, each state has three drags, and a state's first
  // drag always finds a state not found before, since every drop is a child.
  type Numbered = number
  const dotAt = (n: Numbered): Mark.Picture => ({
    title: "",
    width: 10_000,
    height: 100,
    marks: [{ id: "dot", role: "dot", of: [], shape: { type: "box", x: 90 + 20 * n, y: 40, width: 20, height: 20 }, press: true }]
  })
  const children = (n: Numbered) => Drag.closest([2 * n + 1, 2 * n + 2]).pipe(Drag.floating())
  const nudges = { offsets: [{ x: -100, y: 0 }, { x: 100, y: 0 }], grabs: [{ x: 0.5, y: 0.5 }], places: 0 }

  it("plans no more states than its limit, and says it stopped there", () => {
    // A chain: each state's one drag, to its own middle, drops the next. The fifth state planned is 4, at depth 4,
    // and its drag finds 5, which is never planned.
    const chain = { initial: 0, draw: dotAt, drag: (n: Numbered) => Drag.fixed(n + 1).pipe(Drag.floating()) }
    const report = Explore.walk(chain, { offsets: [], places: 0, grabs: [{ x: 0.5, y: 0.5 }], states: 5 })
    expect([report.states, report.found, report.actions, report.depth, report.stop]).toEqual([5, 6, 5, 4, "states"])
  })

  it("runs every drag of every state of a small tree once", () => {
    // States 0, 1 and 2 have children; 3 to 6 drop themselves. Seven states of three drags each.
    const tree = { initial: 0, draw: dotAt, drag: (n: Numbered) => (n < 3 ? children(n) : Drag.fixed(n).pipe(Drag.floating())) }
    const report = Explore.walk(tree, nudges)
    expect([report.states, report.found, report.actions, report.drops, report.depth, report.stop]).toEqual([7, 7, 21, 21, 2, "exhaustive"])
  })

  it("drags a state planned in a pass in that same pass, one drag a state at a time", () => {
    // With one drag a state on each pass and three drags in all, the first state's drag finds a child, whose drag
    // finds a grandchild, whose drag finds a state three deep: four states planned.
    const report = Explore.walk({ initial: 0, draw: dotAt, drag: children }, { ...nudges, perPass: 1, actions: 3 })
    expect([report.states, report.actions, report.depth, report.stop]).toEqual([4, 3, 3, "actions"])
  })

  it("plans the states it finds in the order it found them", () => {
    // Every state a release drops is named by the key in turn; every state planned is asked for its drag. With room
    // for two states, the second planned is the first the start's drags found, though they find both its children.
    const named: Array<Numbered> = []
    const asked = new Set<Numbered>()
    const subject = {
      initial: 0,
      draw: dotAt,
      drag: (n: Numbered) => {
        asked.add(n)
        return children(n)
      },
      key: (n: Numbered) => {
        named.push(n)
        return String(n)
      }
    }
    Explore.walk(subject, { ...nudges, states: 2 })
    expect(new Set(named.slice(1, 4))).toEqual(new Set([1, 2]))
    expect([...asked]).toEqual([0, named[1]])
  })
})
