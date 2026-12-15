/**
 * The rate `glides` holds a continuous drag's frames to (spec 04 §4.1 items 3 and 5: twice what the listed renders
 * change per px of the pointer's move, and half a px), and the one `jitter` holds each mark to under tremor (item 11:
 * 4 px times the larger of 1 and the mark's own rate), on m2-drag's slider (`../drag/slider.ts`) pressed at 50 with
 * marks drawn by the value beside the knob, on the real engine, and the engine's flicker between twins under tremor
 * (TWIN_TREMOR); then `jitter` on the docs character's face (`apps/docs`), whose join moves its mouth faster than the
 * pointer. Seed 1, as the gate runs (T1).
 */
import { describe, expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Drag from "effect-diagram/Drag"
import type * as DragTesting from "effect-diagram/DragTesting"
import * as Scene from "effect-diagram/Scene"
import * as Text from "effect-diagram/Text"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Stream from "effect/Stream"
import { Character } from "../../../../apps/docs/src/character/Character.ts"
import { BODY, start, type State, withMood } from "../../../../apps/docs/src/character/State.ts"
import { makeEngine } from "../../../drag/src/internal/drag/engine.ts"
import type { Driver } from "../../../drag/src/internal/drag/feel/driver.ts"
import { feelWith } from "../../../drag/src/internal/drag/feel/suite.ts"
import { defaultKernel } from "../../../drag/src/internal/drag/kernel.ts"
import { continuous, KNOB, knobAt, sceneAt, type Slider, slider } from "../drag/slider.ts"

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
 * The `base` driver (the real engine unless given another) whose previews draw each mark as `mark` redraws it, by where
 * the knob's centre is drawn.
 */
const planted = (mark: (m: Scene.Mark, knob: number) => Scene.Mark, base: Driver = real): Driver => ({
  ...base,
  start: (target, options) =>
    Effect.map(base.start(target, options), (session) => {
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

/** The slider dragged by its value (nudged 8 each way: listed at 42 and 58), `marks` drawn with it, pressed at 50. */
const rig = (marks: ReadonlyArray<(value: number) => Scene.Mark>) => ({
  target: slider({
    spec: (state: Slider) => continuous(state),
    render: (state: Slider) => Effect.succeed(drawnWith(state.value, marks))
  }),
  cases: [{ state: { value: 50 }, scene: drawnWith(50, marks) }]
})

/** `law` alone on a rig, at zoom 0.5, 1 and 2 unless given others. */
const lawOn = (
  driver: Driver,
  law: DragTesting.Law,
  on: ReturnType<typeof rig>,
  zoomLevels: ReadonlyArray<number> = [0.5, 1, 2]
) => Effect.map(feelWith(driver)(on.target, on.cases, { laws: [law], zoomLevels }), ([r]) => r)

/**
 * A bar along the top, as wide as the value: a mark the value moves that the pointer does not hold, so every landing
 * moves a mark half a px and fades in (spec 04 §4.1 item 2), as a Sankey's links do.
 */
const bar = (value: number): Scene.Mark => ({
  _tag: "Rect",
  id: "bar",
  role: "decoration",
  x: 20,
  y: 10,
  width: value,
  height: 10
})

// ── Words ─────────────────────────────────────────────────────────────────────

/** A caption at (20, 80) reading the value to a unit, 7 px a figure: other words at every unit, in one box. */
const caption = (value: number): Scene.Mark => {
  const words = `${Math.round(value)}`
  return {
    _tag: "Text",
    id: "caption",
    role: "label",
    x: 20,
    y: 80,
    lines: [words],
    widths: [7 * words.length],
    font: { family: "sans-serif", size: 12 },
    anchor: "start"
  }
}

describe("glides counts a text whose words the listed renders change", () => {
  /**
   * The caption reads other words at every unit, and each landing's fade crossfades them (morph text.ts): at zoom 1,
   * as the pointer goes 4 px from 46 to 42, the caption reading 50 fades 0.0625, 19.76 px of the 316.23 px diagonal,
   * a copy reading 46 coming in, against the 8.5 px that 1 px a px allows, the knob's and the bar's alone, read off
   * the listed renders' boxes. Those read 42 and 58: the caption fades whole between their anchors, 16 px apart,
   * 19.76 px a px.
   */
  it.effect("small holds on a caption whose words change as the value does, having checked something", () =>
    Effect.map(lawOn(real, "small", rig([bar, caption])), (result) => {
      expect(result?.message).toBeUndefined()
      expect(result?.checked).toBeGreaterThan(0)
    }))

  /**
   * The knob drawn 20 px right once its centre passes 55: at zoom 0.5, as the pointer moves 2 px from 54 to 58, 12 px,
   * against the 4.5 px the knob's and the bar's 1 px a px allows. The caption's words explain a text's fade alone: a
   * rate they raised for every mark, 19.76 px a px, would allow 79.56 px, and let it through.
   */
  it.effect("rejects the knob jumping 20 px where the caption's words change, which they do not explain", () =>
    Effect.map(
      lawOn(
        planted((m, knob) => (m.id === KNOB && m._tag === "Rect" && knob > 55 ? { ...m, x: m.x + 20 } : m)),
        "small",
        rig([bar, caption])
      ),
      (result) => {
        expect(result?.ok).toBe(false)
        expect(result?.message).toBe(
          "small fails on case 0, part knob, zoom 0.5, seed 1: mark knob jumped 12.00 px as the pointer moved 2.00 px"
        )
      }
    ))

  /**
   * The caption gone while its knob's centre is between 52 and 55: at zoom 0.5, as the pointer moves 2 px from 50 to
   * 54, it goes from whole (the landing at 50 shown at once, JOIN_FADES) to gone, a whole fade, the 158.11 px
   * diagonal, against the 79.56 px its words allow.
   */
  it.effect("rejects the caption fading out whole in a step, past what its words allow", () =>
    Effect.map(
      lawOn(
        planted((m, knob) => (m.id === "caption" && knob > 52 && knob < 55 ? gone(m) : m)),
        "small",
        rig([bar, caption])
      ),
      (result) => {
        expect(result?.ok).toBe(false)
        expect(result?.message).toBe(
          "small fails on case 0, part knob, zoom 0.5, seed 1: mark caption jumped 158.11 px as the pointer moved 2.00 px"
        )
      }
    ))
})

// ── Points ────────────────────────────────────────────────────────────────────

/** The real engine with every landing shown whole (the kernel's `fadeIn` off), as the docs' face was measured. */
const whole: Driver = { ...real, start: makeEngine({ ...defaultKernel, fadeIn: false }) }

/**
 * A mouth below the knob, three points: corners at (120, y) and (180, y) and its middle at (150, y'), the corners 3 px
 * up and the middle 3 px down for each unit of the value past 50. At 40 and at 60 it spans y 30 to 90 alike, an arch
 * and a cup; at 50 it is flat at 60.
 */
const mouth = (value: number): Scene.Mark => {
  const k = 3 * (value - 50)
  return {
    _tag: "Path",
    id: "mouth",
    role: "decoration",
    outline: Scene.polyline([{ x: 120, y: 60 - k }, { x: 150, y: 60 + k }, { x: 180, y: 60 - k }])
  }
}

/** The slider between 40 and 60, joined by their weights (the value a weighted mean), the mouth drawn with it. */
const joined = {
  target: slider({
    spec: () =>
      Drag.between<Slider, Slider>([
        Drag.state({ value: 40 }, { guess: knobAt(40) }),
        Drag.state({ value: 60 }, { guess: knobAt(60) })
      ], { join: (_, weighted) => ({ value: Array.reduce(weighted, 0, (sum, [s, w]) => sum + s.value * w) }) }),
    render: (state: Slider) => Effect.succeed(drawnWith(state.value, [mouth]))
  }),
  cases: [{ state: { value: 50 }, scene: drawnWith(50, [mouth]) }]
}

describe("glides reads a mark's move off its outline's points, not its box alone", () => {
  /**
   * The join moves each of the mouth's points 3 px a unit, and its box's top edge as fast, the middle's to 50 and the
   * corners' after; but the listed renders, the arch and the cup, draw it in one box. At zoom 0.5 `small`'s 2.5 px
   * steps, 5 units, move the top edge 7.5 px, against the 5.5 px that 1 px a px allows, the knob's alone. Between the
   * anchors, 10 px apart, the mouth's points move 30 px: 3 px a px.
   */
  it.effect("small holds on a mouth the join moves point by point, whose box the listed renders keep", () =>
    Effect.map(lawOn(whole, "small", joined), (result) => {
      expect(result?.message).toBeUndefined()
      expect(result?.checked).toBeGreaterThan(0)
    }))

  /**
   * The mouth drawn 40 px right once the knob's centre passes 52: at zoom 0.5, as the pointer moves 2.5 px and the knob
   * from 50 to 55, its box's sides move 20 px, past the 15.5 px its points' 3 px a px allows.
   */
  it.effect("rejects the mouth jumping 40 px, past what its points allow", () =>
    Effect.map(
      lawOn(
        planted((m, knob) => (m.id === "mouth" && knob > 52 ? { ...m, transform: [1, 0, 0, 1, 40, 0] } : m), whole),
        "small",
        joined
      ),
      (result) => {
        expect(result?.ok).toBe(false)
        expect(result?.message).toBe(
          "small fails on case 0, part knob, zoom 0.5, seed 1: mark mouth jumped 20.00 px as the pointer moved 2.50 px"
        )
      }
    ))
})

// ── Moves and fades ───────────────────────────────────────────────────────────

/**
 * A veil above the track, 100 × 10 at (20, 30), whole at 42 and faded out by 58, a sixteenth a unit: the listed renders
 * draw it whole and gone.
 */
const veil = (value: number): Scene.Mark => ({
  _tag: "Rect",
  id: "veil",
  role: "decoration",
  x: 20,
  y: 30,
  width: 100,
  height: 10,
  paint: { opacity: Number.clamp((58 - value) / 16, { minimum: 0, maximum: 1 }) }
})

describe("glides holds a mark's move to what the listed renders move, and its fade to what they move or fade", () => {
  /**
   * At zoom 0.5 `small`'s 2 px steps, 4 units, fade the veil 0.25, 39.53 px of the 158.11 px diagonal, against the
   * 79.56 px its whole fade between the anchors, 8 px apart, allows: 19.76 px a px. The knob moves 2 px, against the
   * 4.5 px its 1 px a px allows.
   */
  it.effect("small holds on a veil the value fades, having checked something", () =>
    Effect.map(lawOn(whole, "small", rig([veil])), (result) => {
      expect(result?.message).toBeUndefined()
      expect(result?.checked).toBeGreaterThan(0)
    }))

  /**
   * The knob drawn 20 px right once its centre passes 52: at zoom 0.5, as the pointer moves 2 px from 50 to 54, 12 px,
   * against the 4.5 px the knob's 1 px a px allows. The veil's fade explains a fade alone: a rate it raised for every
   * mark, 19.76 px a px, would allow 79.56 px, and let it through.
   */
  it.effect("rejects the knob jumping 20 px where the veil fades, which explains no move", () =>
    Effect.map(
      lawOn(
        planted((m, knob) => (m.id === KNOB && m._tag === "Rect" && knob > 52 ? { ...m, x: m.x + 20 } : m), whole),
        "small",
        rig([veil])
      ),
      (result) => {
        expect(result?.ok).toBe(false)
        expect(result?.message).toBe(
          "small fails on case 0, part knob, zoom 0.5, seed 1: mark knob jumped 12.00 px as the pointer moved 2.00 px"
        )
      }
    ))
})

// ── Where the state is ────────────────────────────────────────────────────────

/**
 * A side, a 20 × 20 box at (200, 10), whole up to 90 and faded out by 110, a twentieth a unit, as a box's side fades
 * before it goes edge-on: the listed renders, at 42 and 58, both draw it whole.
 */
const side = (value: number): Scene.Mark => ({
  _tag: "Rect",
  id: "side",
  role: "decoration",
  x: 200,
  y: 10,
  width: 20,
  height: 20,
  paint: { opacity: Number.clamp((110 - value) / 20, { minimum: 0, maximum: 1 }) }
})

describe("glides reads its rate where the state is", () => {
  /**
   * `blend` walks out from the press and past the anchors: at zoom 0.5 in 1.49 px steps, 2.99 units, and from 88.81 to
   * 91.79 the side fades 0.09, 14.16 px of the 158.11 px diagonal, against the 3.49 px that the listed renders at 42
   * and 58 allow, which move the knob 1 px a px and fade nothing. Pressed again where the state is, its nudges 8 units
   * either side, 8 px apart, fade the side up to 0.8, 15.81 px a px, which allows 47.7 px a step; at 91.79 they fade it
   * 0.49, which allows 29.4 px.
   */
  it.effect("blend holds on a vary that fades a mark out far from the press, having checked something", () =>
    Effect.map(lawOn(whole, "blend", rig([side])), (result) => {
      expect(result?.message).toBeUndefined()
      expect(result?.checked).toBeGreaterThan(0)
    }))

  /**
   * The side gone while the knob's centre is between 100 and 103: at zoom 0.5, as the pointer moves 1.49 px from 97.76
   * to 100.75, its fade of 0.61 counts 96.76 px of the diagonal, against the 47.7 px its fade where the state is
   * allows.
   */
  it.effect("rejects the side fading out whole in a step, past what its fade where the state is allows", () =>
    Effect.map(
      lawOn(
        planted((m, knob) => (m.id === "side" && knob > 100 && knob < 103 ? gone(m) : m), whole),
        "blend",
        rig([side])
      ),
      (result) => {
        expect(result?.ok).toBe(false)
        expect(result?.message).toBe(
          "blend fails on case 0, part knob, zoom 0.5, seed 1: mark side jumped 96.76 px as the pointer moved 1.49 px"
        )
      }
    ))

  /**
   * The knob drawn 20 px right once its centre passes 100: at zoom 0.5, as the pointer moves 1.49 px from 97.76 to
   * 100.75, 11.49 px, against the 3.49 px that its 1 px a px allows there as at the press. The side's fade there
   * explains a fade alone: a rate it raised for every mark would allow 47.7 px, and let it through.
   */
  it.effect("rejects the knob jumping 20 px where the side fades, which explains no move", () =>
    Effect.map(
      lawOn(
        planted((m, knob) => (m.id === KNOB && m._tag === "Rect" && knob > 100 ? { ...m, x: m.x + 20 } : m), whole),
        "blend",
        rig([side])
      ),
      (result) => {
        expect(result?.ok).toBe(false)
        expect(result?.message).toBe(
          "blend fails on case 0, part knob, zoom 0.5, seed 1: mark knob jumped 11.49 px as the pointer moved 1.49 px"
        )
      }
    ))
})

// ── Where the nudges give no rate ─────────────────────────────────────────────

/**
 * The slider at `value` with its knob fading out from 84, a sixteenth a unit, and not drawn past 100, as a box's side
 * fades and goes edge-on: a nudge past 100 draws no knob, which the pointer cannot find.
 */
const fadingAt = (value: number): Scene.Scene => {
  const scene = sceneAt(value)
  const opacity = Number.clamp((100 - value) / 16, { minimum: 0, maximum: 1 })
  const marks = Array.filter(scene.marks, (m) => m.id !== KNOB || value <= 100)
  return { ...scene, marks: Array.map(marks, (m) => (m.id === KNOB ? { ...m, paint: { ...m.paint, opacity } } : m)) }
}

/** The slider dragged by its value, its knob fading out from 84 and gone past 100, pressed at 50. */
const edge = {
  target: slider({
    spec: (state: Slider) => continuous(state),
    render: (state: Slider) => Effect.succeed(fadingAt(state.value))
  }),
  cases: [{ state: { value: 50 }, scene: fadingAt(50) }]
}

describe("glides reads the state itself with its nudges where they give no rate", () => {
  /**
   * The knob fades a sixteenth a unit from 84: at zoom 0.5, as `blend` walks out from the press in 1.49 px steps, 2.99
   * units, from 82.84 to 85.82 it fades 0.11, 17.99 px of the 158.11 px diagonal, against the 3.49 px the listed
   * renders at 42 and 58 allow. Pressed again where the state is, past 92 a nudge 8 units on draws no knob: the state
   * itself and the nudge 8 units back, 4 px apart, fade it 0.5, 19.76 px a px, which allows 59.5 px a step.
   */
  it.effect("blend holds on a knob that fades out and goes, having checked something", () =>
    Effect.map(lawOn(whole, "blend", edge), (result) => {
      expect(result?.message).toBeUndefined()
      expect(result?.checked).toBeGreaterThan(0)
    }))

  /**
   * The knob gone while its centre is between 94 and 97: at zoom 0.5, as the pointer moves 1.49 px from 91.79 to 94.78,
   * its fade of 0.51 counts 81.12 px of the diagonal, against the 59.5 px that the state itself and its nudge 8 units
   * back allow, fading it 0.5 over 4 px.
   */
  it.effect("rejects the knob gone in a step as it fades", () =>
    Effect.map(
      lawOn(planted((m, knob) => (m.id === KNOB && knob > 94 && knob < 97 ? gone(m) : m), whole), "blend", edge),
      (result) => {
        expect(result?.ok).toBe(false)
        expect(result?.message).toBe(
          "blend fails on case 0, part knob, zoom 0.5, seed 1: mark knob jumped 81.12 px as the pointer moved 1.49 px"
        )
      }
    ))
})

// ── Twins ─────────────────────────────────────────────────────────────────────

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

/** A lever below the track, 10 × 10 at (3 × value − 100, 100): it moves 3 px for each px the knob moves. */
const lever = (value: number): Scene.Mark => ({
  _tag: "Rect",
  id: "lever",
  role: "decoration",
  x: 3 * value - 100,
  y: 100,
  width: 10,
  height: 10
})

describe("jitter holds each mark to 4 px times the larger of 1 and its own rate", () => {
  /**
   * Tremor moves the pointer up to 2 px about each still point, and the knob with it, held under the pointer; the
   * lever moves 3 px for each px the value moves as renders land: at zoom 0.5 up to 5.37 px, past a fixed 4 px. The
   * listed renders, 8 units either side of the press and of each still point, move the lever 24 units over the knob's
   * 8: 3 px a px, which allows it 12 px; the knob's 1 px a px allows it 4 px.
   */
  it.effect("holds on a lever the value moves 3 px a px, having checked something", () =>
    Effect.map(lawOn(real, "jitter", rig([lever])), (result) => {
      expect(result?.message).toBeUndefined()
      expect(result?.checked).toBeGreaterThan(0)
    }))

  /**
   * The knob drawn three times as far across from 50 as the engine draws it: at zoom 0.5, tremor's fourteenth sample
   * moves the pointer 1.62 px across from the first still point (3.24 scene px, from x 41.42 to 38.18), and the engine
   * draws the knob under it, so the plant moves it 4.87 px, past the 4 px its own 1 px a px allows, which the lever's
   * 3 px a px does not raise; the thirteen before move it 3.99 px at most. Before the vary took the grabbed point's
   * offset from where its start draws it (SWITCH_SHOWN, `./drag-feel-epochs.test.ts`), one more render landed before
   * the drag settled at the still point, so tremor began a sample later on other seeded numbers: its first sample moved
   * the pointer 1.95 px (to 45.32) and the plant 5.84 px.
   */
  it.effect("rejects the knob's tremor tripled, past what its own rate allows", () =>
    Effect.map(
      lawOn(
        planted((m, knob) => (m.id === KNOB && m._tag === "Rect" ? { ...m, x: m.x + 2 * (knob - 50) } : m)),
        "jitter",
        rig([lever])
      ),
      (result) => {
        expect(result?.ok).toBe(false)
        expect(result?.message).toBe(
          "jitter fails on case 0, part knob, zoom 0.5, seed 1: tremor moved mark knob 4.87 px, past the 4.00 px its " +
            "rate allows"
        )
      }
    ))
})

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

/** The docs character as its board starts it (`apps/docs/examples`), its face in the oops mood. */
const oops: State = withMood({
  ...start({ x: 0, y: 0, width: 400, height: 320 }),
  at: { x: 200, y: 160 },
  body: { ...BODY, radius: 80 }
}, "oops")

/** A page's drags over the character that leave every part but its face still. */
const onlyFace: Diagram.Override<State> = (generated, _model, part) =>
  part.id === "face" ? generated.all : Drag.closest([])

/** Where `b` lies on an axis drawn so that its ends lie three times as far from `a`'s ends as they do. */
const thrice = (a0: number, a1: number, b0: number, b1: number) => (v: number): number => {
  const [lo, hi] = [3 * b0 - 2 * a0, 3 * b1 - 2 * a1]
  return lo + (v - b0) * (b1 > b0 ? (hi - lo) / (b1 - b0) : 1)
}

/** A path drawn so that each edge of its box lies three times as far from where `from`'s does: its points stretched. */
const tripled = (from: Scene.Mark, m: Scene.Mark): Scene.Mark => {
  if (m._tag !== "Path") return m
  const [a, b] = [Scene.bounds([from]), Scene.bounds([m])]
  const x = thrice(a.x, a.x + a.width, b.x, b.x + b.width)
  const y = thrice(a.y, a.y + a.height, b.y, b.y + b.height)
  const contours = Array.map(m.outline.contours, (c) => ({
    ...c,
    points: Array.map(c.points, (v, i) => (i % 2 === 0 ? x(v) : y(v)))
  }))
  return { ...m, outline: { ...m.outline, contours } }
}

/** The mouth a scene draws, if it draws one. */
const mouthIn = (scene: Scene.Scene): Option.Option<Scene.Mark> =>
  Array.findFirst(scene.marks, (m) => m.id === "ch-mouth")

/**
 * The real engine with the mouth's tremor tripled: each edge of its box drawn three times as far from where the engine
 * drew it when the pointer last rested (a sample at the point the one before it was at), so a pointer at rest shows it
 * as the engine does. Planted on `latest` alone, which the suite reads.
 */
const mouthTripled: Driver = {
  ...real,
  start: (target, options) =>
    Effect.map(real.start(target, options), (session) => {
      let rested = mouthIn(options.scene)
      let last: Drag.Preview<unknown> | undefined
      const plant = <A>(p: Drag.Preview<A>): Drag.Preview<A> => {
        const still = last !== undefined && p.pointerSeq !== last.pointerSeq && p.pointer.x === last.pointer.x &&
          p.pointer.y === last.pointer.y
        if (still) rested = mouthIn(p.scene)
        last = p
        return Option.match(rested, {
          onNone: () => p,
          onSome: (was) => ({
            ...p,
            scene: { ...p.scene, marks: Array.map(p.scene.marks, (m) => (m.id === "ch-mouth" ? tripled(was, m) : m)) }
          })
        })
      }
      return { ...session, latest: Effect.map(session.latest, plant) }
    })
}

describe("jitter holds the docs face's mouth to its own rate", () => {
  /**
   * The face's join moves the mouth 2.26 px a px of the pointer: from the oops face to the happy one, whose anchors lie
   * 8.56 px apart at zoom 1, its box moves 8.56 px and its outline's points 19.36 px; so tremor may move it 9.05 px.
   * Tripled, at zoom 1 it moves 10.04 px where the engine moves it 3.35 px: past the 9.05 px. At zoom 0.5 the engine
   * moves it 1.99 px at most, 5.97 px tripled.
   */
  it.effect("rejects the mouth's tremor tripled, past the 9.05 px its rate allows", () =>
    Effect.gen(function*() {
      const { scene } = yield* Diagram.drawTotal(Character, oops)
      const face = Diagram.dragTarget(Character, { drag: onlyFace })
      const [result] = yield* feelWith(mouthTripled)(face, [{ state: oops, scene }], { laws: ["jitter"] })
      expect(result?.ok).toBe(false)
      expect(result?.message).toBe(
        "jitter fails on case 0, part layers/face, zoom 1, seed 1: tremor moved mark ch-mouth 10.04 px, past the " +
          "9.05 px its rate allows"
      )
    }).pipe(Effect.provide(Text.layerBuiltin)))
})
