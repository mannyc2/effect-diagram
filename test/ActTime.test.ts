import { describe, expect, it } from "@effect/vitest"
import { Schema } from "effect"
import { Time } from "effect-diagram/score/act"

// Time as a remap (handoffs/parcel-moves NOTES.md, "For the library", 3): freezes hold a motion still on a hit and
// go on, times snap to the touch they are a hair from, keys arrive on their time, and beats are planned back from
// the moment they touch.

describe("freezes", () => {
  const remap = Time.frozen([{ t: 1, hold: 0.1, shake: 2, kick: { x: -4, y: 0 } }, { t: 2, hold: 0.2 }])

  it("hold the motion's own time still through each hold, then go on later by every hold before", () => {
    expect([0, 0.5, 1].map(remap.own)).toEqual([0, 0.5, 1])
    // Through the first hold, 1 to 1.1 of the scene, the motion stays at 1.
    expect(remap.own(1.05)).toBe(1)
    expect(remap.own(1.1)).toBeCloseTo(1, 12)
    expect(remap.own(1.5)).toBeCloseTo(1.4, 12)
    // The second starts at its own 2, the scene's 2.1, and holds 0.2.
    expect(remap.own(2.15)).toBe(2)
    expect(remap.own(2.25)).toBe(2)
    expect(remap.own(3)).toBeCloseTo(2.7, 12)
  })

  it("put a time of the motion's own in the scene's, the first frame of its hold where it is a freeze's", () => {
    expect(remap.scene(0.5)).toBe(0.5)
    expect(remap.scene(1)).toBe(1)
    expect(remap.scene(1 + 1e-12)).toBe(1 + 1e-12)
    expect(remap.scene(1.5)).toBeCloseTo(1.6, 12)
    expect(remap.scene(2)).toBeCloseTo(2.1, 12)
    expect(remap.scene(3)).toBeCloseTo(3.3, 12)
    for (const own of [0, 0.3, 1.4, 1.99, 2.5, 3]) expect(remap.own(remap.scene(own))).toBeCloseTo(own, 12)
  })

  it("shake and kick only through a hold, dying away over it, the same at the same time", () => {
    expect(remap.shaken(0.9)).toEqual({ shake: { x: 0, y: 0 }, kick: { x: 0, y: 0 } })
    expect(remap.shaken(1.12)).toEqual({ shake: { x: 0, y: 0 }, kick: { x: 0, y: 0 } })
    const mid = remap.shaken(1.025)
    expect(Math.hypot(mid.shake.x, mid.shake.y)).toBeGreaterThan(0.5)
    expect(mid.kick.x).toBeLessThan(-2)
    expect(remap.shaken(1.025)).toEqual(mid)
    // No shake given is two pixels' worth.
    expect(Math.abs(remap.shaken(2.15).shake.y)).toBeGreaterThan(0.5)
  })

  it("are data a page writes and reads back", () => {
    const freeze = { t: 1, hold: 0.1, kick: { x: 1, y: -2 } }
    expect(Schema.encodeSync(Time.Freeze)(Schema.decodeUnknownSync(Time.Freeze)(freeze))).toEqual(freeze)
    expect(() => Schema.decodeUnknownSync(Time.Freeze)({ t: 1, hold: -1 })).toThrow()
  })
})

describe("snaps, arrivals and beats", () => {
  it("snap a time a hair from a point onto it, and leave any other", () => {
    expect(Time.snap(0.3 + 0.6, [0.9])).toBe(0.9)
    expect(Time.snap(0.95, [0.9])).toBe(0.95)
    expect(Time.snap(1.0000001, [1], 1e-3)).toBe(1)
  })

  it("bring a key in so it lands on its time", () => {
    expect(Time.arriving(1.2, 0.001)).toEqual({ t: 1.2 - 0.001, dur: 0.001 })
  })

  it("plan beats back from their touches, and say which can't land in time and when it could", () => {
    const beats = [
      { name: "hop", length: 1.5, contact: 0.9, at: 1 },
      { name: "slam", length: 2, contact: 1.2, at: 3 },
      { name: "cheer", length: 2, contact: 0.6, at: 3.5 }
    ]
    const { starts, problems } = Time.plan(beats)
    expect(starts.map((each) => Math.round(each * 1000) / 1000)).toEqual([0.1, 1.8, 2.9])
    // The cheer would start at 2.9, before the slam ends at 3.8: its touch lands no sooner than 4.4.
    expect(problems.map((each) => [each.code, each.path, each.change])).toEqual([["beat-too-soon", "/2/at", { op: "replace", path: "/2/at", value: 4.4 }]])
    expect(problems[0]?.what).toBe("cheer would start 0.9 before slam ends.")
    // A first beat whose touch comes before its own lead-in would start before the plan.
    expect(Time.plan([{ name: "poke", length: 2, contact: 1.6, at: 1 }]).problems[0]?.what).toBe("poke would start 0.6 before the plan does.")
  })
})
