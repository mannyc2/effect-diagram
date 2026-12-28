/**
 * Blends of scenes (`Morph`): weights, transforms, poses, outlines, which marks meet, their colours, and what a scene
 * holds beside its marks.
 */
import * as Morph from "@effect-diagram/morph/Morph"
import * as Transition from "@effect-diagram/morph/Transition"
import * as Color from "@effect-diagram/scene/Color"
import * as Geometry from "@effect-diagram/scene/Geometry"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Visual from "@effect-diagram/scene/Visual"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as String from "effect/String"
import {
  contourCorners,
  ellipse,
  fixedMeasure,
  groupOf,
  icon,
  image,
  isEllipse,
  isIcon,
  isImage,
  isPath,
  isRect,
  isText,
  isValidScene,
  markOf,
  path,
  poly,
  rect,
  rotationMatrix,
  round6,
  scene,
  selfCrossing,
  text,
  turnDeg
} from "./fixtures.ts"

const rectX = (s: Scene.Scene, id: string): number => {
  const m = markOf(s, id)
  return m !== undefined && isRect(m) ? m.x : -1
}

const approxMatrix = (actual: Scene.Matrix | undefined, want: Scene.Matrix, digits = 6) => {
  expect(actual).toBeDefined()
  for (let i = 0; i < 6; i++) {
    expect(actual?.[i], `entry ${i}`).toBeCloseTo(want[i] ?? 0, digits)
  }
}

const cloneScene = (s: Scene.Scene): Scene.Scene => ({ ...s, marks: Array.map(s.marks, (m) => ({ ...m })) })

/** A square, and the same with a square hole: a closed one, or one written open and drawn back to its start. */
const squareContours = (written: "closed" | "open") => {
  const outer = Scene.polyline([{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }], {
    closed: true
  }).contours[0]!
  const start = { x: 30, y: 30 }
  const around = [start, { x: 70, y: 30 }, { x: 70, y: 70 }, { x: 30, y: 70 }]
  const hole = Scene.polyline(written === "open" ? [...around, start] : around, { closed: written === "closed" })
    .contours[0]!
  return [
    scene([path("h", { contours: [outer], fillRule: "nonzero" })]),
    scene([path("h", { contours: [outer, hole], fillRule: "nonzero" })])
  ] as const
}

describe("Morph: blend(), blendInto(), between(), and PreparedVisual", () => {
  it("returns empty scene on empty states and first state on zero or non-finite total weight", () => {
    expect(Morph.blend([], [])).toEqual(Scene.empty(0, 0))
    const a = scene([rect("a", { x: 0, y: 0, width: 40, height: 20 })], { width: 200, height: 100 })
    const b = scene([rect("a", { x: 80, y: 40, width: 120, height: 60 })], { width: 400, height: 300 })
    expect(Morph.blend([a, b], [0, 0])).toEqual(a)
    expect(Morph.blend([a, b], [globalThis.Number.NaN, -1])).toEqual(a)
  })

  it("normalizes arbitrary positive weights and equals between(from, to, progress)", () => {
    const a = scene([rect("a", { x: 0, y: 0, width: 40, height: 20, paint: { fill: "#112233", stroke: undefined } })], {
      width: 200,
      height: 100
    })
    const b = scene([rect("a", { x: 80, y: 40, width: 120, height: 60, paint: { fill: "#aabbcc" } })], {
      width: 400,
      height: 300
    })
    const weighted = Morph.blend([a, b], [2, 6])
    const direct = Morph.between(a, b, 0.75)
    expect(weighted).toEqual(direct)
    expect(weighted.width).toBeCloseTo(350, 9)
    expect(weighted.height).toBeCloseTo(250, 9)
    const r = markOf(weighted, "a")
    expect(r && isRect(r)).toBe(true)
    if (r && isRect(r)) expect([r.x, r.y, r.width, r.height]).toEqual([60, 30, 100, 50])
    expect(r).not.toHaveProperty("transform")
    expect(isValidScene(weighted)).toBe(true)
  })

  it("counts a state without a weight for nothing", () => {
    const states = Array.map([0, 100, 200], (x) => scene([rect("s", { x })]))
    expect(rectX(Morph.blend(states, [1, 1]), "s")).toBeCloseTo(50, 9)
    expect(Morph.blend(states, [1, 1])).toEqual(Morph.blend(states, [1, 1, 0]))
    expect(rectX(Morph.blend(states, [1, globalThis.Number.NaN, 1]), "s")).toBeCloseTo(100, 9)
  })

  it("takes what a scene says of itself from the state that weighs most", () => {
    const told = (title: string) => scene([rect("r")], { title })
    const titleAt = (share: number) => Morph.between(told("first"), told("second"), share).title
    expect([titleAt(0.4), titleAt(0.6)]).toEqual(["first", "second"])
  })

  it("writes into a caller's mutable marks buffer in blendInto() and invalidates cached plans on overwrite", () => {
    const a = scene([rect("r", { x: 0, y: 0, width: 20, height: 20 })])
    const b = scene([rect("r", { x: 100, y: 0, width: 20, height: 20 })])
    const c = scene([rect("r", { x: 200, y: 0, width: 20, height: 20 })])
    const bufMarks: Array<Scene.Mark> = [rect("stale"), rect("stale2")]
    const out: Scene.Scene = { ...Scene.empty(100, 100), marks: bufMarks }

    const first = Morph.blendInto(out, [a, b], [0.5, 0.5])
    expect(first.marks).toBe(bufMarks)
    expect(first.marks).toEqual(Morph.blend([a, b], [0.5, 0.5]).marks)
    expect(Array.map(bufMarks, (m) => (isRect(m) ? m.x : undefined))).toEqual([50])
    expect(Morph.blendInto(out, [], [])).toBe(out)

    // Overwriting buffer via blendInto invalidates any BlendPlan previously cached against `first`
    expect(rectX(Morph.between(first, c, 0.5), "r")).toBeCloseTo(125, 9)
    Morph.blendInto(out, [a, b], [0.1, 0.9])
    expect(rectX(Morph.between(first, c, 0.5), "r")).toBeCloseTo(145, 9)
    Morph.blendInto(out, [a, b], [0.6, 0.4])
    expect(rectX(Morph.between(first, b, 0.5), "r")).toBeCloseTo(70, 9)
  })

  it("allocates a fresh array in blendInto() when out.marks is frozen", () => {
    const a = scene([rect("r", { x: 0, y: 0, width: 20, height: 20 })])
    const b = scene([rect("r", { x: 100, y: 0, width: 20, height: 20 })])
    const frozen = Object.freeze([rect("old", { x: 999 })])
    const fresh = Morph.blendInto({ ...Scene.empty(100, 100), marks: frozen }, [a, b], [0.25, 0.75])
    expect(fresh.marks).not.toBe(frozen)
    expect(Array.map(fresh.marks, (m) => (isRect(m) ? m.x : undefined))).toEqual([75])
    expect(frozen).toHaveLength(1)
  })

  it("clamps non-negative geometry, strokeWidth, and opacity when between() overshoots past [0, 1]", () => {
    const a = scene([
      rect("r", {
        x: 0,
        y: 0,
        width: 100,
        height: 80,
        radius: 10,
        paint: { stroke: "#000000", strokeWidth: 4, opacity: 0.2 }
      }),
      ellipse("e", { cx: 50, cy: 50, rx: 40, ry: 30 }),
      icon("i", "star", { x: 10, y: 10, size: 24 })
    ])
    const b = scene([
      rect("r", {
        x: 100,
        y: 0,
        width: 10,
        height: 10,
        radius: 0,
        paint: { stroke: "#000000", strokeWidth: 1, opacity: 0.5 }
      }),
      ellipse("e", { cx: 150, cy: 50, rx: 5, ry: 5 }),
      icon("i", "star", { x: 110, y: 10, size: 4 })
    ])
    const over = Morph.between(a, b, 1.5)
    const under = Morph.between(a, b, -0.5)
    expect(markOf(over, "r")).toMatchObject({ width: 0, radius: 0, paint: { strokeWidth: 0, opacity: 0.5 } })
    expect(markOf(under, "r")?.paint?.opacity).toBeCloseTo(0.2, 12)
    expect(markOf(over, "e")).toMatchObject({ rx: 0, ry: 0 })
    expect(markOf(over, "i")).toMatchObject({ size: 0 })
  })

  it("shows a mark that one scene alone has no stronger past the end than there", () => {
    const alone = scene([rect("r", { paint: { fill: "#000000", opacity: 0.5 } })])
    const at = (share: number) => markOf(Morph.between(scene([]), alone, share), "r")?.paint?.opacity
    expect([at(0.5), at(1), at(1.5)]).toEqual([0.25, 0.5, 0.5])
  })

  it.effect("accepts PreparedVisual inputs in blend() and between()", () =>
    Effect.gen(function*() {
      const a = yield* Visual.prepare(Visual.rect({ width: 40, height: 20, fill: "#224466" }), {
        measure: fixedMeasure
      })
      const b = yield* Visual.prepare(Visual.rect({ width: 80, height: 60, fill: "#664422" }), {
        measure: fixedMeasure
      })
      const mid = Morph.between(a, b, 0.5)
      expect(Scene.bounds(mid.marks).width).toBeCloseTo(60, 9)
      expect(Morph.blend([a, b], [0.5, 0.5])).toEqual(mid)
    }))
})

describe("Morph: blendTransforms()", () => {
  it("turns the shortest way round by default and averages raw angles under rotation: literal", () => {
    approxMatrix(Morph.blendTransforms([turnDeg(350), turnDeg(10)], [0.75, 0.25]), turnDeg(-5), 9)
    approxMatrix(Morph.blendTransforms([turnDeg(170), turnDeg(190)], [0.5, 0.5]), turnDeg(180), 9)
    approxMatrix(
      Morph.blendTransforms([turnDeg(170), turnDeg(190)], [0.5, 0.5], { rotation: "literal" }),
      turnDeg(0),
      9
    )
  })

  it("preserves area on a half-turn in polar form while matrix mode collapses linear entries to zero", () => {
    const halfPolar = Morph.blendTransforms([turnDeg(0), turnDeg(180)], [0.5, 0.5])
    approxMatrix(halfPolar, turnDeg(90), 9)
    expect(Geometry.det(halfPolar)).toBeCloseTo(1, 9)
    approxMatrix(Morph.blendTransforms([turnDeg(0), turnDeg(180)], [0.5, 0.5], { transform: "matrix" }), [
      0,
      0,
      0,
      0,
      0,
      0
    ], 9)
  })

  it("unwraps multi-way rotations about the chosen anchor index", () => {
    const turns = [turnDeg(170), turnDeg(-170), turnDeg(0)]
    const thirds = [1 / 3, 1 / 3, 1 / 3]
    approxMatrix(Morph.blendTransforms(turns, thirds), turnDeg(120), 9)
    approxMatrix(Morph.blendTransforms(turns, thirds, { anchor: 2 }), turnDeg(0), 9)
  })

  it("normalizes sub-unit weights, falls back to matrix average on reflections, and handles empty or zero weights", () => {
    const m0 = rotationMatrix(0, 10, 20)
    const m180 = rotationMatrix(Math.PI, 30, 60)
    approxMatrix(Morph.blendTransforms([m0, m180], [0.2, 0.2]), Morph.blendTransforms([m0, m180], [0.5, 0.5]), 9)
    approxMatrix(Morph.blendTransforms([Geometry.ID, [-1, 0, 0, 1, 0, 0]], [0.5, 0.5]), [0, 0, 0, 1, 0, 0], 9)
    expect(Morph.blendTransforms([m0, m180], [0, 0])).toEqual(m0)
    expect(Morph.blendTransforms([], [])).toEqual(Geometry.ID)
    expect(Morph.blendTransforms([m0, m180], [0, 1])).toEqual(m180)
  })
})

describe("Morph: poses() and posed marks/groups", () => {
  const posed = (pose?: Scene.Pose): Scene.Scene =>
    scene([
      rect("a", { x: 0, y: 0, width: 40, height: 20, paint: { fill: "#336699" }, ...(pose !== undefined && { pose }) })
    ])
  const linear = { duration: 100, curve: "linear" } as const

  const poseCases: ReadonlyArray<readonly [string, Scene.Pose | undefined, Scene.Pose | undefined, Scene.Pose]> = [
    ["move", { x: 10, y: -4 }, { x: 30 }, { x: 15, y: -3 }],
    ["literal turn past 360 degrees", { rotate: 0 }, { rotate: 400 }, { rotate: 100 }],
    ["scalar scale", { scale: 1 }, { scale: 3 }, { scale: 1.5 }],
    ["scalar to tuple scale", { scale: 2 }, { scale: [2, 4] }, { scale: [2, 2.5] }],
    ["skew tuple", { skew: [8, 0] }, { skew: [0, 4] }, { skew: [6, 1] }],
    ["pose from none", undefined, { x: 8, scale: 3, origin: "top" }, { x: 2, scale: 1.5, origin: "top" }],
    ["pose to none", { x: 8, rotate: 40 }, undefined, { x: 6, rotate: 30 }],
    ["named box origins", { scale: 2, origin: "left" }, { scale: 2, origin: "bottom-right" }, {
      scale: 2,
      origin: [0.25, 0.625]
    }],
    ["point origins", { rotate: 90, origin: { x: 0, y: 0 } }, { rotate: 90, origin: { x: 40, y: 8 } }, {
      rotate: 90,
      origin: { x: 10, y: 2 }
    }],
    ["single turning pose keeps its corner origin", { x: 4 }, { rotate: 20, origin: "top-left" }, {
      x: 3,
      rotate: 5,
      origin: "top-left"
    }],
    ["origins given as shares of the box", { scale: 2, origin: [0, 0.5] }, { scale: 2, origin: [1, 0] }, {
      scale: 2,
      origin: [0.25, 0.375]
    }]
  ]
  for (const [name, fromPose, toPose, quarter] of poseCases) {
    it(`blends ${name} identically in Morph and Transition`, () => {
      const m = Morph.between(posed(fromPose), posed(toPose), 0.25)
      const tr = Transition.between(posed(fromPose), posed(toPose), linear).sample(25)
      expect(markOf(m, "a")?.pose).toEqual(quarter)
      expect(markOf(tr, "a")?.pose).toEqual(quarter)
      expect(isValidScene(m)).toBe(true)
      expect(isValidScene(tr)).toBe(true)
    })
  }

  it("draws a turned pose as it is written at either end", () => {
    const from: Scene.Pose = { x: 10, rotate: 30 }
    const to: Scene.Pose = { rotate: 90, origin: "top" }
    const at = (share: number) => markOf(Morph.between(posed(from), posed(to), share), "a")?.pose
    expect([at(0), at(1)]).toEqual([from, to])
  })

  it("takes a group without a pose for one that stands still, in both", () => {
    const grouped = (group: Scene.Group) => scene([rect("r", { group: "g" })], { groups: [group] })
    const from = grouped({ id: "g" })
    const to = grouped({ id: "g", pose: { x: 80, scale: 2 } })
    for (const frame of [Morph.between(from, to, 0.25), Transition.between(from, to, linear).sample(25)]) {
      expect(groupOf(frame, "g")?.pose).toEqual({ x: 20, scale: 1.25 })
    }
  })

  it("gives no pose for no states, and the pose itself when all are the same", () => {
    expect(Morph.poses([])([1])).toEqual({})
    const same: Scene.Pose = { x: 10, rotate: 30 }
    expect(Morph.poses([same, same])([0.5, 0.5])).toBe(same)
    const to = scene([rect("a", { x: 50, y: 0, width: 40, height: 20, pose: same })])
    expect(markOf(Morph.between(posed(same), to, 0.3), "a")?.pose).toBe(same)
  })

  it("mixes the poses of three states by their weights", () => {
    const three = Array.map([{ x: 0 }, { x: 10 }, { x: 40, rotate: 60 }], (p) => posed(p))
    expect(markOf(Morph.blend(three, [0.5, 0.25, 0.25]), "a")?.pose).toEqual({ x: 12.5, rotate: 15 })
  })

  it("weighs the points that poses turn about by the poses that turn", () => {
    const mixed = Morph.poses([{ x: 4 }, { rotate: 20, origin: "top-left" }, { rotate: 40, origin: "bottom-right" }])
    // Of the two that turn, the second has 0.2 of 0.5.
    expect(mixed([0.5, 0.3, 0.2])).toEqual({ x: 2, rotate: 14, origin: [0.4, 0.4] })
  })

  it("takes the last origin when one is a point and the other a named corner", () => {
    const mixed = Morph.poses([{ rotate: 10, origin: { x: 10, y: 20 } }, { rotate: 30, origin: "bottom-right" }])
    expect(mixed([0.5, 0.5]).origin).toBe("bottom-right")
  })

  it("puts a pinned pose in place of the mixed one, by the mark's id or its part", () => {
    const byId = Morph.between(posed({ x: 10, rotate: 30 }), posed({ x: 30 }), 0.5, {
      pinnedPoses: new Map([["a", { x: 7, y: 3 }]])
    })
    expect(markOf(byId, "a")?.pose).toEqual({ x: 7, y: 3 })
    const node = (x: number) => scene([rect("a", { part: "nodes/a", x })])
    const byPart = Morph.between(node(0), node(100), 0.5, { pinnedPoses: new Map([["nodes/a", { rotate: 15 }]]) })
    expect(markOf(byPart, "a")?.pose).toEqual({ rotate: 15 })
  })

  it("moves a posed mark without a jump when its origin changes corners", () => {
    const tr = Transition.between(
      posed({ x: 0, scale: 0.5, origin: "bottom" }),
      posed({ x: 60, rotate: 180, skew: [10, 0], origin: "top-left" }),
      linear
    )
    const bounds = Array.map(Array.range(0, 100), (ms) => Scene.bounds([markOf(tr.sample(ms), "a")!]))
    for (const [a, b] of Array.zip(bounds, Array.drop(bounds, 1))) {
      for (const side of ["x", "y", "width", "height"] as const) expect(Math.abs(a[side] - b[side])).toBeLessThan(3)
    }
  })

  it("gives both copies of a text whose words change the one pose, mixed or pinned", () => {
    const from = scene([text("a", ["Ready"], { x: 100, y: 50, widths: [30], pose: { x: 20 } })])
    const to = scene([text("a", ["Done"], { x: 100, y: 50, widths: [30], pose: { x: 60 } })])
    for (const { marks } of [Morph.between(from, to, 0.5), Transition.between(from, to, linear).sample(50)]) {
      expect(marks).toHaveLength(2)
      for (const m of marks) {
        expect(m.pose).toEqual({ x: 40 })
        // The place is mixed as it is before the pose.
        expect(isText(m) ? m.x : undefined).toBeCloseTo(100, 9)
      }
    }
    const pinned = Morph.between(from, to, 0.5, { pinnedPoses: new Map([["a", { y: 5 }]]) })
    expect(Array.map(pinned.marks, (m) => m.pose)).toEqual([{ y: 5 }, { y: 5 }])
  })
})

describe("Morph: six mark kinds, shape outlines, holes, and open/closed retracing", () => {
  it("blends Rect, Ellipse, Icon, and asymmetric Image focus coordinates accurately", () => {
    const a = scene([
      rect("r", { x: 0, y: 10, width: 40, height: 20 }),
      ellipse("e", { cx: 10, cy: 20, rx: 30, ry: 40 }),
      icon("ic", "check", { x: 10, y: 20, size: 12 }),
      image("im", "a.png", { x: 0, y: 0, width: 100, height: 50, radius: 0, focus: [0.1, 0.2] })
    ])
    const b = scene([
      rect("r", { x: 100, y: 50, width: 80, height: 60, radius: 12 }),
      ellipse("e", { cx: 50, cy: 100, rx: 10, ry: 80 }),
      icon("ic", "check", { x: 50, y: 100, size: 36 }),
      image("im", "a.png", { x: 40, y: 20, width: 200, height: 150, radius: 16, focus: [0.5, 0.8] })
    ])
    const mid = Morph.between(a, b, 0.25)
    const r = markOf(mid, "r")
    const e = markOf(mid, "e")
    const ic = markOf(mid, "ic")
    const im = markOf(mid, "im")
    expect(r && isRect(r) ? [r.x, r.y, r.width, r.height, r.radius] : []).toEqual([25, 20, 50, 30, 3])
    expect(e && isEllipse(e) ? [e.cx, e.cy, e.rx, e.ry] : []).toEqual([20, 40, 25, 50])
    expect(ic && isIcon(ic) ? [ic.x, ic.y, ic.size] : []).toEqual([20, 40, 18])
    expect(im && isImage(im) ? [im.x, im.y, im.width, im.height, im.radius] : []).toEqual([10, 5, 125, 75, 4])
    expect(im && isImage(im) ? im.focus?.[0] : -1).toBeCloseTo(0.2, 9)
    expect(im && isImage(im) ? im.focus?.[1] : -1).toBeCloseTo(0.35, 9)
  })

  it("cuts differing shapes finer for a smaller resample, up to 24 segments a side", () => {
    const box = rect("a", { x: 0, y: 0, width: 100, height: 100 })
    const triangle = poly("a", [[0, 0], [100, 0], [0, 100]])
    const numbers = (resample?: number) => {
      const m = Morph.between(scene([box]), scene([triangle]), 0.5, resample === undefined ? {} : { resample }).marks[0]
      return isPath(m!) ? Array.map(m.outline.contours, (c) => c.points.length) : []
    }
    expect(numbers(100)).toEqual([2 + 6 * 4])
    expect(numbers(50)).toEqual([2 + 6 * 8])
    expect(numbers(10)).toEqual([2 + 6 * 24])
    expect(numbers()).toEqual([2 + 6 * 24])
  })

  it("cuts them to 2 px unless told otherwise", () => {
    const small = scene([rect("a", { x: 0, y: 0, width: 5, height: 5 })])
    const other = scene([poly("a", [[0, 0], [5, 0], [0, 5]])])
    const mid = (resample?: number) =>
      Morph.between(small, other, 0.5, resample === undefined ? {} : { resample }).marks[0]
    expect(mid()).toEqual(mid(2))
    expect(mid()).not.toEqual(mid(1))
  })

  it("keeps the part of a mark whose kind changes", () => {
    const mid = Morph.between(
      scene([rect("s", { part: "card", x: 0, y: 0, width: 120, height: 80 })]),
      scene([ellipse("s", { part: "card", cx: 60, cy: 40, rx: 60, ry: 40 })]),
      0.3
    )
    const shape = markOf(mid, "s")
    expect(shape && isPath(shape) && shape.part === "card").toBe(true)
  })

  it("aligns reversed and corner-shifted closed loops without self-crossing or drift", () => {
    const quadA = poly("q", [[0, 0], [100, 0], [120, 80], [-10, 60]])
    // Reversed winding and shifted start corner
    const quadB = poly("q", [[-10, 60], [120, 80], [100, 0], [0, 0]])
    const mid = markOf(Morph.between(scene([quadA]), scene([quadB]), 0.35), "q")
    expect(mid && isPath(mid)).toBe(true)
    if (mid && isPath(mid)) {
      const corners = contourCorners(mid.outline.contours[0]!)
      expect(Option.isNone(selfCrossing(corners))).toBe(true)
      // Since quadB is the exact same shape reversed+rotated, every corner must stay fixed in place
      expect(Array.map(corners, (p) => [round6(p.x), round6(p.y)])).toEqual([[0, 0], [100, 0], [120, 80], [-10, 60]])
    }
  })

  it("finds where a loop starts wherever it stands", () => {
    const corners = [[0, 0], [100, 0], [120, 80], [-10, 60]] as const
    const far = Array.map([2, 3, 0, 1], (i): readonly [number, number] => {
      const [x, y] = corners[i] ?? [0, 0]
      return [x + 1000, y + 600]
    })
    const mid = markOf(Morph.between(scene([poly("q", corners)]), scene([poly("q", far)]), 0.5), "q")
    expect(mid && isPath(mid)).toBe(true)
    if (mid && isPath(mid)) {
      const moved = Array.map(contourCorners(mid.outline.contours[0]!), (p) => [round6(p.x), round6(p.y)])
      expect(moved).toEqual(Array.map(corners, ([x, y]) => [x + 500, y + 300]))
    }
  })

  it("preserves winding rather than collapsing through zero area on reflected closed loops", () => {
    const up = poly("tri", [[0, 0], [100, 0], [50, 10]])
    const down = poly("tri", [[0, 0], [100, 0], [50, -10]])
    const mid = markOf(Morph.between(scene([up]), scene([down]), 0.5), "tri")
    expect(mid && isPath(mid)).toBe(true)
    if (mid && isPath(mid)) {
      // Preserving winding keeps non-zero area at t=0.5 instead of flattening onto y=0
      expect(Math.abs(Geometry.signedArea(mid.outline.contours[0]!.points))).toBeGreaterThan(100)
    }
  })

  it("joins the nearer ends of two open lines, whichever way they were drawn", () => {
    // Taking the end of an open line for its start, as in a loop, would pick the wrong way round here.
    const openA = poly("o", [[0, 0], [10, 10], [100, 0]], { closed: false })
    const openB = poly("o", [[0, 100], [100, 0]], { closed: false })
    const mid = markOf(Morph.between(scene([openA]), scene([openB]), 0.5), "o")
    expect(mid && isPath(mid)).toBe(true)
    if (mid && isPath(mid)) {
      const pts = mid.outline.contours[0]!.points
      expect(pts[0]).toBeCloseTo(0, 6)
      expect(pts[1]).toBeCloseTo(50, 6)
      expect(pts[pts.length - 2]).toBeCloseTo(100, 6)
      expect(pts[pts.length - 1]).toBeCloseTo(0, 6)
    }
  })

  it("keeps the way an open line runs where both have as many points, so its head stays at its end", () => {
    const from = poly("o", [[0, 0], [100, 0]], { closed: false })
    const to = poly("o", [[100, 50], [0, 50]], { closed: false })
    const mid = markOf(Morph.between(scene([from]), scene([to]), 0.25), "o")
    const ends = mid && isPath(mid) ? contourCorners(mid.outline.contours[0]!) : []
    expect(Array.map(ends, (p) => [round6(p.x), round6(p.y)])).toEqual([[25, 12.5], [75, 12.5]])
  })

  it("weighs both ends of an open line when it chooses the way round", () => {
    // The start alone is nearer to the other's end.
    const from = poly("o", [[0, 0], [100, 0]], { closed: false })
    const to = poly("o", [[0, 50], [10, 0]], { closed: false })
    const mid = markOf(Morph.between(scene([from]), scene([to]), 0.5), "o")
    const ends = mid && isPath(mid) ? contourCorners(mid.outline.contours[0]!) : []
    expect(Array.map(ends, (p) => [round6(p.x), round6(p.y)])).toEqual([[0, 25], [55, 0]])
  })

  it("cuts a line of one segment to the three of the line it becomes", () => {
    const one = poly("s", [[0, 0], [100, 0]], { closed: false })
    const three = poly("s", [[0, 0], [30, 40], [70, 40], [100, 0]], { closed: false })
    const mid = markOf(Morph.between(scene([one]), scene([three]), 0.5), "s")
    expect(mid && isPath(mid) ? mid.outline.contours[0]?.points.length : 0).toBe(2 + 6 * 3)
  })

  it("retraces open lines into translated closed loops preserving loop winding and centroid-relative corners", () => {
    const lineMark = poly("ln", [[0, 50], [100, 50]], { closed: false })
    // Corner 0 starts at the right vertical edge so naive [0, 1] corner pairing collapses horizontal extent
    const farBox = poly("ln", [[1100, 0], [1100, 100], [1000, 100], [1000, 0]], { closed: true })
    const lineToBox = markOf(Morph.between(scene([lineMark]), scene([farBox]), 0.5), "ln")
    const boxToLine = markOf(Morph.between(scene([farBox]), scene([lineMark]), 0.25), "ln")
    expect(lineToBox && isPath(lineToBox) && lineToBox.outline.contours[0]?.closed === true).toBe(true)
    expect(boxToLine && isPath(boxToLine) && boxToLine.outline.contours[0]?.closed === true).toBe(true)
    if (lineToBox && isPath(lineToBox) && boxToLine && isPath(boxToLine)) {
      expect(Scene.bounds([lineToBox]).width).toBeCloseTo(100, 1)
      expect(Scene.bounds([lineToBox]).height).toBeCloseTo(50, 1)
      // Winding of morphed loop matches farBox's positive signed area
      expect(Math.sign(Geometry.signedArea(lineToBox.outline.contours[0]!.points))).toBe(
        Math.sign(Geometry.signedArea(Geometry.closeExplicitly(farBox.outline.contours[0]!.points)))
      )
      expect(Scene.bounds([boxToLine]).width).toBeCloseTo(100, 1)
      expect(Scene.bounds([boxToLine]).height).toBeCloseTo(75, 1)
    }
  })

  for (
    const [name, ends, bounds] of [
      ["lying", [[0, 50], [100, 50]], [0, 25, 100, 50]],
      ["standing", [[50, 0], [50, 100]], [25, 0, 50, 100]]
    ] as const
  ) {
    it(`grows a ${name} line into the same shape wherever the box it becomes begins`, () => {
      const line = scene([poly("ln", ends, { closed: false })])
      const corners = [[0, 0], [100, 0], [100, 100], [0, 100]] as const
      const shapes = Array.map([0, 1, 2, 3], (first) => {
        const box = poly("ln", Array.map([0, 1, 2, 3], (i) => corners[(first + i) % 4] ?? corners[0]))
        const mid = markOf(Morph.between(line, scene([box]), 0.5), "ln")!
        const { height, width, x, y } = Scene.bounds([mid])
        return Array.map([x, y, width, height], Number.round(3))
      })
      expect(shapes).toEqual(Array.makeBy(4, () => bounds))
    })
  }

  it("winds every loop one way, whether a loop or a line weighs most", () => {
    const square = [[0, 0], [100, 0], [100, 100], [0, 100]] as const
    const states = Array.map(
      [poly("s", [[0, 0], [100, 100]], { closed: false }), poly("s", square), poly("s", Array.reverse(square))],
      (m) => scene([m])
    )
    const area = (weights: ReadonlyArray<number>) => {
      const m = markOf(Morph.blend(states, weights), "s")
      // `signedArea` is twice the area.
      return m !== undefined && isPath(m) ? Math.abs(Geometry.signedArea(m.outline.contours[0]!.points)) / 2 : 0
    }
    // The line is the square's diagonal, there and back. A fifth of it brings the corners beside it, (100, 0) and
    // (0, 100), to (90, 10) and (10, 90), and two fifths of it to (80, 20) and (20, 80).
    expect(area([0.2, 0.4, 0.4])).toBeCloseTo(8000, 3)
    expect(area([0.4, 0.3, 0.3])).toBeCloseTo(6000, 3)
  })

  const segmentsOf = (mark: Scene.Mark | undefined): number =>
    mark !== undefined && isPath(mark) ? (mark.outline.contours[0]!.points.length - 2) / 6 : 0

  it("runs a line there and back in no fewer segments than it has, where it becomes a loop", () => {
    const line = poly("ml", [[0, 0], [20, 0], [40, 0], [60, 0]], { closed: false })
    const box = poly("ml", [[0, 0], [60, 0], [60, 60], [0, 60]], { closed: true })
    expect(segmentsOf(markOf(Morph.between(scene([line]), scene([box]), 0.5, { resample: 500 }), "ml"))).toBe(6)
  })

  it("takes a loop of one segment for a loop", () => {
    const line = poly("ln", [[0, 50], [100, 50]], { closed: false })
    const loop = path("ln", {
      contours: [{ points: [0, 0, 50, 80, 50, -80, 0, 0], closed: true }],
      fillRule: "nonzero"
    })
    const mid = markOf(Morph.between(scene([line]), scene([loop]), 0.5, { resample: 5 }), "ln")
    expect(mid && isPath(mid) && mid.outline.contours[0]?.closed === true).toBe(true)
    // The line's ends meet the loop's start, (0, 0), and its middle, (37.5, 0).
    const corners = mid && isPath(mid) ? contourCorners(mid.outline.contours[0]!) : []
    const drawnAt = (x: number, y: number) => Array.some(corners, (p) => Math.hypot(p.x - x, p.y - y) < 1e-6)
    expect([drawnAt(0, 25), drawnAt(68.75, 25)]).toEqual([true, true])
  })

  it("takes an open contour that ends where it began for a loop", () => {
    const corners = [[0, 0], [30, 0], [30, 30]] as const
    const open = poly("lp", [...corners, corners[0]], { closed: false })
    const triangle = poly("lp", corners)
    for (const [from, to] of [[open, triangle], [triangle, open]] as const) {
      const mid = markOf(Morph.between(scene([from]), scene([to]), 0.5, { resample: 100 }), "lp")
      expect(segmentsOf(mid)).toBe(3)
      // Both ends are one triangle, and so is what is between them.
      expect(mid && isPath(mid) ? contourCorners(mid.outline.contours[0]!) : []).toEqual(
        Array.map(corners, ([x, y]) => ({ x, y }))
      )
    }
  })

  for (const written of ["closed", "open"] as const) {
    it(`grows a missing hole from the middle of the one it becomes, written ${written}`, () => {
      const [withoutHole, withHole] = squareContours(written)
      const mid = markOf(Morph.between(withoutHole, withHole, 0.5), "h")
      expect(mid && isPath(mid) && mid.outline.contours.length === 2).toBe(true)
      if (mid && isPath(mid)) {
        const { height, width, x, y } = Scene.bounds([
          path("hole", { ...mid.outline, contours: [mid.outline.contours[1]!] })
        ])
        expect(Array.map([x, y, width, height], round6)).toEqual([40, 40, 20, 20])
      }
    })
  }
})

describe("Morph: matching and colours", () => {
  const PALETTE: Scene.Scene["palette"] = { ink: { light: "#000000", dark: "#ffffff" } }
  const a = scene([
    rect("box", { part: "a", x: 0, y: 0, width: 100, height: 50, paint: { fill: "#ff0000", strokeWidth: 2 } })
  ], { palette: PALETTE })
  const b = scene([
    rect("box", { part: "a", x: 100, y: 0, width: 100, height: 50, paint: { fill: "ink", opacity: 0.5 } })
  ], { palette: PALETTE })
  const c = scene([
    ellipse("disc", {
      part: "a",
      cx: 300,
      cy: 25,
      rx: 40,
      ry: 25,
      paint: { fill: "#0000ff" },
      transform: [0, 1, -1, 0, 0, 0]
    })
  ], { palette: PALETTE })

  it("produces identical blends from cached BlendPlans across any weight order and option eviction", () => {
    const weights = [[1, 0, 0], [0.5, 0.5, 0], [0.2, 0.3, 0.5], [0, 0.4, 0.6], [0.5, 0.5, 0], [1.2, -0.2, 0], [0, 0, 1]]
    for (const match of ["id", "part"] as const) {
      for (const ws of [...weights, ...Array.reverse(weights)]) {
        expect(Morph.blend([a, b, c], ws, { match })).toEqual(
          Morph.blend([cloneScene(a), cloneScene(b), cloneScene(c)], ws, { match })
        )
      }
    }
    const opts: ReadonlyArray<Morph.BlendOptions> = [
      { match: "id" },
      { match: "part" },
      { match: ["part", "id"] },
      { match: "part", anchor: 1 },
      { match: "part", resample: 30 },
      { match: "part", contrast: { min: 4.5, policy: "hold" } },
      { match: (m) => m.role }
    ]
    for (const o of [...opts, ...opts]) {
      expect(Morph.between(a, c, 0.4, o)).toEqual(Morph.between(cloneScene(a), cloneScene(c), 0.4, o))
    }
    expect(Morph.between(a, c, 0.4, { match: "id" }).marks).toHaveLength(2)
    expect(Morph.between(a, c, 0.4, { match: "part" }).marks).toHaveLength(1)
  })

  it("gives two marks that come out with one id names of their own", () => {
    const from = scene([rect("x", { part: "p", x: 0 })])
    const to = scene([rect("x", { part: "q", x: 50 }), rect("y", { part: "p", x: 100 })])
    expect(Array.map(Morph.between(from, to, 0.25, { match: "part" }).marks, (m) => m.id)).toEqual(["x", "x~1"])
  })

  it("keeps every one of three marks that share a part", () => {
    const three = (x: number) => scene(Array.map(["a", "b", "c"], (id, i) => rect(id, { part: "p", x: x + 10 * i })))
    const mid = Morph.between(three(0), three(100), 0.5, { match: "part" })
    expect(Array.map(mid.marks, (m) => (isRect(m) ? round6(m.x) : -1))).toEqual([50, 60, 70])
  })

  it("keeps apart two marks that have no part to match by", () => {
    const two = (x: number) => scene([rect("x", { x }), rect("y", { x: x + 100 })])
    const mid = Morph.between(two(0), two(10), 0.5, { match: "part" })
    expect([rectX(mid, "x"), rectX(mid, "y"), mid.marks.length]).toEqual([5, 105, 2])
  })

  it("matches the same scenes anew when it is asked to try the ways in another order", () => {
    const from = scene([rect("x", { part: "p", x: 0 }), rect("y", { part: "q", x: 100 })])
    const to = scene([rect("x", { part: "q", x: 10 }), rect("y", { part: "p", x: 20 })])
    const places = (match: ReadonlyArray<Morph.Match>) =>
      Array.map(Morph.between(from, to, 0.5, { match }).marks, (m) => (isRect(m) ? m.x : NaN))
    expect(places(["part", "id"])).toEqual([10, 55])
    expect(places(["id", "part"])).toEqual([5, 60])
  })

  it("finds the partner of a mark without a part by its id", () => {
    const mid = Morph.between(scene([rect("x", { x: 0 })]), scene([rect("x", { x: 100 })]), 0.5, { match: "part" })
    expect(rectX(mid, "x")).toBeCloseTo(50, 9)
  })

  it("still draws the heavier of two marks that share an id and cannot turn into one another", () => {
    const kindAt = (share: number) =>
      markOf(Morph.between(scene([text("x", ["Hi"])]), scene([image("x", "pic.png")]), share), "x")?._tag
    expect([kindAt(0.25), kindAt(0.75)]).toEqual(["Text", "Image"])
  })

  it("mixes a mark with those of its own kind alone", () => {
    const states = Array.map(
      [text("m", ["Hi"]), image("m", "pic.png", { x: 0 }), image("m", "pic.png", { x: 100 })],
      (m) => scene([m])
    )
    const { marks } = Morph.blend(states, [0.2, 0.2, 0.6])
    // Of the two pictures' 0.8, the second has 0.6.
    expect(Array.map(Array.filter(marks, isImage), (m) => round6(m.x))).toEqual([75])
  })

  it("finds a mark's partner by a function of one's own", () => {
    const from = scene([rect("x", { key: "k1", x: 0 })])
    const to = scene([rect("y", { key: "k1", x: 100 })])
    const mid = Morph.between(from, to, 0.5, { match: (m) => m.key })
    expect(mid.marks).toHaveLength(1)
    expect(isRect(mid.marks[0]!) ? mid.marks[0].x : -1).toBeCloseTo(50, 9)
  })

  it("blends each pair of four states right when it goes from pair to pair", () => {
    const states = Array.map([0, 100, 200, 300], (x) => scene([rect("s", { x })]))
    const weightSets = [
      [0.7, 0.1, 0.1, 0.1],
      [0.1, 0.7, 0.1, 0.1],
      [0.1, 0.1, 0.7, 0.1],
      [0.1, 0.1, 0.1, 0.7],
      [0.6, 0.4, 0, 0],
      [0.4, 0.6, 0, 0],
      [0, 0.6, 0.4, 0],
      [0, 0, 0.6, 0.4],
      [0.6, 0, 0, 0.4],
      [0.4, 0, 0.6, 0]
    ]
    for (const ws of weightSets) {
      expect(rectX(Morph.blend(states, ws), "s"), Array.join(Array.map(ws, (w) => `${w}`), " ")).toBeCloseTo(
        100 * ws[1]! + 200 * ws[2]! + 300 * ws[3]!,
        6
      )
    }
  })

  it("blends OKLab and OKLCH shorter/longer hue arcs matching Color.mix and sharing cached colours", () => {
    const red = scene([rect("c", { paint: { fill: "#ff0000" } }), rect("c2", { paint: { fill: "#ff0000" } })])
    const blue = scene([rect("c", { paint: { fill: "#0000ff" } }), rect("c2", { paint: { fill: "#0000ff" } })])
    const fillOf = (space?: "oklab" | "oklch-shorter" | "oklch-longer") =>
      Morph.between(red, blue, 0.5, space === undefined ? {} : { space })
    const mixed = (hue?: "shorter" | "longer") =>
      Option.getOrUndefined(Color.mix("#ff0000", "#0000ff", 0.5, hue === undefined ? {} : { space: "oklch", hue }))

    expect(markOf(fillOf(), "c")?.paint?.fill).toBe(mixed())
    expect(markOf(fillOf("oklab"), "c")?.paint?.fill).toBe(mixed())
    const shortScene = fillOf("oklch-shorter")
    const shortFill = markOf(shortScene, "c")?.paint?.fill ?? ""
    const longFill = markOf(fillOf("oklch-longer"), "c")?.paint?.fill ?? ""
    expect(shortFill).toBe(mixed("shorter"))
    expect(longFill).toBe(mixed("longer"))
    expect(markOf(shortScene, "c2")?.paint?.fill).toBe(shortFill)
    const channels = (hex: string) =>
      Array.map([1, 3, 5], (i) => globalThis.Number.parseInt(String.slice(i, i + 2)(hex), 16))
    const [sr = 0, sg = 255, sb = 0] = channels(shortFill)
    const [lr = 255, lg = 0, lb = 255] = channels(longFill)
    expect(Math.min(sr, sb)).toBeGreaterThan(sg)
    expect(lg).toBeGreaterThan(Math.max(lr, lb))
  })

  it("goes as far along a hue as its share says", () => {
    const filled = (fill: string) => scene([rect("c", { paint: { fill } })])
    for (const [space, hue] of [["oklch-shorter", "shorter"], ["oklch-longer", "longer"]] as const) {
      const mid = Morph.between(filled("#ff0000"), filled("#0000ff"), 0.25, { space })
      const mixed = Option.getOrUndefined(Color.mix("#ff0000", "#0000ff", 0.25, { space: "oklch", hue }))
      expect(markOf(mid, "c")?.paint?.fill, space).toBe(mixed)
    }
  })

  it("fades in a fill that only the second state has, on the one mark", () => {
    const filled = (fill: string) => scene([rect("c", { paint: { fill } })])
    const fills = Array.map([0, 0.25, 1], (share) => {
      const { marks } = Morph.between(filled("none"), filled("#ff0000"), share)
      return Array.map(marks, (m) => m.paint?.fill)
    })
    expect(fills).toEqual([["none"], ["rgba(255, 0, 0, 0.25)"], ["#ff0000"]])
  })

  it("blends translucent colours in premultiplied OKLab matching Color.mixMany", () => {
    const alphaMix = Morph.between(
      scene([rect("a", { paint: { fill: "#ff0000" } })]),
      scene([rect("a", { paint: { fill: "#0000ff80" } })]),
      0.5
    )
    expect(markOf(alphaMix, "a")?.paint?.fill).toBe(
      Option.getOrUndefined(Color.mixMany(["#ff0000", "#0000ff80"], [0.5, 0.5]))
    )
  })

  const slice = (fill: string): Scene.Scene =>
    scene([rect("slice", { x: 0, y: 0, width: 10, height: 10, paint: { fill } })], {
      width: 100,
      height: 100,
      palette: { a: { light: "#000000", dark: "#ffffff" }, b: { light: "#ffffff", dark: "#000000" } }
    })

  it("blends palette tokens light and dark apart, and names the token at either end", () => {
    const reads = (s: Scene.Scene) => s.palette[s.marks[0]?.paint?.fill ?? ""]
    expect(reads(Morph.between(slice("a"), slice("b"), 0.25))).toEqual({ light: "#222222", dark: "#aeaeae" })
    expect(reads(Morph.between(slice("a"), slice("#ffffff"), 0.25))).toEqual({ light: "#222222", dark: "#ffffff" })
    expect(Array.map([0, 1], (t) => Morph.between(slice("a"), slice("b"), t).marks[0]?.paint?.fill)).toEqual(["a", "b"])
  })

  it("names the token at the end of a fill that comes in from none", () => {
    // Past the end too, as a curve that overshoots goes.
    const fills = Array.map([1, 1.5], (share) => Morph.between(slice("none"), slice("b"), share).marks[0]?.paint?.fill)
    expect(fills).toEqual(["b", "b"])
  })

  it("draws a token whose colour cannot be read as the one that weighs more", () => {
    const filled = (fill: string) =>
      scene([rect("c", { paint: { fill } })], {
        palette: { brand: { light: "var(--brand)" }, white: { light: "#ffffff" } }
      })
    const fills = Array.map(
      [0.25, 0.75],
      (share) => Morph.between(filled("brand"), filled("white"), share).marks[0]?.paint?.fill
    )
    expect(fills).toEqual(["brand", "white"])
  })

  it("does not take a name every object has for one of the palette's", () => {
    expect(Morph.between(slice("constructor"), slice("#000000"), 0.5).marks[0]?.paint?.fill).toBe("constructor")
    const card = scene([
      rect("c", { x: 0, y: 0, width: 200, height: 100, paint: { fill: "#ffffff" } }),
      text("t", ["Hi"], { x: 100, y: 50, paint: { fill: "toString" } })
    ])
    const guarded = Morph.between(card, card, 0.5, { contrast: { min: 4.5, policy: "hold" } })
    expect(markOf(guarded, "t")?.paint?.fill).toBe("toString")
  })
})

describe("Morph: what a scene holds beside its marks", () => {
  const tagged = (
    tags: Omit<Scene.Group, "id">,
    groups: ReadonlyArray<Scene.Group> = [],
    marks: ReadonlyArray<Scene.Mark> = []
  ) =>
    scene([rect("tag", { group: "tags", x: -5, y: -5, width: 10, height: 10 }), ...marks], {
      width: 300,
      height: 100,
      groups: [{ id: "tags", ...tags }, ...groups]
    })
  const placeOf = (s: Scene.Scene) => {
    const box = Scene.boundsOf(s, ["tag"])
    return [round6(box.x), round6(box.y), round6(box.width), round6(box.height)]
  }
  const here = tagged({ transform: [1, 0, 0, 1, 50, 20] })

  it("moves a group in a straight line, and grows it on the way", () => {
    const there = tagged({ transform: [1, 0, 0, 1, 150, 20] })
    expect(placeOf(Morph.between(here, there, 0.4))).toEqual([85, 15, 10, 10])
    expect(placeOf(Morph.between(here, there, 0.6))).toEqual([105, 15, 10, 10])
    const threefold = tagged({ transform: [3, 0, 0, 3, 150, 20] })
    expect(placeOf(Morph.between(here, threefold, 0.25))).toEqual([67.5, 12.5, 15, 15])
  })

  it("fades a group, and the marks of one that only the second state has", () => {
    const faded = tagged({ transform: [1, 0, 0, 1, 50, 20], opacity: 0.5 }, [{ id: "extra", opacity: 0.6 }], [
      rect("more", { group: "extra", x: 0, y: 0, width: 10, height: 10 })
    ])
    const mid = Morph.between(here, faded, 0.4)
    expect(Array.map(mid.groups ?? [], (g) => [g.id, round6(g.opacity ?? 1)])).toEqual([
      ["tags", 0.8],
      ["extra", 0.6]
    ])
    expect(round6(markOf(mid, "more")?.paint?.opacity ?? 1)).toBe(0.4)
    expect(Morph.between(here, faded, 0).groups).toEqual(here.groups)
    expect(Morph.between(here, faded, 1).groups).toEqual(faded.groups)
  })

  it("mixes the opacity of a group that has one, and gives none to a group that has none", () => {
    const grouped = (opacity: number) =>
      scene([rect("r", { group: "faded" }), rect("s", { group: "plain" })], {
        groups: [{ id: "faded", opacity }, { id: "plain" }]
      })
    expect(Morph.between(grouped(0.2), grouped(0.6), 0.25).groups).toStrictEqual([
      { id: "faded", opacity: expect.closeTo(0.3, 9) },
      { id: "plain" }
    ])
  })

  it("has no groups, camera or definitions where its scenes have none", () => {
    const mid = Morph.between(scene([rect("r", { x: 0 })]), scene([rect("r", { x: 100 })]), 0.5)
    for (const key of ["groups", "camera", "defs"]) expect(mid).not.toHaveProperty(key)
  })

  it("mixes a group's pose, and turns the camera without squeezing the drawing", () => {
    const seen = (camera: Scene.Matrix, pose: Scene.Pose) => scene([rect("r")], { camera, groups: [{ id: "g", pose }] })
    const mid = Morph.between(
      seen(rotationMatrix(0, 0, 0), { x: 0 }),
      seen(rotationMatrix(Math.PI / 2, 10, 20), { x: 80, scale: 2 }),
      0.25
    )
    expect(groupOf(mid, "g")?.pose).toEqual({ x: 20, scale: 1.25 })
    // A quarter of the turn, 22.5°, and of the shift.
    approxMatrix(mid.camera, [0.92387953, 0.38268343, -0.38268343, 0.92387953, 2.5, 5])
  })

  it("keeps the fills of one state and the effects of the other", () => {
    const from = scene([rect("r")], {
      defs: { fills: { gradA: { _tag: "LinearGradient", angle: 0, stops: [] } } }
    })
    const to = scene([rect("r")], {
      defs: { effects: { glow: { _tag: "Shadow", dx: 0, dy: 2, blur: 4, color: "#000000" } } }
    })
    const mid = Morph.between(from, to, 0.25)
    expect(mid.defs?.fills?.["gradA"]).toBeDefined()
    expect(mid.defs?.effects?.["glow"]).toBeDefined()
  })
})
