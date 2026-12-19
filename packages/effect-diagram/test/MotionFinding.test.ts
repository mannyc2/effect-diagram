/**
 * `Finding.clipId`: the clip behind each thing `Motion.audit` finds. One whose step names what nothing has; and for a
 * problem the frames show, the clip at work as it first shows, one acting on the mark before a camera, a camera before
 * the show. Left out, key and all, where no clip is.
 *
 * The scene is 400 × 200, checked for text under 11 px and against a safe area of 20..380 × 10..190.
 */
import { describe, expect, it, layer } from "@effect/vitest"
import * as Film from "effect-diagram/Film"
import * as Motion from "effect-diagram/Motion"
import * as Page from "effect-diagram/Page"
import * as Position from "effect-diagram/Position"
import * as Scene from "effect-diagram/Scene"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Rational from "effect/Rational"

const text = (id: string, x: number, size: number, more: Partial<Scene.Text> = {}): Scene.Mark => ({
  _tag: "Text",
  id,
  role: "label",
  x,
  y: 100,
  lines: ["word"],
  widths: [40],
  font: { family: "Geist", size },
  anchor: "start",
  ...more
})
const sceneOf = (...marks: ReadonlyArray<Scene.Mark>): Scene.Scene => Scene.overlay(Scene.empty(400, 200), marks)
const plain = sceneOf(text("a", 100, 14), text("a b", 200, 14, { part: "nodes/b" }))
const safeArea = { x: 20, y: 10, width: 360, height: 180 }
const linear = "linear" as const

/** A timeline of clips, each after the one before it. */
const timelineOf = (...clips: ReadonlyArray<Motion.Clip>): Motion.Timeline =>
  Array.reduce(clips, Motion.empty, (tl, clip) => Motion.add(tl, clip))
/** Each finding's code, the clip it names (`-` where it has no such key), and the id its message opens with. */
const found = (tl: Motion.Timeline) =>
  Array.map(Motion.audit(tl, { safeArea }), (f) => [f.problem.code, "clipId" in f ? f.clipId : "-", f.start])

describe("Finding.clipId on what a step names", () => {
  it("is the clip's whose preset or target names nothing", () => {
    const tl = timelineOf(
      Motion.show(plain),
      Motion.reveal("a", { duration: 100, preset: "nope" }),
      Motion.animate("ghost", [{ opacity: 0.5 }], { duration: 100 })
    )
    expect(found(tl)).toEqual([["unknown-preset", "1:reveal", 0], ["dangling-ref", "2:animate", 100]])
    // The ids are the ones `windows` numbers the clips by.
    expect(Array.map(Motion.windows(tl), (w) => w.id)).toEqual(["0:show", "1:reveal", "2:animate"])
  })

  it("is the one clip a group's, and a nested timeline's, steps were compiled to", () => {
    const grouped = timelineOf(
      Motion.show(plain),
      Motion.all([Motion.hold(80), Motion.emphasis("nobody", "pulse", { duration: 80 })])
    )
    expect(found(grouped)).toEqual([["dangling-ref", "2:emphasis", 0]])
    // A timeline of steps built on is one clip, whichever of its steps is at fault.
    const steps = Motion.timeline([
      { _tag: "Show", scene: plain },
      { _tag: "Hold", duration: 50 },
      { _tag: "Hide", targets: ["ghost"], duration: 50 }
    ])
    const on = Motion.add(steps, Motion.reveal("nobody", { duration: 50 }))
    expect(found(on)).toEqual([["dangling-ref", "0:timeline", 50], ["dangling-ref", "1:reveal", 100]])
  })

  it("is a step's place for a timeline of steps, a narrated word's too, and left out of the timeline's own preset", () => {
    const tl = Motion.timeline([
      { _tag: "Show", scene: plain },
      { _tag: "Reveal", targets: ["a"], duration: 100, preset: "fade", start: { _tag: "Cue", word: "never" } }
    ], { narration: [{ word: "hello", time: 0 }], reveal: "nope" })
    expect(Array.map(found(tl), ([code, id]) => [code, id])).toEqual([["unknown-preset", "-"], [
      "dangling-ref",
      "1:Reveal"
    ]])
  })
})

describe("Finding.clipId on what the frames show", () => {
  it("is the show's for a text too small as drawn, the show showing then", () => {
    const tl = timelineOf(
      Motion.show(plain),
      Motion.hold(200),
      Motion.show(sceneOf(text("a", 100, 8))),
      Motion.hold(200)
    )
    expect(Array.map(found(tl), ([code, id]) => [code, id])).toEqual([["small-text", "2:show"]])
  })

  it("is the clip's that moves the text out, from the moment it does, and stays so after it ends", () => {
    const tl = timelineOf(
      Motion.show(plain),
      Motion.hold(100),
      Motion.animate("a", [{ pose: { x: -200 } }], { duration: 400, curve: linear }),
      Motion.hold(300)
    )
    const [first, ...rest] = Motion.audit(tl, { safeArea })
    expect(rest).toEqual([])
    expect([first?.clipId, first?.problem.code]).toEqual(["2:animate", "outside-safe-area"])
    expect(first?.start).toBeGreaterThan(100)
  })

  it("is the clip's on the text itself, not another's at the same time, nor the camera's", () => {
    const at = (clip: Motion.Clip) => Motion.add(clip, Position.at(0))
    const tl = Motion.empty.pipe(
      Motion.add(Motion.show(plain)),
      at(Motion.animate("a", [{ pose: { x: -200 } }], { duration: 400, curve: linear })),
      at(Motion.animate("nodes/b", [{ pose: { y: 10 } }], { duration: 400, curve: linear })),
      at(Motion.camera({ zoom: 1, duration: 400 }))
    )
    expect(Array.map(found(tl), ([code, id]) => [code, id])).toEqual([["outside-safe-area", "1:animate"]])
  })

  it("is the last to start of two on the text, and a part's clip for a text whose id another's opens", () => {
    const at = (time: number, clip: Motion.Clip) => Motion.add(clip, Position.at(time))
    const tl = Motion.empty.pipe(
      Motion.add(Motion.show(plain)),
      at(0, Motion.emphasis("nodes/b", "pulse", { duration: 1000 })),
      at(100, Motion.animate("nodes/b", [{ pose: { x: 300 } }], { duration: 400, curve: linear })),
      at(0, Motion.emphasis("a", "pulse", { duration: 1000 }))
    )
    expect(Array.map(found(tl), ([code, id]) => [code, id])).toEqual([["outside-safe-area", "2:animate"]])
  })

  it("is the camera's that shrinks or pushes every text, and a reveal's that shows one", () => {
    const shrunk = timelineOf(Motion.show(plain), Motion.hold(100), Motion.camera({ zoom: 0.5, duration: 200 }))
    expect(Array.map(found(shrunk), ([code, id]) => [code, id])).toEqual([
      ["small-text", "2:camera"],
      ["small-text", "2:camera"]
    ])
    const late = sceneOf(text("a", 100, 14), text("late", 200, 8))
    const shown = timelineOf(Motion.show(late), Motion.hold(300), Motion.reveal("late", { duration: 200 }))
    expect(found(shown)).toEqual([["small-text", "2:reveal", 300]])
  })

  it("is the overlay's that draws the text, and none where nothing was shown", () => {
    const tiny = text("tiny", 100, 6)
    const over = timelineOf(Motion.show(plain), Motion.hold(100), Motion.overlay({ duration: 200, at: () => [tiny] }))
    expect(found(over)).toEqual([["small-text", "2:overlay", 100]])
    expect(Motion.audit(timelineOf(Motion.hold(100)))).toEqual([])
  })
})

layer(Page.layerOf(Page.snapshotOf({}, { x: 0, y: 0, width: 400, height: 200 })))("Finding.clipId on a film", (it) => {
  it.effect("is left out: a film's finding names its line", () =>
    Effect.gen(function*() {
      const words = Motion.timeline([{ _tag: "Show", scene: sceneOf(text("a", 100, 8)) }, {
        _tag: "Hold",
        duration: 300
      }])
      const film = Film.make({
        cast: [Film.cast(words, "words")],
        width: 400,
        height: 200,
        rate: Rational.makeUnsafe(30n, 1n)
      })
      const findings = yield* Motion.audit(film)
      expect(Array.map(findings, (f) => [f.problem.at, "clipId" in f])).toEqual([["/cast/0", false]])
    }))
})
