/**
 * Spec 02 §4 item 9 (`clipAwareHitLaw`) and §3.5 item 6 (`combinerDefsLaw`): each law holds of the scene's own
 * function and fails once on a planted mutant of it. The hits above the laws are worked by hand.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Scene from "effect-diagram/Scene"
import * as Testing from "effect-diagram/testing"
import * as Array from "effect/Array"
import * as Combiner from "effect/Combiner"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"

const idAt = (scene: Scene.Scene, x: number, y: number, slop?: number): string | undefined =>
  Option.getOrUndefined(Option.map(Scene.hit(scene, { x, y }, slop), (m) => m.id))

/** A hit-test that reads no mark's own clip. */
const noMarkClip: Testing.SceneLaws.HitTest = (scene, at, slop) =>
  Scene.hit(Scene.modify(scene, (s) => ({ marks: Array.map(s.marks, (m) => ({ ...m, clip: undefined })) })), at, slop)

/** A hit-test that reads no group's clip. */
const noGroupClip: Testing.SceneLaws.HitTest = (scene, at, slop) =>
  Scene.hit(
    Scene.modify(scene, (s) => ({ groups: Array.map(s.groups ?? [], (g) => ({ ...g, clip: undefined })) })),
    at,
    slop
  )

/** Why a law does not hold; the test fails where it does. */
const why = <R>(law: Effect.Effect<void, Testing.LawError, R>) => Effect.map(Effect.flip(law), (e) => e.message)

describe("Scene.hit under a clip", () => {
  const box: Scene.Rect = { _tag: "Rect", id: "a", part: "a", role: "node", x: 0, y: 0, width: 200, height: 100 }
  const window: Scene.ClipShape = { _tag: "Rect", x: 10, y: 10, width: 80, height: 80 }

  it("finds a mark only where its own clip shows it, and to the slop past the clip's edge, not the mark's", () => {
    const scene = Scene.overlay(Scene.empty(200, 100), [{ ...box, clip: window }])
    // (50, 50) is the middle of the clip. (150, 50) is in the box, 60 px right of the clip's edge at x = 90.
    expect(idAt(scene, 50, 50, 0)).toBe("a")
    expect(idAt(scene, 150, 50, 0)).toBeUndefined()
    // The default slop is 4 px: 3 px past the clip's edge is within it, 5 px is not.
    expect(idAt(scene, 93, 50)).toBe("a")
    expect(idAt(scene, 95, 50)).toBeUndefined()
  })

  it("reads a group's clip in the group's own coordinates, through the group's map", () => {
    // The group doubles and moves by (100, 0): its clip, 10 to 90 each way, is drawn from 120 to 280 across and from
    // 20 to 180 down, and the box from 100 to 500 across and 0 to 200 down.
    const scene = Scene.group(
      Scene.empty(600, 200),
      { id: "g", transform: [2, 0, 0, 2, 100, 0], clip: window },
      [box]
    )
    expect(idAt(scene, 200, 100, 0)).toBe("a")
    // (400, 100) is the box's point (150, 50): in the box, out of the clip. (110, 100) is its (5, 50): the same.
    expect(idAt(scene, 400, 100, 0)).toBeUndefined()
    expect(idAt(scene, 110, 100, 0)).toBeUndefined()
    // (283, 100) is 3 px past the clip's drawn edge at 280: within the default slop of 4. (286, 100) is 6 px past.
    expect(idAt(scene, 283, 100)).toBe("a")
    expect(idAt(scene, 286, 100)).toBeUndefined()
  })

  it("lets a press a clip hides fall to the mark underneath", () => {
    const under: Scene.Rect = { ...box, id: "b", part: "b" }
    const scene = Scene.overlay(Scene.empty(200, 100), [under, { ...box, clip: window }])
    expect(idAt(scene, 50, 50, 0)).toBe("a")
    expect(idAt(scene, 150, 50, 0)).toBe("b")
  })
})

describe("the scene's M6 laws", () => {
  it.effect("clipAwareHit: a press finds a mark only where its clip, its group's or an outer group's shows it", () =>
    Testing.SceneLaws.clipAwareHitLaw({ runs: 400 }))

  it.effect("clipAwareHit fails on a hit-test that reads no mark's clip, and on one that reads no group's", () =>
    Effect.gen(function*() {
      const marks = yield* why(Testing.SceneLaws.clipAwareHitLaw({ runs: 50 }, noMarkClip))
      // The first example it breaks: the box cut to its own clip, pressed 60 px outside it, over a box with no clip.
      expect(marks).toContain("a press outside the mark's clip hit a, not b")
      const groups = yield* why(Testing.SceneLaws.clipAwareHitLaw({ runs: 50 }, noGroupClip))
      expect(groups).toContain("a press outside the group's clip hit a, not nothing")
    }))

  it.effect("combinerDefs: defs merge by name, the second's def of a name over the first's, with {} neutral", () =>
    Testing.SceneLaws.combinerDefsLaw({ runs: 300 }))

  it.effect("combinerDefs fails on a combiner the first wins, and on one that adds a family neither names", () =>
    Effect.gen(function*() {
      const firstWins = Combiner.make<Scene.Defs>((a, b) => Scene.CombinerDefs.combine(b, a))
      const first = yield* why(Testing.SceneLaws.combinerDefsLaw({ runs: 300 }, firstWins))
      expect(first).toContain("is not the second's def")
      const padded = Combiner.make<Scene.Defs>((a, b) => ({
        fills: {},
        effects: {},
        ...Scene.CombinerDefs.combine(a, b)
      }))
      const added = yield* why(Testing.SceneLaws.combinerDefsLaw({ runs: 300 }, padded))
      // Its first break is the first example, three defs with nothing in them: {} over {} is no longer {}.
      expect(added).toContain("{} changes it")
    }))
})
