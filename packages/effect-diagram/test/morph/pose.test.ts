/**
 * A mark's or a group's `pose` blended, by `Morph` and by `Transition`: every number by weight, a turn as it is
 * written, the point it turns about with it, a pose one side lacks from and to none. Less motion slides none of it.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Morph from "effect-diagram/Morph"
import * as Scene from "effect-diagram/Scene"
import * as Transition from "effect-diagram/Transition"
import * as Array from "effect/Array"
import * as Exit from "effect/Exit"
import * as Option from "effect/Option"
import * as Record from "effect/Record"
import * as Schema from "effect/Schema"
import { isText } from "../tags.ts"

const encodeScene = Schema.encodeUnknownExit(Scene.Schema)

const box = (more: Partial<Scene.Rect> = {}): Scene.Mark => ({
  _tag: "Rect",
  id: "a",
  role: "node",
  x: 0,
  y: 0,
  width: 40,
  height: 20,
  paint: { fill: "#336699" },
  ...more
})
const scene = (marks: ReadonlyArray<Scene.Mark>, groups?: ReadonlyArray<Scene.Group>): Scene.Scene => ({
  ...Scene.overlay(Scene.empty(400, 200), marks),
  ...(groups !== undefined && { groups })
})
const posed = (pose?: Scene.Pose): Scene.Scene => scene([box(pose === undefined ? {} : { pose })])
const linear = { duration: 100, curve: "linear" } as const
const markOf = (s: Scene.Scene, id = "a") => Option.getOrThrow(Array.findFirst(s.marks, (m) => m.id === id))
const groupOf = (s: Scene.Scene, id: string) =>
  Array.findFirst(s.groups ?? [], (g) => g.id === id).pipe(Option.getOrThrow)
const both = (from: Scene.Scene, to: Scene.Scene, share: number) => ({
  morph: Morph.between(from, to, share),
  transition: Transition.between(from, to, linear).sample(share * 100)
})

describe("A pose blends", () => {
  const cases: ReadonlyArray<readonly [string, Scene.Pose | undefined, Scene.Pose | undefined, Scene.Pose]> = [
    ["a move", { x: 10, y: -4 }, { x: 30 }, { x: 15, y: -3 }],
    ["a turn past a half turn, the long way", { rotate: 0 }, { rotate: 400 }, { rotate: 100 }],
    ["one scale to another", { scale: 1 }, { scale: 3 }, { scale: 1.5 }],
    ["one scale to two", { scale: 2 }, { scale: [2, 4] }, { scale: [2, 2.5] }],
    ["a skew", { skew: [8, 0] }, { skew: [0, 4] }, { skew: [6, 1] }],
    ["a pose from none", undefined, { x: 8, scale: 3, origin: "top" }, { x: 2, scale: 1.5, origin: "top" }],
    ["a pose to none", { x: 8, rotate: 40 }, undefined, { x: 6, rotate: 30 }],
    ["a spot of the box to another", { scale: 2, origin: "left" }, { scale: 2, origin: "bottom-right" }, {
      scale: 2,
      origin: [0.25, 0.625]
    }],
    ["a point to another", { rotate: 90, origin: { x: 0, y: 0 } }, { rotate: 90, origin: { x: 40, y: 8 } }, {
      rotate: 90,
      origin: { x: 10, y: 2 }
    }],
    ["a move to a turn about a corner, the corner's throughout", { x: 4 }, { rotate: 20, origin: "top-left" }, {
      x: 3,
      rotate: 5,
      origin: "top-left"
    }]
  ]
  for (const [name, from, to, quarter] of cases) {
    it(`${name}, alike in a morph and a transition`, () => {
      const frames = both(posed(from), posed(to), 0.25)
      expect(markOf(frames.morph).pose).toEqual(quarter)
      expect(markOf(frames.transition).pose).toEqual(quarter)
      expect(Array.map([frames.morph, frames.transition], (s) => Exit.isSuccess(encodeScene(s)))).toEqual([true, true])
    })
  }

  it("is the mark's own where it is posed alike, and each end's own at either end", () => {
    const from = posed({ x: 10, rotate: 30 })
    const to = scene([box({ x: 50, pose: { x: 10, rotate: 30 } })])
    expect(markOf(Morph.between(from, to, 0.3)).pose).toBe(markOf(from).pose)
    const turned = posed({ rotate: 90, origin: "top" })
    for (const [share, end] of [[0, from], [1, turned]] as const) {
      const frames = both(from, turned, share)
      expect(markOf(frames.morph).pose).toEqual(markOf(end).pose)
      expect(markOf(frames.transition).pose).toEqual(markOf(end).pose)
    }
  })

  it("moves without a jump: frame by frame, the corners of what is drawn go by small steps", () => {
    const from = posed({ x: 0, scale: 0.5, origin: "bottom" })
    const to = posed({ x: 60, rotate: 180, skew: [10, 0], origin: "top-left" })
    const tr = Transition.between(from, to, linear)
    const bounds = Array.map(Array.range(0, 100), (ms) => Scene.bounds([markOf(tr.sample(ms))]))
    for (const [a, b] of Array.zip(bounds, Array.drop(bounds, 1))) {
      for (const side of ["x", "y", "width", "height"] as const) expect(Math.abs(a[side] - b[side])).toBeLessThan(3)
    }
  })

  it("across three states, each by its weight", () => {
    const states = Array.map([{ x: 0 }, { x: 10 }, { x: 40, rotate: 60 }], (p) => posed(p))
    const pose = markOf(Morph.blend(states, [0.5, 0.25, 0.25])).pose
    expect(pose).toEqual({ x: 12.5, rotate: 15 })
  })

  it("with a text whose words change, its box measured before its pose", () => {
    const text = (word: string, pose: Scene.Pose): Scene.Mark => ({
      _tag: "Text",
      id: "a",
      role: "label",
      x: 100,
      y: 50,
      lines: [word],
      widths: [30],
      anchor: "middle",
      font: { family: "Geist", size: 12 },
      pose
    })
    const from = scene([text("Ready", { x: 20 })])
    const to = scene([text("Done", { x: 60 })])
    for (const s of Record.values(both(from, to, 0.5))) {
      expect(s.marks).toHaveLength(2)
      for (const m of s.marks) {
        expect(m.pose).toEqual({ x: 40 })
        expect(isText(m) ? m.x : undefined).toBeCloseTo(100, 9)
      }
    }
    const pinned = Morph.between(from, to, 0.5, { pinnedPoses: new Map([["a", { y: 5 }]]) })
    expect(Array.map(pinned.marks, (m) => m.pose)).toEqual([{ y: 5 }, { y: 5 }])
  })
})

describe("A group's pose", () => {
  const held = (pose: Scene.Pose | undefined, x = 0): Scene.Scene =>
    scene([box({ x, group: "g" })], [{ id: "g", ...(pose !== undefined && { pose }) }])

  it("blends, alike in a morph and a transition", () => {
    const frames = both(held(undefined), held({ x: 80, scale: 2 }), 0.25)
    expect(groupOf(frames.morph, "g").pose).toEqual({ x: 20, scale: 1.25 })
    expect(groupOf(frames.transition, "g").pose).toEqual({ x: 20, scale: 1.25 })
  })

  it("of a mark that leaves is the earlier scene's own, still", () => {
    const from = scene([box({ group: "g" }), box({ id: "gone", group: "g" })], [{ id: "g", pose: { x: 5 } }])
    const mid = Transition.between(from, held({ x: 25 }), linear).sample(50)
    expect(markOf(mid, "gone").group).toBe("g~from")
    expect([groupOf(mid, "g~from").pose, groupOf(mid, "g").pose]).toEqual([{ x: 5 }, { x: 15 }])
  })
})

describe("Less motion", () => {
  it("slides no pose: a mark turned all the way round, in the box it stood in, cross-fades", () => {
    const tr = Transition.reduced(Transition.between(posed({ rotate: 0 }), posed({ rotate: 360 }), linear))
    const mid = tr.sample(50)
    expect(Array.map(mid.marks, (m) => [m.id, m.pose?.rotate])).toEqual([["a~from", 0], ["a", 360]])
    const grouped = (x: number) => scene([box({ group: "g" })], [{ id: "g", pose: { x } }])
    const still = Transition.reduced(Transition.between(grouped(0), grouped(80), linear)).sample(50)
    expect(groupOf(still, "g").pose).toEqual({ x: 80 })
  })
})
