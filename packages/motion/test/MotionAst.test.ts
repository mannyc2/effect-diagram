/**
 * The clip AST (cleanup W3): a timeline built clip by clip compiles once, when first read; a clip spec is the node it
 * describes, so a decoded spec draws what the constructors draw; and overlapping writes name their typed channels.
 */
import * as Motion from "@effect-diagram/motion/Motion"
import * as Position from "@effect-diagram/motion/Position"
import * as Signal from "@effect-diagram/motion/Signal"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Viewport from "@effect-diagram/scene/Viewport"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Exit from "effect/Exit"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import { isRect } from "./fixtures.ts"

const decodeSpec = Schema.decodeUnknownExit(Motion.SpecSchema)
const strictly = Schema.decodeUnknownExit(Motion.SpecSchema, { onExcessProperty: "error" })
const asField = Schema.decodeUnknownExit(Schema.Struct({ motion: Schema.optional(Motion.SpecSchema) }))
const fromText = Schema.decodeUnknownExit(Schema.fromJsonString(Motion.SpecSchema))
const fromJson = Schema.decodeUnknownExit(Schema.toCodecJson(Motion.SpecSchema))
const encodeSpec = Schema.encodeUnknownExit(Motion.SpecSchema)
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

describe("A clip's length", () => {
  it("is a staggered reveal's or hide's whole: its last target's start and its own duration", () => {
    const stagger = { duration: 300, stagger: 100 }
    expect(Motion.reveal(["a", "b", "c"], stagger).durationMs).toBe(500)
    expect(Motion.hide(["a", "b", "c"], stagger).durationMs).toBe(500)
    expect(Motion.reveal(["a", "b", "c"], { duration: 300, stagger: { lagRatio: 0.5 } }).durationMs).toBe(600)
    // A name said twice is one target, and a selection counts as one: only a scene says how many it picks.
    expect(Motion.reveal(["a", "a"], stagger).durationMs).toBe(300)
    expect(Motion.reveal({ role: "node" }, stagger).durationMs).toBe(300)
    const windows = Motion.windows(
      Motion.empty.pipe(Motion.add(Motion.show(two)), Motion.add(Motion.reveal(["a", "b"], stagger)))
    )
    expect(Array.map(windows, (w) => w.end - w.start)).toEqual([0, 400])
  })
})

describe("A clip with no end", () => {
  const endless = Motion.fromSignal(Signal.loop(Signal.computed(100, () => two)))

  it("says so by its length, in a group too, and takes no time on a timeline", () => {
    expect([endless.durationMs, Motion.all([endless, Motion.hold(10)]).durationMs]).toEqual([Infinity, Infinity])
    const tl = Motion.empty.pipe(Motion.add(endless), Motion.add(Motion.hold(10)))
    expect(tl.durationMs).toBe(10)
    // Half of no length is none: it starts where the hold ends.
    const half = Motion.empty.pipe(Motion.add(Motion.hold(10)), Motion.add(endless, Position.percent("self", 50)))
    expect(Array.map(Motion.windows(half), (w) => [w.start, w.end])).toEqual([[0, 10], [10, 10]])
  })
})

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

describe("A timeline of steps", () => {
  it("is of the steps it was given: a list that grows later changes nothing", () => {
    const steps: Array<Motion.Step> = [{ _tag: "Hold", duration: 100 }]
    const tl = Motion.timeline(steps)
    steps.push({ _tag: "Hold", duration: 900 })
    expect([tl.durationMs, tl.steps.length]).toEqual([100, 1])
  })
})

describe("A clip added to a timeline", () => {
  const vp = Viewport.make({ width: 200, height: 100 })
  /** From when to when the last clip plays. */
  const last = (tl: Motion.Timeline) => Array.map(Array.takeRight(Motion.windows(tl), 1), (w) => [w.start, w.end])

  it("comes after all of one written as steps, which count as one clip before it", () => {
    // 1000 ms and 100 ms from one start: over at 1000, though the last of the two is over at 100.
    const both = Motion.timeline([
      { _tag: "Hold", duration: 1000 },
      { _tag: "Hold", duration: 100, start: { _tag: "With" } }
    ])
    expect(last(both.pipe(Motion.add(Motion.hold(50))))).toEqual([[1000, 1050]])
    // 1000 ms, then 500: it starts at 0, is half over at 750, and stays one with a viewport over it.
    const row = Motion.timeline([{ _tag: "Hold", duration: 1000 }, { _tag: "Hold", duration: 500 }])
    for (const tl of [row, Motion.inViewport(row, vp), Motion.reduced(row)]) {
      expect(last(tl.pipe(Motion.add(Motion.hold(10), Position.withPrev())))).toEqual([[0, 10]])
      expect(last(tl.pipe(Motion.add(Motion.hold(10), Position.percent("previous", 50))))).toEqual([[750, 760]])
    }
    // A clip after that one is placed from it, not from the steps again.
    const more = row.pipe(Motion.add(Motion.hold(50)), Motion.add(Motion.hold(20), Position.withPrev()))
    expect(last(more)).toEqual([[1500, 1520]])
  })

  it("goes on from the last clip of one built of clips, a generator or a spec", () => {
    const built = Motion.empty.pipe(Motion.add(Motion.hold(1000)), Motion.add(Motion.hold(100), Position.withPrev()))
    const generated = Motion.gen(function*(m) {
      yield* Motion.hold(1000)
      yield* m.withPrev(Motion.hold(100))
    })
    const read = Motion.fromSpec({
      steps: [{ _tag: "Hold", duration: 1000 }, { _tag: "Hold", duration: 100, start: { _tag: "With" } }]
    })
    for (const tl of [built, generated, read]) {
      const added = tl.pipe(Motion.add(Motion.hold(50)))
      expect([last(added), added.durationMs]).toEqual([[[100, 150]], 1000])
    }
  })
})

describe("A group with a name", () => {
  const steps: ReadonlyArray<Motion.StepSpec> = [
    { _tag: "Show", scene: two },
    {
      _tag: "Sequence",
      name: "intro",
      start: Position.after(50),
      steps: [
        { _tag: "Hold", duration: 100 },
        { _tag: "Parallel", steps: [{ _tag: "Hold", duration: 30 }, { _tag: "Hold", duration: 70 }] }
      ]
    },
    { _tag: "Hold", duration: 10 }
  ]

  it("has a window of its own, from where it is placed to its last step's end; one without a name has none", () => {
    expect(Motion.windows(Motion.timeline(steps))).toEqual([
      { id: "0:show", start: 0, end: 0 },
      { id: "1:intro", start: 50, end: 220 },
      { id: "2:hold", start: 50, end: 150 },
      { id: "3:hold", start: 150, end: 180 },
      { id: "4:hold", start: 150, end: 220 },
      { id: "5:hold", start: 220, end: 230 }
    ])
    expect(Motion.windows(Motion.fromSpec({ steps }))).toEqual(Motion.windows(Motion.timeline(steps)))
  })

  it("ends when its show has: one written before the scene it comes from takes its whole transition", () => {
    const later: Motion.Step = {
      _tag: "Parallel",
      name: "later",
      start: Position.at(100),
      steps: [{ _tag: "Show", scene: two, transition: { duration: 400 } }]
    }
    const tl = Motion.timeline([later, { _tag: "Show", scene: Scene.empty(100, 40), start: Position.at(0) }])
    expect(Motion.windows(tl)).toEqual([
      { id: "0:later", start: 100, end: 500 },
      { id: "1:show", start: 100, end: 500 },
      { id: "2:show", start: 0, end: 0 }
    ])
  })
})

describe("A clip spec is its node", () => {
  it("draws a decoded spec as the constructors draw the same clips", () => {
    const spec: Motion.Spec = {
      steps: [
        { _tag: "Show", scene: two },
        { _tag: "Reveal", targets: ["a"], duration: 200, stagger: 20 },
        { _tag: "Spotlight", targets: ["b"], duration: 100, start: { _tag: "With", offset: 50 } },
        { _tag: "Parallel", stagger: 30, steps: [{ _tag: "Hide", targets: ["a"], duration: 60 }] }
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

  it("poses a target as code does: about any origin, scaled each way by its own, and skewed", () => {
    const posed = (pose: Motion.KeyframeSpec["pose"]): Motion.Spec => ({
      steps: [
        { _tag: "Show", scene: two },
        { _tag: "Animate", targets: ["b"], keyframes: [{ pose }], duration: 100 }
      ]
    })
    // The box of b, which is drawn from (40, 0) to (50, 10), once it is posed.
    const box = (pose: Motion.KeyframeSpec["pose"]) => {
      const { height, width, x, y } = Scene.boundsOf(Motion.fromSpec(posed(pose)).sample(100), ["b"])
      return [x, y, width, height]
    }
    const near = (...sides: ReadonlyArray<number>) => Array.map(sides, (side) => expect.closeTo(side, 6))
    expect(box({ rotate: 90, origin: "top-left" })).toEqual(near(30, 0, 10, 10))
    expect(box({ scale: 2, origin: [0, 1] })).toEqual(near(40, -10, 20, 20))
    expect(box({ rotate: 180, origin: { x: 0, y: 0 } })).toEqual(near(-50, -10, 10, 10))
    expect(box({ scale: [3, 1] })).toEqual(near(30, 0, 30, 10))
    expect(box({ skew: [45, 0] })).toEqual(near(35, 0, 20, 10))
    // As a file keeps it, and what is no pose is refused.
    const step = { _tag: "Animate", targets: ["b"], duration: 100 }
    const read = (pose: unknown) => fromText(JSON.stringify({ steps: [{ ...step, keyframes: [{ pose }] }] }))
    const whole = { x: 1, y: 2, rotate: 3, scale: [1, 2], skew: [4, 5], origin: "bottom" }
    expect(read(whole)).toEqual(Exit.succeed({ steps: [{ ...step, keyframes: [{ pose: whole }] }] }))
    const wrong = [{ origin: "middle" }, { scale: [1, 2, 3] }, { skew: 45 }, { scaleX: 2 }]
    expect(Array.map(wrong, (pose) => Exit.isSuccess(read(pose)))).toEqual([false, false, false, false])
  })

  it("refuses a key no step has, by its name, where leaving it out would play something else", () => {
    const old = {
      steps: [{ _tag: "Animate", targets: ["a"], keyframes: [{ blur: 2 }], duration: 100, easing: "linear" }]
    }
    expect(() => Motion.fromSpec(old as unknown as Motion.Spec)).toThrow(/easing/)
    // The same steps with the key as it is named play.
    const renamed: Motion.Spec = {
      steps: [{ _tag: "Animate", targets: ["a"], keyframes: [{ blur: 2 }], duration: 100, curve: "linear" }]
    }
    expect(Motion.fromSpec(renamed).durationMs).toBe(100)
  })

  it("refuses a key no step has at any depth, whoever reads the spec: left out, the hold would start 500 ms early", () => {
    const hold = { _tag: "Hold", duration: 100 }
    const right = { steps: [hold, { ...hold, start: { _tag: "AtEnd", offset: 500 } }] }
    const early = { steps: [hold, { ...hold, start: { _tag: "AtEnd", offsetMs: 500 } }] }
    const nested = { steps: [{ _tag: "Parallel", steps: [{ ...hold, easing: "linear" }] }] }
    const selected = { steps: [{ _tag: "Hide", targets: { ids: ["a"], where: { n: { is: 1 } } }, duration: 10 }] }
    const all = [right, early, nested, selected, { steps: [], clips: [{ clip: hold }] }]
    const readers: ReadonlyArray<(spec: unknown) => Exit.Exit<unknown, unknown>> = [
      decodeSpec,
      strictly,
      (spec) => fromText(JSON.stringify(spec)),
      // As a request reads one, by itself or as a field of its own.
      fromJson,
      (spec) => asField({ motion: spec })
    ]
    for (const read of readers) {
      expect(Array.map(all, (spec) => Exit.isSuccess(read(spec)))).toEqual([true, false, false, false, false])
    }
    expect(globalThis.String(decodeSpec(early))).toMatch(/\["steps"\]\[1\]\["start"\]\["offsetMs"\]/)
    expect(() => Motion.fromSpec(early as unknown as Motion.Spec)).toThrow(/offsetMs/)
    // A spec of 3.0 as a whole has no steps.
    expect(Exit.isSuccess(decodeSpec({ clips: [{ clip: hold }] }))).toBe(false)
    // What is written reads back.
    expect(encodeSpec(right)).toEqual(Exit.succeed(right))
  })

  it("writes each kind of step once in its JSON Schema, which an agent's tool sends", () => {
    const { definitions, schema } = Schema.toJsonSchemaDocument(Motion.SpecSchema)
    const text = JSON.stringify([schema, definitions])
    expect(Array.fromIterable(String.matchAll(/"Sequence"/g)(text))).toHaveLength(1)
  })

  it("refuses a selection that says nothing a scene can be asked, which would pick every mark", () => {
    const read = (targets: unknown) => Exit.isSuccess(decodeSpec({ steps: [{ _tag: "Hide", targets, duration: 10 }] }))
    const right = [["a"], { ids: ["a"] }, { role: "node" }, { class: "hot", collection: "nodes" }]
    expect(Array.map(right, read)).toEqual([true, true, true, true])
    const wrong = [{}, { id: "a" }, { type: "flowchart" }, { where: { n: { is: 1 } } }, { role: "box" }]
    expect(Array.map(wrong, read)).toEqual([false, false, false, false, false])
    const framing = (frame: unknown) => Exit.isSuccess(decodeSpec({ steps: [{ _tag: "Camera", frame, duration: 10 }] }))
    const box = { x: 0, y: 0, width: 20, height: 10 }
    expect(Array.map(["all", ["a"], box, { x: 0, y: 0, w: 20, h: 10 }], framing)).toEqual([true, true, true, false])
    // What it picks: marks by id, and only those.
    const hidden = Motion.fromSpec({
      steps: [{ _tag: "Show", scene: two }, { _tag: "Hide", targets: { ids: ["a"] }, duration: 10 }]
    })
    expect(Array.map(hidden.sample(20).marks, (m) => m.id)).toEqual(["b"])
  })

  it("checks a spec's times as a constructor checks them", () => {
    expect(() => Motion.fromSpec({ steps: [{ _tag: "Hold", duration: -1 }] })).toThrow()
    expect(Exit.isFailure(decodeSpec({ steps: [{ _tag: "Hold", duration: -1 }] }))).toBe(true)
    expect(
      Exit.isFailure(decodeSpec({ steps: [{ _tag: "Reveal", targets: ["a"], duration: 100, stagger: -5 }] }))
    ).toBe(true)
    expect(Exit.isFailure(decodeSpec({ steps: [{ _tag: "Parallel", stagger: -1, steps: [] }] }))).toBe(true)
    expect(Exit.isFailure(decodeSpec({ steps: [], narration: [{ word: "x", time: -1 }] }))).toBe(true)
    expect(
      Exit.isFailure(
        decodeSpec({ steps: [{ _tag: "Hold", duration: 10, start: { _tag: "At", time: -1 } }] })
      )
    ).toBe(true)
  })

  it("measures the shows of a timeline built on", () => {
    const shifted: Scene.Scene = { ...Scene.empty(100, 40), marks: [rect("a", 50), rect("b", 80)] }
    const inner = Motion.timeline([
      { _tag: "Show", scene: two },
      { _tag: "Show", scene: shifted, transition: { duration: 400 } }
    ])
    expect(inner.durationMs).toBe(400)
    const outer = inner.pipe(Motion.add(Motion.hold(200)))
    expect(outer.durationMs).toBe(600)
    expect(Array.map(Motion.windows(outer), (w) => [w.start, w.end])).toEqual([[0, 0], [0, 400], [400, 600]])
  })

  it("preserves reduced motion fade when chaining add, inViewport and withNarration", () => {
    const shifted: Scene.Scene = { ...Scene.empty(100, 40), marks: [rect("a", 80), rect("b", 40)] }
    const vp = Viewport.make({ width: 200, height: 100 })
    const cues = [{ word: "end", at: 500 }] as const
    const base = Motion.empty.pipe(
      Motion.add(Motion.show(two)),
      Motion.add(Motion.show(shifted, { duration: 400 }))
    )
    const chained = Motion.reduced(base, { fade: 200 }).pipe(
      Motion.add(Motion.hold(100)),
      Motion.inViewport(vp),
      Motion.withNarration(cues)
    )
    const reducedAfter = Motion.reduced(
      base.pipe(Motion.add(Motion.hold(100)), Motion.inViewport(vp), Motion.withNarration(cues)),
      { fade: 200 }
    )
    const xOf = (s: Scene.Scene) =>
      Option.getOrUndefined(
        Array.findFirst(s.marks, (m) => (m.id === "a" && isRect(m) ? Option.some(m.x) : Option.none()))
      )
    // Full motion interpolates `a.x` smoothly mid-transition; reduced motion never interpolates and keeps `fade: 200`.
    const midFull = xOf(base.sample(200))
    expect(midFull).toBeGreaterThan(10)
    expect(midFull).toBeLessThan(70)
    for (const t of [0, 50, 100, 150, 200, 300, 400]) {
      expect(chained.sample(t)).toEqual(reducedAfter.sample(t))
      expect(xOf(chained.sample(t))).not.toBe(midFull)
    }
    // Also holds for a timeline constructed from raw steps.
    const stepsBase = Motion.timeline([
      { _tag: "Show", scene: two },
      { _tag: "Show", scene: shifted, transition: { duration: 400 } }
    ])
    const stepsChained = Motion.reduced(stepsBase, { fade: 200 }).pipe(Motion.inViewport(vp))
    const stepsAfter = Motion.reduced(stepsBase.pipe(Motion.inViewport(vp)), { fade: 200 })
    for (const t of [0, 50, 100, 150, 200, 300, 400]) {
      expect(stepsChained.sample(t)).toEqual(stepsAfter.sample(t))
    }
  })
})

describe("Two animations of one mark", () => {
  /** Moves `a` over 100 ms: right by 40, then, or `more` says when and how, down by 20. */
  const moves = (more: Partial<Extract<Motion.Step, { readonly _tag: "Animate" }>>) =>
    Motion.timeline([
      { _tag: "Show", scene: two },
      { _tag: "Animate", targets: ["a"], keyframes: [{ pose: { x: 40 } }], duration: 100 },
      { _tag: "Animate", targets: ["a"], keyframes: [{ pose: { y: 20 } }], duration: 100, ...more }
    ])
  /** Where the middle of `a` is drawn: its box is 10 by 10, from 0, 0. */
  const middleAt = (tl: Motion.Timeline, time: number) => {
    const { height, width, x, y } = Scene.boundsOf(tl.sample(time), ["a"], 0)
    return [Math.round(x + width / 2), Math.round(y + height / 2)]
  }
  const codes = (tl: Motion.Timeline) => Array.map(tl.problems, (p) => p.code)

  it("add up as steps, the second going on from where the first left the mark", () => {
    const tl = moves({})
    expect(Array.map([0, 100, 200], (t) => middleAt(tl, t))).toEqual([[5, 5], [45, 5], [45, 25]])
    expect(codes(tl)).toEqual([])
    // One that starts a little before the first is over does not go on from it.
    const early = moves({ start: { _tag: "After", offset: -10 } })
    expect([middleAt(early, 190), codes(early)]).toEqual([[5, 25], ["motion/overlap"]])
    // One step that names the mark twice overlaps no other: it moves it twice, and nothing is told.
    const twice = moves({ targets: ["a", "a"] })
    expect([middleAt(twice, 200), codes(twice)]).toEqual([[45, 45], []])
  })

  it("replace each other at once, and the timeline says so, unless the steps say how they meet", () => {
    const start = { _tag: "With" } as const
    const at = (tl: Motion.Timeline) => [middleAt(tl, 100), codes(tl)]
    expect(at(moves({ start }))).toEqual([[5, 25], ["motion/overlap"]])
    expect(at(moves({ start, composite: "add" }))).toEqual([[45, 25], []])
    expect(at(moves({ start, overwrite: "auto" }))).toEqual([[5, 25], []])
  })

  it("meet only while the mark itself moves, not while its step waits for another's turn", () => {
    // `a` moves from 0 to 100 ms and `b`, its turn, from 300 to 400.
    const after = (name: string, time: number) =>
      Motion.timeline([
        { _tag: "Show", scene: two },
        { _tag: "Animate", targets: ["a", "b"], keyframes: [{ pose: { x: 40 } }], duration: 100, stagger: 300 },
        {
          _tag: "Animate",
          targets: [name],
          keyframes: [{ pose: { y: 20 } }],
          duration: 100,
          start: { _tag: "At", time }
        }
      ])
    const apart = after("a", 150)
    expect([middleAt(apart, 300), codes(apart)]).toEqual([[45, 25], []])
    expect(Array.map(after("b", 350).problems, (p) => p.message)).toEqual([
      "2:animate and 1:animate both replace the pose of b from 350 to 400 ms: " +
      `give the later one overwrite "auto" or "all", or composite "add"`
    ])
  })

  it("follow each other in time, in whatever order they are written", () => {
    // Written last, the move by 20 plays first, from 0 to 200 ms; the one by 100 from 500 to 700.
    const move = (x: number, time: number, more: object = {}): Motion.Step => ({
      _tag: "Animate",
      targets: ["a"],
      keyframes: [{ pose: { x } }],
      duration: 200,
      curve: "linear",
      composite: "replace",
      start: { _tag: "At", time },
      ...more
    })
    const tl = Motion.timeline([{ _tag: "Show", scene: two }, move(100, 500), move(20, 0)])
    expect(Array.map([100, 200, 499, 700], (t) => middleAt(tl, t)[0])).toEqual([15, 25, 25, 105])
    // At once, it is the one that starts later that has to say it is meant to win.
    const said = Motion.timeline([{ _tag: "Show", scene: two }, move(100, 100, { overwrite: "auto" }), move(20, 0)])
    expect([middleAt(said, 300)[0], codes(said)]).toEqual([105, []])
    const unsaid = Motion.timeline([{ _tag: "Show", scene: two }, move(100, 100), move(20, 0, { overwrite: "auto" })])
    expect(Array.map(unsaid.problems, (p) => p.at)).toEqual(["/steps/1"])
  })

  it("replace each other in turn where the second says so, as a clip does unless told", () => {
    expect(middleAt(moves({ composite: "replace" }), 200)).toEqual([5, 25])
    const clips = (options: { readonly duration: number; readonly composite?: Motion.Composite }) =>
      Motion.empty.pipe(
        Motion.add(Motion.show(two)),
        Motion.add(Motion.animate("a", [{ pose: { x: 40 } }], { duration: 100 })),
        Motion.add(Motion.animate("a", [{ pose: { y: 20 } }], options))
      )
    expect(middleAt(clips({ duration: 100 }), 200)).toEqual([5, 25])
    expect(middleAt(clips({ duration: 100, composite: "add" }), 200)).toEqual([45, 25])
  })
})

describe("A frame at a time that is no number", () => {
  it("is the one a timeline starts with: what it reveals later is not seen", () => {
    const reveal = Motion.add(Motion.reveal("a", { duration: 100 }), Position.at(100))
    const tl = Motion.empty.pipe(Motion.add(Motion.show(two)), reveal)
    expect(Array.map(tl.sample(NaN).marks, (m) => m.id)).toEqual(["b"])
    expect(tl.sample(NaN)).toEqual(tl.sample(0))
  })
})

describe("Clips taking turns by a curve that goes below 0", () => {
  it("start with the first at the soonest", () => {
    const holds = Array.makeBy(3, () => Motion.hold(50))
    const back = Motion.stagger(holds, { each: 100, curve: { _tag: "Bezier", points: [0.36, 0, 0.66, -0.56] } })
    const windows = Motion.windows(Motion.empty.pipe(Motion.add(Motion.hold(100)), Motion.add(back)))
    // Halfway the curve is at about -0.09, 17 ms before the first of the three; the last waits for both turns.
    expect(Array.map(windows, (w) => w.start)).toEqual([0, 100, 100, 300])
  })
})

describe("A selection of marks", () => {
  it("is made in the scene on screen where its step starts, in whatever order the shows are written", () => {
    const three: Scene.Scene = { ...two, marks: [...two.marks, rect("late", 80)] }
    const late = Motion.add(Motion.show(three), Position.at(1000))
    const early = Motion.add(Motion.show(two), Position.at(0))
    const nodes = Motion.add(Motion.reveal({ role: "node" }, { duration: 200 }), Position.at(1500))
    // What a step reveals from 1,500 ms on is not seen at 1,400, where the scene with `late` in it shows.
    const drawn = (tl: Motion.Timeline) => Array.map(tl.sample(1400).marks, (m) => m.id)
    expect(drawn(Motion.empty.pipe(early, late, nodes))).toEqual([])
    expect(drawn(Motion.empty.pipe(late, early, nodes))).toEqual([])
  })
})

describe("An animation that replaces another", () => {
  type Options = Partial<Parameters<typeof Motion.animate>[2]>
  const to = (keyframe: Motion.Keyframe | ReadonlyArray<Motion.Keyframe>, options: Options = {}) =>
    Motion.animate("a", Array.ensure(keyframe), { duration: 100, curve: "linear", ...options })
  const played = (...clips: ReadonlyArray<Motion.Clip>) =>
    Array.reduce(clips, Motion.add(Motion.empty, Motion.show(two)), (tl, clip) => Motion.add(tl, clip))
  const rounded = Number.round(6)
  /** How `a` is drawn: how far its middle is right of and below its own place, its turn, its size and its opacity. */
  const drawnAt = (tl: Motion.Timeline, time: number) => {
    const scene = tl.sample(time)
    const mark = Option.getOrThrow(Array.findFirst(scene.marks, (m) => m.id === "a"))
    const [a, b, c, d, e, f] = Scene.worldTransform(scene, mark)
    return {
      x: rounded(5 * a + 5 * c + e - 5),
      y: rounded(5 * b + 5 * d + f - 5),
      turn: rounded((Math.atan2(b, a) * 180) / Math.PI),
      size: rounded(Math.hypot(a, b)),
      opacity: rounded(Scene.effectiveOpacity(scene, mark))
    }
  }

  it("goes on from where that one has the mark, and ends as its own last keyframe says", () => {
    const turns = played(Motion.seq([to({ pose: { rotate: 90 } }), to({ pose: { rotate: 120 } })]))
    expect(Array.map([50, 100, 150, 200, 900], (t) => drawnAt(turns, t).turn)).toEqual([45, 90, 105, 120, 120])
    // A frame is of its time alone: sought back to, it is what it was.
    expect([drawnAt(turns, 150).turn, drawnAt(turns, 50).turn]).toEqual([105, 45])
    // A move that leaves out what the one before gave goes back from it, and does not drop it at once.
    const corner = played(to({ pose: { x: 40 } }), to({ pose: { y: 20 } }))
    expect(Array.map([100, 125, 200], (t) => [drawnAt(corner, t).x, drawnAt(corner, t).y])).toEqual(
      [[40, 0], [30, 5], [0, 20]]
    )
    const fades = played(to({ opacity: 0.2 }), to({ opacity: 1 }))
    expect(Array.map([100, 150, 200], (t) => drawnAt(fades, t).opacity)).toEqual([0.2, 0.6, 1])
    // For less motion a move is a cut, and a fade still a fade.
    const less = Motion.reduced(fades)
    expect(Array.map([100, 150, 200], (t) => drawnAt(less, t).opacity)).toEqual([0.2, 0.6, 1])
  })

  it("starts where its first keyframe says when that is at 0", () => {
    const again = played(to({ pose: { rotate: 90 } }), to([{ at: 0, pose: {} }, { pose: { rotate: 120 } }]))
    expect(Array.map([99, 100, 150], (t) => drawnAt(again, t).turn)).toEqual([89.1, 0, 60])
    // It says nothing of the opacity there, so that goes on.
    const half = played(to({ opacity: 0.5 }), to([{ at: 0, pose: {} }, { pose: { x: 10 }, opacity: 1 }]))
    expect([drawnAt(half, 150).x, drawnAt(half, 150).opacity]).toEqual([5, 0.75])
  })

  it("goes on from one still playing, as that one is by then, when it is meant to win", () => {
    // The first goes right by 100 over 200 ms; halfway, the second takes it to 20: at 150 ms it is between 75 and 20.
    const over = played(Motion.all([
      to({ pose: { x: 100 } }, { duration: 200 }),
      Motion.seq([Motion.hold(100), to({ pose: { x: 20 } }, { overwrite: "auto" })])
    ]))
    expect(Array.map([99, 100, 150, 200], (t) => drawnAt(over, t).x)).toEqual([49.5, 50, 47.5, 20])
    // `all` cuts the others' channels too, and those are at rest from its start.
    const all = played(to({ pose: { x: 40 } }), to({ opacity: 0.5 }, { overwrite: "all" }))
    expect([drawnAt(all, 150).x, drawnAt(all, 150).opacity]).toEqual([0, 0.75])
  })

  it("goes on from all that hold the mark together; one that adds starts from none of them", () => {
    const both = [
      to({ pose: { x: 10, scale: 2 }, opacity: 0.5 }),
      to({ pose: { x: 5, scale: 1.5, rotate: 90 }, opacity: 0.4 }, { composite: "add" })
    ]
    // Together: 15 to the right, three times the size, a quarter turn, at a fifth of its opacity.
    const all = played(...both, to({ pose: { x: 25, scale: 1 }, opacity: 1 }))
    expect(drawnAt(all, 200)).toEqual({ x: 15, y: 0, turn: 90, size: 3, opacity: 0.2 })
    expect(drawnAt(all, 250)).toEqual({ x: 20, y: 0, turn: 45, size: 2, opacity: 0.6 })
    expect(drawnAt(all, 300)).toEqual({ x: 25, y: 0, turn: 0, size: 1, opacity: 1 })
    expect(
      Array.map([200, 250, 300], (t) => drawnAt(played(...both, to({ pose: { x: 8 } }, { composite: "add" })), t).x)
    )
      .toEqual([15, 19, 23])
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

  it("gives every copy one form, `<base>~<tag>`, the first free one where some are taken", () => {
    // What is drawn over has a group of the host's name, and the host has two of the names its copy would take.
    const host: Scene.Scene = { ...two, groups: [{ id: "g" }, { id: "g~o1" }, { id: "g~o2" }] }
    const over: Scene.Scene = {
      ...Scene.empty(100, 40),
      groups: [{ id: "g" }],
      marks: [{ ...rect("dot", 5), group: "g" }]
    }
    const tl = Motion.empty.pipe(
      Motion.add(Motion.show(host)),
      Motion.add(Motion.overlay({ at: () => over, duration: 100 })),
      Motion.add(Motion.passingFlash("a", { duration: 100 }), Position.withPrev())
    )
    expect(Array.map(tl.sample(50).marks, (m) => [m.id, m.group])).toEqual([
      ["a", undefined],
      ["b", undefined],
      ["dot", "g~o3"],
      ["2:passingFlash~flash0", undefined]
    ])
  })
})
