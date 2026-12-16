/**
 * The clip AST (cleanup W3): a timeline built clip by clip compiles once, when first read; a clip spec is the node it
 * describes, so a decoded spec draws what the constructors draw; overlapping writes name their typed channels; and a
 * live line appends told facts to a copy of its plan, never the plan its playing line holds.
 */
import { describe, expect, it, layer } from "@effect/vitest"
import * as Motion from "effect-diagram/Motion"
import * as Page from "effect-diagram/Page"
import * as Position from "effect-diagram/Position"
import * as Scene from "effect-diagram/Scene"
import * as Script from "effect-diagram/Script"
import * as Array from "effect/Array"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import { appended, begin, foldEntries } from "../../motion/src/internal/motion/plan.ts"
import { copyId, freshCopyId } from "../../motion/src/internal/motion/step.ts"
import { dot, page, rest } from "./script-actor.ts"

const rect = (id: string, x: number): Scene.Mark => ({ _tag: "Rect", id, role: "node", x, y: 0, width: 10, height: 10 })
const two: Scene.Scene = { ...Scene.empty(100, 40), marks: [rect("a", 0), rect("b", 40)] }

/** A scene that counts how often its marks are read: once a clip, when a selection names them. */
const counted = () => {
  let reads = 0
  const marks = [rect("a", 0)]
  const scene: Scene.Scene = Object.defineProperty({ ...Scene.empty(100, 100) }, "marks", {
    enumerable: true,
    get: () => {
      reads++
      return marks
    }
  })
  return { scene, reads: () => reads }
}

describe("Building a timeline clip by clip", () => {
  it("compiles once, when first read: a selection is resolved once a clip, not once a clip per add", () => {
    const run = (n: number, readEach: boolean) => {
      const c = counted()
      let tl = Motion.add(Motion.empty, Motion.show(c.scene))
      for (let i = 0; i < n; i++) {
        tl = Motion.add(tl, Motion.reveal({ role: "node" }, { duration: 10 }))
        if (readEach) expect(tl.durationMs).toBe(10 * (i + 1))
      }
      expect(tl.durationMs).toBe(10 * n)
      return c.reads()
    }
    // Read once at the end: one read a reveal, n in all.
    expect([run(50, false), run(100, false), run(200, false)]).toEqual([50, 100, 200])
    // Read after every add (what every add did before: compile the whole timeline again), n(n + 1)/2.
    expect(run(50, true)).toBe((50 * 51) / 2)
  })

  it("keeps each change in order: a label, then narration, under clips added after them", () => {
    const tl = Motion.add(Motion.empty, Motion.show(two)).pipe(
      Motion.label("x"),
      Motion.add(Motion.hold(100)),
      Motion.withNarration([{ word: "go", at: 300 }]),
      Motion.add(Motion.hold(10), Position.atLabel("x", 5)),
      Motion.add(Motion.hold(20), Position.atLabel("y"))
    )
    expect(Motion.windows(tl)).toEqual([
      { id: "0:show", start: 0, end: 0 },
      { id: "1:hold", start: 0, end: 100 },
      { id: "2:hold", start: 5, end: 15 },
      { id: "3:hold", start: 100, end: 120 }
    ])
    expect(tl.labels.get("x")).toBe(0)
    expect(Array.map(tl.problems, (p) => p.code)).toEqual(["motion/unknown-label"])
  })
})

describe("A clip spec is its node", () => {
  it("draws a decoded spec as the constructors draw the same clips", () => {
    const spec: Motion.Spec = {
      clips: [
        { clip: { _tag: "Show", scene: two } },
        { clip: { _tag: "Reveal", target: "a", duration: 200, stagger: 20 } },
        { clip: { _tag: "Spotlight", target: "b", duration: 100 }, position: { _tag: "WithPrevious", offsetMs: 50 } },
        { clip: { _tag: "Stagger", each: 30, clips: [{ _tag: "Hide", target: "a", duration: 60 }] } }
      ]
    }
    const built = Motion.empty.pipe(
      Motion.add(Motion.show(two)),
      Motion.add(Motion.reveal("a", { duration: 200, stagger: 20 })),
      Motion.add(Motion.spotlight("b", { duration: 100 }), Position.withPrev(50)),
      Motion.add(Motion.stagger([Motion.hide("a", { duration: 60 })], { each: 30 }))
    )
    const decoded = Motion.fromSpec(spec)
    expect(Motion.windows(decoded)).toEqual(Motion.windows(built))
    for (const t of [0, 60, 120, 260, 330]) expect(decoded.sample(t)).toEqual(built.sample(t))
  })

  it("checks a spec's times as a constructor checks them", () => {
    expect(() => Motion.fromSpec({ clips: [{ clip: { _tag: "Hold", duration: -1 } }] })).toThrow()
  })
})

describe("Typed channels and copy ids", () => {
  it("names the channels two replacing clips both write", () => {
    const tl = Motion.empty.pipe(
      Motion.add(Motion.show(two)),
      Motion.add(Motion.animate("a", [{ pose: { x: 5 }, opacity: 0.5 }], { duration: 100 })),
      Motion.add(Motion.animate("a", [{ opacity: 0.2, blur: 2 }], { duration: 100 }), Position.withPrev())
    )
    expect(Array.map(tl.problems, (p) => p.message)).toEqual([
      `2:animate and 1:animate both replace the opacity of a from 0 to 100 ms: ` +
      `give the later one overwrite "auto" or "all", or composite "add"`
    ])
  })

  it("gives every copy one form, `<base>~<tag>`, the first free one when asked", () => {
    expect([copyId("0:passingFlash", "flash0"), copyId("", "camera"), copyId("g", 2)]).toEqual([
      "0:passingFlash~flash0",
      "~camera",
      "g~2"
    ])
    expect(freshCopyId("g", "o", new Set(["g~o1", "g~o2"]))).toBe("g~o3")
  })
})

layer(Page.layerOf(page))("A live line's plan", (it) => {
  it.effect("appends told facts to a copy, leaving the plan its playing line holds as it was", () =>
    Effect.gen(function*() {
      const arrive = Script.Arrived.make({ on: "headline" })
      const press = Script.Pressed.make({ part: "copy", id: "call-1" })
      const held = yield* begin(dot, rest, 0)
      yield* foldEntries(held, dot, [{ fact: arrive, at: Duration.millis(0) }], 0, undefined)
      const before = { states: [...held.rows.states], body: [...held.rows.body], state: held.state }
      const next = yield* appended(held, dot, [{ fact: press }], 1)
      expect(next.rows.states.length).toBe(before.states.length + 1)
      expect(held.rows.states).toEqual(before.states)
      expect(held.rows.body).toEqual(before.body)
      expect(held.state).toEqual(before.state)
    }))
})
