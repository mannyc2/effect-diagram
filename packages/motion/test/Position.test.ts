/** `Position`: where a clip goes on a timeline (spec 03 §3.5), after another, at a label or a time, or on a narrated word. */
import * as Motion from "@effect-diagram/motion/Motion"
import * as Position from "@effect-diagram/motion/Position"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import { base } from "./boxes.ts"

const windows = (tl: Motion.Timeline) => Array.map(Motion.windows(tl), (w) => [w.start, w.end])

/** A clip on a cue, over words said at some times: where it starts, and what is told of it. */
const cued = (words: ReadonlyArray<Motion.NarrationCue>) => (cue: Position.Cue) => {
  const body = Motion.gen(function*(m) {
    yield* m.onCue(cue, Motion.hold(50))
  })
  const tl = Motion.withNarration(body, words)
  return { start: windows(tl)[0]?.[0], problems: tl.problems }
}

describe("Positions (spec 03 §3.5)", () => {
  it("places a clip by each position of GSAP's grammar", () => {
    const tl = Motion.empty.pipe(
      // [0, 100], the first.
      Motion.add(Motion.hold(100)),
      // 30 ms after the one before starts: [30, 70].
      Motion.add(Motion.hold(40), Position.withPrev(30)),
      // Half way through the one before, [30, 70]: 50.
      Motion.add(Motion.hold(20), Position.percent("previous", 50)),
      // 25 ms after everything so far ends (100): 125.
      Motion.add(Motion.hold(60), Position.atEnd(25)),
      // At 5 ms.
      Motion.add(Motion.hold(10), Position.at(5)),
      // A quarter of its own 40 ms before the one before ends (15): 5.
      Motion.add(Motion.hold(40), Position.percent("self", -25)),
      // 5 ms before the one before ends (45): 40.
      Motion.add(Motion.hold(30), Position.after(-5)),
      // A label where everything ends (185), and a clip 15 ms after it.
      Motion.label("x"),
      Motion.add(Motion.hold(10), Position.atLabel("x", 15))
    )
    expect(windows(tl)).toEqual([[0, 100], [30, 70], [50, 70], [125, 185], [5, 15], [5, 45], [40, 70], [200, 210]])
    expect(tl.labels.get("x")).toBe(185)
    expect(tl.durationMs).toBe(210)
    expect(tl.problems).toEqual([])
    // A label nothing has is a problem, and its clip goes at the end.
    const lost = Motion.add(tl, Motion.hold(10), Position.atLabel("y"))
    expect(Array.map(lost.problems, (p) => p.code)).toEqual(["motion/unknown-label"])
    expect(windows(lost).at(-1)).toEqual([210, 220])
  })

  it("places a clip on a narrated word, and says when the narration never says it", () => {
    const body = Motion.gen(function*(m) {
      yield* Motion.show(base)
      yield* m.onCue("now", Motion.hold(50), 20)
    })
    // "now" is said at 300 ms: the hold starts 20 ms after.
    const said = Motion.withNarration(body, [{ word: "now", at: 300 }])
    expect(windows(said)).toEqual([[0, 0], [320, 370]])
    expect(said.problems).toEqual([])
    expect(Array.map(body.problems, (p) => p.code)).toEqual(["motion/unknown-cue"])
  })

  it("places a clip on the use of a word that its cue names, by line, by place or by both", () => {
    // "service" in line L01 at 500 and 900 ms, and in L02 at 3000.
    const cues: ReadonlyArray<Motion.NarrationCue> = [
      { line: "L01", word: "service", at: 500 },
      { line: "L01", word: "service", at: 900 },
      { line: "L02", word: "label", at: 2000 },
      { line: "L02", word: "service", at: "3 seconds" }
    ]
    const on = cued(cues)
    const word = "service"
    const clear: ReadonlyArray<readonly [Position.Cue, number]> = [
      ["label", 2000],
      [{ line: "L02", word }, 3000],
      [{ word, nth: 1 }, 500],
      [{ word, nth: 3 }, 3000],
      [{ line: "L01", word, nth: 2 }, 900],
      [{ line: "L02", word, nth: 1 }, 3000]
    ]
    for (const [cue, start] of clear) expect(on(cue)).toEqual({ start, problems: [] })
    // Said more than once, with nothing to say which: the first, and a problem that lists each.
    expect(on(word)).toMatchObject({
      start: 500,
      problems: [{
        code: "motion/ambiguous-cue",
        at: "/steps/0/start",
        message: "the narration says service 3 times, and the first is taken: say which by its line or nth",
        expected: ["line L01, nth 1, at 500 ms", "line L01, nth 2, at 900 ms", "line L02, nth 1, at 3000 ms"]
      }]
    })
    expect(on({ line: "L01", word })).toMatchObject({
      start: 500,
      problems: [{ code: "motion/ambiguous-cue", expected: { length: 2 } }]
    })
    // A line that doesn't say it, and a use there is none of.
    const missing: ReadonlyArray<readonly [Position.Cue, string]> = [
      [{ line: "L03", word }, "the narration never says service in line L03"],
      [{ line: "L02", word, nth: 2 }, "the narration says service in line L02 once, not 2"],
      [{ word, nth: 4 }, "the narration says service 3 times, not 4"]
    ]
    for (const [cue, message] of missing) {
      expect(on(cue)).toMatchObject({ start: 0, problems: [{ code: "motion/unknown-cue", message }] })
    }
    // As data: the same places, and a use that is no whole number from 1 is refused.
    const spec = (nth: number): Motion.Spec => ({
      steps: [{ _tag: "Hold", duration: 50, start: { _tag: "Cue", line: "L01", word, nth } }],
      narration: [{ line: "L01", word, time: 500 }, { line: "L01", word, time: 900 }]
    })
    expect(windows(Motion.fromSpec(spec(2)))).toEqual([[900, 950]])
    for (const nth of [0, 1.5]) expect(() => Motion.fromSpec(spec(nth))).toThrow(/nth/)
  })

  it("a cue counts a word's uses whatever their case, and a bare word is on the first in its own letters", () => {
    const on = cued([{ word: "Order", at: 1000 }, { word: "order", at: 4000 }, { word: "order", at: 5000 }])
    const clear: ReadonlyArray<readonly [Position.Cue, number]> = [
      [{ word: "order", nth: 1 }, 1000],
      [{ word: "Order", nth: 2 }, 4000],
      [{ word: "order", nth: 3 }, 5000],
      ["Order", 1000]
    ]
    for (const [cue, start] of clear) expect(on(cue)).toEqual({ start, problems: [] })
    const lower = ["nth 2, at 4000 ms", "nth 3, at 5000 ms"]
    expect(on("order")).toMatchObject({ start: 4000, problems: [{ expected: lower }] })
    expect(on("ORDER")).toMatchObject({ start: 1000, problems: [{ expected: ["nth 1, at 1000 ms", ...lower] }] })
  })

  it("lists the uses of a word by names that find them, where only some of its words are in a line", () => {
    const word = "ask"
    const on = cued([{ line: "L1", word, at: 1000 }, { word, at: 2000 }, { line: "L1", word, at: 3000 }])
    expect(on(word)).toMatchObject({
      problems: [{ expected: ["line L1, nth 1, at 1000 ms", "nth 2, at 2000 ms", "line L1, nth 2, at 3000 ms"] }]
    })
    expect(on({ word, nth: 2 })).toEqual({ start: 2000, problems: [] })
    expect(on({ line: "L1", word, nth: 2 })).toEqual({ start: 3000, problems: [] })
  })
})
