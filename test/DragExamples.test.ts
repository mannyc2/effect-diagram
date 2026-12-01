import { describe, expect, it } from "@effect/vitest"
import { Mark, Picture as PictureOps } from "effect-diagram"
import { Drag } from "effect-diagram/drag"
import * as ChainOfLinks from "../examples/drag/chainOfLinks.ts"
import type { Example } from "../examples/drag/Example.ts"
import * as ListsInLists from "../examples/drag/listsInLists.ts"
import * as NodesAndNoodles from "../examples/drag/nodesAndNoodles.ts"
import * as ReorderableList from "../examples/drag/reorderableList.ts"
import * as RotaryDial from "../examples/drag/rotaryDial.ts"
import * as Slider from "../examples/drag/slider.ts"
import * as Switch from "../examples/drag/switch.ts"
import * as ThreeWaySwitch from "../examples/drag/threeWaySwitch.ts"
import * as Timeline from "../examples/drag/timeline.ts"

// Each example dragged as a reader would: pressed on a part, moved along a path in small steps, and read for
// what the step shows and what a release would drop. Drag.move follows chains, as a page's update does.

const MIDDLE: Mark.Point = { x: 0.5, y: 0.5 }

const contextOf = <S>(example: Example<S>, start: S, part: string, anchor: Mark.Point): Drag.Context<S> => ({
  draw: example.draw,
  part,
  anchor,
  start,
  check: example.check,
  drag: example.drag
})

const press = <S>(example: Example<S>, state: S, part: string, anchor: Mark.Point = MIDDLE): Drag.Held<S> => {
  const spec = example.drag(state, part)
  if (spec === undefined) throw new Error(`${example.id} has no drag for ${part}`)
  return Drag.press(spec, contextOf(example, state, part, anchor))
}

type Dragged<S> = Readonly<{ held: Drag.Held<S>; step: Drag.Step<S>; chained: boolean }>

/** The pointer moved through each point in turn: the last step, and whether any move chained. */
const moveThrough = <S>(held: Drag.Held<S>, points: ReadonlyArray<Mark.Point>): Dragged<S> => {
  let current = held
  let last: Drag.Step<S> | undefined
  let chained = false
  for (const point of points) {
    const moved = Drag.move(current, point)
    current = moved.held
    last = moved.step
    chained ||= moved.chained
  }
  if (last === undefined) throw new Error("moveThrough needs a point")
  return { held: current, step: last, chained }
}

/** The points from one place to another, in steps of about six pixels, ending on the second. */
const towards = (from: Mark.Point, to: Mark.Point): ReadonlyArray<Mark.Point> => {
  const count = Math.max(1, Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) / 6))
  return Array.from({ length: count }, (_, index) => {
    const t = (index + 1) / count
    return { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t }
  })
}

const markOf = (picture: Mark.Picture, id: string): Mark.Mark => {
  const mark = PictureOps.find(picture, id)
  if (mark === undefined) throw new Error(`No mark ${id}`)
  return mark
}

const middleOf = (picture: Mark.Picture, id: string): Mark.Point => Mark.middle(markOf(picture, id))

const wordsOf = (picture: Mark.Picture, id: string): string =>
  (markOf(picture, id).words?.lines ?? []).flatMap((line) => line.runs.map((run) => run.text)).join("")

const expectNear = (actual: Mark.Point, expected: Mark.Point, digits = 3): void => {
  expect(actual.x).toBeCloseTo(expected.x, digits)
  expect(actual.y).toBeCloseTo(expected.y, digits)
}

describe("Switch", () => {
  it("drops on once the knob is past halfway", () => {
    const { step } = moveThrough(press(Switch.example, Switch.example.initial, "knob"), towards({ x: 80, y: 80 }, { x: 130, y: 80 }))
    expect(step.drop.status).toBe("on")
    expectNear(middleOf(step.preview(), "knob"), { x: 130, y: 80 })
  })
})

describe("Three-way switch", () => {
  const { example, draw } = ThreeWaySwitch
  const start = example.initial

  it("blends the knob inside the triangle and drops the nearest place", () => {
    // The triangle's middle, and a point a little toward green.
    const { step } = moveThrough(press(example, start, "knob"), towards({ x: 110, y: 50 }, { x: 100, y: 95 }))
    expectNear(middleOf(step.preview(), "knob"), { x: 100, y: 95 })
    expect(step.gap).toBeCloseTo(0, 6)
    expect(step.drop.name).toBe("g")
  })

  it("keeps the knob on the triangle's edge when the pointer leaves it", () => {
    const held = press(example, start, "knob")
    const above = moveThrough(held, [{ x: 110, y: 0 }]).step
    expectNear(middleOf(above.preview(), "knob"), { x: 110, y: 50 })
    expect(above.gap).toBeCloseTo(50, 6)
    expect(above.drop.name).toBe("r")
  })

  it("reaches blue across the triangle", () => {
    const { step } = moveThrough(press(example, start, "knob"), towards({ x: 110, y: 50 }, { x: 144, y: 108 }))
    expect(step.drop.name).toBe("b")
    expect(middleOf(draw(step.drop), "knob")).toEqual({ x: 144, y: 108 })
  })
})

describe("Reorderable list", () => {
  const { example } = ReorderableList
  const start = example.initial
  // Each item's middle is 48 pixels below the one before: Apples at 40, Cherries at 136.

  it("floats the item at the pointer and drops the order it's over", () => {
    const { step } = moveThrough(press(example, start, "item-Apples"), towards({ x: 100, y: 40 }, { x: 100, y: 136 }))
    expect(step.drop.items).toEqual(["Bananas", "Cherries", "Apples", "Dates"])
    expect(step.floating).toBe(true)
    const shown = step.preview()
    expectNear(middleOf(shown, "item-Apples"), { x: 100, y: 136 })
    // The others have made room: Bananas has moved up into the first place.
    expectNear(middleOf(shown, "item-Bananas"), { x: 100, y: 40 })
  })

  it("asks for the motion into place on release", () => {
    const { step } = moveThrough(press(example, start, "item-Dates"), towards({ x: 100, y: 184 }, { x: 120, y: 30 }))
    expect(step.drop.items).toEqual(["Dates", "Apples", "Bananas", "Cherries"])
    expect(step.dropTransition).toEqual(Drag.TRANSITION)
  })

  it("follows the pointer sideways too, held where it was grabbed", () => {
    const held = press(example, start, "item-Bananas", { x: 0.25, y: 0.5 })
    const { step } = moveThrough(held, towards({ x: 60, y: 88 }, { x: 150, y: 100 }))
    expect(step.drop.items).toEqual(start.items)
    // Grabbed a quarter of the way across, so the box's left edge is 40 pixels left of the pointer.
    expect(markOf(step.preview(), "item-Bananas").shape).toMatchObject({ x: 110, y: 80 })
  })
})

describe("Slider", () => {
  const { example } = Slider
  const start = example.initial

  it("follows the pointer along the track and writes the value", () => {
    const { step } = moveThrough(press(example, start, "thumb"), towards({ x: 130, y: 60 }, { x: 180, y: 70 }))
    expect(step.drop.value).toBeCloseTo(150, 4)
    expect(step.gap).toBeCloseTo(10, 4)
    expect(wordsOf(step.preview(), "readout")).toBe("150")
  })

  it("stops at 240 and at 0", () => {
    const held = press(example, start, "thumb")
    const past = moveThrough(held, towards({ x: 130, y: 60 }, { x: 420, y: 60 }))
    expect(past.step.drop.value).toBeCloseTo(240, 6)
    expect(wordsOf(past.step.preview(), "readout")).toBe("240")
    const before = moveThrough(past.held, towards({ x: 420, y: 60 }, { x: -60, y: 60 }))
    expect(before.step.drop.value).toBeCloseTo(0, 6)
  })
})

describe("Rotary dial", () => {
  const { example } = RotaryDial
  const start = example.initial
  // A point at an angle clockwise from the top, as the dial counts it.
  const around = (degrees: number, radius = 50): Mark.Point => {
    const radians = (degrees * Math.PI) / 180
    return { x: 200 + radius * Math.sin(radians), y: 120 - radius * Math.cos(radians) }
  }

  it("turns the hand after the pointer all the way round", () => {
    let held = press(example, start, "dial:hand")
    for (let degrees = 10; degrees <= 360; degrees += 10) {
      const moved = moveThrough(held, [around(degrees)])
      held = moved.held
      expect(moved.step.drop.angle).toBeCloseTo(degrees, 1)
    }
    const { step } = moveThrough(held, [around(360)])
    expect(wordsOf(step.preview(), "readout")).toBe("360°")
    // The hand points at the pointer: its middle, 23 pixels out, is on the line to it.
    expectNear(Drag.grabIn(markOf(step.preview(), "dial:hand"), MIDDLE), around(360, 23), 2)
  })

  // The pointer of a hand dragged fast is seldom on the dial: it runs far outside it, or cuts close by the hub.
  it.each([[600, 30], [600, 170], [10, 2], [10, 30]] as const)(
    "turns the hand twice round after a pointer %i from the hub that goes %i degrees a frame",
    (radius, each) => {
      let held = press(example, start, "dial:hand")
      for (let degrees = each; degrees <= 720; degrees += each) {
        const moved = moveThrough(held, [around(degrees, radius)])
        held = moved.held
        // The angle isn't wrapped: the hand faces the pointer, and twice round reads 720.
        expect(moved.step.drop.angle).toBeCloseTo(degrees, 1)
      }
    }
  )

  it("turns from a press on the face away from its middle", () => {
    const face = markOf(example.draw(start), "dial")
    const anchor = Drag.anchorOf(face, { x: 200, y: 75 })
    let held = press(example, start, "dial", anchor)
    for (let degrees = -10; degrees >= -90; degrees -= 10) held = moveThrough(held, [around(degrees, 45)]).held
    const { step } = moveThrough(held, [around(-90, 45)])
    expect(step.drop.angle).toBeCloseTo(-90, 1)
    expect(step.gap).toBeCloseTo(0, 2)
  })
})

describe("Timeline", () => {
  const { example } = Timeline
  const start = example.initial
  // Dogs sits on track 1 at 100: its middle is at 150 across, 70 down. Each track is 42 pixels below the last.

  it("moves a block onto another track and along it", () => {
    const held = press(example, start, "block-Dogs")
    const down = moveThrough(held, towards({ x: 150, y: 70 }, { x: 150, y: 112 }))
    expect(down.step.drop.blocks[1]).toMatchObject({ id: "Dogs", track: 2 })
    expect(down.step.drop.blocks[1]?.pos).toBeCloseTo(100, 4)
    const along = moveThrough(down.held, towards({ x: 150, y: 112 }, { x: 250, y: 115 }))
    expect(along.step.drop.blocks[1]?.track).toBe(2)
    expect(along.step.drop.blocks[1]?.pos).toBeCloseTo(200, 4)
    expectNear(middleOf(along.step.preview(), "block-Dogs"), { x: 250, y: 112 })
  })

  it("keeps a block inside its track", () => {
    const held = press(example, start, "block-Cats")
    const right = moveThrough(held, towards({ x: 60, y: 28 }, { x: 520, y: 20 }))
    expect(right.step.drop.blocks[0]?.pos).toBeCloseTo(Timeline.LAST, 4)
    expect(right.step.drop.blocks[0]?.track).toBe(0)
    const left = moveThrough(right.held, towards({ x: 520, y: 20 }, { x: -80, y: 160 }))
    expect(left.step.drop.blocks[0]?.pos).toBeCloseTo(0, 4)
    expect(left.step.drop.blocks[0]?.track).toBe(3)
  })
})

describe("Lists in lists", () => {
  const { example } = ListsInLists
  const start = example.initial
  const ids = (state: ListsInLists.State, at: ListsInLists.At): ReadonlyArray<string> => {
    const row = ListsInLists.itemAt(state, at)
    return row?.type === "row" ? row.items.map((item) => item.id) : []
  }
  // A2 is the first tile of the second row: its middle is at 71 across, 133 down.

  it("moves a tile into the other row, floating it over the place it would take", () => {
    const { step } = moveThrough(press(example, start, "A2"), towards({ x: 71, y: 133 }, { x: 109, y: 33 }))
    expect(ids(step.drop, [0])).toEqual(["A1", "A2", "B1", "row1-1"])
    expect(ids(step.drop, [1])).toEqual(["B2", "C2"])
    expect(step.floating).toBe(true)
    expectNear(middleOf(step.preview(), "A2"), { x: 109, y: 33 })
  })

  it("moves a tile into a row inside a row", () => {
    // The nested row's tiles sit at 168 and 226 across, 16 down: the place after B1-1 is at 284.
    const { step } = moveThrough(press(example, start, "C2"), towards({ x: 187, y: 133 }, { x: 309, y: 41 }))
    expect(ids(step.drop, [0, 2])).toEqual(["A1-1", "B1-1", "C2"])
    expect(example.check?.(step.drop)).toBe(true)
  })

  it("makes a row of its own far from every row", () => {
    const held = press(example, start, "A2")
    const { step } = moveThrough(held, towards({ x: 71, y: 133 }, { x: 300, y: 330 }))
    expect(step.drop.rows).toHaveLength(3)
    const made = step.drop.rows[2]
    expect(made).toMatchObject({ id: "row3", items: [{ id: "A2" }] })
    // The new row is placed so the tile is under the pointer: 26 in past the grip, 8 down, and half a tile.
    expect(made?.x).toBeCloseTo(300 - 51, 4)
    expect(made?.y).toBeCloseTo(330 - 33, 4)
    expect(step.floating).toBeFalsy()
    expectNear(middleOf(step.preview(), "A2"), { x: 300, y: 330 })
    expect(ids(step.drop, [1])).toEqual(["B2", "C2"])
  })

  it("moves a row with its tiles into another row", () => {
    // row1-1's middle is at 213 across, 41 down; at the end of row2 it would be at 291, 141.
    const { step } = moveThrough(press(example, start, "row1-1"), towards({ x: 213, y: 41 }, { x: 291, y: 141 }))
    expect(ids(step.drop, [1])).toEqual(["A2", "B2", "C2", "row1-1"])
    expect(ids(step.drop, [1, 3])).toEqual(["A1-1", "B1-1"])
    expectNear(middleOf(step.preview(), "row1-1"), { x: 291, y: 141 })
  })
})

describe("Nodes and noodles", () => {
  const { example } = NodesAndNoodles
  const start = example.initial
  // C's input is at 380, 74; A's output at 110, 75; B's input at 200, 44 and its output at 290, 44.

  it("snaps a wire's free end onto a port, and lets it go far from every port", () => {
    const held = press(example, start, "wire-w2-to")
    const snapped = moveThrough(held, towards({ x: 340, y: 130 }, { x: 386, y: 80 }))
    expect(snapped.step.drop.wires["w2"]?.to).toEqual({ type: "on-port", nodeId: "C", port: "in" })
    expectNear(middleOf(snapped.step.preview(), "wire-w2-to"), { x: 380, y: 74 })
    const loose = moveThrough(snapped.held, towards({ x: 386, y: 80 }, { x: 300, y: 180 }))
    const end = loose.step.drop.wires["w2"]?.to
    expect(end?.type).toBe("free")
    expectNear(end?.type === "free" ? end : { x: NaN, y: NaN }, { x: 300, y: 180 })
  })

  it("drags a new wire out of an open port and onto another", () => {
    const held = press(example, start, "node-C:in-in")
    const first = moveThrough(held, [{ x: 378, y: 74 }]).step
    expect(first.part).toBe("wire-w0-from")
    expect(Object.keys(first.drop.wires)).toEqual(["w1", "w2", "w0"])
    const { step } = moveThrough(held, towards({ x: 380, y: 74 }, { x: 113, y: 78 }))
    expect(step.drop.wires["w0"]).toEqual({
      from: { type: "on-port", nodeId: "A", port: "out" },
      to: { type: "on-port", nodeId: "C", port: "in" }
    })
    expect(example.check?.(step.drop)).toBe(true)
  })

  it("moves a node with its wires", () => {
    const { step } = moveThrough(press(example, start, "node-A"), towards({ x: 65, y: 65 }, { x: 95, y: 85 }))
    expect(step.drop.nodes["A"]?.x).toBeCloseTo(50, 4)
    expect(step.drop.nodes["A"]?.y).toBeCloseTo(50, 4)
    const wire = markOf(step.preview(), "wire-path-w1").shape
    const [verb, x, y] = wire.type === "path" ? (wire.segments[0] ?? []) : []
    expect(verb).toBe("M")
    expectNear({ x: Number(x), y: Number(y) }, { x: 140, y: 95 })
  })

  it("deletes a node dropped on the bin and frees the wires on it", () => {
    const bin = { x: NodesAndNoodles.BIN.x + 24, y: NodesAndNoodles.BIN.y + 22 }
    const { step } = moveThrough(press(example, start, "node-B"), towards({ x: 245, y: 34 }, bin))
    expect(Object.keys(step.drop.nodes)).toEqual(["A", "C"])
    expect(step.drop.wires["w1"]?.to).toEqual({ type: "free", x: 200, y: 44 })
    expect(step.drop.wires["w2"]?.from).toEqual({ type: "free", x: 290, y: 44 })
    // The node floats over the bin with its ports, and the rest shows it gone.
    expect(step.floating).toBe(true)
    const shown = step.preview()
    expectNear(middleOf(shown, "node-B"), bin)
    expect(PictureOps.find(shown, "node-B:in-in")).toBeDefined()
    // Short of the bin, the node only moves.
    const short = moveThrough(press(example, start, "node-B"), towards({ x: 245, y: 34 }, { x: 400, y: 150 })).step
    expect(Object.keys(short.drop.nodes)).toEqual(["A", "B", "C"])
    expect(short.floating).toBeFalsy()
  })

  it("deletes a wire with both ends free when it's dropped", () => {
    const binned = NodesAndNoodles.withoutNode(start, "B")
    const { step } = moveThrough(press(example, binned, "wire-w2-from"), towards({ x: 290, y: 44 }, { x: 300, y: 150 }))
    expect(step.drop.wires["w2"]).toBeUndefined()
    expect(Object.keys(step.drop.wires)).toEqual(["w1"])
    // Until the release, the end follows the pointer.
    expectNear(middleOf(step.preview(), "wire-w2-from"), { x: 300, y: 150 })
  })
})

describe("Chain of links", () => {
  const { example, LINK_LENGTH } = ChainOfLinks
  const start = example.initial
  const lengths = (state: ChainOfLinks.State): ReadonlyArray<number> =>
    state.dots.slice(1).map((dot, index) => {
      const previous = state.dots[index] ?? dot
      return Math.hypot(dot.x - previous.x, dot.y - previous.y)
    })

  it("pulls the other links after the dot held, each a link's length from the next", () => {
    // The last dot is at 480, 200.
    const { step, chained } = moveThrough(press(example, start, "dot-9"), towards({ x: 480, y: 200 }, { x: 480, y: 80 }))
    expect(chained).toBe(true)
    expectNear(step.drop.dots[9] ?? { x: NaN, y: NaN }, { x: 480, y: 80 })
    for (const length of lengths(step.drop)) expect(length).toBeCloseTo(LINK_LENGTH, 6)
    expect(step.drop.dots[8]?.y).toBeLessThan(200)
    expect(step.drop.dots[0]?.x).toBeGreaterThan(start.dots[0]?.x ?? 0)
  })

  it("keeps the shape each step leaves, so a path pulls the chain otherwise than a jump", () => {
    const end = { x: 300, y: 60 }
    const walked = moveThrough(press(example, start, "dot-0"), towards({ x: 120, y: 200 }, end)).step.drop
    const jumped = moveThrough(press(example, start, "dot-0"), [end]).step.drop
    expectNear(walked.dots[0] ?? { x: NaN, y: NaN }, end)
    expectNear(jumped.dots[0] ?? { x: NaN, y: NaN }, end)
    const apart = Math.hypot((walked.dots[9]?.x ?? 0) - (jumped.dots[9]?.x ?? 0), (walked.dots[9]?.y ?? 0) - (jumped.dots[9]?.y ?? 0))
    expect(apart).toBeGreaterThan(1)
  })
})
