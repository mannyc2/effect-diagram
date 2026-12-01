import { describe, expect, it } from "@effect/vitest"
import { Figure, type Mark } from "effect-diagram"
import { Contact, Put } from "effect-diagram/score/act"
import { Flowchart } from "effect-diagram/types"
import { Cast, draw, Layout, Motion, Poses, type Rig } from "../examples/character/index.ts"

// A character on a diagram (handoffs/character-kit/BRIEF.md, step 2): the diagram put in a scene, Parcel put on what
// he stands on, a node's top or the ground, and his hand put on a part the diagram's figure names by its anchor,
// `Motion.reach(model, side, Put.toOwn(put, anchor))`, each checked off the picture drawn.

const FLOW: Flowchart.Model = { title: "Checkout", nodes: [{ id: "cart", label: "Cart" }, { id: "payment", label: "Payment" }, { id: "done", label: "Done" }], edges: [{ from: "cart", to: "payment" }, { from: "payment", to: "done" }] }
const FIGURE = Figure.make(Flowchart)
const SCENE: Mark.Picture = { width: 1280, height: 480, marks: [{ id: "ground", role: "ground", of: [], shape: { type: "path", segments: [["M", 0, 440], ["L", 1280, 440]] }, stroke: "line" }] }
// The diagram three times its size, its top left corner at 40, 60.
const BOARD: Put.Put = { at: { x: 40, y: 60 }, scale: 3 }
const scene = Put.into(SCENE, Figure.draw(FIGURE, FLOW), { ...BOARD, prefix: "flow" })
const MODEL = Poses.apply(Cast.make("parcel"), "at-ease")

/** Parcel drawn in the scene with his foot on a point, at a size, his own ground and shadow left behind. */
const stood = (model: Rig.Model, at: Mark.Point, scale: number): Readonly<{ put: Put.Put; picture: Mark.Picture }> => {
  const put = { at, anchor: Layout.footAt(model), scale }
  return { put, picture: Put.into(scene, draw({ model, style: "kraft" }), { ...put, prefix: "parcel", keep: (mark) => mark.role !== "ground" && mark.role !== "shadow" && mark.role !== "grip" }) }
}

describe("a character on a diagram", () => {
  it("stands on a node: the floor under him is the node's top, and his drawn bottom is on it", () => {
    const top = Put.anchor(scene, "flow.node:cart", "top")
    const floor = top === undefined ? undefined : Put.floor(scene, { x: top.x, y: top.y - 50 })
    expect(floor?.mark.id).toBe("flow.node:cart")
    expect(floor?.y).toBeCloseTo(60 + 24 * 3, 9)
    const { picture } = stood(MODEL, { x: top?.x ?? 0, y: floor?.y ?? 0 }, 0.6)
    const line = { x: (top?.x ?? 0) - 40, y: floor?.y ?? 0, width: 80, height: 0 }
    expect(Contact.check(picture, { by: "body", at: line, target: "node:cart" }).problem).toBeUndefined()
    // And not on the ground.
    expect(Contact.check(picture, { by: "body", at: { x: 0, y: 440, width: 1280, height: 0 }, target: "ground" }).problem?.code).toBe("contact-off")
  })

  it("reaches a part the figure names by its anchor, his hand put on it through both puts", () => {
    const anchor = Figure.anchors(FIGURE, FLOW)["node:payment"]
    if (anchor === undefined) throw new Error("no anchor")
    const target = Put.toHost(BOARD, anchor)
    // He stands on the ground below it, his feet 110 pixels to its left, where his right hand reaches at his own size.
    const floor = Put.floor(scene, { x: target.x - 110, y: target.y })
    expect(floor?.mark.id).toBe("ground")
    const { put } = stood(MODEL, { x: target.x - 110, y: floor?.y ?? 0 }, 1)
    const reached = Motion.reach(MODEL, "right", Put.toOwn(put, target))
    const { picture } = stood(reached, put.at, 1)
    expect(Contact.check(picture, { by: "parcel.hand.right", at: target, target: "node:payment" }).problem).toBeUndefined()
    // Before he reaches, his hand is far from it.
    expect(Contact.check(stood(MODEL, put.at, 1).picture, { by: "parcel.hand.right", at: target }).near?.distance).toBeGreaterThan(20)
  })
})
