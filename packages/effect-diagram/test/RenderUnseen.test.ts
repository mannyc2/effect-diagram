/**
 * What a rasterizer is handed (`forResvg`), in scenes of many groups: the marks no frame shows are those its rules
 * name, whatever the groups' parents say (chains, rings, parents that are not there), found in work that grows with the
 * scene and not with its groups times its marks; and a fixed line under a map that flattens the plane is left alone.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Scene from "effect-diagram/Scene"
import * as Arbitrary from "effect/Arbitrary"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import { forResvg } from "../../render/src/internal/render/forResvg.ts"
import { isRect } from "./tags.ts"

const rect = (id: string, at: Partial<Scene.Rect> = {}): Scene.Rect => ({
  _tag: "Rect",
  id,
  role: "node",
  x: 10,
  y: 10,
  width: 10,
  height: 10,
  ...at
})

const sceneOf = (groups: ReadonlyArray<Scene.Group>, marks: ReadonlyArray<Scene.Mark>): Scene.Scene => ({
  ...Scene.empty(100, 100),
  groups,
  marks
})

const faded = (opacity: number | undefined) => opacity !== undefined && opacity < 1

/** The marks left by the rules as they are written, each mark's groups walked for each question. */
const ruled = (scene: Scene.Scene): ReadonlyArray<string> => {
  const byId = new Map(Array.map(scene.groups ?? [], (g) => [g.id, g] as const))
  const groupsOf = (m: Scene.Mark): ReadonlyArray<Scene.Group> => {
    const out: Array<Scene.Group> = []
    for (let g = byId.get(m.group ?? ""); g !== undefined && !out.includes(g); g = byId.get(g.parent ?? "")) out.push(g)
    return out
  }
  // Every mark here is on the canvas (x 10) or far off it (x -500), and no group moves one.
  const off = (m: Scene.Mark) => isRect(m) && m.x < 0
  /** A mark's groups from one of them out: marks side by side that agree on it are drawn in one run of that group. */
  const from = (m: Scene.Mark | undefined, g: Scene.Group): string | undefined => {
    const chain = m === undefined ? [] : groupsOf(m)
    return chain.includes(g) ? Array.join(Array.map(chain.slice(chain.indexOf(g)), (o) => o.id), " ") : undefined
  }
  /** Whether each mark of the run of `g` around the `at`th is off the canvas. */
  const gone = (g: Scene.Group, at: number) => {
    if (!faded(g.opacity) || g.effect !== undefined) return false
    const run = from(scene.marks[at], g)
    for (const step of [-1, 1]) {
      for (let i = at; from(scene.marks[i], g) === run; i += step) {
        const m = scene.marks[i]
        if (m !== undefined && !off(m)) return false
      }
    }
    return true
  }
  const left = Array.filter(
    scene.marks,
    (m, at) =>
      !(m.paint?.opacity === 0 || (faded(m.paint?.opacity) && m.paint?.effect === undefined && off(m)) ||
        Array.some(groupsOf(m), (g) => gone(g, at)))
  )
  return Array.map(left, (m) => m.id)
}

/** A thing in one of up to 12 groups (there are at most 9), as faded as `fade` says, with an effect one time in three. */
const Thing = Schema.Struct({
  group: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 12 })),
  fade: Schema.Literals(["none", "full", "half", "gone"]),
  effect: Schema.Literals(["none", "still", "shadow"]),
  off: Schema.Boolean
})

const OPACITY = { none: undefined, full: 1, half: 0.5, gone: 0 } as const

const paintOf = (t: typeof Thing.Type) => ({
  opacity: OPACITY[t.fade],
  effect: t.effect === "shadow" ? "shadow" : undefined
})

/** Scenes of groups, each in any of them (itself too) or in one that is not there, and marks in them. */
const scenes = Arbitrary.map(
  Arbitrary.all([
    Arbitrary.array(Arbitrary.schema(Thing), { maxLength: 9 }),
    Arbitrary.array(Arbitrary.schema(Thing), { maxLength: 12 })
  ]),
  ([groups, marks]) =>
    sceneOf(
      Array.map(groups, (g, i) => ({ id: `g${i}`, parent: `g${g.group}`, ...paintOf(g) })),
      Array.map(marks, (m, i) =>
        rect(`m${i}`, { group: `g${m.group}`, x: m.off ? -500 : 10, paint: { fill: "ink", ...paintOf(m) } }))
    )
)

describe("The marks no frame shows", () => {
  it.effect("are those the rules name, in any nest of groups", () =>
    Effect.gen(function*() {
      const drawn = yield* Arbitrary.sampleEffect(scenes, { count: 2000, seed: 1, size: 12 })
      let dropped = 0
      for (const scene of drawn) {
        const left = Array.map(forResvg(scene).marks, (m) => m.id)
        expect(left).toEqual(ruled(scene))
        dropped += scene.marks.length - left.length
      }
      expect(dropped).toBeGreaterThan(1000)
    }))

  it("are told a run at a time: a fading group drawn in two loses the one off the canvas", () => {
    const marks = [rect("off", { group: "g", x: -500 }), rect("between"), rect("on", { group: "g" })]
    const left = forResvg(sceneOf([{ id: "g", opacity: 0.5 }], marks)).marks
    expect(Array.map(left, (m) => m.id)).toEqual(["between", "on"])
  })

  /** How often the groups' parents are read for `n` groups, each in the one `parentOf` names, with two marks each. */
  const reads = (n: number, opacity: number | undefined, parentOf: (i: number) => string | undefined): number => {
    const told = { count: 0 }
    const groups = Array.makeBy(n, (i): Scene.Group => ({
      id: `g${i}`,
      opacity,
      get parent() {
        told.count++
        return parentOf(i)
      }
    }))
    const marks = Array.makeBy(2 * n, (i) => rect(`m${i}`, { group: `g${i % n}` }))
    const scene = sceneOf(groups, [...marks, rect("faded", { paint: { fill: "ink", opacity: 0.5 } })])
    // Every mark shows on the canvas, so the scene comes back as it is, every question about it asked.
    expect(forResvg(scene)).toBe(scene)
    return told.count
  }

  it.each([
    ["side by side, each faded", 0.5, true, () => undefined],
    // None fades, so none is asked about: the marks alone are.
    ["one in another", undefined, false, (i: number) => (i === 0 ? undefined : `g${i - 1}`)]
  ])("are found in work that grows with the scene: groups %s", (_, opacity, asked, parentOf) => {
    const small = reads(250, opacity, parentOf)
    const large = reads(2000, opacity, parentOf)
    expect(small > 0).toBe(asked)
    expect(large).toBeLessThanOrEqual(8.5 * small)
  })
})

describe("A line that keeps its width", () => {
  const line = (transform: Scene.Matrix) =>
    rect("l", { transform, paint: { stroke: "ink", strokeWidth: 2, strokeScaling: "fixed" } })
  const drawn = (transform: Scene.Matrix) => forResvg(sceneOf([], [line(transform)])).marks[0]

  it("is baked under a map that can be undone, and left as it is under one that cannot", () => {
    expect(drawn([2, 0, 0, 1, 0, 0])?._tag).toBe("Path")
    // A determinant of 1e-11 is undone; 1e-13, 0 and one that is no number are not.
    expect(drawn([1e-6, 0, 0, 1e-5, 0, 0])?._tag).toBe("Path")
    for (const flat of [[1e-7, 0, 0, 1e-6, 0, 0], [1, 1, 1, 1, 0, 0], [NaN, 0, 0, 1, 0, 0]] as const) {
      expect(drawn(flat)).toEqual(line(flat))
    }
  })
})
