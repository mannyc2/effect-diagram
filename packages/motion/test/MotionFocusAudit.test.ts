/**
 * `Motion.audit` and a camera zoomed in on a subject (spec 03 §5, decided 2026-12-17): the zoom crops what is around
 * the subject on purpose, so text off the subject that it pushes past the safe area is left out of that check while
 * the camera is on the subject. The subject's own text is still checked, every text is still checked for its size, and
 * a camera at home, framing a box (a reset's) or framing names at a zoom of 1 checks every text it shows.
 *
 * The scene is 400 × 200 with no frame, so a camera frames into the whole scene. `a` is a box at 160..240 × 80..120
 * with a label of its part at 140..260 (120 wide); `near` is a text off it at 90..130. The safe area is 150..250 across
 * and 10..190 down. Zoomed in on `a` at a pinned 2 (no padding) about `a`'s middle (200, 100), x lands at
 * 2·(x − 200) + 200: the label at 80..320 runs past the safe area, and `near` at −20..60 is cut by the frame's edge
 * and runs past it too. At home the label at 140..260 runs past it, and `near` at 90..130 lies wholly outside it.
 */
import * as Motion from "@effect-diagram/motion/Motion"
import * as Scene from "@effect-diagram/scene/Scene"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"

const text = (id: string, x: number, width: number, part?: string): Scene.Mark => ({
  _tag: "Text",
  id,
  role: "label",
  x,
  y: 105,
  lines: [id],
  widths: [width],
  font: { family: "Geist", size: 14 },
  anchor: "start",
  ...(part === undefined ? {} : { part })
})
const scene = Scene.overlay(Scene.empty(400, 200), [
  { _tag: "Rect", id: "a", role: "node", part: "a", x: 160, y: 80, width: 80, height: 40, paint: { fill: "#ffffff" } },
  text("a#label", 140, 120, "a"),
  text("near", 90, 40)
])
const safeArea = { x: 150, y: 10, width: 100, height: 180 }
const outside = (timeline: Motion.Timeline) =>
  Array.map(
    Array.filter(Motion.audit(timeline, { minText: 14, safeArea }), (f) => f.problem.code === "outside-safe-area"),
    (f) => [f.problem.message, f.start, f.end] as const
  )
const zoomIn = (zoom: number): Motion.Step => ({
  _tag: "Camera",
  frame: ["a"],
  duration: 0,
  padding: 0,
  minZoom: zoom,
  maxZoom: zoom
})

describe("A camera and the shows after it", () => {
  it("is home from the first show on, and stays there as the next one starts", () => {
    // On `a` at 2 from 0; the show at 300 eases the camera home by 500; the show at 700 finds it there.
    const timeline = Motion.timeline([
      { _tag: "Show", scene },
      zoomIn(2),
      { _tag: "Hold", duration: 300 },
      { _tag: "Show", scene, transition: { duration: 200 } },
      { _tag: "Hold", duration: 200 },
      { _tag: "Show", scene, transition: { duration: 200 } }
    ])
    const across = (time: number) => Scene.boundsOf(timeline.sample(time)).width
    const home = Scene.boundsOf(scene).width
    expect(across(100)).toBeGreaterThan(home)
    for (const time of [500, 699, 701, 800, 900]) expect(across(time), `at ${time}`).toBeCloseTo(home, 6)
  })
})

describe("Motion.audit with a camera zoomed in on a subject", () => {
  it("leaves out text off the subject the zoom pushes past the safe area, and still checks the subject's", () => {
    const timeline = Motion.timeline([{ _tag: "Show", scene }, zoomIn(2), { _tag: "Hold", duration: 300 }])
    expect(outside(timeline)).toEqual([["a#label runs outside the safe area", 0, 300]])
  })

  it("still checks every text for its size while the camera is on the subject", () => {
    // Zoomed in at 2 the 14 px texts show at 28 px: under a floor of 30, both of them, the one off the subject too.
    const timeline = Motion.timeline([{ _tag: "Show", scene }, zoomIn(2), { _tag: "Hold", duration: 300 }])
    const small = Array.filter(
      Motion.audit(timeline, { minText: 30, safeArea }),
      (f) => f.problem.code === "small-text"
    )
    expect(Array.map(small, (f) => [f.problem.message, f.start, f.end])).toEqual([
      ["a#label is 28.0 px, under 30", 0, 300],
      ["near is 28.0 px, under 30", 0, 300]
    ])
  })

  it("checks every text with no camera, a camera framing a box, and a camera on the subject at a zoom of 1", () => {
    const both = [["a#label runs outside the safe area", 0, 300], ["near runs outside the safe area", 0, 300]]
    expect(outside(Motion.timeline([{ _tag: "Show", scene }, { _tag: "Hold", duration: 300 }]))).toEqual(both)
    // A reset compiles to a camera framing the whole scene as a box.
    const box: Motion.Step = { _tag: "Camera", frame: { x: 0, y: 0, width: 400, height: 200 }, duration: 0, padding: 0 }
    expect(outside(Motion.timeline([{ _tag: "Show", scene }, box, { _tag: "Hold", duration: 300 }]))).toEqual(both)
    expect(outside(Motion.timeline([{ _tag: "Show", scene }, zoomIn(1), { _tag: "Hold", duration: 300 }]))).toEqual(
      both
    )
  })

  it("checks every text again once a show's fresh camera has eased back home", () => {
    // On `a` from 0; the show at 300 eases the camera home over its 200 ms, then it holds there from 500 to 800.
    const timeline = Motion.timeline([
      { _tag: "Show", scene },
      zoomIn(2),
      { _tag: "Hold", duration: 300 },
      { _tag: "Show", scene, transition: { duration: 200 } },
      { _tag: "Hold", duration: 300 }
    ])
    expect(timeline.durationMs).toBe(800)
    expect(outside(timeline)).toEqual([
      ["a#label runs outside the safe area", 0, 800],
      ["near runs outside the safe area", 500, 800]
    ])
  })
})
