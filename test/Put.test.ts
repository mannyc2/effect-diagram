import { describe, expect, it } from "@effect/vitest"
import { pipe, Schema } from "effect"
import { Mark, Picture } from "effect-diagram"
import { Put } from "effect-diagram/score/act"

// One picture put in another (handoffs/parcel-library/IDEAS.md, item 1): both maps, a part's anchor, the floor under a
// point, and layers stacked each through its own view, as a page scrolls under a screen that holds still.

const mark = (id: string, shape: Mark.Shape, extra: Partial<Mark.Mark> = {}): Mark.Mark => ({ id, role: "part", of: [], shape, ...extra })
const picture = (marks: ReadonlyArray<Mark.Mark>, width = 100, height = 100): Mark.Picture => ({ width, height, marks })
const near = (a: Mark.Point | undefined, b: Mark.Point): void => {
  expect(a?.x).toBeCloseTo(b.x, 9)
  expect(a?.y).toBeCloseTo(b.y, 9)
}

// A guest of every kind of shape, one with a turn and a scale of its own, and words.
const GUEST = picture([
  mark("body", { type: "box", x: 10, y: 20, width: 40, height: 30, radius: 4 }, { strokeWidth: 2 }),
  mark("eye", { type: "ellipse", cx: 20, cy: 30, rx: 3, ry: 2 }, { turn: { angle: 30, x: 0, y: 0 }, scale: { by: 2, x: 20, y: 30 } }),
  mark("arm", { type: "path", segments: [["M", 50, 35], ["C", 60, 35, 70, 30, 70, 20], ["L", 75, 15], ["Z"]] }, { turn: { angle: -15, x: 50, y: 35 } }),
  mark("says", { type: "text", x: 12, y: 0, width: 30, height: 12 }, { words: Picture.words("hi", { size: 10 }) })
])
const PUT: Put.Put = { at: { x: 200, y: 150 }, anchor: { x: 30, y: 50 }, scale: 1.5, turn: 40 }

/** Every corner of a mark's shape where the page draws it: the box's, the ellipse's box's, or each point of the path. */
const drawn = (each: Mark.Mark): ReadonlyArray<Mark.Point> => {
  const shape = each.shape
  const points: ReadonlyArray<Mark.Point> = shape.type === "path"
    ? shape.segments.flatMap((segment) => (segment[0] === "Z" ? [] : segment[0] === "C" ? [{ x: segment[1], y: segment[2] }, { x: segment[3], y: segment[4] }, { x: segment[5], y: segment[6] }] : [{ x: segment[1], y: segment[2] }]))
    : shape.type === "ellipse"
    ? [{ x: shape.cx - shape.rx, y: shape.cy }, { x: shape.cx + shape.rx, y: shape.cy }, { x: shape.cx, y: shape.cy - shape.ry }, { x: shape.cx, y: shape.cy + shape.ry }]
    : [{ x: shape.x, y: shape.y }, { x: shape.x + shape.width, y: shape.y }, { x: shape.x, y: shape.y + shape.height }, { x: shape.x + shape.width, y: shape.y + shape.height }]
  return points.map((point) => Mark.place(each, point))
}

describe("a picture put in another", () => {
  it("maps a point of the guest's own into the host and back, the anchor on its point", () => {
    near(Put.toHost(PUT, { x: 30, y: 50 }), { x: 200, y: 150 })
    // A step right of the anchor goes 1.5 times as far, turned 40 degrees clockwise: down and right on the page.
    const right = Put.toHost(PUT, { x: 40, y: 50 })
    near(right, { x: 200 + 15 * Math.cos((40 * Math.PI) / 180), y: 150 + 15 * Math.sin((40 * Math.PI) / 180) })
    for (const point of [{ x: 0, y: 0 }, { x: 73, y: -12 }, { x: 30, y: 50 }]) near(Put.toOwn(PUT, Put.toHost(PUT, point)), point)
    near(pipe(PUT, Put.toHost({ x: 30, y: 50 })), { x: 200, y: 150 })
    expect(Schema.decodeUnknownSync(Put.Put)({ at: { x: 1, y: 2 } })).toEqual({ at: { x: 1, y: 2 } })
    expect(() => Schema.decodeUnknownSync(Put.Put)({ at: { x: 1, y: 2 }, scale: 0 })).toThrow()
  })

  it("draws each mark where the put takes it, its own turn and scale kept, under the prefix", () => {
    const host = picture([mark("ground", { type: "box", x: 0, y: 0, width: 400, height: 300 })], 400, 300)
    const put = Put.into(host, GUEST, { ...PUT, prefix: "guest" })
    expect(put.marks.map((each) => each.id)).toEqual(["ground", "guest.body", "guest.eye", "guest.arm", "guest.says"])
    expect(pipe(host, Put.into(GUEST, { ...PUT, prefix: "guest" }))).toEqual(put)
    // Each corner the page draws lands where the guest's own corner, put, does.
    for (const own of GUEST.marks) {
      const there = put.marks.find((each) => each.id === `guest.${own.id}`)!
      const want = drawn(own).map((point) => Put.toHost(PUT, point))
      drawn(there).forEach((point, at) => near(point, want[at]!))
    }
    const body = put.marks.find((each) => each.id === "guest.body")!
    expect(body.strokeWidth).toBeCloseTo(3, 9)
    expect(body.shape.type === "box" ? body.shape.radius : undefined).toBeCloseTo(6, 9)
    expect(put.marks.find((each) => each.id === "guest.says")?.words?.size).toBeCloseTo(15, 9)
  })

  it("keeps the marks the caller keeps, and a put of no turn turns nothing", () => {
    const kept = Put.marks(GUEST, { at: { x: 5, y: 5 }, prefix: "g", keep: (each) => each.id !== "says" })
    expect(kept.map((each) => each.id)).toEqual(["g.body", "g.eye", "g.arm"])
    expect(kept[0]?.turn).toBeUndefined()
    expect(kept[0]?.shape).toEqual({ type: "box", x: 15, y: 25, width: 40, height: 30, radius: 4 })
  })
})

describe("what a figure stands on and reaches for", () => {
  const HOST = picture([
    mark("node:a", { type: "box", x: 10, y: 40, width: 30, height: 20 }),
    mark("node:a:label", { type: "text", x: 14, y: 44, width: 22, height: 12 }),
    mark("node:b", { type: "box", x: 60, y: 70, width: 30, height: 20 }, { turn: { angle: 90, x: 75, y: 80 } }),
    mark("ground", { type: "path", segments: [["M", 0, 95], ["L", 100, 95]] }),
    mark("hill", { type: "path", segments: [["M", 0, 90], ["L", 50, 80], ["L", 100, 90], ["Z"]] }, { fill: "fg" })
  ])

  it("puts an anchor on a side of a part's box, every mark of the part counted", () => {
    expect(Put.anchor(HOST, "node:a")).toEqual({ x: 25, y: 50 })
    expect(Put.anchor(HOST, "node:a", "top")).toEqual({ x: 25, y: 40 })
    expect(Put.anchor(HOST, "node:a", "bottom-right")).toEqual({ x: 40, y: 60 })
    // node:b is turned a quarter, so its box stands upright.
    near(Put.anchor(HOST, "node:b", "top-left"), { x: 65, y: 65 })
    expect(Put.anchor(HOST, "node:c")).toBeUndefined()
    expect(pipe(HOST, Put.anchor("node:a", "left"))).toEqual({ x: 10, y: 50 })
  })

  it("finds the floor straight down: a box's top, not its bottom, a line alone, a slope", () => {
    expect(Put.floor(HOST, { x: 25, y: 0 })).toMatchObject({ y: 40, mark: { id: "node:a" } })
    // Inside node:a its own top is above and its bottom faces down, so the floor is the hill's slope under it.
    expect(Put.floor(HOST, { x: 25, y: 50 })?.y).toBeCloseTo(85, 9)
    expect(Put.floor(HOST, { x: 25, y: 50 })?.mark.id).toBe("hill")
    // Past the hill's top, the ground's line: the hill's bottom edge faces down.
    expect(Put.floor(HOST, { x: 50, y: 85 })?.mark.id).toBe("ground")
    expect(Put.floor(HOST, { x: 50, y: 96 })).toBeUndefined()
    expect(Put.floor(HOST, { x: 25, y: 0 }, (each) => each.id !== "node:a" && each.id !== "node:a:label")?.mark.id).toBe("hill")
  })

  it("stacks layers each through its view: the page scrolled under a screen held still", () => {
    const page = picture([mark("copy", { type: "box", x: 100, y: 300, width: 40, height: 20 })], 800, 2000)
    const screen = picture([mark("hand", { type: "ellipse", cx: 120, cy: 210, rx: 8, ry: 8 })], 400, 300)
    const stacked = Put.stack([{ name: "page", picture: page, view: { x: 0, y: 100, width: 800, height: 600 } }, { name: "screen", picture: screen }], { width: 400, height: 300 })
    expect(stacked.marks.map((each) => [each.id, each.layer])).toEqual([["page.copy", "page"], ["screen.hand", "screen"]])
    // The page at half size, 100 pixels up: copy's middle at 120, 310 of the page is at 60, 105 of the room.
    near(Put.anchor(stacked, "page.copy"), { x: 60, y: 105 })
    near(Put.anchor(stacked, "screen.hand"), { x: 120, y: 210 })
  })
})
