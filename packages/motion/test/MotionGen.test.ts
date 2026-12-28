/** `Motion.gen`: a timeline written as a generator, each clip yielded with `yield*` as an Effect is in `Effect.gen`. */
import * as Motion from "@effect-diagram/motion/Motion"
import * as Position from "@effect-diagram/motion/Position"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import { base } from "./boxes.ts"

describe("Motion.gen takes yield* (spec 03 §3.5, spec 08 G2, M6)", () => {
  const moves = (id: string, duration: number) => Motion.animate(id, [{ opacity: 0.5 }], { duration })

  it("a clip is iterable: it gives itself once, and nothing back", () => {
    const clip = Motion.hold(300)
    expect([...clip]).toEqual([clip])
    const it = clip[Symbol.iterator]()
    expect(it.next()).toEqual({ done: false, value: clip })
    expect(it.next()).toEqual({ done: true, value: undefined })
  })

  it("places each clip yielded with yield* after the one before, as it places one yielded plainly", () => {
    const starred = Motion.gen(function*(m) {
      yield* Motion.show(base)
      yield* moves("a", 100)
      yield* m.label("mid")
      yield* Motion.hold(50)
      yield* m.withPrev(moves("b", 30), 10)
      yield* m.at("mid", 20, moves("c", 40))
    })
    // The first show lasts no time; a's 100 ms, then the hold from 100 to 150; b starts 10 ms into the hold; c starts
    // 20 ms after the label at 100. The timeline ends with the last of them, c, at 160.
    expect(starred.durationMs).toBe(160)
    expect(starred.labels.get("mid")).toBe(100)
    expect(Motion.windows(starred)).toEqual([
      { id: "0:show", start: 0, end: 0 },
      { id: "1:animate", start: 0, end: 100 },
      { id: "2:hold", start: 100, end: 150 },
      { id: "3:animate", start: 110, end: 140 },
      { id: "4:animate", start: 120, end: 160 }
    ])
    // A plain `yield` is still read the same: the two write one timeline.
    const plain = Motion.gen(function*(m) {
      yield Motion.show(base)
      yield moves("a", 100)
      yield m.label("mid")
      yield Motion.hold(50)
      yield m.withPrev(moves("b", 30), 10)
      yield m.at("mid", 20, moves("c", 40))
    })
    expect(Motion.windows(plain)).toEqual(Motion.windows(starred))
    expect(plain.sample(130)).toEqual(starred.sample(130))
    // And it is the timeline `add` builds clip by clip.
    const added = Motion.empty.pipe(
      Motion.add(Motion.show(base)),
      Motion.add(moves("a", 100)),
      Motion.label("mid"),
      Motion.add(Motion.hold(50)),
      Motion.add(moves("b", 30), Position.withPrev(10)),
      Motion.add(moves("c", 40), Position.atLabel("mid", 20))
    )
    expect(Array.map(Motion.windows(added), (w) => [w.start, w.end]))
      .toEqual(Array.map(Motion.windows(starred), (w) => [w.start, w.end]))
  })

  it("yield* gives the body nothing back, and groups yield the same way", () => {
    const got: Array<unknown> = []
    const tl = Motion.gen(function*(m) {
      got.push(yield* Motion.show(base))
      got.push(yield* m.all([moves("a", 100), moves("b", 60)]))
      got.push(yield* m.seq([moves("a", 20), moves("b", 30)]))
    })
    expect(got).toEqual([undefined, undefined, undefined])
    // Together 100 ms, then one after the other 50 ms more.
    expect(tl.durationMs).toBe(150)
  })
})
