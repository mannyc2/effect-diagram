/**
 * Where a scene's marks are drawn: each by its own map and pose, its groups' from the inside out, then the camera; what
 * a search, a press and a frame find there; and the nodes a writer opens round each run. Worked by hand on a box 10 by
 * 20, so that a turn, a scale and a skew in the wrong order show.
 */
import * as Scene from "@effect-diagram/scene/Scene"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import { box, sceneOf } from "./paintedMarks.ts"

type Four = readonly [x: number, y: number, width: number, height: number]

const near = (found: Scene.Box | ReadonlyArray<number>, expected: ReadonlyArray<number>, name = "") => {
  const numbers = "x" in found ? [found.x, found.y, found.width, found.height] : found
  expect(numbers.length, name).toBe(expected.length)
  for (const [i, v] of expected.entries()) expect(numbers[i], `${name} ${i}`).toBeCloseTo(v, 9)
}
const ids = (marks: ReadonlyArray<Scene.Mark>) => Array.map(marks, (m) => m.id)
const tall = box("a", [0, 0, 10, 20])
const small = (id: string, x: number, group?: string) => box(id, [x, 0, 10, 10], { group })
const moved = (x: number, y = 0): Scene.Matrix => [1, 0, 0, 1, x, y]
const scaled = (by: number, x = 0, y = 0): Scene.Matrix => [by, 0, 0, by, x, y]

describe("a mark's pose", () => {
  const drawn = (pose: Scene.Pose, more?: Partial<Scene.Rect>) => Scene.boundsOf(sceneOf([{ ...tall, pose, ...more }]))

  // The box twice as large: the point it is scaled about stays, so each origin leaves another corner.
  const origins: ReadonlyArray<readonly [name: string, origin: Scene.Origin | undefined, at: Four]> = [
    ["its middle, unless given", undefined, [-5, -10, 20, 40]],
    ["its middle", "center", [-5, -10, 20, 40]],
    ["its top left", "top-left", [0, 0, 20, 40]],
    ["its top", "top", [-5, 0, 20, 40]],
    ["its top right", "top-right", [-10, 0, 20, 40]],
    ["its left", "left", [0, -10, 20, 40]],
    ["its right", "right", [-10, -10, 20, 40]],
    ["its bottom left", "bottom-left", [0, -20, 20, 40]],
    ["its bottom", "bottom", [-5, -20, 20, 40]],
    ["its bottom right", "bottom-right", [-10, -20, 20, 40]],
    ["a share of it", [0.5, 0.25], [-5, -5, 20, 40]],
    ["a point anywhere", { x: 100, y: 0 }, [-100, 0, 20, 40]]
  ]
  for (const [name, origin, at] of origins) {
    it(`scales it about ${name}`, () => {
      near(drawn({ scale: 2, origin }), at)
    })
  }

  const parts: ReadonlyArray<readonly [name: string, pose: Scene.Pose, at: Four]> = [
    ["moves it", { x: 3, y: -4 }, [3, -4, 10, 20]],
    ["moves it across alone", { x: 3 }, [3, 0, 10, 20]],
    ["moves it down alone", { y: 3 }, [0, 3, 10, 20]],
    ["scales it across and down apart", { scale: [2, 3] }, [-5, -20, 20, 60]],
    ["turns it clockwise about its top left", { rotate: 90, origin: "top-left" }, [-20, 0, 20, 10]],
    // Leaning by 45° moves what is 10 lower 10 farther right, and what is 5 farther right 5 lower.
    ["skews it across", { skew: [45, 0] }, [-10, 0, 30, 20]],
    ["skews it down", { skew: [0, 45] }, [0, -5, 10, 30]],
    // 30 by 20, then turned; turned first it would come out 60 by 10.
    ["scales it before it turns it", { scale: [3, 1], rotate: 90 }, [-5, -5, 20, 30]],
    // 10 by 40, then leaned by 40; leaned first it would be 30 wide.
    ["scales it before it skews it", { scale: [1, 2], skew: [45, 0] }, [-20, -10, 50, 40]],
    ["moves it last", { x: 100, scale: 2, rotate: 90 }, [85, 0, 40, 20]]
  ]
  for (const [name, pose, at] of parts) {
    it(name, () => {
      near(drawn(pose), at)
    })
  }

  it("holds it about the box its map gives it", () => {
    near(drawn({ scale: 2 }, { transform: moved(100) }), [95, -10, 20, 40])
  })
})

describe("a group", () => {
  const held = (groups: ReadonlyArray<Scene.Group>, marks: ReadonlyArray<Scene.Mark>, more?: Partial<Scene.Scene>) =>
    sceneOf(marks, { groups, ...more })

  it("is posed about the box of all it holds, as its map draws them", () => {
    // From 0 to 40 across and 0 to 10 down, about (20, 5).
    const marks = [small("a", 0, "g"), small("b", 30, "g"), small("c", 90)]
    near(Scene.boundsOf(held([{ id: "g", pose: { scale: 2 } }], marks), ["g"]), [-20, -5, 80, 20])
    near(Scene.boundsOf(held([{ id: "g", transform: moved(10), pose: { scale: 2 } }], marks), ["g"]), [-10, -5, 80, 20])
    near(Scene.boundsOf(held([{ id: "g", pose: { scale: 2, origin: { x: 0, y: 0 } } }], marks), ["g"]), [0, 0, 80, 20])
  })

  it("holds what the groups inside it hold, as their maps draw it", () => {
    // The inner group is drawn 100 across, so the outer is posed about (55, 5).
    const nestedIn = held([{ id: "h", parent: "g", transform: moved(100) }, { id: "g", pose: { scale: 2 } }], [
      small("a", 0, "g"),
      small("b", 0, "h")
    ], { camera: scaled(3) })
    // A group's own box is in its parent's space: neither the outer pose nor the camera is in the inner one's.
    near(Scene.groupBounds(nestedIn, "h"), [100, 0, 10, 10])
    near(Scene.groupBounds(nestedIn, "g"), [-55, -5, 220, 20])
    near(Scene.boundsOf(nestedIn, ["h"]), [3 * 145, 3 * -5, 60, 60])
  })

  it("has no box when the scene lacks it, or it holds nothing", () => {
    const none = { x: 0, y: 0, width: 0, height: 0 }
    expect(Scene.groupBounds(held([{ id: "g" }], [small("a", 5)]), "g")).toEqual(none)
    expect(Scene.groupBounds(held([], [small("a", 5, "g")]), "g")).toEqual(none)
  })

  it("whose parents loop is drawn as far as its own groups go", () => {
    // From a, up to b, whose parent a closes the loop: b's map after a's, once.
    const looped = held(
      [{ id: "a", parent: "b", transform: moved(1) }, { id: "b", parent: "a", transform: scaled(2) }],
      [
        small("m", 0, "a")
      ]
    )
    near(Scene.boundsOf(looped), [2, 0, 20, 20])
  })

  it("added again under its id takes the place of the one before, its marks after the scene's", () => {
    const once = Scene.group(sceneOf([small("a", 0)]), { id: "g", opacity: 0.5 }, [small("b", 20)])
    const twice = Scene.group(once, { id: "g", opacity: 1 }, [small("c", 40, "other")])
    expect(twice.groups).toEqual([{ id: "g", opacity: 1 }])
    expect(Array.map(twice.marks, (m) => [m.id, m.group])).toEqual([["a", undefined], ["b", "g"], ["c", "g"]])
  })

  it("fades its marks with its own opacity and that of each group round it", () => {
    const faded = held(
      [{ id: "g", opacity: 0.5 }, { id: "h", parent: "g", opacity: 0.8 }, { id: "i", parent: "h" }],
      []
    )
    const seen = (group: string | undefined, opacity?: number) =>
      Scene.effectiveOpacity(faded, { ...small("a", 0, group), paint: { opacity } })
    expect(seen("i", 0.5)).toBeCloseTo(0.5 * 0.8 * 0.5, 12)
    expect(seen("g")).toBe(0.5)
    expect(seen(undefined, 0.3)).toBe(0.3)
    expect(seen("unknown")).toBe(1)
  })
})

describe("Scene.worldTransform", () => {
  it("applies the mark's map, then its groups' from the inside out, then the camera's", () => {
    // Across: 3 (2 (x + 1) + 10); down: 3 · 2 y.
    const s = sceneOf([], {
      groups: [{ id: "out", transform: moved(10) }, { id: "in", parent: "out", transform: scaled(2) }],
      camera: scaled(3)
    })
    near(Scene.worldTransform(s, { ...small("a", 0, "in"), transform: moved(1) }), [6, 0, 0, 6, 36, 0])
  })

  it("is the identity where nothing places the mark", () => {
    expect(Scene.worldTransform(sceneOf([]), small("a", 0))).toEqual([1, 0, 0, 1, 0, 0])
    expect(Scene.worldTransform(sceneOf([]), small("a", 0, "unknown"))).toEqual([1, 0, 0, 1, 0, 0])
  })

  it("takes as much of the camera as the mark's root group does", () => {
    // Half of twice as large and 100 across is half as large again and 50 across; twice of it, three times and 200.
    const shares: ReadonlyArray<readonly [Partial<Scene.Group>, Scene.Matrix]> = [
      [{}, scaled(2, 100)],
      [{ space: "world" }, scaled(2, 100)],
      [{ parallax: 1 }, scaled(2, 100)],
      [{ parallax: 0.5 }, scaled(1.5, 50)],
      [{ parallax: 2 }, scaled(3, 200)],
      [{ parallax: 0 }, scaled(1)],
      [{ space: "viewport" }, scaled(1)],
      [{ space: "viewport", parallax: 1 }, scaled(1)]
    ]
    for (const [root, expected] of shares) {
      const s = sceneOf([], {
        // What a group inside asks of the camera is not asked: its root's word holds.
        groups: [{ id: "root", ...root }, { id: "in", parent: "root", space: "viewport", parallax: 5 }],
        camera: scaled(2, 100)
      })
      near(Scene.worldTransform(s, small("a", 0, "root")), expected, `${root.space} ${root.parallax}`)
      near(Scene.worldTransform(s, small("a", 0, "in")), expected, `inside ${root.space} ${root.parallax}`)
    }
  })
})

describe("the camera", () => {
  it("shows a point of the drawing on the screen, and is undone", () => {
    const s = sceneOf([], { camera: [2, 0, 0, 4, 10, 20] })
    expect(Scene.project(s, { x: 3, y: 4 })).toEqual({ x: 16, y: 36 })
    expect(Scene.unproject(s, { x: 16, y: 36 })).toEqual(Option.some({ x: 3, y: 4 }))
    expect(Scene.project(sceneOf([]), { x: 3, y: 4 })).toEqual({ x: 3, y: 4 })
    expect(Scene.unproject(sceneOf([]), { x: 3, y: 4 })).toEqual(Option.some({ x: 3, y: 4 }))
  })

  it("that flattens the drawing shows no one point at a place", () => {
    for (const camera of [[0, 0, 0, 0, 5, 5], [1, 0, 0, 0, 0, 0], [1, 2, 2, 4, 0, 0], [NaN, 0, 0, 1, 0, 0]] as const) {
      expect(Scene.unproject(sceneOf([], { camera }), { x: 1, y: 1 }), `${camera[0]}`).toEqual(Option.none())
    }
    // However small it draws it, a point of it shows.
    const far = Scene.unproject(sceneOf([], { camera: scaled(1e-9) }), { x: 1e-9, y: 0 })
    expect(Option.getOrThrow(far).x).toBeCloseTo(1, 9)
  })
})

describe("what a frame goes round", () => {
  const s = sceneOf([
    box("a", [0, 0, 10, 10], { part: "p" }),
    box("b", [20, 0, 10, 10], { parts: ["p", "q"] }),
    box("c", [40, 0, 10, 10], { group: "g" }),
    box("d", [60, 0, 10, 10], { group: "h" })
  ], { groups: [{ id: "g" }, { id: "h", parent: "g" }] })
  const cases: ReadonlyArray<readonly [name: string, names: ReadonlyArray<string> | undefined, padding: number, Four]> =
    [
      ["every mark, when none is named", undefined, 0, [0, 0, 70, 10]],
      ["a mark by its id", ["b"], 0, [20, 0, 10, 10]],
      ["each mark that draws a part or shows it", ["p"], 0, [0, 0, 30, 10]],
      ["a part shown beside another", ["q"], 0, [20, 0, 10, 10]],
      ["all a group holds, in the groups inside it too", ["g"], 0, [40, 0, 30, 10]],
      ["several at once", ["a", "h"], 0, [0, 0, 70, 10]],
      ["what it holds and the padding", ["b"], 5, [15, -5, 20, 20]],
      ["the padding alone, round nothing named", ["nothing"], 5, [-5, -5, 10, 10]],
      ["nothing, when the list is empty", [], 0, [0, 0, 0, 0]]
    ]
  for (const [name, names, padding, at] of cases) {
    it(name, () => {
      near(Scene.boundsOf(s, names, padding), at)
    })
  }
})

describe("Scene.index", () => {
  // 300 boxes 10 wide, one each 20 px: more than one run of runs holds. The i-th is from 20 i to 20 i + 10.
  const many = sceneOf(Array.makeBy(300, (i) => small(`${i}`, 20 * i)))
  const from = (x: number, width: number) => Scene.index(many).search({ x, y: 0, width, height: 10 })
  const numbered = (first: number, last: number) => Array.map(Array.range(first, last), (i) => `${i}`)

  it("finds the marks whose boxes meet a box, their edges too, in the scene's order", () => {
    expect(from(0, 6000)).toEqual(numbered(0, 299))
    expect(from(311, 40)).toEqual(numbered(16, 17))
    expect(from(310, 40)).toEqual(numbered(15, 17))
    expect(from(311, 9)).toEqual(["16"])
    expect(from(5119, 12)).toEqual(numbered(256, 256))
    expect(from(11, 8)).toEqual([])
    expect(from(6001, 100)).toEqual([])
    expect(Scene.index(many).search({ x: 0, y: 11, width: 6000, height: 10 })).toEqual([])
    expect(Scene.index(sceneOf([])).search({ x: 0, y: 0, width: 10, height: 10 })).toEqual([])
  })

  it("finds the marks nearest a point by their boxes, and of those as near, the first in the scene", () => {
    // (3, 4) off the corner of `low`, 6 left of `right`, inside `under`, and 6 above `down`.
    const s = sceneOf([
      box("down", [100, 106, 10, 10]),
      box("right", [106, 90, 10, 20]),
      box("low", [87, 86, 10, 10]),
      box("under", [90, 90, 20, 20])
    ])
    const { kNearest } = Scene.index(s)
    const at = { x: 100, y: 100 }
    expect(kNearest(at, 9)).toEqual(["under", "low", "down", "right"])
    expect(kNearest(at, 2)).toEqual(["under", "low"])
    expect(kNearest(at, 2, (id) => id !== "under")).toEqual(["low", "down"])
    expect(kNearest(at, 0)).toEqual([])
    expect(kNearest(at, -1)).toEqual([])
  })

  it("finds marks where they are drawn", () => {
    const s = sceneOf([small("a", 0, "g"), small("b", 0)], {
      groups: [{ id: "g", transform: moved(100) }],
      camera: scaled(2)
    })
    expect(Scene.index(s).search({ x: 200, y: 0, width: 5, height: 5 })).toEqual(["a"])
    expect(Scene.index(s).kNearest({ x: 150, y: 0 }, 1)).toEqual(["a"])
  })
})

describe("a press on a group that is cut", () => {
  // Boxes of 30, the group cut to the left 10 of it, all drawn twice as large by the camera.
  const cut: Scene.ClipShape = { _tag: "Rect", x: 0, y: 0, width: 10, height: 30 }
  const plate = (id: string, group?: string) => box(id, [0, 0, 30, 30], { part: id, group })
  const pressed = (groups: ReadonlyArray<Scene.Group>, group: string | undefined, x: number) =>
    Option.map(Scene.hit(sceneOf([plate("a", group)], { groups, camera: scaled(2) }), { x, y: 30 }), (m) => m.id)

  it("finds a mark where the group shows it, up to the slop past the cut", () => {
    const groups = [{ id: "g", clip: cut }]
    expect(pressed(groups, "g", 15)).toEqual(Option.some("a"))
    expect(pressed(groups, "g", 24)).toEqual(Option.some("a"))
    expect(pressed(groups, "g", 25)).toEqual(Option.none())
    expect(pressed(groups, undefined, 25)).toEqual(Option.some("a"))
  })

  it("is cut by the groups round it too, each cut where its own group is drawn", () => {
    const groups = [{ id: "out", clip: cut, transform: moved(10) }, { id: "in", parent: "out" }]
    // The group is drawn 10 across, so the cut is from 20 to 40 on the screen.
    expect(pressed(groups, "in", 39)).toEqual(Option.some("a"))
    expect(pressed(groups, "in", 45)).toEqual(Option.none())
  })

  it("is as far as the cut from a point it hides", () => {
    const s = sceneOf([plate("a", "g"), plate("b")], { groups: [{ id: "g", clip: cut }] })
    const found = Array.map(Scene.near(s, { x: 20, y: 15 }, 10), (n) => [n.mark.id, n.distance])
    expect(found).toEqual([["b", 0], ["a", 10]])
    expect(ids(Array.map(Scene.near(s, { x: 20, y: 15 }, 9.9), (n) => n.mark))).toEqual(["b"])
  })
})

describe("Scene.nested", () => {
  const a = small("a", 0, "g")
  const b = small("b", 20, "g")
  const c = small("c", 40)
  const d = small("d", 60, "g")

  it("draws each run of a group in one node, and what is in none between them", () => {
    const g = { _tag: "Group", id: "g" }
    expect(Scene.nested(sceneOf([a, b, c, d], { groups: [{ id: "g" }] })))
      .toEqual([{ ...g, children: [a, b] }, c, { ...g, children: [d] }])
  })

  it("opens a group inside the one it sits in, and keeps that open past it", () => {
    const inner = small("e", 0, "h")
    expect(Scene.nested(sceneOf([a, inner, d], { groups: [{ id: "g" }, { id: "h", parent: "g" }] })))
      .toEqual([{ _tag: "Group", id: "g", children: [a, { _tag: "Group", id: "h", children: [inner] }, d] }])
  })

  it("gives a group's node its map, its opacity, its clip, its effects and its blend, where it has them", () => {
    const clip: Scene.ClipShape = { _tag: "Ellipse", cx: 0, cy: 0, rx: 5, ry: 5 }
    const full = { opacity: 0.5, clip, effect: "lift", blend: "multiply" } as const
    const node = (group: Partial<Scene.Group>) => Scene.nested(sceneOf([a], { groups: [{ id: "g", ...group }] }))
    expect(node({ ...full, transform: moved(5) }))
      .toStrictEqual([{ _tag: "Group", id: "g", transform: moved(5), ...full, children: [a] }])
    // Drawn solid and mixed as usual is as good as nothing said.
    expect(node({ opacity: 1, blend: "normal" })).toStrictEqual([{ _tag: "Group", id: "g", children: [a] }])
    expect(node({ pose: { x: 5 } })).toEqual([{ _tag: "Group", id: "g", transform: moved(5), children: [a] }])
  })

  it("draws a run of a layer in one node, but for a mark in a group", () => {
    const back = (m: Scene.Mark): Scene.Mark => ({ ...m, layer: "back" })
    expect(Scene.nested(sceneOf([back(c), back(small("e", 0)), back(a)], { groups: [{ id: "g" }] }))).toEqual([
      { _tag: "Layer", id: "back", children: [back(c), back(small("e", 0))] },
      { _tag: "Group", id: "g", children: [back(a)] }
    ])
  })

  it("draws what takes the camera in one node of it, and what stays on the screen outside", () => {
    const camera = scaled(2, 100)
    const groups: ReadonlyArray<Scene.Group> = [{ id: "g" }, { id: "s", space: "viewport" }, { id: "f", parallax: 0.5 }]
    const still = small("still", 0, "s")
    const behind = small("behind", 0, "f")
    expect(Scene.nested(sceneOf([c, a, still, behind], { groups, camera }))).toEqual([
      { _tag: "Camera", transform: camera, children: [c, { _tag: "Group", id: "g", children: [a] }] },
      { _tag: "Group", id: "s", children: [still] },
      { _tag: "Camera", transform: scaled(1.5, 50), children: [{ _tag: "Group", id: "f", children: [behind] }] }
    ])
  })

  it("gives a mark with a pose the map its element takes, and leaves any other as it is", () => {
    const mapped: Scene.Mark = { ...c, transform: moved(5) }
    const posed: Scene.Mark = { ...mapped, pose: { x: 3 } }
    expect(Scene.nested(sceneOf([mapped, posed]))).toEqual([
      mapped,
      { _tag: "Posed", mark: posed, transform: moved(8) }
    ])
  })
})
