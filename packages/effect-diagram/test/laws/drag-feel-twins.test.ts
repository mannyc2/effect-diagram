/**
 * Twins: two listed states whose anchors lie under a screen px apart, which the pointer cannot tell apart, so a blend's
 * weights between them swing as steeply as they lie close (feel/rate.ts `Twins`). `glides` lets a step that passes both
 * change each mark as much as they change it (spec 04 §4.1 item 5), `follow` lets the grabbed point lie at the farther
 * of them (item 4, `twinReach`), `betweenExactAtVertices` lets the preview at a twin's anchor be either twin's render
 * or a split between them (item 5), and `jitter` keeps no allowance for them (item 11, TWIN_TREMOR). On m2-drag's
 * slider (`../drag/slider.ts`) between stops, on the real engine, seed 1, as the gate runs (T1).
 */
import { describe, expect, it } from "@effect/vitest"
import * as Drag from "effect-diagram/Drag"
import type * as DragTesting from "effect-diagram/DragTesting"
import * as Scene from "effect-diagram/Scene"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Stream from "effect/Stream"
import { makeEngine } from "../../../drag/src/internal/drag/engine.ts"
import type { Driver } from "../../../drag/src/internal/drag/feel/driver.ts"
import { feelWith } from "../../../drag/src/internal/drag/feel/suite.ts"
import { defaultKernel } from "../../../drag/src/internal/drag/kernel.ts"
import { keyOf, KNOB, knobAt, sceneAt, type Slider, slider } from "../drag/slider.ts"

/** The real engine, as the suite drives it. */
const real: Driver = {
  start: makeEngine(defaultKernel),
  reach: Drag.reach,
  mainMarks: Drag.mainMarks,
  grabOf: Drag.grabOf,
  grabPoint: Drag.grabPoint,
  feel: Drag.Feel
}

/**
 * The real engine whose previews draw each mark as `mark` redraws it, by where the knob's centre is drawn.
 */
const planted = (mark: (m: Scene.Mark, knob: number) => Scene.Mark): Driver => ({
  ...real,
  start: (target, options) =>
    Effect.map(real.start(target, options), (session) => {
      const plant = <A>(p: Drag.Preview<A>): Drag.Preview<A> => {
        const knob = Array.findFirst(p.scene.marks, (m) => m.id === KNOB && m._tag === "Rect")
        const at = Option.match(knob, { onNone: () => NaN, onSome: (m) => Scene.bounds([m]).x + 5 })
        return { ...p, scene: { ...p.scene, marks: Array.map(p.scene.marks, (m) => mark(m, at)) } }
      }
      return { ...session, latest: Effect.map(session.latest, plant), previews: Stream.map(session.previews, plant) }
    })
})

/**
 * The real engine whose previews draw the knob 1.02 units left where they show it at 100.51 with the pointer 0.51
 * units left of where it held the knob at the press: at 100's anchor, showing 100.51's render.
 */
const awayAtHundred: Driver = {
  ...real,
  start: (target, options) =>
    Effect.map(real.start(target, options), (session) => {
      let held: number | undefined
      const plant = <A>(p: Drag.Preview<A>): Drag.Preview<A> => {
        const knob = Option.getOrUndefined(Array.findFirst(p.scene.marks, (m) => m.id === KNOB && m._tag === "Rect"))
        const at = knob === undefined ? NaN : Scene.bounds([knob]).x + 5
        held ??= p.pointer.x - at
        const away = Math.abs(at - 100.51) < 0.1 && p.pointer.x - at < held - 0.255
        const marks = Array.map(p.scene.marks, (m) => (m === knob && m._tag === "Rect" ? { ...m, x: m.x - 1.02 } : m))
        return away ? { ...p, scene: { ...p.scene, marks } } : p
      }
      return { ...session, latest: Effect.map(session.latest, plant), previews: Stream.map(session.previews, plant) }
    })
}

/** A mark drawn wholly faded out. */
const gone = (m: Scene.Mark): Scene.Mark => ({ ...m, paint: { ...m.paint, opacity: 0 } })

/** The slider at `value` with `marks` drawn after the knob, each by the value. */
const drawnWith = (value: number, marks: ReadonlyArray<(value: number) => Scene.Mark>): Scene.Scene => {
  const scene = sceneAt(value)
  return { ...scene, marks: [...scene.marks, ...Array.map(marks, (mark) => mark(value))] }
}

/** `law` alone on a target pressed in its cases, at zoom 0.5, 1 and 2 unless given others. */
const lawOn = <S, A>(
  driver: Driver,
  law: DragTesting.Law,
  on: { readonly target: Drag.Target<S, A>; readonly cases: ReadonlyArray<DragTesting.Case<S>> },
  zoomLevels: ReadonlyArray<number> = [0.5, 1, 2]
) => Effect.map(feelWith(driver)(on.target, on.cases, { laws: [law], zoomLevels }), ([r]) => r)

/** A lamp below the track, 20 × 10 at (200, 70): lit up to 59.5, out from 60. */
const lamp = (value: number): Scene.Mark => ({
  _tag: "Rect",
  id: "lamp",
  role: "decoration",
  x: 200,
  y: 70,
  width: 20,
  height: 10,
  paint: { opacity: value < 59.75 ? 1 : 0 }
})

/** The slider between 40, 59.5 and 60, each guessed where its knob is drawn, the lamp drawn with it, pressed at 40. */
const lamps = {
  target: slider({
    spec: () =>
      Drag.between(Array.map([40, 59.5, 60], (value) => Drag.state<Slider>({ value }, { guess: knobAt(value) }))),
    render: (state: Slider) => Effect.succeed(drawnWith(state.value, [lamp]))
  }),
  cases: [{ state: { value: 40 }, scene: drawnWith(40, [lamp]) }]
}

describe("glides lets a mark change between two listed renders the pointer cannot tell apart as they change it", () => {
  /**
   * Found where the press's grab sits on each knob, at zoom 0.5 the three lie on a line at 18.91, 28.66 and 28.91 px
   * across, and the engine weighs the nearest two: the lamp, lit at 40 and at 59.5 and out at 60, goes out between the
   * last two, 0.25 px apart, which the pointer cannot tell apart. `blend`'s walk steps 1.49 px over both, from 27.85 to
   * 29.34, past 60's anchor (the knob drawn from 57.87 to 60), and the lamp goes from lit to out, a whole fade, the
   * 158.11 px diagonal: past the 47.6 px that the listed renders a px or more apart allow (40 and 60, 10 px apart, fade
   * it whole, 15.81 px a px), and within what the two the step passes change it.
   */
  it.effect("blend holds on a lamp put out between 59.5 and 60, having checked something", () =>
    Effect.map(lawOn(real, "blend", lamps), (result) => {
      expect(result?.message).toBeUndefined()
      expect(result?.checked).toBeGreaterThan(0)
    }))

  /**
   * The lamp gone while the knob's centre is between 50 and 53, far from the two that put it out: at zoom 0.5, as the
   * pointer steps 1.49 px from 23.38 to 24.87 (the knob from 48.94 to 51.92), a whole fade, the 158.11 px diagonal,
   * against the 47.6 px that 15.81 px a px allows: the step passes no two under a px apart.
   */
  it.effect("rejects the lamp gone in a step away from the two that put it out", () =>
    Effect.map(
      lawOn(planted((m, knob) => (m.id === "lamp" && knob > 50 && knob < 53 ? gone(m) : m)), "blend", lamps),
      (result) => {
        expect(result?.ok).toBe(false)
        expect(result?.message).toBe(
          "blend fails on case 0, part knob, zoom 0.5, seed 1: mark lamp jumped 158.11 px as the pointer moved 1.49 px"
        )
      }
    ))

  /**
   * The knob drawn 20 px right once its centre passes 59.75: at zoom 0.5, as the pointer steps 1.49 px over the two and
   * past 60's anchor, the knob drawn from 57.87 (0.92 of the way from 40 to 59.5) to 60 and 20 on, its box moves 22.13
   * units, 11.06 px, against its 1 px a px, half a px, and the 0.25 px that the two move it: 3.73 px.
   */
  it.effect("rejects the knob jumping 20 px between the two, which move it a quarter px", () =>
    Effect.map(
      lawOn(
        planted((m, knob) => (m.id === KNOB && m._tag === "Rect" && knob > 59.75 ? { ...m, x: m.x + 20 } : m)),
        "blend",
        lamps
      ),
      (result) => {
        expect(result?.ok).toBe(false)
        expect(result?.message).toBe(
          "blend fails on case 0, part knob, zoom 0.5, seed 1: mark knob jumped 11.06 px as the pointer moved 1.49 px"
        )
      }
    ))
})

/** The slider between 40, 50, 50.8 and 60, each guessed where its knob is drawn, pressed at 40. */
const pair = {
  target: slider({
    spec: () =>
      Drag.between(Array.map([40, 50, 50.8, 60], (value) => Drag.state<Slider>({ value }, { guess: knobAt(value) }))),
    render: (state: Slider) => Effect.succeed(drawnWith(state.value, []))
  }),
  cases: [{ state: { value: 40 }, scene: drawnWith(40, []) }]
}

/** An engine that draws the knob at `at` while it would draw it between 50 and 50.9: near the pair, past 50. */
const heldNear = (at: number) => {
  const near = (knob: number) => knob > 50 && knob < 50.9
  return planted((m, knob) => (m.id === KNOB && m._tag === "Rect" && near(knob) ? { ...m, x: m.x + at - knob } : m))
}

describe("follow lets the grabbed point lie at either of two listed states the pointer cannot tell apart", () => {
  /**
   * At zoom 1, 50's and 50.8's anchors lie 0.8 px apart, under a px, and the pointer cannot tell them apart: an engine
   * may show either near the pair. One that draws the knob at 50 while the pointer stands on 50.8's anchor holds it
   * 0.80 px from the pointer, 0.00 px from a listed state: within the farther twin's 0.80 px and half a px.
   */
  it.effect("holds on an engine that shows the other twin near the pair, having checked something", () =>
    Effect.map(lawOn(heldNear(50), "follow", pair, [1]), (result) => {
      expect(result?.message).toBeUndefined()
      expect(result?.checked).toBeGreaterThan(0)
    }))

  /**
   * The knob drawn 0.6 past the farther twin, at 49.4, as the pointer stands on 50.8's anchor: 1.40 px from it, past
   * the 0.80 px to the farther twin and half a px.
   */
  it.effect("rejects an engine that shows the knob past the farther twin", () =>
    Effect.map(lawOn(heldNear(49.4), "follow", pair, [1]), (result) => {
      expect(result?.ok).toBe(false)
      expect(result?.message).toBe(
        "follow fails on case 0, part knob, zoom 1, seed 1: the grabbed point is 1.40 px from the pointer, " +
          "0.80 px from a listed state"
      )
    }))
})

// ── Tremor ────────────────────────────────────────────────────────────────────

/** The slider's value, and whether its lamp is lit. */
interface Lit extends Slider {
  readonly lit: boolean
}

/** The slider at `state.value` with its lamp, a 10 × 10 box at (280, 4): lit, or dimmed to 0.4. */
const litAt = (state: Lit): Scene.Scene =>
  drawnWith(state.value, [() => ({
    _tag: "Rect",
    id: "lamp",
    role: "node",
    x: 280,
    y: 4,
    width: 10,
    height: 10,
    paint: { opacity: state.lit ? 1 : 0.4 }
  })])

/** How much a blend's weights give the stop at `value`. */
const weightOf = (weighted: ReadonlyArray<readonly [Lit, number]>, value: number): number =>
  Array.reduce(weighted, 0, (total, [s, w]) => (s.value === value ? total + w : total))

/** The stops: 100 lit, its twin 100.51 dimmed, and 110 dimmed. */
const STOPS: ReadonlyArray<Lit> = [{ value: 100, lit: true }, { value: 100.51, lit: false }, { value: 110, lit: false }]

/**
 * The slider between 100, 100.51 and 110, joined by their weights, pressed at 100, with a lamp that winks with the twin
 * that weighs: lit at 100, dimmed at 100.51 and at 110, and in a blend lit while 100 weighs more than 100.51. Their
 * anchors lie 0.25 px apart at zoom 0.5 and 0.51 px at 1, twins the pointer cannot tell apart. The lamp follows which
 * twin weighs, not the value: a lamp dimmed between 100 and 100.51 by the value, as FACE_FOLLOW's dims
 * (`../drag/diagnosed-rigs.test.ts`), changes faster than the pointer can resolve, so any blend near the twins crosses
 * its dip, whatever the engine holds; that is the drawing's fault, as MOUTH_FILLS was the face's. This lamp changes
 * only where the split between the twins turns over: it pins what the engine controls, whether tremor swings the blend
 * between them.
 */
const winking = {
  target: Drag.target<Lit>({
    render: litAt,
    specAt: () =>
      Drag.between(Array.map(STOPS, (s) => Drag.state<Lit>(s, { guess: knobAt(s.value) })), {
        join: (_, weighted) => ({
          value: Array.reduce(weighted, 0, (v, [s, w]) => v + w * s.value),
          lit: weightOf(weighted, 100) > weightOf(weighted, 100.51)
        })
      }),
    keyOf
  }),
  cases: [{ state: { value: 100, lit: true }, scene: litAt({ value: 100, lit: true }) }]
}

const TWIN_TREMOR = "under tremor the engine swings between two listed states under a px apart, which the pointer " +
  "cannot tell apart, and the lamp that follows which weighs winks: it should keep the split it had where the " +
  "pointer rested (m2-drag's round 7, item 5, M2)"

describe("jitter keeps no allowance for twins", () => {
  /**
   * Pressed on the knob at 100, 2.18 px left of its centre: at zoom 0.5 the stops' anchors lie at 48.91, 49.17 and
   * 53.91 px across, 100's and 100.51's 0.25 px apart, their middle at 49.04. The lamp's rate is what 100 and 110
   * change it a px, 0.6 of the 158.11 px diagonal over their anchors' 5.00 px, 18.97 (100.51 and 110 change it none,
   * and twins give none: feel/rate.ts `Twins`), so tremor may move it 75.89 px. `jitter`'s first two still points,
   * 54.74 and 110's anchor, lie past 100.51's, where the lamp is dimmed whatever the weights. Its third is 48.34, 0.57
   * px short of 100's anchor (0.4 of the 8 px stickiness short of the middle of 100.51's and 110's): the blend is 100
   * there, the lamp lit. Tremor's third sample, at (49.05, 22.53), 1.82 px from it, lies 0.01 px past the twins'
   * middle: 100.51 weighs 0.555 and 100 0.445, the knob drawn at 100.28 and the lamp dimmed to 0.4, 0.6 of the
   * diagonal, 94.87 px.
   */
  it.effect(`fails on the lamp that winks with the twin that weighs, as the engine swings: ${TWIN_TREMOR}`, () =>
    Effect.map(lawOn(real, "jitter", winking), (result) => {
      expect(result?.message).toBe(
        "jitter fails on case 0, part knob, zoom 0.5, seed 1: tremor moved mark lamp 94.87 px, past the 75.89 px its " +
          "rate allows"
      )
    }))
})

// ── At an anchor ──────────────────────────────────────────────────────────────

describe("betweenExactAtVertices lets the preview at a twin's anchor be either twin's render", () => {
  /**
   * Pressed on the knob at 100, 2.18 px left of its centre: at zoom 0.5 the stops' anchors lie at 48.91, 49.17 and
   * 53.91 px across, 100's and 100.51's 0.25 px apart, twins. The law goes to 110's anchor first, then in one step of
   * 4.74 px, past the 2 px jitter, to 100.51's, where the engine shows 100.51's render, and then 0.25 px on to 100's:
   * tremor, within half a px of where the pointer last moved, where the engine reads the blend still (match.ts
   * `restingAt`) and shows 100.51's render. Against 100's, its lamp is dimmed to 0.4 where 100's is lit, 0.6 of the
   * 158.11 px diagonal, 94.87 px, and its knob lies 0.51 units right, 0.255 px: as far as the twins draw them apart. At
   * zoom 1 the twins lie 0.51 px apart, past half a px, and at 2 1.02 px, not twins: the engine shows each anchor's own
   * render there.
   */
  it.effect("holds on the lamp rig, the engine showing 100.51's render at 100's anchor, having checked something", () =>
    Effect.map(lawOn(real, "betweenExactAtVertices", winking), (result) => {
      expect(result?.message).toBeUndefined()
      expect(result?.checked).toBeGreaterThan(0)
    }))

  /**
   * The knob drawn 1 unit right while its centre lies left of 105, near the twins: at zoom 0.5, at 100.51's anchor the
   * engine shows 100.51's render, the knob 0.500 px off it and 0.755 px off 100's, past the 0.255 px the twins draw it
   * apart and the 0.05 px a render is read to.
   */
  it.effect("rejects the knob drawn 1 unit off near the twins, further than they draw it apart", () =>
    Effect.map(
      lawOn(
        planted((m, knob) => (m.id === KNOB && m._tag === "Rect" && knob < 105 ? { ...m, x: m.x + 1 } : m)),
        "betweenExactAtVertices",
        winking
      ),
      (result) => {
        expect(result?.ok).toBe(false)
        expect(result?.message).toBe(
          "betweenExactAtVertices fails on case 0, part knob, zoom 0.5, seed 1: at a listed state's anchor, mark " +
            "knob is 0.500 px off its render and 0.755 px off its twin's, past the 0.255 px the twins draw it apart"
        )
      }
    ))

  /**
   * The knob drawn 1.02 units left where the engine shows 100.51's render at 100's anchor, the pointer 0.51 units left
   * of where it holds the knob at 100.51's: at zoom 0.5 at 99.49, 0.255 px off 100's render, as far as the twins draw
   * it apart, but away from 100.51, 0.510 px off its render. A split between the twins draws the knob between them, so
   * it lies past what any allows by 0.255 px. Read against the anchor's render alone, as before M5, it passed.
   */
  it.effect("rejects a knob off its anchor's render by the twins' split, away from the twin (M5)", () =>
    Effect.map(
      lawOn(awayAtHundred, "betweenExactAtVertices", winking, [0.5]),
      (result) => {
        expect(result?.ok).toBe(false)
        expect(result?.message).toBe(
          "betweenExactAtVertices fails on case 0, part knob, zoom 0.5, seed 1: at a listed state's anchor, mark " +
            "knob is 0.255 px off its render and 0.510 px off its twin's, past the 0.255 px the twins draw it apart"
        )
      }
    ))
})
