/**
 * Cameras and placements, worked by hand on a screen 100 by 60, whose middle is (50, 30): a quarter turn clockwise takes
 * right to down. A flight is held by what van Wijk and Nuij define it by: one speed all the way, by their measure.
 */
import * as Camera from "@effect-diagram/scene/Camera"
import * as Scene from "@effect-diagram/scene/Scene"
import { describe, expect, it } from "@effect/vitest"
import { pipe } from "effect/Function"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"

const SCREEN = { width: 100, height: 60 }

const near = (found: Scene.Point, x: number, y: number, name = "") => {
  expect(found.x, `x ${name}`).toBeCloseTo(x, 9)
  expect(found.y, `y ${name}`).toBeCloseTo(y, 9)
}

/** Where a camera looks, how near and how turned, to nine places; the same of a placement, by its scale. */
const holds = (found: Camera.Camera | Camera.Placement, x: number, y: number, size: number, rotate = 0) => {
  near(found, x, y)
  expect("zoom" in found ? found.zoom : found.scale, "size").toBeCloseTo(size, 9)
  expect(found.rotate, "rotate").toBeCloseTo(rotate, 9)
  expect(Camera.isCamera(found)).toBe("zoom" in found)
}

const decode = Schema.decodeOption(Camera.Schema)
const encode = Schema.encodeOption(Camera.Schema)

describe("a camera", () => {
  it("looks at the origin, at zoom 1 and unturned, where nothing else is said", () => {
    expect(Camera.make()).toStrictEqual({ [Camera.TypeId]: Camera.TypeId, x: 0, y: 0, zoom: 1, rotate: 0 })
    expect(Camera.identity).toStrictEqual(Camera.make({}))
    expect(Camera.make({ x: 1, y: 2, zoom: 3, rotate: 4 })).toMatchObject({ x: 1, y: 2, zoom: 3, rotate: 4 })
  })

  it("is told by its brand, which a spread keeps", () => {
    expect(Camera.isCamera({ ...Camera.make(), x: 9 })).toBe(true)
    for (const other of [undefined, null, 1, {}, { x: 0, y: 0, zoom: 1, rotate: 0 }, { [Camera.TypeId]: "other" }]) {
      expect(Camera.isCamera(other), JSON.stringify(other)).toBe(false)
    }
  })

  it("is branded when decoded, and written without its brand", () => {
    const plain = { x: 1, y: 2, zoom: 0.5, rotate: -90 }
    expect(decode(plain)).toEqual(Option.some(Camera.make(plain)))
    expect(encode(Camera.make(plain))).toEqual(Option.some(plain))
  })

  for (const [field, value] of [["zoom", 0], ["zoom", -1], ["zoom", NaN], ["x", Infinity], ["rotate", NaN]] as const) {
    it(`does not decode with a ${field} of ${value}`, () => {
      expect(decode({ x: 0, y: 0, zoom: 1, rotate: 0, [field]: value })).toEqual(Option.none())
    })
  }
})

describe("Camera.project and Camera.unproject", () => {
  const cases: ReadonlyArray<readonly [name: string, Camera.Camera, world: Scene.Point, screen: Scene.Point]> = [
    ["the point it looks at", Camera.make({ x: 10, y: 20, zoom: 3 }), { x: 10, y: 20 }, { x: 50, y: 30 }],
    ["a point beside it, zoomed", Camera.make({ x: 10, y: 20, zoom: 2 }), { x: 15, y: 24 }, { x: 60, y: 38 }],
    ["right as down, turned a quarter", Camera.make({ zoom: 2, rotate: 90 }), { x: 5, y: 0 }, { x: 50, y: 40 }],
    ["down as left, turned a quarter", Camera.make({ zoom: 2, rotate: 90 }), { x: 0, y: 5 }, { x: 40, y: 30 }]
  ]
  for (const [name, camera, world, screen] of cases) {
    it(`show ${name}, and bring it back`, () => {
      near(Camera.project(camera, SCREEN, world), screen.x, screen.y)
      near(Option.getOrThrow(Camera.unproject(camera, SCREEN, screen)), world.x, world.y)
    })
  }

  it("have no way back from a zoom that is no finite number above 0", () => {
    for (const zoom of [0, -1, NaN, Infinity]) {
      expect(Camera.unproject(Camera.make({ zoom }), SCREEN, { x: 1, y: 1 }), `${zoom}`).toEqual(Option.none())
    }
  })

  it("are the map toMatrix gives", () => {
    // Twice as big, the middle on (10, 20): 50 - 2 × 10 and 30 - 2 × 20.
    const [a, b, c, d, e, f] = Camera.toMatrix(Camera.make({ x: 10, y: 20, zoom: 2 }), SCREEN)
    expect([a, b, c + 0, d, e, f]).toEqual([2, 0, 0, 2, 30, -10])
    const turned = Camera.toMatrix(Camera.make({ x: 10, y: 20, zoom: 2, rotate: 90 }), SCREEN)
    // By x' = a x + c y + e and y' = b x + d y + f: right goes down, down goes left.
    const expected = [0, 2, -2, 0, 90, 10]
    for (const [i, v] of expected.entries()) expect(turned[i], `${i}`).toBeCloseTo(v, 9)
  })
})

describe("Camera.zoomAt", () => {
  it("keeps the point under the pointer there", () => {
    // 25 right of the middle and 10 up is the world's (25, -10); twice as near, half as far from what it looks at.
    const zoomed = Camera.zoomAt(Camera.identity, 2, { x: 75, y: 20 }, SCREEN)
    holds(zoomed, 12.5, -5, 2)
    const turned = Camera.zoomAt(Camera.make({ x: 3, y: 4, zoom: 0.5, rotate: 90 }), 4, { x: 70, y: 30 }, SCREEN)
    // Right on the screen is up in the world by 20 / 0.5 = 40, and after by 20 / 2 = 10.
    holds(turned, 3, -26, 2, 90)
  })

  it("leaves the camera at a factor, or a zoom, that is no finite number above 0", () => {
    const camera = Camera.make({ x: 1, zoom: 2 })
    for (const factor of [0, -1, NaN, Infinity]) {
      expect(Camera.zoomAt(camera, factor, { x: 0, y: 0 }, SCREEN), `${factor}`).toBe(camera)
    }
    const flipped = Camera.make({ zoom: -1 })
    for (const factor of [2, -2]) expect(Camera.zoomAt(flipped, factor, { x: 0, y: 0 }, SCREEN)).toBe(flipped)
    const near = Camera.make({ zoom: 1e308 })
    expect(Camera.zoomAt(near, 100, { x: 0, y: 0 }, SCREEN)).toBe(near)
  })
})

describe("Camera.panBy", () => {
  it("moves what it looks at by a world distance, and nothing else", () => {
    const camera = Camera.make({ x: 1, y: 2, zoom: 3, rotate: 4 })
    expect(Camera.panBy(camera, { x: 10, y: -20 })).toEqual({ ...camera, x: 11, y: -18 })
  })
})

describe("Camera.fitBox", () => {
  const box = { x: 10, y: 20, width: 100, height: 50 }
  // The room inside the padding of 24 is 200 by 200: twice the width, four times the height.
  const view = { width: 248, height: 248 }
  const zooms: ReadonlyArray<readonly [string, Scene.Box, Scene.Size, Camera.FitCameraOptions | undefined, number]> = [
    ["shows the whole box inside 24 px", box, view, undefined, 2],
    ["fills the viewport when it covers", box, view, { fit: "cover" }, 4],
    ["shows the whole box when it is to contain it", box, view, { fit: "contain" }, 2],
    ["leaves the padding given", box, { width: 260, height: 260 }, { padding: 5 }, 2.5],
    ["leaves no padding when it is 0", box, { width: 100, height: 100 }, { padding: 0 }, 1],
    ["zooms out to a tenth at most", { ...box, width: 1e6 }, view, undefined, 0.1],
    ["zooms in eight times at most", { ...box, width: 1, height: 1 }, view, undefined, 8],
    ["keeps within the zooms given, from below", box, view, { minZoom: 3 }, 3],
    ["keeps within the zooms given, from above", box, view, { maxZoom: 1.5 }, 1.5],
    ["fits a box of no height by its width", { ...box, height: 0 }, view, undefined, 2],
    ["zooms in all the way on a box of no size", { ...box, width: 0, height: 0 }, view, { maxZoom: 5 }, 5],
    ["zooms in all the way on a box that is no number", { ...box, width: NaN }, view, { maxZoom: 5 }, 5],
    ["keeps one px of room where its padding leaves none", { ...box, width: 1, height: 1 }, SCREEN, { padding: 90 }, 1],
    ["takes options that are no numbers as not given", box, view, { padding: NaN, minZoom: NaN, maxZoom: NaN }, 2]
  ]
  for (const [name, shown, viewport, options, zoom] of zooms) {
    it(name, () => {
      expect(Camera.fitBox(shown, viewport, options).zoom).toBe(zoom)
    })
  }

  it("looks at the box's middle, unturned", () => {
    expect(Camera.fitBox(box, view)).toEqual(Camera.make({ x: 60, y: 45, zoom: 2 }))
  })
})

describe("Camera.compose", () => {
  it("sees through the inner camera what the outer then shows, about the screen's middle", () => {
    const outer = Camera.make({ x: 8, y: 4, zoom: 2, rotate: 0 })
    // The outer's 8 right and 4 down are 2 and 1 of the inner's world, four times as near.
    holds(Camera.compose(outer, Camera.make({ x: 5, y: 6, zoom: 4 })), 7, 7, 8)
    // Turned a quarter, the inner's right is the screen's down: 8 right is 2 up, and 4 down is 1 right.
    const turned = Camera.make({ x: 5, y: 6, zoom: 4, rotate: 90 })
    holds(Camera.compose({ ...outer, rotate: 30 }, turned), 6, 4, 8, 120)
  })

  it("places a drawing in a drawing that is placed", () => {
    const outer: Camera.Placement = { x: 10, y: 20, scale: 2, rotate: 90 }
    const inner: Camera.Placement = { x: 1, y: 2, scale: 3, rotate: 45 }
    // The inner's origin, (1, 2) doubled and turned a quarter: 4 left and 2 down.
    holds(Camera.compose(outer, inner), 6, 22, 6, 135)
    expect(pipe(outer, Camera.compose(inner))).toEqual(Camera.compose(outer, inner))
    const point = { x: 5, y: -3 }
    const through = Camera.toSpace(outer, Camera.toSpace(inner, point))
    near(Camera.toSpace(Camera.compose(outer, inner), point), through.x, through.y)
  })
})

describe("Camera.toSpace and Camera.fromSpace", () => {
  const placement: Camera.Placement = { x: 10, y: 20, scale: 2, rotate: 90 }

  it("carry a point into the space a drawing sits in, and back", () => {
    // Doubled, turned a quarter (right goes down, down goes left), then moved.
    near(Camera.toSpace(placement, { x: 3, y: 1 }), 8, 26)
    near(Camera.fromSpace(placement, { x: 8, y: 26 }), 3, 1)
    near(pipe(placement, Camera.toSpace({ x: 3, y: 1 })), 8, 26)
  })

  it("carry an outline, its contours closed as they were", () => {
    const outline = Scene.cubicOutline([{ points: [0, 0, 1, 0, 2, 0, 3, 0], closed: true }], "evenodd")
    const placed = Camera.toSpace(placement, outline)
    expect(placed.fillRule).toBe("evenodd")
    expect(placed.contours.length).toBe(1)
    expect(placed.contours[0]?.closed).toBe(true)
    const expected = [10, 20, 10, 22, 10, 24, 10, 26]
    for (const [i, v] of expected.entries()) expect(placed.contours[0]?.points[i], `${i}`).toBeCloseTo(v, 9)
  })

  it("give the origin back from a drawing of no scale", () => {
    expect(Camera.fromSpace({ ...placement, scale: 0 }, { x: 8, y: 26 })).toEqual({ x: 0, y: 0 })
  })
})

const at = (x: number, y: number, zoom: number, rotate = 0) => Camera.make({ x, y, zoom, rotate })

describe("Camera.interpolate", () => {
  const from = at(0, 0, 1, 10)
  const to = at(300, 400, 4, 50)

  it("is the first camera until it starts and the last once it is over", () => {
    for (const t of [0, -1, NaN]) expect(Camera.interpolate(from, to, t), `${t}`).toBe(from)
    for (const t of [1, 2]) expect(Camera.interpolate(from, to, t), `${t}`).toBe(to)
  })

  it("leaves from the one and lands on the other, in every mode", () => {
    for (const mode of ["van-wijk-nuij", "log-zoom"] as const) {
      const start = Camera.interpolate(from, to, 1e-9, { mode })
      const end = Camera.interpolate(from, to, 1 - 1e-9, { mode })
      for (const k of ["x", "y", "zoom", "rotate"] as const) {
        expect(start[k], `${mode} ${k}`).toBeCloseTo(from[k], 5)
        expect(end[k], `${mode} ${k}`).toBeCloseTo(to[k], 5)
      }
    }
  })

  it("turns evenly", () => {
    expect(Camera.interpolate(from, to, 0.25).rotate).toBe(20)
    expect(Camera.interpolate(from, to, 0.25, { mode: "log-zoom" }).rotate).toBe(20)
  })

  it("moves evenly while the zoom doubles evenly, as a log-zoom", () => {
    // From 1 to 4 in two doublings: 2 half way, the root of 2 at a quarter.
    holds(Camera.interpolate(from, to, 0.5, { mode: "log-zoom" }), 150, 200, 2, 30)
    holds(Camera.interpolate(from, to, 0.25, { mode: "log-zoom" }), 75, 100, Math.SQRT2, 20)
  })

  it("zooms evenly where it has nowhere to go", () => {
    holds(Camera.interpolate(at(5, 6, 1), at(5, 6, 4), 0.25), 5, 6, Math.SQRT2)
    // Closer than a millionth of a px: what is left to go is gone evenly.
    holds(Camera.interpolate(at(0, 0, 4), at(6e-7, 8e-7, 1), 0.5), 3e-7, 4e-7, 2)
  })

  // Half way between two views `w` wide and `d` apart it is `w √(1 + (ρ² d / 2w)²)` wide: the paper's w(s) at its peak.
  const peaks: ReadonlyArray<readonly [string, Camera.InterpolateOptions, zoom: number]> = [
    ["by its ρ", { rho: 1, span: 1000 }, 1 / Math.sqrt(1.25)],
    ["more for a larger ρ", { rho: 2, span: 1000 }, 1 / Math.sqrt(5)],
    ["more for a narrower screen", { rho: 1, span: 500 }, 1 / Math.sqrt(2)],
    ["by a ρ of 1.42 on 1000 px unless told", {}, 1 / Math.sqrt(1 + (1.42 ** 2 / 2) ** 2)],
    ["as if not told, by what is no number", { rho: NaN, span: NaN }, 1 / Math.sqrt(1 + (1.42 ** 2 / 2) ** 2)]
  ]
  for (const [name, options, zoom] of peaks) {
    it(`zooms out half way along a pan, ${name}`, () => {
      holds(Camera.interpolate(at(100, 0, 1), at(700, 800, 1), 0.5, options), 400, 400, zoom)
    })
  }

  it("feels as fast all the way: a pan by the width it crosses, a zoom by its share", () => {
    for (const rho of [1, 1.42]) {
      /** The paper's measure of a short stretch of the flight round `t`: (ρ du / w)² + (dw / ρ w)², per unit of time. */
      const speed = (t: number) => {
        const a = Camera.interpolate(from, to, t - 1e-4, { rho })
        const b = Camera.interpolate(from, to, t + 1e-4, { rho })
        const w = 1000 / Camera.interpolate(from, to, t, { rho }).zoom
        const pan = (rho * Math.hypot(b.x - a.x, b.y - a.y)) / w
        return Math.hypot(pan, (1000 / b.zoom - 1000 / a.zoom) / (rho * w)) / 2e-4
      }
      const first = speed(0.05)
      expect(first).toBeGreaterThan(0.1)
      for (const t of [0.2, 0.4, 0.6, 0.8, 0.95]) expect(speed(t), `ρ ${rho} at ${t}`).toBeCloseTo(first, 4)
    }
  })

  it("moves in a straight line", () => {
    for (const t of [0.1, 0.5, 0.9]) {
      const { x, y } = Camera.interpolate(from, to, t)
      expect(y / x, `${t}`).toBeCloseTo(4 / 3, 9)
    }
  })

  it("goes by the log-zoom where its numbers would overflow", () => {
    const found = Camera.interpolate(at(0, 0, 1e-158), at(10, 20, 1e-160), 0.5)
    near(found, 5, 10)
    expect(found.zoom / 1e-159).toBeCloseTo(1, 9)
  })
})
