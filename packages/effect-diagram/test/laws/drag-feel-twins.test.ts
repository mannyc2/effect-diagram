/**
 * Twins: two listed states whose anchors lie under a screen px apart, which the pointer cannot tell apart, so a blend's
 * weights between them swing as steeply as they lie close (feel/rate.ts `Twins`). `glides` lets a step that passes both
 * change each mark as much as they change it (spec 04 §4.1 item 5), `follow` lets the grabbed point lie at the farther
 * of them (item 4, `twinReach`), and `jitter` keeps no allowance for them (item 11, TWIN_TREMOR). On m2-drag's slider
 * (`../drag/slider.ts`) between stops, on the real engine, seed 1, as the gate runs (T1).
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
import { KNOB, knobAt, sceneAt, type Slider, slider } from "../drag/slider.ts"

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

/**
 * FACE_FOLLOW's lamp (`../drag/diagnosed-rigs.test.ts`): a 10 × 10 box at (280, 4), lit, dimmed to 0.4 at 100.51 and
 * lit again from 100.51 ± 0.51, as Parcel's right glint dims as a face winks.
 */
const dimmed = (value: number): Scene.Mark => ({
  _tag: "Rect",
  id: "lamp",
  role: "node",
  x: 280,
  y: 4,
  width: 10,
  height: 10,
  paint: { opacity: 1 - 0.6 * Math.max(0, 1 - Math.abs(value - 100.51) / 0.51) }
})

/** The slider between 100, 100.51 and 110, joined by their weights, the lamp drawn with it, pressed at 100. */
const winking = {
  target: slider({
    spec: () =>
      Drag.between(Array.map([100, 100.51, 110], (value) => Drag.state<Slider>({ value }, { guess: knobAt(value) })), {
        join: (_: Slider, weighted: ReadonlyArray<readonly [Slider, number]>): Slider => ({
          value: Array.reduce(weighted, 0, (v, [s, w]) => v + w * s.value)
        })
      }),
    render: (state: Slider) => Effect.succeed(drawnWith(state.value, [dimmed]))
  }),
  cases: [{ state: { value: 100 }, scene: drawnWith(100, [dimmed]) }]
}

const TWIN_TREMOR = "under tremor the engine swings between two listed states under a px apart, which the pointer " +
  "cannot tell apart, and a mark they change flickers: it should hold one (m2-drag's round 6, beside item 4's " +
  "twins, M2)"

describe("jitter keeps no allowance for twins", () => {
  /**
   * Pressed on the knob at 100, 2.18 px left of its centre: at zoom 0.5 the stops' anchors lie at 48.91, 49.17 and
   * 53.91 px across, 100 and 100.51 0.25 px apart. The lamp's rate is what 100.51 to 110 change it a px, 0.6 of the
   * 158.11 px diagonal over 4.75 px, 19.99 (two stops under a px apart give none: feel/rate.ts `Twins`), so tremor may
   * move it 79.97 px. `jitter`'s first still point is 48.34, 0.57 px short of 100's anchor: the blend is 100 there and
   * the lamp lit. Tremor's eighth sample, at (49.20, 25.71), lies past 100.51's anchor: the blend shows 100.574, the
   * knob drawn there, and the lamp dimmed to 0.475, 0.525 of the diagonal, 83.04 px.
   */
  it.effect(`fails on the lamp dimmed between two stops 0.51 apart, as the engine flickers: ${TWIN_TREMOR}`, () =>
    Effect.map(lawOn(real, "jitter", winking), (result) => {
      expect(result?.message).toBe(
        "jitter fails on case 0, part knob, zoom 0.5, seed 1: tremor moved mark lamp 83.04 px, past the 79.97 px its " +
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
   * engine shows 100.51's render, the knob 0.500 px off it, past the 0.255 px the twins draw it apart and the 0.05 px a
   * render is read to.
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
            "knob is 0.500 px off its render, past the 0.255 px the twins draw it apart"
        )
      }
    ))
})
