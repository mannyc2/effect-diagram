/** `Motion.along`: a mark, a part or a group sent along a path. */
import * as Motion from "@effect-diagram/motion/Motion"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Viewport from "@effect-diagram/scene/Viewport"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Number from "effect/Number"

describe("Motion.along sends a part or a group as one thing, its middle on the way", () => {
  const box = (id: string, x: number, y: number, width: number, height: number, more: object = {}): Scene.Rect => ({
    _tag: "Rect",
    id,
    role: "node",
    x,
    y,
    width,
    height,
    ...more
  })
  // A truck, a body and a wheel under it: 40 by 25 at 0, 0, so its middle is (20, 12.5). A sign, 40 by 10 at
  // 200, 100: a post and its words, one part.
  const marks = [
    box("body", 0, 0, 40, 20, { group: "truck" }),
    box("wheel", 5, 15, 10, 10, { group: "truck" }),
    box("sign#post", 200, 100, 20, 10, { part: "sign" }),
    box("sign#words", 220, 100, 20, 10, { part: "sign" })
  ]
  const street = { ...Scene.empty(400, 200), groups: [{ id: "truck" }], marks }
  const road = Scene.polyline([{ x: 0, y: 40 }, { x: 300, y: 40 }])
  const played = (scene: Scene.Scene, ...clips: ReadonlyArray<Motion.Clip>) =>
    Array.reduce(clips, Motion.add(Motion.empty, Motion.show(scene)), (tl, clip) => Motion.add(tl, clip))
  /** The middle of what a name picks, as drawn, to a millionth of a px. */
  const middle = (tl: Motion.Timeline, ms: number, name: string) => {
    const b = Scene.boundsOf(tl.sample(ms), [name])
    return Array.map([b.x + b.width / 2, b.y + b.height / 2], Number.round(6))
  }

  it("by a group's name or a part's key, each mark of it as far; marks named one by one each go there", () => {
    // The body's middle is 2.5 above the truck's, the wheel's 10 left of it and 7.5 below.
    const truck = played(street, Motion.along("truck", road, { duration: 1000 }))
    expect(Array.map([0, 500, 1000, 1200], (t) => middle(truck, t, "truck"))).toEqual(
      [[0, 40], [150, 40], [300, 40], [300, 40]]
    )
    expect([middle(truck, 500, "body"), middle(truck, 500, "wheel")]).toEqual([[150, 37.5], [140, 47.5]])
    expect(middle(truck, 500, "sign")).toEqual([220, 105])
    const sign = played(street, Motion.along("sign", road, { duration: 1000 }))
    expect([middle(sign, 500, "sign#post"), middle(sign, 500, "sign#words")]).toEqual([[140, 40], [160, 40]])
    const each = played(street, Motion.along(["body", "wheel"], road, { duration: 1000 }))
    expect([middle(each, 500, "body"), middle(each, 500, "wheel")]).toEqual([[150, 40], [150, 40]])
    // A name nothing has is told as any other step's.
    const lost = Motion.audit(played(street, Motion.along("van", road, { duration: 1000 })))
    expect(Array.map(lost, (f) => [f.problem.at, f.problem.message])).toEqual(
      [["/steps/1/targets/0", "nothing is named van"]]
    )
  })

  it("as it is drawn, whatever other steps do in it or to it", () => {
    // The body comes when the truck is halfway: the wheel is where it is in the whole truck before that too.
    const late = played(
      street,
      Motion.all([
        Motion.along("truck", road, { duration: 1000 }),
        Motion.seq([Motion.hold(500), Motion.reveal("body", { duration: 100, preset: "fade" })])
      ])
    )
    expect(Array.map([400, 800], (t) => middle(late, t, "wheel"))).toEqual([[110, 47.5], [230, 47.5]])
    // A move of its own lies over the way, and its last way is the one that counts.
    const lifted = played(
      street,
      Motion.along("truck", road, { duration: 100 }),
      Motion.animate("truck", [{ pose: { y: -30 } }], { duration: 100 }),
      Motion.along("truck", road, { duration: 100, from: 1, to: 0 })
    )
    expect(Array.map([200, 300], (t) => middle(lifted, t, "truck"))).toEqual([[300, 10], [0, 10]])
  })

  it("where the path is drawn, from inside a posed group and through a viewport, by the names of groups too", () => {
    // The street is drawn twice its size from (100, 0): the truck, 80 by 50 there, still comes to the road's end.
    const posed: Scene.Scene = {
      ...street,
      groups: [
        { id: "street", pose: { x: 100, scale: 2, origin: { x: 0, y: 0 } } },
        { id: "truck", parent: "street" },
        { id: "depot", pose: { x: 50 } }
      ],
      marks: [...marks, box("shed", 300, 90, 20, 20, { group: "depot" })]
    }
    const along = played(posed, Motion.along("truck", road, { duration: 100 }))
    expect([middle(along, 0, "truck"), middle(along, 100, "truck")]).toEqual([[0, 40], [300, 40]])
    // The shed is drawn 50 to the right of where it says, its middle at (360, 100).
    const home = played(posed, Motion.along("truck", ["sign", "depot"], { duration: 100 }))
    expect([middle(home, 0, "truck"), middle(home, 100, "truck")]).toEqual([[220, 105], [360, 100]])
    // A frame of twice the size shows all of it at twice the size.
    const framed = Motion.inViewport(along, Viewport.make({ width: 800, height: 400 }))
    expect(middle(framed, 100, "truck")).toEqual([600, 80])
  })
})
