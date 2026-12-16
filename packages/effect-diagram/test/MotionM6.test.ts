/**
 * M6's Phase 2 sweep of motion (spec 03): `Signal` and `Motion` take a `Curve` itself wherever they take one as data,
 * and a clip is yielded with `yield*` in `Motion.gen`, as an Effect is in `Effect.gen`.
 *
 * Every expected number is worked by hand. The curve the tests read by is the square, `x²`, written as a function: no
 * data names it, at half its time it is a quarter of its way (0.25), where `linear` and `ease-in-out` (the two
 * defaults) are both at half, and its slope at its end is 2.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Curve from "effect-diagram/Curve"
import * as Mix from "effect-diagram/Mix"
import * as Motion from "effect-diagram/Motion"
import * as Position from "effect-diagram/Position"
import * as Scene from "effect-diagram/Scene"
import * as Signal from "effect-diagram/Signal"
import * as Array from "effect/Array"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import * as String from "effect/String"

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
    const [made, data] = [
      Signal.number(0, 100, { duration: 800, curve: Curve.spring(spring) }),
      Signal.number(0, 100, { duration: 800, curve: { _tag: "Spring", ...spring } })
    ]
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
    expect(xAt(moved({ pose: { x: 40 }, easing: cube }), 100)).toBeCloseTo(5, 9)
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
    const [squared, lined] = [flight(square).sample(600).camera, flight("linear").sample(350).camera]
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
