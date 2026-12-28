/**
 * Where a clip is placed among others in a group, round a label and in a timeline given whole, how long each is alone,
 * and which marks it is on. Holds of unlike lengths stand for clips; each case works its windows out from them.
 */
import * as Motion from "@effect-diagram/motion/Motion"
import * as Position from "@effect-diagram/motion/Position"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Visual from "@effect-diagram/scene/Visual"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Duration from "effect/Duration"
import { pipe } from "effect/Function"
import * as Struct from "effect/Struct"
import { box, markOf, middleOf, opacityOf, uneven } from "./boxes.ts"

const windows = (tl: Motion.Timeline) => Array.map(Motion.windows(tl), (w) => [w.start, w.end])
const ids = (tl: Motion.Timeline) => Array.map(Motion.windows(tl), (w) => w.id)
const hold = Motion.hold
/** A clip with a place of its own, as a `gen` body gives one. */
const placed = (duration: number, start: Position.Position): Motion.Step => ({ _tag: "Hold", duration, start })
const sequence = (...steps: ReadonlyArray<Motion.Step>) => Motion.timeline([{ _tag: "Hold", duration: 100 }, ...steps])

describe("in a sequence", () => {
  it("a clip follows the one before it from where the sequence starts, and what comes after follows its last", () => {
    const tl = pipe(
      Motion.empty,
      Motion.add(hold(100)),
      Motion.add(Motion.seq([hold(200), hold(50)])),
      Motion.add(hold(7))
    )
    expect(windows(tl)).toEqual([[0, 100], [100, 300], [300, 350], [350, 357]])
  })

  it("a time is from the sequence's start, and its end what its last clip's is, though another lasts longer", () => {
    const tl = sequence(
      Motion.sequence({ _tag: "Hold", duration: 200 }, placed(50, Position.at(10))),
      { _tag: "Hold", duration: 7 },
      placed(5, Position.atEnd())
    )
    expect(windows(tl)).toEqual([[0, 100], [100, 300], [110, 160], [160, 167], [300, 305]])
  })

  it("the end of everything is the end of everything in it so far", () => {
    const tl = sequence(
      { _tag: "Hold", duration: 900, start: Position.at(0) },
      Motion.sequence(
        { _tag: "Hold", duration: 60, start: Position.after() },
        placed(10, Position.withPrev(5)),
        placed(20, Position.atEnd(3))
      )
    )
    // It starts at 900 and has gone to 960 by then, not to where the last one before it ends, 915.
    expect(windows(tl).slice(2)).toEqual([[900, 960], [905, 915], [963, 983]])
  })

  it("a share is of the clip before in it, or of its own length", () => {
    const tl = sequence(Motion.sequence(
      { _tag: "Hold", duration: 80 },
      placed(40, Position.percent("previous", 25)),
      placed(60, Position.percent("self", -50)),
      placed(10, Position.percent("self", 100))
    ))
    // 25% of 80 from 100; 30 before 160; 10 after 190.
    expect(windows(tl).slice(1)).toEqual([[100, 180], [120, 160], [130, 190], [200, 210]])
  })
})

describe("in a parallel", () => {
  it("clips start together, and what comes after waits for the longest", () => {
    const tl = pipe(
      Motion.empty,
      Motion.add(hold(100)),
      Motion.add(Motion.all([hold(50), hold(200), hold(80)])),
      Motion.add(hold(7))
    )
    expect(windows(tl)).toEqual([[0, 100], [100, 150], [100, 300], [100, 180], [300, 307]])
  })

  it("one with a place of its own takes it, from the one before it in the list", () => {
    const tl = sequence(
      Motion.parallel({ _tag: "Hold", duration: 50 }, placed(20, Position.after(5)), { _tag: "Hold", duration: 30 })
    )
    expect(windows(tl).slice(1)).toEqual([[100, 150], [155, 175], [100, 130]])
    expect(tl.durationMs).toBe(175)
  })
})

describe("a label", () => {
  it("takes no time and is no clip to follow: what comes after it follows the clip before it", () => {
    const tl = pipe(
      Motion.empty,
      Motion.add(hold(100)),
      Motion.label("early", Position.at(20)),
      Motion.add(hold(30)),
      Motion.add(hold(10), Position.atLabel("early", 5)),
      Motion.add(hold(10), Position.atLabel("early"))
    )
    expect(windows(tl)).toEqual([[0, 100], [100, 130], [25, 35], [20, 30]])
    expect([...tl.labels]).toEqual([["early", 20]])
  })

  it("is where everything ends unless told, and keeps its time on the timeline when it is in a group", () => {
    const tl = Motion.gen(function*(m) {
      yield* hold(100)
      yield* m.seq([hold(20), m.label("within"), hold(30)])
      yield* m.withPrev(hold(400))
      yield* hold(1)
    })
    expect([...Motion.label(tl, "last").labels]).toEqual([["within", 120], ["last", 501]])
  })

  it("that is not there is told by its name, and the clip goes to the end", () => {
    const tl = pipe(
      Motion.empty,
      Motion.add(hold(100)),
      Motion.add(hold(10), Position.at(0)),
      Motion.add(hold(5), Position.atLabel("nowhere", 50))
    )
    expect(windows(tl)[2]).toEqual([100, 105])
    expect(Array.map(tl.problems, Struct.pick(["code", "at", "message"]))).toEqual([
      { code: "motion/unknown-label", at: "/steps/2/start", message: "no label is named nowhere" }
    ])
  })
})

describe("a timeline's windows", () => {
  it("are named by what each step is and its place among them; a label and a group without a name have none", () => {
    const tl = Motion.gen(function*(m) {
      yield* Motion.show(uneven)
      yield* m.label("one")
      yield* m.all([Motion.passingFlash("a", { duration: 10 }), Motion.camera("reset", { duration: 5 })])
      yield* Motion.reveal("a", { duration: 20 })
    })
    expect(ids(tl)).toEqual(["0:show", "1:passingFlash", "2:camera", "3:reveal"])
  })

  it("have a named group before its steps, from its start until the last of them is over", () => {
    const tl = Motion.timeline([
      { _tag: "Hold", duration: 100 },
      { _tag: "Parallel", name: "intro", steps: [{ _tag: "Hold", duration: 30 }, { _tag: "Hold", duration: 70 }] },
      { _tag: "Sequence", name: "body", steps: [{ _tag: "Hold", duration: 30 }, placed(10, Position.withPrev())] }
    ])
    expect(ids(tl)).toEqual(["0:hold", "1:intro", "2:hold", "3:hold", "4:body", "5:hold", "6:hold"])
    // The body's last clip ends before its first does.
    expect([windows(tl)[1], windows(tl)[4]]).toEqual([[100, 170], [170, 200]])
  })
})

describe("a clip alone", () => {
  const outline = Scene.polyline([{ x: 0, y: 0 }, { x: 9, y: 0 }])
  const cases: ReadonlyArray<readonly [id: string, clip: Motion.Clip, length: number]> = [
    ["show", Motion.show(uneven), 200],
    ["show", Motion.show(uneven, { duration: 70 }), 70],
    ["show", Motion.show(uneven, { transition: { duration: 90 } }), 90],
    ["sequence", Motion.morph(uneven, uneven, { duration: 300 }), 500],
    ["hold", hold("2 seconds"), 2000],
    ["reveal", Motion.reveal(["a", "b", "c"], { duration: 100, stagger: 30 }), 160],
    ["hide", Motion.hide(["a", "b"], { duration: 100, stagger: { lagRatio: 0.5 } }), 150],
    ["animate", Motion.animate("a", [], { duration: 40 }), 40],
    ["emphasis", Motion.emphasis("a", "pulse", { duration: 50 }), 50],
    ["passingFlash", Motion.passingFlash("a", { duration: 60 }), 60],
    ["circumscribe", Motion.circumscribe("a", { duration: 61 }), 61],
    ["spotlight", Motion.spotlight("a", { duration: 62 }), 62],
    ["camera", Motion.camera({ focus: "a", duration: 63 }), 63],
    ["camera", Motion.camera("reset"), 200],
    ["along", Motion.along("a", outline, { duration: 64 }), 64],
    ["overlay", Motion.overlay({ at: () => [], duration: 65 }), 65],
    ["parallel", Motion.all([hold(10), hold(30), hold(20)]), 30],
    ["sequence", Motion.seq([hold(10), hold(30), hold(20)]), 60],
    ["parallel", Motion.all([]), 0]
  ]
  for (const [id, clip, length] of cases) {
    it(`${id} lasts ${length} ms`, () => {
      expect([clip.id, clip.durationMs]).toEqual([id, length])
    })
  }

  it("is refused a length that is none, or an offset that is not finite", () => {
    for (const none of [-1, NaN, Infinity, "-1 millis"] as const) {
      expect(() => hold(none), `${none}`).toThrow(`not a clip duration: ${none}`)
      expect(() => Position.at(none), `${none}`).toThrow("not a clip duration")
    }
    for (const none of [NaN, Infinity]) expect(() => Position.after(none)).toThrow(`not a offset duration: ${none}`)
    expect(Position.after(-20)).toEqual({ _tag: "After", offset: -20 })
    expect(Position.at(Duration.seconds(2))).toEqual({ _tag: "At", time: 2000 })
  })
})

describe("steps of one target", () => {
  const from = (time: number, duration: number) => ({ targets: ["a"], duration, start: Position.at(time) })
  const reveal = (time: number, duration: number): Motion.Step => ({
    _tag: "Reveal",
    preset: "fade",
    ...from(time, duration)
  })
  const hide = (time: number, duration: number): Motion.Step => ({
    _tag: "Hide",
    preset: "fade",
    ...from(time, duration)
  })
  const along = (time: number, duration: number): Motion.Step => ({
    _tag: "Along",
    through: ["b", "c"],
    ...from(time, duration)
  })
  const shown = (...steps: ReadonlyArray<Motion.Step>) => Motion.timeline([{ _tag: "Show", scene: uneven }, ...steps])

  it("reveal and hide it by their times, whatever order they are written in", () => {
    const tl = shown(hide(500, 100), reveal(0, 100))
    expect(Array.map([50, 300, 550, 600], (t) => opacityOf(tl.sample(t), "a"))).toEqual([0.5, 1, 0.5, undefined])
  })

  it("are a problem at the later one where both would show it, or both place it, at one time", () => {
    const told = (...steps: ReadonlyArray<Motion.Step>) =>
      Array.map(shown(...steps).problems, (p) => [p.code, p.at, p.message])
    const both = (what: string) => [
      ["motion/overlap", "/steps/2", expect.stringContaining(`both replace the ${what} of a from 300 to 400 ms`)]
    ]
    expect(told(reveal(0, 400), hide(300, 200))).toEqual(both("visibility"))
    expect(told(along(0, 400), along(300, 200))).toEqual(both("position"))
    expect(told(reveal(0, 400), hide(400, 200), along(0, 400), along(400, 200))).toEqual([])
  })
})

describe("a position", () => {
  it("is told from what is none", () => {
    const some = [
      Position.after(),
      Position.withPrev(-5),
      Position.atEnd(5),
      Position.at(0),
      Position.atLabel("x"),
      Position.percent("self", -25)
    ]
    for (const position of some) expect(Position.isPosition(position), position._tag).toBe(true)
    const others = [undefined, "end", 5, {}, { _tag: "At" }, { _tag: "At", time: -1 }, { _tag: "Percent", of: "all" }]
    for (const other of others) expect(Position.isPosition(other), JSON.stringify(other)).toBe(false)
  })
})

describe("what a clip is on", () => {
  const scene = Scene.overlay(Scene.empty(400, 200), [
    { ...box("1", 10, 30, 40, 20), part: "nodes/a", class: "warm" },
    { ...box("2", 100, 70, 60, 30), part: "nodes/b", class: "cold" },
    { ...box("3", 240, 20, 50, 70), part: "notes/a", class: "warm", role: "label" },
    { ...box("nodes/d", 300, 20, 50, 70), role: "label" }
  ])
  /** The marks a clip on a target moves. */
  const moved = (target: Motion.Target) => {
    const tl = Motion.add(
      Motion.add(Motion.empty, Motion.show(scene)),
      Motion.animate(target, [{ pose: { y: 50 } }], { duration: 0 })
    ).sample(0)
    return Array.filter(Array.map(scene.marks, (m) => m.id), (id) => middleOf(tl, id)?.[1] !== middleOf(scene, id)?.[1])
  }
  const cases: ReadonlyArray<readonly [name: string, target: Motion.Target, ReadonlyArray<string>]> = [
    ["a mark by its id", "2", ["2"]],
    ["a part by its key", "nodes/a", ["1"]],
    ["a part by its ref", { collection: "notes", id: "a" }, ["3"]],
    ["a visual by its ref", Visual.ref("2"), ["2"]],
    ["several, each once", ["2", { collection: "nodes", id: "a" }, "2"], ["1", "2"]],
    ["none by a name nothing has", "nobody", []],
    ["a selection by ids, of marks or of parts", { ids: ["3", "nodes/b"] }, ["2", "3"]],
    ["a selection by role", { role: "label" }, ["3", "nodes/d"]],
    ["a selection by class", { class: "warm" }, ["1", "3"]],
    // By its part, or by its own id where it is no part; `notes` is not `nodes`.
    ["a selection by collection", { collection: "nodes" }, ["1", "2", "nodes/d"]],
    ["a selection by all it says at once", { role: "label", class: "warm" }, ["3"]],
    ["a selection of what is not in all it says", { ids: ["2"], class: "warm" }, []]
  ]
  for (const [name, target, expected] of cases) {
    it(name, () => {
      expect(moved(target)).toEqual(expected)
    })
  }

  it("is picked from the scene that shows when it starts", () => {
    const next = Scene.overlay(Scene.empty(400, 200), [{ ...box("9", 10, 30, 40, 20), role: "label" }])
    const tl = pipe(
      Motion.empty,
      Motion.add(Motion.show(scene)),
      Motion.add(Motion.show(next, { duration: 100 })),
      Motion.add(Motion.hide({ role: "label" }, { duration: 50, stagger: 10 }))
    )
    expect(markOf(tl.sample(100), "9")).toBeDefined()
    expect(markOf(tl.sample(150), "9")).toBeUndefined()
    // One is picked, not the two of the scene before: nobody waits.
    expect(tl.durationMs).toBe(150)
  })
})
