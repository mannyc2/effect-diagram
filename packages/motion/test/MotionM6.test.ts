/**
 * M6's Phase 2 sweep of motion (spec 03): `Signal` and `Motion` take a `Curve` itself wherever they take one as data,
 * a clip is yielded with `yield*` in `Motion.gen`, as an Effect is in `Effect.gen`, and an interrupt carries a mark's
 * turn, scale and colour as it carries where it is and how much it shows (§3.6). Then spec 03's musts for signals,
 * positions and clips that no test read (§3.4, §3.5).
 *
 * Every expected number is worked by hand. The curve the tests read by is the square, `x²`, written as a function: no
 * data names it, at half its time it is a quarter of its way (0.25), where `linear` and `ease-in-out` (the two
 * defaults) are both at half, and its slope at its end is 2.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Curve from "@effect-diagram/morph/Curve"
import * as FrameClock from "@effect-diagram/motion/FrameClock"
import * as Mix from "@effect-diagram/motion/Mix"
import * as Motion from "@effect-diagram/motion/Motion"
import * as Position from "@effect-diagram/motion/Position"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Signal from "@effect-diagram/motion/Signal"
import * as Viewport from "@effect-diagram/scene/Viewport"
import * as Array from "effect/Array"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import * as Scope from "effect/Scope"
import * as Stream from "effect/Stream"
import * as String from "effect/String"
import * as TestClock from "effect/testing/TestClock"

const square = Curve.custom((x) => x * x)
const cube = Curve.custom((x) => x * x * x)

const rect = (id: string, x: number): Scene.Rect => ({
  _tag: "Rect",
  id,
  role: "node",
  x,
  y: 80,
  width: 40,
  height: 40
})
/** 400 by 200: three boxes in a row. */
const base = Scene.overlay(Scene.empty(400, 200), [rect("a", 40), rect("b", 180), rect("c", 320)])

const markOf = (s: Scene.Scene, id: string) => Option.getOrUndefined(Array.findFirst(s.marks, (m) => m.id === id))
/** The group a mark sits in directly: what an animation or a reveal poses and fades. */
const holderOf = (s: Scene.Scene, id: string) => {
  const m = markOf(s, id)
  return m?.group === undefined
    ? undefined
    : Option.getOrUndefined(Array.findFirst(s.groups ?? [], (g) => g.id === m.group))
}
const opacityOf = (s: Scene.Scene, id: string) => {
  const m = markOf(s, id)
  return m === undefined ? undefined : Scene.effectiveOpacity(s, m)
}

describe("Signal takes a Curve (spec 03 §3.4, M6)", () => {
  it("moves a number, a point and a pose along a curve given as itself", () => {
    // Half of 1000 ms is a quarter of the way along the square: 25 of 100 (50 along the default, `linear`).
    expect(Signal.number(0, 100, { duration: 1000, curve: square }).sample(500)).toBe(25)
    expect(Signal.number(0, 100, { duration: 1000 }).sample(500)).toBe(50)
    expect(Signal.point({ x: 0, y: 0 }, { x: 200, y: 100 }, { duration: 1000, curve: square }).sample(500))
      .toEqual({ x: 50, y: 25 })
    expect(Signal.pose({ x: 0 }, { x: 100, rotate: 40 }, { duration: 1000, curve: square }).sample(500))
      .toMatchObject({ x: 25, rotate: 10 })
  })

  it("reads a curve made by `Curve`'s constructors as it reads the same curve's data", () => {
    // CSS steps(4, end) at 0.6 of the time has taken ⌊0.6 × 4⌋ = 2 of its 4 steps: half the way, 50.
    expect(Signal.number(0, 100, { duration: 1000, curve: Curve.steps(4) }).sample(600)).toBe(50)
    expect(Signal.number(0, 100, { duration: 1000, curve: { _tag: "Steps", count: 4 } }).sample(600)).toBe(50)
    // A spring runs over the signal's own length either way: the same number at every tenth of it.
    const spring = { frequency: 2, damping: 0.5 }
    const made = Signal.number(0, 100, { duration: 800, curve: Curve.spring(spring) })
    const data = Signal.number(0, 100, { duration: 800, curve: { _tag: "Spring", ...spring } })
    const tenths = Array.makeBy(11, (i) => i * 80)
    expect(Array.map(tenths, made.sample)).toEqual(Array.map(tenths, data.sample))
    expect(made.sample(800)).toBe(100)
  })

  it("carries a signal on along the end slope of a curve given as itself", () => {
    // The square's slope at its end is 2: half a length past it, 1 + 2 × 0.5 = 2 of the way, 200.
    const carried = Signal.extrapolate(Signal.number(0, 100, { duration: 1000, curve: square }), { right: "extend" })
    expect(carried.sample(1500)).toBeCloseTo(200, 3)
  })

  it("eases a keyframe, a colour and a point along an outline by a curve given as itself", () => {
    const lerp = (a: number, b: number, t: number) => a + (b - a) * t
    // The second frame is reached along the cube: halfway there in time is an eighth of the way, 12.5.
    const frames = Signal.keyframes([{ at: 0, value: 0 }, { at: 1, value: 100, curve: cube }], {
      duration: 1000,
      interpolate: lerp
    })
    expect(frames.sample(500)).toBe(12.5)
    // A curve that is always halfway reads the colour halfway from the start, where the line reads it at half time.
    const half = Curve.custom(() => 0.5)
    expect(Signal.color("#102030", "#f0e0d0", { duration: 1000, curve: half }).sample(100))
      .toBe(Signal.color("#102030", "#f0e0d0", { duration: 1000 }).sample(500))
    // A 100 px line: a quarter of the way along it is 25 px.
    const along = Signal.along(Scene.polyline([{ x: 0, y: 0 }, { x: 100, y: 0 }]), { duration: 1000, curve: square })
    expect(along.sample(500).point.x).toBeCloseTo(25, 9)
  })
})

describe("Motion takes a Curve (spec 03 §3.5, M6)", () => {
  /** `b` moved 40 px over 200 ms from the timeline's start (its first `show` lasts no time). */
  const moved = (keyframe: Motion.Keyframe, curve?: Motion.Curve) =>
    Motion.gen(function*() {
      yield* Motion.show(base)
      yield* Motion.animate("b", [keyframe], { duration: 200, ...(curve === undefined ? {} : { curve }) })
    })
  const xAt = (tl: Motion.Timeline, ms: number) => holderOf(tl.sample(ms), "b")?.pose?.x

  it("animates along a clip's curve, and a keyframe's own, given as itself", () => {
    // 100 of 200 ms: a quarter of 40 px along the square, an eighth along the cube; half along `ease-in-out`.
    expect(xAt(moved({ pose: { x: 40 } }, square), 100)).toBeCloseTo(10, 9)
    expect(xAt(moved({ pose: { x: 40 }, curve: cube }, square), 100)).toBeCloseTo(5, 9)
    expect(xAt(moved({ pose: { x: 40 }, curve: cube }), 100)).toBeCloseTo(5, 9)
    expect(xAt(moved({ pose: { x: 40 } }), 100)).toBeCloseTo(20, 6)
    // Each lands where it was sent.
    expect(xAt(moved({ pose: { x: 40 } }, square), 200)).toBe(40)
  })

  it("reveals and hides along a curve given as itself", () => {
    // A box entering from 40 px to its left along the square: at half its 100 ms it has come a quarter of the way,
    // so it is 30 px short. (A preset's fade runs on the time itself: half seen at half time, whatever the curve.)
    const slide: Motion.Preset = { _tag: "Pose", from: { x: -40 } }
    const shown = Motion.gen(function*() {
      yield* Motion.show(base)
      yield* Motion.reveal("b", { duration: 100, preset: slide, curve: square })
      yield* Motion.hide("c", { duration: 100, preset: slide, curve: square })
    })
    expect(holderOf(shown.sample(50), "b")?.pose?.x).toBeCloseTo(-30, 9)
    expect(opacityOf(shown.sample(50), "b")).toBeCloseTo(0.5, 9)
    // Along the preset's own curve when the clip gives none: `ease-in-out` is halfway at half time, 20 px short.
    const plain = Motion.gen(function*() {
      yield* Motion.show(base)
      yield* Motion.reveal("b", { duration: 100, preset: slide })
    })
    expect(holderOf(plain.sample(50), "b")?.pose?.x).toBeCloseTo(-20, 6)
    // A hide is a reveal read backward: 50 ms into it is 50 ms from the reveal's end, 30 px short again.
    expect(holderOf(shown.sample(150), "c")?.pose?.x).toBeCloseTo(-30, 9)
  })

  it("flies a camera along a curve given as itself", () => {
    const flight = (curve: Motion.Curve) =>
      Motion.gen(function*() {
        yield* Motion.show(base)
        yield* Motion.camera({ focus: "a", duration: 100 })
        yield* Motion.camera({ focus: "c", duration: 1000, curve })
      })
    // `Curve.linear` is the line `"linear"` names.
    expect(flight(Curve.linear).sample(350).camera).toEqual(flight("linear").sample(350).camera)
    // Half the square's time is a quarter of its way: where the line is at a quarter of its time.
    const squared = flight(square).sample(600).camera
    const lined = flight("linear").sample(350).camera
    expect(squared).toBeDefined()
    Array.forEach(squared ?? [], (n, i) => expect(n).toBeCloseTo(lined?.[i] ?? NaN, 9))
    // And not where the line is at half of it.
    expect(squared).not.toEqual(flight("linear").sample(600).camera)
  })

  it("spreads a stagger's turns along a curve given as itself", () => {
    // Three turns 100 ms apart are 0, 100 and 200 ms in; spread along the square the middle one is at a quarter of the
    // 200 ms, 50, and the ends stay.
    const starts = (curve?: Motion.Curve) => {
      const turns = Motion.stagger(
        Array.map(["a", "b", "c"], (id) => Motion.animate(id, [{ opacity: 0.5 }], { duration: 10 })),
        { each: 100, ...(curve === undefined ? {} : { curve }) }
      )
      const placed = Motion.windows(Motion.add(Motion.empty, turns))
      return Array.map(Array.filter(placed, (w) => String.endsWith(w.id, ":animate")), (w) => w.start)
    }
    expect(starts()).toEqual([0, 100, 200])
    expect(starts(square)).toEqual([0, 50, 200])
    expect(starts(Curve.linear)).toEqual([0, 100, 200])
  })

  it.effect("eases a Schema's join by a curve given as itself", () =>
    Effect.gen(function*() {
      const State = Schema.Struct({ x: Schema.Finite })
      const mixer = Mix.fromSchema(State)
      const at = (curve?: Motion.Curve) =>
        Mix.join(mixer, curve).at({ x: 0 }, { x: 80 }, {
          share: 0.5,
          length: Duration.millis(400),
          velocity: Mix.still(mixer, { x: 0 })
        })
      // Half the join's time: a quarter of 80 along the square, half along `ease-in-out`.
      expect((yield* at(square)).x).toBeCloseTo(20, 9)
      expect((yield* at()).x).toBeCloseTo(40, 6)
    }))
})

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

describe("Player.interrupt carries every channel (spec 03 §3.6, M6)", () => {
  // An interrupt's velocity is laid over what plays next as `v · t · e^(−9t / settle)`, t in seconds: 100 ms after the
  // cut, with a hold's 1000 ms settle held to 400, that is 0.1 · e^(−2.25) = 0.0105399 seconds of it.
  const K = 0.1 * Math.exp(-2.25)
  /** The frames a player draws on a 10 fps clock, cut at `cutMs` by a hold and read 100 ms on. */
  const cut = (clip: Motion.Clip, cutMs: number, velocity?: ReadonlyMap<string, ReadonlyArray<number>>) =>
    Effect.gen(function*() {
      const scope = yield* Scope.make()
      const player = yield* Motion.player(clip).pipe(Scope.provide(scope), Effect.provide(FrameClock.layerFixed(10)))
      const frames: Array<Scene.Scene> = []
      yield* Effect.forkChild(Stream.runForEach(player.frames, (s) => Effect.sync(() => frames.push(s))))
      yield* Effect.yieldNow
      yield* TestClock.adjust(cutMs)
      yield* player.interrupt(Motion.hold(1000), velocity === undefined ? undefined : { initialVelocity: velocity })
      yield* TestClock.adjust(100)
      yield* Scope.close(scope, Exit.void)
      return frames.at(-1) ?? Scene.empty(0, 0)
    })

  it.effect("a mark turning and growing in its holder goes on turning and growing as fast as it was seen to", () =>
    Effect.gen(function*() {
      // `b` turned to 90° and grown to twice its size over 1000 ms, evenly: cut at 500 ms its holder stands at 45° and
      // 1.5, turning 90° and growing 1 a second as drawn.
      const spin = Motion.animate("b", [{ pose: { rotate: 90, scale: 2 } }], { duration: 1000, curve: "linear" })
      const last = yield* cut(Motion.seq([Motion.show(base), spin]), 500)
      expect(holderOf(last, "b")?.pose).toMatchObject({ rotate: 45, scale: 1.5 })
      // The holder stays where the cut found it and the mark takes the carry on: 90 K degrees more, and, inside a
      // holder at 1.5, (1 / 1.5) K of its own size more, so it is drawn 1 · K larger.
      const pose = markOf(last, "b")?.pose
      expect(pose?.rotate).toBeCloseTo(90 * K, 6)
      expect(pose?.scale).toBeCloseTo(1 + K / 1.5, 6)
      // It turns about its own middle, so it goes nowhere.
      expect(Scene.bounds([{ ...rect("b", 180), ...markOf(last, "b"), pose: undefined }])).toMatchObject({
        x: 180,
        y: 80
      })
    }))

  it.effect("a colour's velocity is carried in OKLab", () =>
    Effect.gen(function*() {
      // Black lightening at 0.5 / K a second of OKLab's L: 100 ms after the cut it stands at L 0.5, linear 0.125, which
      // sRGB writes #636363. Its channels are x, y, opacity, turn, scale, then L, a and b.
      const black = Scene.overlay(Scene.empty(400, 200), [{ ...rect("b", 180), paint: { fill: "#000000" } }])
      const last = yield* cut(Motion.show(black), 100, new Map([["b", [0, 0, 0, 0, 0, 0.5 / K, 0, 0]]]))
      expect(markOf(last, "b")?.paint?.fill).toBe("#636363")
    }))
})

describe("Signal's constructors and combinators (spec 03 §3.4)", () => {
  const line = Signal.number(0, 100, { duration: 100 })

  it("reads a time as a Duration, as ms, and as a whole frame at an exact rate", () => {
    expect(line.durationMs).toBe(100)
    expect(Duration.toMillis(line.duration)).toBe(100)
    expect(line.at("50 millis")).toBe(50)
    expect(line.sample(50)).toBe(50)
    // Frame 3 at 60 a second is 50 ms. At 29.97 (30000 / 1001), frame 2 is 2 × 1001 / 30 = 66.7333 ms.
    expect(Signal.atFrame(line, 3, 60)).toBe(50)
    expect(Signal.atFrame(line, 2, [30000, 1001])).toBeCloseTo(66.7333, 4)
  })

  it("holds a constant, ramps colours, and waves", () => {
    expect([Signal.constant(7, 100).sample(50), Signal.constant(7, 100).durationMs]).toEqual([7, 100])
    expect(Signal.constant(7).durationMs).toBe(0)
    // Black to white: #636363 halfway (OKLab), each end held outside.
    const ramp = Signal.colorRamp([{ at: 0, color: "#000000" }, { at: 1, color: "#ffffff" }], 1000)
    expect([ramp.sample(-10), ramp.sample(500), ramp.sample(2000)]).toEqual(["#000000", "#636363", "#ffffff"])
    // A sine of 2 every 1000 ms: its top a quarter in, its bottom three quarters in; a quarter's phase starts on top.
    const wave = Signal.wave({ period: 1000, amplitude: 2 })
    expect([wave.durationMs, wave.sample(250), wave.sample(750)]).toEqual([1000, 2, -2])
    expect(wave.sample(500)).toBeCloseTo(0, 12)
    expect(Signal.wave({ period: 1000, amplitude: 2, phase: 0.25 }).sample(0)).toBe(2)
  })

  it("zips two signals for as long as the longer, the shorter held at its end", () => {
    const slow = Signal.number(0, 100, { duration: 200 })
    const both = Signal.zip(line, slow)
    expect(both.durationMs).toBe(200)
    expect(both.sample(50)).toEqual([50, 25])
    expect(both.sample(150)).toEqual([100, 75])
    expect(Signal.zipWith(line, slow, (a, b) => a + b).sample(50)).toBe(75)
  })

  it("delays, stretches and slices", () => {
    const late = Signal.delay(line, 30)
    const long = Signal.stretch(line, 2)
    const part = Signal.slice(line, 20, 60)
    expect([late.durationMs, late.sample(80)]).toEqual([130, 50])
    expect([long.durationMs, long.sample(100)]).toEqual([200, 50])
    // From 20 to 60 ms of the line, starting at 0: 30 at 10 ms, and its ends held outside.
    expect([part.durationMs, part.sample(10), part.sample(-5), part.sample(100)]).toEqual([40, 30, 20, 60])
  })

  it("computes a signal from others lazily; a read of itself at the time it is read at is a cycle", () => {
    // A recurrence reads itself at another time: 1 at 0, one more every 50 ms.
    const steps: Signal.Signal<number> = Signal.computed(100, (ms) => (ms <= 0 ? 1 : steps.sample(ms - 50) + 1))
    expect(steps.sample(100)).toBe(3)
    const self: Signal.Signal<number> = Signal.computed(100, (ms) => self.sample(ms))
    expect(() => self.sample(10)).toThrow(Signal.SignalError)
    expect(() => self.sample(10)).toThrow(expect.objectContaining({ reason: "Cycle" }))
  })
})

const windows = (tl: Motion.Timeline) => Array.map(Motion.windows(tl), (w) => [w.start, w.end])

/** A clip on a cue, over words said at some times: where it starts, and what is told of it. */
const cued = (words: ReadonlyArray<Motion.NarrationCue>) => (cue: Position.Cue) => {
  const body = Motion.gen(function*(m) {
    yield* m.onCue(cue, Motion.hold(50))
  })
  const tl = Motion.withNarration(body, words)
  return { start: windows(tl)[0]?.[0], problems: tl.problems }
}

describe("Positions and clips (spec 03 §3.5)", () => {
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

  const played = (clip: Motion.Clip) =>
    Motion.gen(function*() {
      yield* Motion.show(base)
      yield* clip
    })
  const drawn = (s: Scene.Scene, suffix: string) =>
    Option.getOrUndefined(Array.findFirst(s.marks, (m) => String.endsWith(m.id, suffix)))

  it("spotlights its targets: the rest dimmed to `dimOpacity` halfway, and back", () => {
    const lit = played(Motion.spotlight("b", { duration: 1000, dimOpacity: 0.5 }))
    expect(opacityOf(lit.sample(500), "a")).toBeCloseTo(0.5, 9)
    expect(opacityOf(lit.sample(500), "b")).toBe(1)
    expect(opacityOf(lit.sample(1000), "a")).toBe(1)
    // To 0.3 unless given.
    expect(opacityOf(played(Motion.spotlight("b", { duration: 1000 })).sample(500), "a")).toBeCloseTo(0.3, 9)
  })

  it("sends a flash a share of the outline long along it (Manim's ShowPassingFlash)", () => {
    // `b` is 40 px square at (180, 80), 160 px round. A flash 0.2 of it long runs 1.2 of it in the clip: halfway its
    // head is at 0.6 and its tail at 0.4, 16 px either side of the corner across from where the outline starts
    // (220, 120): a 16 px square's worth of two sides.
    const flash = played(Motion.passingFlash("b", { duration: 100, width: 0.2 }))
    const mid = drawn(flash.sample(50), "~flash0")
    expect(mid?.paint).toEqual({ fill: "none", stroke: "accent", strokeWidth: 3 })
    expect(mid === undefined ? undefined : Scene.bounds([mid])).toMatchObject({ x: 204, y: 104, width: 16, height: 16 })
    // Nothing before it starts along the outline, and nothing left once it has gone.
    expect(drawn(flash.sample(0), "~flash0")).toBeUndefined()
    expect(Array.map(flash.sample(100).marks, (m) => m.id)).toEqual(["a", "b", "c"])
  })

  it("draws a frame round its targets and takes it away again (Manim's Circumscribe)", () => {
    // 10 px round `b`: a 60 px square at (170, 70), drawn from its top left the way the clock goes. An eighth in, a
    // quarter of it is drawn: its top side. Seven eighths in, the last quarter is left: its left side.
    const frame = played(Motion.circumscribe("b", { duration: 100, padding: 10 }))
    const box = (ms: number) => {
      const m = drawn(frame.sample(ms), "~circle")
      return m === undefined ? undefined : Scene.bounds([m])
    }
    expect(box(12.5)).toMatchObject({ x: 170, y: 70, width: 60, height: 0 })
    expect(box(50)).toMatchObject({ x: 170, y: 70, width: 60, height: 60 })
    expect(box(87.5)).toMatchObject({ x: 170, y: 70, width: 0, height: 60 })
    expect(drawn(frame.sample(50), "~circle")?.paint).toEqual({ fill: "none", stroke: "accent", strokeWidth: 2 })
    expect(box(100)).toBeUndefined()
  })

  it("flashes and frames all a group holds, in the groups inside it too", () => {
    // `b`, 40 px square at (180, 80), is in a group in the group named: a frame 8 px round it is 56 px square.
    const deep: Scene.Scene = {
      ...base,
      groups: [{ id: "outer" }, { id: "inner", parent: "outer" }],
      marks: Array.map(base.marks, (m) => (m.id === "b" ? { ...m, group: "inner" } : m))
    }
    const at50 = (clip: Motion.Clip) => Motion.empty.pipe(Motion.add(Motion.show(deep)), Motion.add(clip)).sample(50)
    const circle = drawn(at50(Motion.circumscribe("outer", { duration: 100 })), "~circle")
    expect(circle === undefined ? undefined : Scene.bounds([circle])).toMatchObject({
      x: 172,
      y: 72,
      width: 56,
      height: 56
    })
    expect(drawn(at50(Motion.passingFlash("outer", { duration: 100 })), "~flash0")).toBeDefined()
  })

  it("stresses with an emphasis clip, moves a mark along an outline, and draws a signal's scenes", () => {
    // A pulse is a beat of scale, 1.1 at its middle.
    const pulse = holderOf(played(Motion.emphasis("b", "pulse", { duration: 600 })).sample(300), "b")
    expect(pulse?.pose?.scale).toBeCloseTo(1.1, 9)
    // `a` along a 100 px line at even speed: its middle halfway along at half time, and at the end after.
    const path = Scene.polyline([{ x: 0, y: 0 }, { x: 100, y: 0 }])
    const moving = played(Motion.along("a", path, { duration: 1000 }))
    const middle = (ms: number) => {
      const b = Scene.bounds(Array.filter(moving.sample(ms).marks, (m) => m.id === "a"))
      return { x: b.x + b.width / 2, y: b.y + b.height / 2 }
    }
    expect(middle(500).x).toBeCloseTo(50, 9)
    expect(middle(500).y).toBeCloseTo(0, 9)
    expect(middle(1000).x).toBeCloseTo(100, 9)
    // A signal of scenes is drawn over what shows: its dot at 50 halfway, beside the scene's own marks.
    const dots = Signal.map(
      Signal.number(0, 100, { duration: 1000 }),
      (x) => Scene.overlay(Scene.empty(400, 200), [rect("dot", x)])
    )
    const over = played(Motion.fromSignal(dots)).sample(500)
    expect(drawn(over, "dot")).toMatchObject({ x: 50 })
    expect(markOf(over, "b")).toBeDefined()
  })

  it("keeps a picture in its manifest at the most px a camera shows it", () => {
    // A 40 by 20 picture: shown as drawn it needs 40 by 20 px; under a camera at twice the size, 80 by 40.
    const pic: Scene.Mark = {
      _tag: "Image",
      id: "pic",
      role: "node",
      x: 100,
      y: 100,
      width: 40,
      height: 20,
      href: "a.png"
    }
    const scene = Scene.overlay(Scene.empty(400, 200), [pic])
    const shown = Motion.add(Motion.empty, Motion.show(scene))
    expect(shown.manifest().images.get("a.png")).toEqual({ width: 40, height: 20 })
    const zoomed = Motion.gen(function*() {
      yield* Motion.show(scene)
      yield* Motion.camera({ focus: "pic", zoom: 2, duration: 100 })
    })
    expect(zoomed.sample(100).camera?.[0]).toBeCloseTo(2, 9)
    const needs = zoomed.manifest().images.get("a.png")
    expect(needs?.width).toBeCloseTo(80, 9)
    expect(needs?.height).toBeCloseTo(40, 9)
    expect(zoomed.manifest().dynamic).toBe(false)
  })
})

describe("A camera and the one before it", () => {
  const played = (...clips: ReadonlyArray<Motion.Clip>) =>
    Array.reduce(clips, Motion.add(Motion.empty, Motion.show(base)), (tl, clip) => Motion.add(tl, clip))
  const camera = (tl: Motion.Timeline, ms: number) => Array.map(tl.sample(ms).camera ?? [], Number.round(4))
  /** A frame of 100 by 50 is seen at 4 times its size in the scene's 400 by 200, with no room round it. */
  const onto = (x: number, y: number, options: object = {}) =>
    Motion.camera({
      focus: { x, y, width: 100, height: 50 },
      padding: 0,
      duration: 1000,
      curve: "linear",
      ...options
    })

  it("goes back as far as its curve does, but not to where nothing is left to see", () => {
    // Halfway in time the curve is a quarter of the way back.
    const curve = { _tag: "Bezier", points: [1 / 3, -1, 2 / 3, 0] } as const
    // From 400 wide to 100 that is 475 wide, and 400 / 475 is 0.8421.
    const inward = played(onto(0, 0, { curve }))
    expect(camera(inward, 500)).toEqual([0.8421, 0, 0, 0.8421, 0, 0])
    // From 100 wide to 400 it would be 25: the camera stops at 50, 8 times the size.
    const outward = played(onto(0, 0), onto(0, 0, { focus: { x: 0, y: 0, width: 400, height: 200 }, curve }))
    expect([camera(outward, 1000)[0], camera(outward, 1500)[0]]).toEqual([4, 8])
  })

  it("goes on from where that one is, on its way or where it followed its target to", () => {
    // Halfway from the whole, 400 by 200, to 100 by 50 in its corner, the camera is on the 250 by 125 there: 1.6 times
    // the size. That is where the next one starts.
    const cut = played(Motion.all([onto(0, 0), Motion.seq([Motion.hold(500), onto(200, 100)])]))
    expect([camera(cut, 499.999999), camera(cut, 500), camera(cut, 1500)]).toEqual(
      [[1.6, 0, 0, 1.6, 0, 0], [1.6, 0, 0, 1.6, 0, 0], [4, 0, 0, 4, -800, -400]]
    )
    // `a`, 40 square with 20 px round it, is seen at 2.5 times its size. It ends 100 to the right, and so the view.
    const followed = played(
      Motion.all([
        Motion.animate("a", [{ pose: { x: 100 } }], { duration: 1000, curve: "linear" }),
        Motion.camera({ follow: "a", padding: 20, duration: 1000, curve: "linear" })
      ]),
      onto(0, 0)
    )
    // The middle of `a`, (160, 100), in the middle of the view: 200 - 2.5 * 160 and 100 - 2.5 * 100.
    expect([camera(followed, 999.999999), camera(followed, 1000)]).toEqual(
      Array.makeBy(2, () => [2.5, 0, 0, 2.5, -200, -150])
    )
  })
})

describe("Motion.along sends a part or a group as one thing, its middle on the way", () => {
  const box = (id: string, x: number, y: number, width: number, height: number, more: object = {}): Scene.Rect => ({
    _tag: "Rect",
    id,
    role: "node",
    x,
    y,
    width,
    height,
    ...more
  })
  // A truck, a body and a wheel under it: 40 by 25 at 0, 0, so its middle is (20, 12.5). A sign, 40 by 10 at
  // 200, 100: a post and its words, one part.
  const marks = [
    box("body", 0, 0, 40, 20, { group: "truck" }),
    box("wheel", 5, 15, 10, 10, { group: "truck" }),
    box("sign#post", 200, 100, 20, 10, { part: "sign" }),
    box("sign#words", 220, 100, 20, 10, { part: "sign" })
  ]
  const street = { ...Scene.empty(400, 200), groups: [{ id: "truck" }], marks }
  const road = Scene.polyline([{ x: 0, y: 40 }, { x: 300, y: 40 }])
  const played = (scene: Scene.Scene, ...clips: ReadonlyArray<Motion.Clip>) =>
    Array.reduce(clips, Motion.add(Motion.empty, Motion.show(scene)), (tl, clip) => Motion.add(tl, clip))
  /** The middle of what a name picks, as drawn, to a millionth of a px. */
  const middle = (tl: Motion.Timeline, ms: number, name: string) => {
    const b = Scene.boundsOf(tl.sample(ms), [name])
    return Array.map([b.x + b.width / 2, b.y + b.height / 2], Number.round(6))
  }

  it("by a group's name or a part's key, each mark of it as far; marks named one by one each go there", () => {
    // The body's middle is 2.5 above the truck's, the wheel's 10 left of it and 7.5 below.
    const truck = played(street, Motion.along("truck", road, { duration: 1000 }))
    expect(Array.map([0, 500, 1000, 1200], (t) => middle(truck, t, "truck"))).toEqual(
      [[0, 40], [150, 40], [300, 40], [300, 40]]
    )
    expect([middle(truck, 500, "body"), middle(truck, 500, "wheel")]).toEqual([[150, 37.5], [140, 47.5]])
    expect(middle(truck, 500, "sign")).toEqual([220, 105])
    const sign = played(street, Motion.along("sign", road, { duration: 1000 }))
    expect([middle(sign, 500, "sign#post"), middle(sign, 500, "sign#words")]).toEqual([[140, 40], [160, 40]])
    const each = played(street, Motion.along(["body", "wheel"], road, { duration: 1000 }))
    expect([middle(each, 500, "body"), middle(each, 500, "wheel")]).toEqual([[150, 40], [150, 40]])
    // A name nothing has is told as any other step's.
    const lost = Motion.audit(played(street, Motion.along("van", road, { duration: 1000 })))
    expect(Array.map(lost, (f) => [f.problem.at, f.problem.message])).toEqual(
      [["/steps/1/targets/0", "nothing is named van"]]
    )
  })

  it("as it is drawn, whatever other steps do in it or to it", () => {
    // The body comes when the truck is halfway: the wheel is where it is in the whole truck before that too.
    const late = played(
      street,
      Motion.all([
        Motion.along("truck", road, { duration: 1000 }),
        Motion.seq([Motion.hold(500), Motion.reveal("body", { duration: 100, preset: "fade" })])
      ])
    )
    expect(Array.map([400, 800], (t) => middle(late, t, "wheel"))).toEqual([[110, 47.5], [230, 47.5]])
    // A move of its own lies over the way, and its last way is the one that counts.
    const lifted = played(
      street,
      Motion.along("truck", road, { duration: 100 }),
      Motion.animate("truck", [{ pose: { y: -30 } }], { duration: 100 }),
      Motion.along("truck", road, { duration: 100, from: 1, to: 0 })
    )
    expect(Array.map([200, 300], (t) => middle(lifted, t, "truck"))).toEqual([[300, 10], [0, 10]])
  })

  it("where the path is drawn, from inside a posed group and through a viewport, by the names of groups too", () => {
    // The street is drawn twice its size from (100, 0): the truck, 80 by 50 there, still comes to the road's end.
    const posed: Scene.Scene = {
      ...street,
      groups: [
        { id: "street", pose: { x: 100, scale: 2, origin: { x: 0, y: 0 } } },
        { id: "truck", parent: "street" },
        { id: "depot", pose: { x: 50 } }
      ],
      marks: [...marks, box("shed", 300, 90, 20, 20, { group: "depot" })]
    }
    const along = played(posed, Motion.along("truck", road, { duration: 100 }))
    expect([middle(along, 0, "truck"), middle(along, 100, "truck")]).toEqual([[0, 40], [300, 40]])
    // The shed is drawn 50 to the right of where it says, its middle at (360, 100).
    const home = played(posed, Motion.along("truck", ["sign", "depot"], { duration: 100 }))
    expect([middle(home, 0, "truck"), middle(home, 100, "truck")]).toEqual([[220, 105], [360, 100]])
    // A frame of twice the size shows all of it at twice the size.
    const framed = Motion.inViewport(along, Viewport.make({ width: 800, height: 400 }))
    expect(middle(framed, 100, "truck")).toEqual([600, 80])
  })
})
