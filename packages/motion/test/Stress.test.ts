/**
 * What draws the eye and lets go again: the five emphases, a spotlight, a flash along an outline and a frame drawn round
 * its targets, each at the times where its formula is plain (the top of a sine, a half, an end). `a` is 40 by 20 about
 * (30, 40), `b` 60 by 30 at (100, 70), the line 300 px from (20, 150) to the right.
 */
import * as Motion from "@effect-diagram/motion/Motion"
import * as Scene from "@effect-diagram/scene/Scene"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as String from "effect/String"
import { drawnAs, line, opacityOf, rounded, uneven } from "./boxes.ts"
import { isPath } from "./fixtures.ts"

const scene = Scene.overlay(uneven, [line])
const over = (clip: Motion.Clip) => Motion.add(Motion.add(Motion.empty, Motion.show(scene)), clip)

/** The lines a clip draws over the scene at a time. */
const drawnOver = (tl: Motion.Timeline, time: number) => {
  const own = Array.map(scene.marks, (m) => m.id)
  return Array.filter(tl.sample(time).marks, (m) => !Array.contains(own, m.id))
}
const spans = (marks: ReadonlyArray<Scene.Mark>) =>
  Array.map(marks, (m) => {
    const { height, width, x, y } = Scene.bounds([m])
    return Array.map([x, y, width, height], rounded)
  })
const lengths = (marks: ReadonlyArray<Scene.Mark>) =>
  Array.flatMap(marks, (m) => (isPath(m) ? [Math.round(Scene.length(m.outline))] : []))

const rest = { at: [30, 40], size: [40, 20], turn: 0, opacity: 1 }

describe("an emphasis", () => {
  type Drawn = Partial<typeof rest>
  const cases: ReadonlyArray<
    readonly [
      name: string,
      Motion.EmphasisName,
      duration: number,
      at: ReadonlyArray<readonly [time: number, drawn: Drawn, others: number]>
    ]
  > = [
    ["pulse swells by a tenth once in 600 ms", "pulse", 600, [
      [100, { size: [42, 21] }, 1],
      [300, { size: [44, 22] }, 1],
      [500, { size: [42, 21] }, 1]
    ]],
    // Twice, back to its size between.
    ["pulse beats again in each 600 ms more", "pulse", 1200, [
      [300, { size: [44, 22] }, 1],
      [600, {}, 1],
      [900, { size: [44, 22] }, 1]
    ]],
    ["pulse beats once however short it is", "pulse", 100, [[50, { size: [44, 22] }, 1]]],
    // Two swings of 125 ms of 6 px, less by the share of the time gone: right, left, right, left.
    ["shake swings from side to side and dies down", "shake", 250, [
      [31.25, { at: [35.25, 40] }, 1],
      [93.75, { at: [26.25, 40] }, 1],
      [156.25, { at: [32.25, 40] }, 1],
      [218.75, { at: [29.25, 40] }, 1]
    ]],
    ["float bobs 8 px up, then down, in 1600 ms", "float", 1600, [
      [400, { at: [30, 32] }, 1],
      [800, {}, 1],
      [1200, { at: [30, 48] }, 1]
    ]],
    ["float bobs twice in 3200", "float", 3200, [[400, { at: [30, 32] }, 1], [2000, { at: [30, 32] }, 1]]],
    ["tilt leans 6 degrees over and back", "tilt", 600, [
      [100, { turn: 3 }, 1],
      [300, { turn: 6 }, 1],
      [500, { turn: 3 }, 1]
    ]],
    // Lifted by 6% and the rest dimmed by 0.7, half of that after a tenth of the time, all from a fifth on.
    ["highlight lifts it and dims the rest", "highlight", 1000, [
      [100, { size: [41.2, 20.6] }, 0.65],
      [200, { size: [42.4, 21.2] }, 0.3],
      [800, { size: [42.4, 21.2] }, 0.3],
      [900, { size: [41.2, 20.6] }, 0.65]
    ]]
  ]
  for (const [name, preset, duration, at] of cases) {
    it(name, () => {
      const tl = over(Motion.emphasis("a", preset, { duration }))
      for (const [time, drawn, others] of at) {
        expect(drawnAs(tl.sample(time), "a"), `${time} ms`).toEqual({ ...rest, ...drawn })
        expect(rounded(opacityOf(tl.sample(time), "b") ?? 0), `the rest at ${time} ms`).toBe(others)
      }
      // It ends where it began, and the scene is itself again.
      expect(drawnAs(tl.sample(0), "a")).toEqual(rest)
      expect(tl.sample(duration)).toEqual(scene)
    })
  }

  it("is as strong as its `amount`, and a rest never dims below a tenth", () => {
    const at = (preset: Motion.EmphasisName, amount: number, time: number) =>
      over(Motion.emphasis("a", preset, { duration: 600, amount })).sample(time)
    expect(drawnAs(at("pulse", 3, 300), "a")?.size).toEqual([52, 26])
    expect(drawnAs(at("tilt", 0.5, 300), "a")?.turn).toBe(3)
    expect(drawnAs(at("tilt", 0, 300), "a")).toEqual(rest)
    // Five swings in 600 ms, the first furthest out after 30, a twentieth of its 12 px gone; one bob, up at 150.
    expect(drawnAs(at("shake", 2, 30), "a")?.at).toEqual([41.4, 40])
    expect(drawnAs(at("float", 0.5, 150), "a")?.at).toEqual([30, 36])
    expect(opacityOf(at("highlight", 0.5, 300), "b")).toBeCloseTo(0.65)
    expect(opacityOf(at("highlight", 2, 300), "b")).toBeCloseTo(0.1)
  })
})

describe("a spotlight", () => {
  it("dims the rest to what it says and leaves its targets as they are", () => {
    const at = (options: Partial<Parameters<typeof Motion.spotlight>[1]>) => {
      const s = over(Motion.spotlight(["a", "c"], { duration: 500, ...options })).sample(250)
      return Array.map(["a", "b", "c", "line"], (id) => rounded(opacityOf(s, id) ?? 0))
    }
    expect(at({})).toEqual([1, 0.3, 1, 0.3])
    expect(at({ dimOpacity: 0.65 })).toEqual([1, 0.65, 1, 0.65])
    expect(at({ dimOpacity: 1 })).toEqual([1, 1, 1, 1])
    // Below the tenth a highlight stops at, down to nothing.
    expect(at({ dimOpacity: 0.04 })).toEqual([1, 0.04, 1, 0.04])
    expect(at({ dimOpacity: 0 })).toEqual([1, 0, 1, 0])
  })
})

describe("a passing flash", () => {
  it("runs along the outline from its start to its end, as long as it says", () => {
    // Its head has a quarter more than the line to go in 500 ms: 75 px behind it, 0.75 px a ms.
    const tl = over(Motion.passingFlash("line", { duration: 500, width: 0.25 }))
    const at = (time: number) => spans(drawnOver(tl, time))
    expect(at(40)).toEqual([[20, 150, 30, 0]])
    expect(at(100)).toEqual([[20, 150, 75, 0]])
    expect(at(300)).toEqual([[170, 150, 75, 0]])
    expect(at(460)).toEqual([[290, 150, 30, 0]])
    expect(at(0)).toEqual([])
    expect(at(500)).toEqual([])
    expect(at(501)).toEqual([])
  })

  it("is a fifth of the outline where it says nothing, never more than all of it", () => {
    const longest = (width?: number) =>
      lengths(drawnOver(over(Motion.passingFlash("line", { duration: 100, width })), 50))
    expect(longest()).toEqual([60])
    expect(longest(7)).toEqual([300])
    expect(longest(-1)).toEqual([])
  })

  it("is one line for each target, in the accent colour unless it is given one", () => {
    const paints = (color?: string) =>
      Array.map(
        drawnOver(over(Motion.passingFlash(["b", "line"], { duration: 100, color })), 50),
        (m) => [m.paint?.fill, m.paint?.stroke]
      )
    expect(paints()).toEqual([["none", "accent"], ["none", "accent"]])
    expect(paints("#0a7")).toEqual([["none", "#0a7"], ["none", "#0a7"]])
    // Round a box as along a line: a fifth of 2 × (60 + 30).
    expect(lengths(drawnOver(over(Motion.passingFlash(["b", "line"], { duration: 100 })), 50))).toEqual([36, 60])
  })
})

describe("a frame drawn round its targets", () => {
  // Round `a` and `b`, which lie from (10, 30) to (160, 100), 8 px off: 166 by 86, 504 px round.
  const tl = over(Motion.circumscribe(["a", "b"], { duration: 400 }))

  it("is drawn on over the first half and taken off over the second", () => {
    expect(Array.map([50, 100, 200, 300, 350], (t) => lengths(drawnOver(tl, t)))).toEqual([
      [126],
      [252],
      [504],
      [252],
      [126]
    ])
    expect(Array.map([0, 400, 401], (t) => drawnOver(tl, t))).toEqual([[], [], []])
    // It takes off first what it drew first: the quarter left at the end is another than the first one drawn.
    expect(spans(drawnOver(tl, 50))).not.toEqual(spans(drawnOver(tl, 350)))
  })

  it("stands round all of them, as far off as it says", () => {
    const at = (padding?: number) =>
      spans(drawnOver(over(Motion.circumscribe(["a", "b"], { duration: 400, padding })), 200))
    expect(at()).toEqual([[2, 22, 166, 86]])
    expect(at(0)).toEqual([[10, 30, 150, 70]])
    expect(at(20)).toEqual([[-10, 10, 190, 110]])
  })

  it("is an ellipse in that frame where it says so", () => {
    const [ellipse] = drawnOver(over(Motion.circumscribe("b", { duration: 400, shape: "ellipse" })), 200)
    expect(ellipse !== undefined && spans([ellipse])).toEqual([[92, 62, 76, 46]])
    // Ramanujan's length of an ellipse of half axes 38 and 23.
    const length = Math.PI * (3 * (38 + 23) - Math.sqrt((3 * 38 + 23) * (38 + 3 * 23)))
    expect(ellipse !== undefined && isPath(ellipse) ? Scene.length(ellipse.outline) : 0).toBeCloseTo(length, 0)
  })

  it("is a line in its colour, the accent unless given", () => {
    const strokes = (color?: string) =>
      Array.map(drawnOver(over(Motion.circumscribe("b", { duration: 400, color })), 100), (m) => m.paint?.stroke)
    expect(strokes()).toEqual(["accent"])
    expect(strokes("#a07")).toEqual(["#a07"])
  })

  it("is not there for what the scene does not have", () => {
    expect(drawnOver(over(Motion.circumscribe("nobody", { duration: 400 })), 200)).toEqual([])
    expect(drawnOver(over(Motion.passingFlash("nobody", { duration: 400 })), 200)).toEqual([])
  })
})

describe("what they draw", () => {
  it("has ids of its own, so that two at once are told apart", () => {
    const both = over(Motion.all([
      Motion.passingFlash(["b", "line"], { duration: 400 }),
      Motion.circumscribe("b", { duration: 400 }),
      Motion.circumscribe("c", { duration: 400 })
    ]))
    const ids = Array.map(drawnOver(both, 200), (m) => m.id)
    expect(ids).toHaveLength(4)
    expect(Array.dedupe(ids)).toEqual(ids)
    expect(Array.every(ids, String.isNonEmpty)).toBe(true)
  })
})
