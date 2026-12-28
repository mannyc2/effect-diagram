/**
 * How the marks of two states are drawn between them, and when a step is shown at once, each case cut down to the slider (`slider.ts`) or to a blend of two scenes: the
 * smallest that shows it, its answer worked by hand. Each was a fault once:
 *
 * - OPEN_INTO_CLOSED (law 3, `small`, and law 11, `jitter`: the face's mouth under a landing's fade, behind
 *   MOUTH_OUTRUNS and TREMOR_FIRST): an open line blended into a closed outline pulled its far corner in. Fixed in
 *   morph: the line is retraced, out and back, and fitted closed to closed, its ends on the outline's corners.
 * - GROUP_SNAPS (law 2, `still`; Parcel's HANDS_JUMP, BOX_SMALL and FINGER_AT_REST): a landing's fade took each
 *   group whole from the heavier side, so a mark its group places jumped at 0.5. Fixed in morph: a blend mixes each
 *   group's transform and opacity by weight.
 * - FACE_FOLLOW (law 4, `follow`; Parcel's FACE_FOLLOW): two stops under a px apart, twins the pointer cannot tell
 *   apart, whose renders differ more than the stops a px apart allow for that. Glides lets a step that passes both
 *   change each mark as much as they change it (feel/rate.ts `Twins`); the engine counted nothing for them (view.ts
 *   `landingFade`), so the step faded in, and `follow` read the fade's first frame. Fixed by m2-drag: a landing may
 *   change each mark as much more as the twins the pointer passed since the render drawn last changed change it.
 * - SEEN_BY_BOX (law 4, `follow`; the docs face's SEEN_BY_BOX): a blend whose members' outlines move faster than their
 *   boxes, as the docs face's mouth does between moods. The engine read the members' moves off their boxes alone
 *   (view.ts `leverageOf`), so a landing their outlines explain faded in, and `follow` read the fade's first frame.
 *   Fixed by m2-drag: the members are read as glides reads the listed renders, by their outlines' points too.
 */
import * as Drag from "@effect-diagram/drag/Drag"
import * as Morph from "@effect-diagram/morph/Morph"
import * as Transition from "@effect-diagram/morph/Transition"
import * as Scene from "@effect-diagram/scene/Scene"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import { boxOf, KNOB, knobAt, moveTo, pressAt, sceneAt, type Slider, slider } from "./slider.ts"
import { isPath } from "./tags.ts"

describe("OPEN_INTO_CLOSED: an open line blended into a closed outline is retraced, its ends on the outline's corners", () => {
  /** A polygon as the docs rig draws one (Shapes.ts `polygon`): a straight cubic a side, open or closed. */
  const outline = (pts: ReadonlyArray<readonly [number, number]>, closed: boolean): Scene.Outline => {
    const out: Array<number> = [pts[0]?.[0] ?? 0, pts[0]?.[1] ?? 0]
    for (let i = 1; i <= (closed ? pts.length : pts.length - 1); i++) {
      const a = pts[i - 1] ?? [0, 0]
      const b = pts[i % pts.length] ?? [0, 0]
      out.push(a[0], a[1], b[0], b[1], b[0], b[1])
    }
    return Scene.cubicOutline([{ points: out, closed }])
  }
  /** A scene of one lip. */
  const lip = (o: Scene.Outline): Scene.Scene => ({
    ...Scene.empty(40, 20),
    marks: [{ _tag: "Path", id: "lip", role: "decoration", outline: o }]
  })

  /**
   * A shut mouth, an open line from (0, 10) through (10, 10) to (20, 10), blended into the same mouth opened 2 px: the
   * upper lip again, then the lower lip back at 0.8 of its width, closed, as the docs face draws its mouth once it
   * opens past 0.4 px (Shapes.ts `faceMarks`: 7 points open, 14 closed). Both span x from 0 to 20, each with a corner
   * at (20, 10), so every blend spans 0 to 20 too, only the lower lip growing in. Morph ran a closed outline met by an
   * open one as an open chain from its start round to its end, the start again, so the line's far end went toward
   * (0, 10): the right edge at 18 a tenth of the way in, 15.49 at a quarter, 15.52 half way (on the docs face, a
   * landing's fade of the shut mouth into one 5% open pulled its right corner 12 px in). Now it retraces the line.
   */
  it(
    "an open line blended into a closed outline of its extent keeps its extent: its far corner stays on the outline's (morph outline.ts retraced)",
    () => {
      const open = lip(outline([[0, 10], [10, 10], [20, 10]], false))
      const shut = lip(outline([[0, 10], [10, 10], [20, 10], [16, 12], [10, 12], [4, 12]], true))
      const rights = Array.map([0.1, 0.25, 0.5, 0.75, 0.9], (t) => {
        const b = Scene.boundsOf(Morph.between(open, shut, t), ["lip"])
        return Number.round(b.x + b.width, 2)
      })
      expect(rights).toEqual([20, 20, 20, 20, 20])
    }
  )

  /** A blend or a transition's frame, `t` of the way, as its lip's box: x, y, width and height, to hundredths. */
  const boxAt = (scene: Scene.Scene): ReadonlyArray<number> => {
    const b = Scene.boundsOf(scene, ["lip"])
    return Array.map([b.x, b.y, b.width, b.height], (v) => Number.round(v, 2))
  }
  const film = (from: Scene.Scene, to: Scene.Scene) => (t: number) =>
    Transition.between(from, to, { curve: "linear" }).at(t * 200)
  const AT = [0.1, 0.25, 0.5, 0.75, 0.9]

  /**
   * Retraced, the line runs out along the upper lip and back along the lower, its ends on the outline's corners at
   * (0, 10) and (20, 10): out along two sides of 10 px, back along four (4.47, 6, 6 and 4.47 px), each way cut in ten.
   * The way back is 2 px a piece across, and so is the lower lip (its sides cut 2, 3, 3 and 2), so each point of the
   * lower lip meets the line straight above it: the lip grows down from the line, the box 20 wide from x 0 and 2t deep
   * from y 10 at t, the closed mouth's weight. Closing or opening, by a blend or a transition, alike.
   */
  it(
    "an open line and a closed outline blend either way, and by a transition, within the extent they share, the lower lip growing down from the line (morph outline.ts retraced)",
    () => {
      const open = lip(outline([[0, 10], [10, 10], [20, 10]], false))
      const shut = lip(outline([[0, 10], [10, 10], [20, 10], [16, 12], [10, 12], [4, 12]], true))
      const opening = Array.map(AT, (t) => [0, 10, 20, Number.round(2 * t, 2)])
      const closing = Array.map(AT, (t) => [0, 10, 20, Number.round(2 * (1 - t), 2)])
      expect(Array.map(AT, (t) => boxAt(Morph.between(open, shut, t)))).toEqual(opening)
      expect(Array.map(AT, (t) => boxAt(Morph.between(shut, open, t)))).toEqual(closing)
      expect(Array.map(AT, (t) => boxAt(film(open, shut)(t)))).toEqual(opening)
      expect(Array.map(AT, (t) => boxAt(film(shut, open)(t)))).toEqual(closing)
    }
  )

  /**
   * A line of two sides into a lens of two curves, (0, 10) over (5, 8) and (15, 8) to (20, 10) and back under (15, 12)
   * and (5, 12), has as many points, so a blend took it point by point as written: the line's end met the lens's start
   * again. Retraced, the line runs out along the upper curve and back along the lower, so the lens grows from the line:
   * the curves' extremes, 8.5 and 11.5 at their middles, are 10 ∓ 1.5t at t, the box from y 10 - 1.5t, 3t deep.
   */
  it(
    "a line blended into a lens of as many points grows the lens from the line within the line's extent, not as written (morph outline.ts fitsAsWritten, retraced)",
    () => {
      const line = lip(outline([[0, 10], [10, 10], [20, 10]], false))
      const lens = lip(
        Scene.cubicOutline([{ points: [0, 10, 5, 8, 15, 8, 20, 10, 15, 12, 5, 12, 0, 10], closed: true }])
      )
      const grown = Array.map([0.1, 0.5, 0.9], (t) => [0, Number.round(10 - 1.5 * t, 2), 20, Number.round(3 * t, 2)])
      expect(Array.map([0.1, 0.5, 0.9], (t) => boxAt(Morph.between(line, lens, t)))).toEqual(grown)
      expect(Array.map([0.1, 0.5, 0.9], (t) => boxAt(film(line, lens)(t)))).toEqual(grown)
    }
  )

  /** The lip's contour as a blend leaves it: how many segments, and whether it closes. */
  const shapeOf = (scene: Scene.Scene): string => {
    const m = scene.marks[0]
    const c = isPath(m) ? m.outline.contours[0] : undefined
    return c === undefined ? "none" : `${(c.points.length - 2) / 6} ${c.closed ? "closed" : "open"}`
  }

  /**
   * A drag's landings begin fades over fades: here the lip shut, then open, then open again, each fade 0.7 of the way
   * to the new, forty times. The shut lip runs 40.94 px round (the upper lip 20, its sides 4.47 each and the lower lip
   * 12) and the line 40 retraced, so at a segment every 2 px each is cut to 20, the line's ends on the lip's corners
   * 10 segments apart each way. Each fade after meets a closed loop of 20 with the line's ends on its corners 0 and
   * 10, so it stays 20, and closed. Run open, the count grew a segment every round or so: 33 after forty.
   */
  it(
    "fades begun over fades of an open lip and a closed one keep its count: 20 segments, closed, every time (morph outline.ts retraced)",
    () => {
      const open = lip(outline([[0, 10], [10, 10], [20, 10]], false))
      const shut = lip(outline([[0, 10], [10, 10], [20, 10], [16, 12], [10, 12], [4, 12]], true))
      const renders = [shut, open, open]
      const shapes: Array<string> = []
      let shown = open
      for (let k = 0; k < 40; k++) {
        shown = Morph.between(shown, renders[k % 3] ?? open, 0.7)
        shapes.push(shapeOf(shown))
      }
      expect(shapes).toEqual(Array.makeBy(40, () => "20 closed"))
    }
  )
})

describe("GROUP_SNAPS: a landing's fade moves a mark its group places as the group moves", () => {
  /** The slider with a tag in group `tags`, a 10 × 10 box about the group's origin, the group moved to (value, 20). */
  const grouped = (value: number): Scene.Scene => {
    const scene = sceneAt(value)
    const tag: Scene.Mark = {
      _tag: "Rect",
      id: "tag",
      role: "node",
      group: "tags",
      x: -5,
      y: -5,
      width: 10,
      height: 10
    }
    return { ...scene, groups: [{ id: "tags", transform: [1, 0, 0, 1, value, 20] }], marks: [...scene.marks, tag] }
  }
  /** The tag's left edge as drawn, its group's map applied. */
  const left = (p: Drag.Preview<Slider>) => Scene.boundsOf(p.scene, ["tag"]).x

  /**
   * Pressed at 50 and moved onto the stop at 150, whose render is held back till the pointer rests there; then it lands
   * and fades in over `admitMs` (120 ms), 2/15 a 16 ms sample (`fade.test.ts`). Law 2 lets a mark move, at rest, the
   * scene's diagonal per `admitMs`: sqrt(300² + 100²) × 16 / 120 + 0.5 = 42.66 px a sample. The tag's group moves
   * 100 px, the tag itself alike in both, so mixed with the fade the tag moves 100 × 2/15 = 13.33 px a sample and ends
   * at 145. The fade mixes the two scenes by `Morph.between` (view.ts `framedOf`), which took each group whole from the
   * heavier side (morph blend.ts `blendScene`): the tag stayed at 45 while the fade was under 0.5, then jumped 100 px.
   */
  it.effect(
    "a landing's fade moves a mark its group places with the group: 13.33 px a sample at rest, within still's 42.66, to 145",
    () =>
      Effect.gen(function*() {
        const gate = yield* Deferred.make<void>()
        const target = slider({
          spec: () =>
            Drag.closest(Array.map([50, 150], (value) => Drag.state<Slider>({ value }, { guess: knobAt(value) }))),
          render: (state) => Effect.as(state.value === 150 ? Deferred.await(gate) : Effect.void, grouped(state.value))
        })
        const s = yield* Drag.start(target, { ...pressAt(50), scene: grouped(50) })
        yield* s.move(Drag.sample({ x: 150, y: 50 }, 1, 16))
        yield* Deferred.succeed(gate, undefined)
        yield* s.awaitSettled
        const edges = [left(yield* s.latest)]
        for (let seq = 2; seq <= 9; seq++) edges.push(left(yield* moveTo(s, 150, 50, seq)))
        const steps = Array.map(Array.zip(edges, Array.drop(edges, 1)), ([a, b]) => Math.abs(b - a))
        expect(edges[edges.length - 1]).toBe(145)
        // No step past the bound: none of 100 px at once.
        expect(Array.filter(steps, (step) => step > 42.66)).toEqual([])
      })
  )
})

describe("FACE_FOLLOW: a step past two stops the pointer cannot tell apart is shown at once", () => {
  /**
   * The slider at `value` with a lamp: a 10 × 10 box in no part, lit, dimmed to 0.4 at 100.51 and lit again from
   * 100.51 ± 0.51, as Parcel's right pupil and glint dim as a face winks.
   */
  const lampAt = (value: number): Scene.Scene => {
    const scene = sceneAt(value)
    const opacity = 1 - 0.6 * Math.max(0, 1 - Math.abs(value - 100.51) / 0.51)
    const lamp: Scene.Mark = {
      _tag: "Rect",
      id: "lamp",
      role: "node",
      x: 280,
      y: 4,
      width: 10,
      height: 10,
      paint: { opacity }
    }
    return { ...scene, marks: [...scene.marks, lamp] }
  }
  const stop = (value: number) => Drag.state<Slider>({ value }, { guess: knobAt(value) })
  const join = (_: Slider, weighted: ReadonlyArray<readonly [Slider, number]>): Slider => ({
    value: Array.reduce(weighted, 0, (v, [s, w]) => v + w * s.value)
  })
  const lamp = slider({
    spec: () => Drag.between([stop(100), stop(100.51), stop(110)], { join }),
    render: (state) => Effect.succeed(lampAt(state.value))
  })

  /**
   * Pressed on the knob at 100, out to 110 and back to 100 (by 5 px, 3.5 and 1.5, each landed), then 0.51 px on to
   * 100.51: the settled preview's knob centre and lamp opacity, to thousandths.
   */
  const atNear = Effect.scoped(Effect.gen(function*() {
    const s = yield* Drag.start(lamp, { ...pressAt(100), scene: lampAt(100) })
    const moves = [[110, 1], [105, 2], [101.5, 3], [100, 4], [100.51, 5]] as const
    yield* Effect.forEach(moves, ([x, seq]) => moveTo(s, x, 50, seq), { concurrency: 1, discard: true })
    const p = yield* s.latest
    const opacity = Array.findFirst(p.scene.marks, (m) => m.id === "lamp").pipe(
      Option.flatMap((m) => Option.fromUndefinedOr(m.paint?.opacity))
    )
    return [Number.round((boxOf(p, KNOB)?.x ?? NaN) + 5, 3), Number.round(Option.getOrElse(opacity, () => NaN), 3)]
  }))

  /**
   * The three stops' anchors are where they draw the knob, 100, 100.51 and 110. On the 300 × 100 track, 316.23 px
   * across, the lamp's 0.6 is 189.74 px. What a mark changes per px between two stops a px apart or more (glides'
   * rate, feel/rate.ts; the engine's `leverageOf`, view.ts, reads the same off the stops drawn) is at most 189.74 over
   * 100.51 to 110's 9.49 px, 19.99. 100 and 100.51 lie under a px apart, and neither reads a rate off them (their
   * 189.74 px over 0.51 would be 372.03): they are twins, which the pointer cannot tell apart, and glides lets a step
   * that passes both change each mark as much more as they change it (`Twins`): the lamp 189.74 px, the knob 0.51. The
   * step on from 100 to 100.51 passes both, so glides allows the lamp 2 × 19.99 × 0.51 + 0.5 + 189.74 = 210.63 px:
   * 100.51's render, landing, dims it by 189.74, the knob 0.51 px on. Shown at once, as with `landingFade`
   * off, the settled preview draws the knob under the pointer and the lamp at 0.4: [100.51, 0.4]. The engine reads the
   * twins the pointer passed since the render drawn last changed, at 100, as glides does (view.ts `twinsPassed`).
   * Counting nothing for them, it faded in the lamp's 189.74 px, past the 20.89 that the step's 0.51 px of travel
   * explains, and the settled preview was the fade's first frame, 100's render, [100, 1], as Parcel's mouth stepped
   * between laughing and grinning, 0.51 px apart at its grab, the right glint dimmed 0.76 (419.31 px of 551.73)
   * against a spread of 328.63 (FACE_FOLLOW).
   */
  it.effect("the step to 100.51, past the twins 100 and 100.51, is shown at once: the knob at 100.51 and the lamp at 0.4", () =>
    Effect.gen(function*() {
      expect(yield* atNear).toEqual([100.51, 0.4])
    }))

  it.effect(
    "at 100.51's anchor, 0.51 px on from 100's, the settled preview draws the knob within half a px of the pointer, as follow asks (view.ts landingFade, twinsPassed; m2-drag, M2)",
    () =>
      Effect.gen(function*() {
        const [knob] = yield* atNear
        expect(Math.abs((knob ?? NaN) - 100.51)).toBeLessThanOrEqual(0.5)
      })
  )
})

describe("SEEN_BY_BOX: a landing that a blend's members explain by their outlines' points is shown at once", () => {
  /** A straight run from (x0, y0) to (x1, y1): a cubic's three points after its start, its handles on the line. */
  const run = (x0: number, y0: number, x1: number, y1: number): ReadonlyArray<number> => [
    x0 + (x1 - x0) / 3,
    y0 + (y1 - y0) / 3,
    x0 + (2 * (x1 - x0)) / 3,
    y0 + (2 * (y1 - y0)) / 3,
    x1,
    y1
  ]
  /**
   * The slider at `value` with a wave below the track, each run straight: from (150, 80) to a bump at (160, 80 − h),
   * on to one at (180, 80 + h) and back to (190, 80), h = 15 cos(π (value − 100) / 10). Its bumps change sides from
   * 100 to 110, its box 30 px tall at both, and it lies flat at 105.
   */
  const waveAt = (value: number): Scene.Scene => {
    const scene = sceneAt(value)
    const h = 15 * Math.cos((Math.PI * (value - 100)) / 10)
    const points = [
      150,
      80,
      ...run(150, 80, 160, 80 - h),
      ...run(160, 80 - h, 180, 80 + h),
      ...run(180, 80 + h, 190, 80)
    ]
    const wave: Scene.Mark = {
      _tag: "Path",
      id: "wave",
      role: "edge",
      outline: { fillRule: "nonzero", contours: [{ closed: false, points }] }
    }
    return { ...scene, marks: [...scene.marks, wave] }
  }
  const stop = (value: number) => Drag.state<Slider>({ value }, { guess: knobAt(value) })
  const join = (_: Slider, weighted: ReadonlyArray<readonly [Slider, number]>): Slider => ({
    value: Array.reduce(weighted, 0, (v, [s, w]) => v + w * s.value)
  })
  const wave = slider({
    spec: () => Drag.between([stop(100), stop(110)], { join }),
    render: (state) => Effect.succeed(waveAt(state.value))
  })

  /**
   * The two stops' anchors are where they draw the knob, 100 and 110, 10 px apart. Between them the knob's box moves
   * 10 px, 1 px a px, and the wave's not at all: the most a mark's box moves a px is 1. The wave's bumps move 30 px,
   * 3 px a px, which `blend`'s glides reads too (feel/rate.ts: any point of an outline two listed renders draw alike),
   * and view.ts `leverageOf` reads off the stops drawn as glides does (seen.ts `rendersMove`). Pressed on the knob at
   * 100, it goes out to 110 and back four times, each step landed and shown at once (the knob's box 10 px, within
   * 2 × 1 × 10 + 0.5). The 80 px paid fade 110 in whole (a blend's new state fades in over 64 px paid, glide.ts). Then
   * 5 px on to 105, where the two weigh alike: the join's render there draws the knob 5 px on and the wave flat, its
   * box's edges 15 px in. That is past the 2 × 1 × 5 + 0.5 = 10.5 px that boxes explain, and within the
   * 2 × 3 × 5 + 0.5 = 30.5 that the outline's points do: it is shown at once, [105, 0]. Read by the stops' boxes
   * alone, the engine faded it in, and the settled preview was the fade's first frame, 100's: the knob 5 px from the
   * pointer and the wave 30 px tall, [100, 30].
   */
  it.effect(
    "the step from 100 to 105, which the stops' outlines explain and their boxes do not, is shown at once: the knob at 105 and the wave flat (view.ts leverageOf, seen.ts rendersMove; m2-drag, M2)",
    () =>
      Effect.gen(function*() {
        const s = yield* Drag.start(wave, { ...pressAt(100), scene: waveAt(100) })
        for (let seq = 1; seq <= 8; seq++) yield* moveTo(s, seq % 2 === 1 ? 110 : 100, 50, seq)
        const p = yield* moveTo(s, 105, 50, 9)
        const knob = boxOf(p, KNOB)
        const drawn = boxOf(p, "wave")
        expect([Number.round((knob?.x ?? NaN) + 5, 3), Number.round(drawn?.height ?? NaN, 3)]).toEqual([105, 0])
      })
  )
})
