/** A timeline's camera: where it looks, how it gets there, and what the next one starts from. */
import * as Motion from "@effect-diagram/motion/Motion"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import { base } from "./boxes.ts"

describe("A camera and the one before it", () => {
  const played = (...clips: ReadonlyArray<Motion.Clip>) =>
    Array.reduce(clips, Motion.add(Motion.empty, Motion.show(base)), (tl, clip) => Motion.add(tl, clip))
  const camera = (tl: Motion.Timeline, ms: number) => Array.map(tl.sample(ms).camera ?? [], Number.round(4))
  /** A frame of 100 by 50 is seen at 4 times its size in the scene's 400 by 200, with no room round it. */
  const onto = (x: number, y: number, options: object = {}) =>
    Motion.camera({
      focus: { x, y, width: 100, height: 50 },
      padding: 0,
      duration: 1000,
      curve: "linear",
      ...options
    })

  it("goes back as far as its curve does, but not to where nothing is left to see", () => {
    // Halfway in time the curve is a quarter of the way back.
    const curve = { _tag: "Bezier", points: [1 / 3, -1, 2 / 3, 0] } as const
    // From 400 wide to 100 that is 475 wide, and 400 / 475 is 0.8421.
    const inward = played(onto(0, 0, { curve }))
    expect(camera(inward, 500)).toEqual([0.8421, 0, 0, 0.8421, 0, 0])
    // From 100 wide to 400 it would be 25: the camera stops at 50, 8 times the size.
    const outward = played(onto(0, 0), onto(0, 0, { focus: { x: 0, y: 0, width: 400, height: 200 }, curve }))
    expect([camera(outward, 1000)[0], camera(outward, 1500)[0]]).toEqual([4, 8])
  })

  it("goes on from where that one is, on its way or where it followed its target to", () => {
    // Halfway from the whole, 400 by 200, to 100 by 50 in its corner, the camera is on the 250 by 125 there: 1.6 times
    // the size. That is where the next one starts.
    const cut = played(Motion.all([onto(0, 0), Motion.seq([Motion.hold(500), onto(200, 100)])]))
    expect([camera(cut, 499.999999), camera(cut, 500), camera(cut, 1500)]).toEqual(
      [[1.6, 0, 0, 1.6, 0, 0], [1.6, 0, 0, 1.6, 0, 0], [4, 0, 0, 4, -800, -400]]
    )
    // `a`, 40 square with 20 px round it, is seen at 2.5 times its size. It ends 100 to the right, and so the view.
    const followed = played(
      Motion.all([
        Motion.animate("a", [{ pose: { x: 100 } }], { duration: 1000, curve: "linear" }),
        Motion.camera({ follow: "a", padding: 20, duration: 1000, curve: "linear" })
      ]),
      onto(0, 0)
    )
    // The middle of `a`, (160, 100), in the middle of the view: 200 - 2.5 * 160 and 100 - 2.5 * 100.
    expect([camera(followed, 999.999999), camera(followed, 1000)]).toEqual(
      Array.makeBy(2, () => [2.5, 0, 0, 2.5, -200, -150])
    )
  })
})
