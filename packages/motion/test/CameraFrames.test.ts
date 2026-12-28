/**
 * What a camera shows: the point of the scene in the middle of the frame, how near it is and how far it is turned, read
 * from the map the frame is drawn through. A box `w` by `h` fits into 400 by 200 at the lesser of `400 / w` and
 * `200 / h`. `a` is 40 by 20 at (10, 30), `b` 60 by 30 at (100, 70), `c` 50 by 70 at (240, 20): together 150 by 70 about
 * (85, 65) for `a` and `b`, 280 by 80 about (150, 60) for all.
 */
import * as Motion from "@effect-diagram/motion/Motion"
import * as Position from "@effect-diagram/motion/Position"
import * as Geometry from "@effect-diagram/scene/Geometry"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Viewport from "@effect-diagram/scene/Viewport"
import { describe, expect, it } from "@effect/vitest"
import { pipe } from "effect/Function"
import { box, drawnAs, line, middleOf, rounded, uneven } from "./boxes.ts"

const shown = Motion.add(Motion.empty, Motion.show(uneven))
type CameraOptions = Exclude<Parameters<typeof Motion.camera>[0], "reset">
const onto = (options: Partial<CameraOptions>) =>
  Motion.camera({ duration: 400, curve: "linear", padding: 0, ...options })

/** The point in the middle of the frame, px of the frame to one of the scene, and degrees clockwise. */
const view = (scene: Scene.Scene) => {
  const map = scene.camera ?? Geometry.ID
  const back = Geometry.invert(map)
  const middle = Geometry.apply(back, { x: scene.width / 2, y: scene.height / 2 })
  return [
    [rounded(middle.x), rounded(middle.y)],
    rounded(Math.hypot(map[0], map[1])),
    rounded(Math.atan2(map[1], map[0]) * 180 / Math.PI)
  ]
}
const home = [[200, 100], 1, 0]

describe("a camera frames", () => {
  const cases: ReadonlyArray<
    readonly [name: string, options: Partial<CameraOptions>, middle: ReadonlyArray<number>, zoom: number, turn?: number]
  > = [
    ["a mark, as near as its height fits", { focus: "c" }, [265, 55], 200 / 70],
    ["several, as near as their width fits", { focus: ["a", "b"] }, [85, 65], 400 / 150],
    ["with room around them", { focus: ["a", "b"], padding: 10 }, [85, 65], 200 / 90],
    ["with 24 px around where it says nothing", { focus: "c", padding: undefined }, [265, 55], 200 / 118],
    ["a box of the scene", { focus: { x: 50, y: 20, width: 100, height: 20 } }, [100, 30], 4],
    ["a box with room around it", { focus: { x: 50, y: 20, width: 100, height: 20 }, padding: 15 }, [
      100,
      30
    ], 400 / 130],
    ["all that is drawn", { focus: "all" }, [150, 60], 400 / 280],
    ["what a selection picks", { focus: { ids: ["c"] } }, [265, 55], 200 / 70],
    ["all that is drawn, for a selection that picks nothing", { focus: { role: "title" } }, [150, 60], 400 / 280],
    ["at the zoom it is given, nearer", { focus: "c", zoom: 5 }, [265, 55], 5],
    ["at the zoom it is given, or less near", { focus: "c", zoom: 1.5 }, [265, 55], 1.5],
    // Lying on its side 70 across and 50 down; on its corner (50 + 70) / √2 each way.
    ["turned a quarter, as near as it fits lying down", { focus: "c", rotate: 90 }, [265, 55], 4, 90],
    [
      "turned by any angle, as near as its corners fit",
      { focus: "c", rotate: 45 },
      [265, 55],
      200 * Math.SQRT2 / 120,
      45
    ],
    ["turned the other way", { focus: "c", rotate: -90 }, [265, 55], 4, -90]
  ]
  for (const [name, options, middle, zoom, turn = 0] of cases) {
    it(name, () => {
      expect(view(Motion.add(shown, onto(options)).sample(400))).toEqual([middle, rounded(zoom), turn])
    })
  }

  it("the whole scene when what it names is not there, or has no height or no width", () => {
    const at = (focus: CameraOptions["focus"]) =>
      view(
        Motion.add(Motion.add(Motion.empty, Motion.show(Scene.overlay(uneven, [line]))), onto({ focus })).sample(400)
      )
    expect(at("nobody")).toEqual(home)
    expect(at({ x: 10, y: 10, width: 0, height: 50 })).toEqual(home)
    // A line from side to side; with room around it, it is a box.
    expect(at("line")).toEqual(home)
    // What is there of several is framed.
    expect(at(["nobody", "c"])).toEqual([[265, 55], rounded(200 / 70), 0])
  })

  it("no nearer than its most zoom and no farther than its least, where a step gives them", () => {
    const at = (limits: { readonly minZoom?: number; readonly maxZoom?: number }) =>
      view(
        Motion.timeline([{ _tag: "Show", scene: uneven }, {
          _tag: "Camera",
          duration: 0,
          frame: ["c"],
          padding: 0,
          ...limits
        }]).sample(0)
      )[1]
    expect(at({})).toBe(rounded(200 / 70))
    expect(at({ maxZoom: 2 })).toBe(2)
    expect(at({ maxZoom: 9 })).toBe(rounded(200 / 70))
    expect(at({ minZoom: 4 })).toBe(4)
    expect(at({ minZoom: 1 })).toBe(rounded(200 / 70))
  })
})

describe("into a viewport", () => {
  // 600 by 340 are safe of 800 by 400, about (400, 210).
  const safe = { top: 40, right: 100, bottom: 20, left: 100 }
  const wide = Viewport.make({ width: 800, height: 400, safe })

  it("frames into its safe box: as near as fits there, in the middle of it", () => {
    const uneasy = Viewport.make({ width: 800, height: 400, safe: { ...safe, left: 60 } })
    const at = (viewport: Viewport.Viewport, focus: string | ReadonlyArray<string>) =>
      Motion.inViewport(Motion.add(shown, onto({ focus })), viewport).sample(400)
    // 340 px for the 70 of `c`; 600 for the 150 of the two.
    expect(drawnAs(at(wide, "c"), "c")).toEqual({
      at: [400, 210],
      size: [rounded(50 * 340 / 70), 340],
      turn: 0,
      opacity: 1
    })
    expect(drawnAs(at(wide, ["a", "b"]), "a")?.size).toEqual([160, 80])
    // More room on the right than on the left: the middle is 20 px off.
    expect(middleOf(at(uneasy, "c"), "c")).toEqual([380, 210])
  })

  it("holds a scene of another size by its fit, in the middle", () => {
    // Twice as wide and four times as high as the scene. `a` is about (30, 40), 170 left of and 60 above its middle.
    const held: ReadonlyArray<readonly [fit: NonNullable<Viewport.Viewport["fit"]>, k: number]> = [["contain", 2], [
      "cover",
      4
    ], ["none", 1]]
    for (const [fit, k] of held) {
      const tl = Motion.inViewport(shown, Viewport.make({ width: 800, height: 800, fit }))
      expect(drawnAs(tl.sample(0), "a"), fit).toEqual({
        at: [400 - 170 * k, 400 - 60 * k],
        size: [40 * k, 20 * k],
        turn: 0,
        opacity: 1
      })
    }
  })

  it("holds a scene of no size as it is, from the middle on", () => {
    const sizeless = Motion.show({ ...uneven, width: 0, height: 0 })
    for (const fit of ["contain", "cover"] as const) {
      const tl = Motion.inViewport(
        Motion.add(Motion.empty, sizeless),
        Viewport.make({ width: 800, height: 600, fit })
      )
      expect(drawnAs(tl.sample(0), "a"), fit).toEqual({ at: [430, 340], size: [40, 20], turn: 0, opacity: 1 })
    }
  })

  it("comes home to all of the scene in the frame", () => {
    const tl = pipe(
      Motion.inViewport(shown, Viewport.make({ width: 800, height: 800 })),
      Motion.add(onto({ focus: "c" })),
      Motion.add(Motion.camera("reset", { duration: 100 }))
    )
    expect(drawnAs(tl.sample(400), "c")?.at).toEqual([400, 400])
    expect(drawnAs(tl.sample(500), "a")).toEqual({ at: [60, 280], size: [80, 40], turn: 0, opacity: 1 })
  })
})

describe("on its way a camera", () => {
  it("shows a box that goes evenly from the one it had to the one it goes to, along its curve", () => {
    const tl = Motion.add(shown, onto({ focus: "c" }))
    expect(view(tl.sample(0))).toEqual(home)
    // Half way from all, 400 by 200, to `c`: 225 by 135 at (120, 10).
    expect(view(tl.sample(200))).toEqual([[232.5, 77.5], rounded(200 / 135), 0])
    // A quarter: 312.5 by 167.5 at (60, 5).
    expect(view(tl.sample(100))).toEqual([[216.25, 88.75], rounded(200 / 167.5), 0])
    // It keeps its frame.
    expect(view(tl.sample(9000))).toEqual(view(tl.sample(400)))
  })

  it("turns evenly too, and changes its zoom from the limits it had to its own", () => {
    const turned = Motion.add(shown, onto({ focus: { x: 0, y: 0, width: 400, height: 200 }, rotate: 40 }))
    expect(view(turned.sample(100))[2]).toBe(10)
    // All of the scene at three times its size: half way there twice.
    const near = Motion.add(shown, onto({ focus: { x: 0, y: 0, width: 400, height: 200 }, zoom: 3 }))
    expect(view(near.sample(200))).toEqual([[200, 100], 2, 0])
  })

  it("starts from where the one before it stands", () => {
    const tl = Motion.add(
      Motion.add(shown, onto({ focus: "c" })),
      onto({ focus: ["a", "b"] }),
      Position.after(100)
    )
    // It stands on `c` until 500; half way from there the box is 100 by 70 at (125, 25).
    expect(view(tl.sample(500))).toEqual([[265, 55], rounded(200 / 70), 0])
    expect(view(tl.sample(700))).toEqual([[175, 60], rounded(200 / 70), 0])
    expect(view(tl.sample(900))).toEqual([[85, 65], rounded(400 / 150), 0])
  })

  it("goes along ease-in-out where it is given no curve", () => {
    const at = (curve: Motion.Curve | undefined, time: number) =>
      view(Motion.add(shown, onto({ focus: "c", curve })).sample(time))
    expect(at(undefined, 100)).toEqual(at("ease-in-out", 100))
    expect(at(undefined, 100)).not.toEqual(at("linear", 100))
  })
})

describe("a camera that follows", () => {
  // `a` goes 200 px to the right in 400 ms, the camera's length, and 100 down in the 400 after.
  const moving = (camera: Motion.Clip) =>
    Motion.add(
      shown,
      Motion.all([
        Motion.animate("a", [{ pose: { x: 200 } }, { pose: { y: 100 } }], { duration: 800, curve: "linear" }),
        camera
      ])
    )

  it("has its target in the middle for as long as it stays, one that does not where it was", () => {
    const follows = moving(onto({ follow: "a" }))
    const stays = moving(onto({ focus: "a" }))
    for (const time of [400, 600, 800, 900]) {
      expect(middleOf(follows.sample(time), "a"), `${time} ms`).toEqual([200, 100])
      expect(view(stays.sample(time)), `${time} ms`).toEqual([[30, 40], 10, 0])
    }
  })

  it("is on its way to where its target is by then", () => {
    // At 200 ms `a` is at (130, 40), 40 by 20; the box is half way there from the whole.
    expect(view(moving(onto({ follow: "a" })).sample(200))).toEqual([[165, 70], rounded(200 / 110), 0])
  })
})

describe("a show after a camera", () => {
  const next = Scene.overlay(Scene.empty(400, 200), [box("a", 10, 30, 40, 20)])
  const shows = (options: Parameters<typeof Motion.show>[1]) =>
    Motion.add(Motion.add(shown, onto({ focus: "c" })), Motion.show(next, options))

  it("eases the view home over its transition, at an even pace", () => {
    const tl = shows({ duration: 200, transition: { curve: "ease-in" } })
    expect(view(tl.sample(400))).toEqual([[265, 55], rounded(200 / 70), 0])
    expect(view(tl.sample(500))).toEqual([[232.5, 77.5], rounded(200 / 135), 0])
    expect(tl.sample(600)).toBe(next)
  })

  it("leaves the view as it is where it says so, for a later camera to move", () => {
    const tl = Motion.add(shows({ duration: 200, preserveCamera: true }), Motion.camera("reset", { duration: 100 }))
    expect(view(tl.sample(600))).toEqual([[265, 55], rounded(200 / 70), 0])
    expect(tl.sample(700)).toBe(next)
  })

  it("has the next camera start from the whole scene again", () => {
    const tl = Motion.add(shows({ duration: 200 }), onto({ focus: { x: 0, y: 0, width: 100, height: 50 } }))
    expect(view(tl.sample(600))).toEqual(home)
    // Half way from the whole, 250 by 125 at the corner.
    expect(view(tl.sample(800))).toEqual([[125, 62.5], 1.6, 0])
  })
})
