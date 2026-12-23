/**
 * What a drag counts as a change one sees: a scene drawn after another looks the same only where no mark's box, corner
 * or path point moves half a screen px, no text says other words, and no paint moves half a screen px as `still` counts
 * it (spec 04 §4.1 law 2): OKLab as `between` mixes colours, its lightness as okhsl's toe reads it, a whole change
 * (black to white) the diagonal of the scene pressed on, 316.23 px on the slider. A continuous drag drawn back where
 * nothing seen differs from its start lands nothing (spec 04 §4.1 law 13, `back.test.ts`); one drawn back where only a
 * colour, a text or a path's point differs lands its state, though no box moved half a px: a hue knob tinting a
 * swatch, a number scrubbed, a curve bent inside its box. And a render landing at rest that changes only what one sees
 * fades in, as one that moves a box half a px does (`fade.test.ts`); one that changes nothing seen is shown at once.
 *
 * On the slider (`slider.ts`) dragged by its `vary` from 50, out to 60 and back: the knob's box moves with the value,
 * under half a px back at 50.4 or nearer, which by itself lands nothing. Beside it, one more mark follows the value
 * steeply:
 * - a swatch filled `oklch(0.6 0.15 h)`, its hue h 300° a px of value: back at 50.4 it is 120° round, ΔE 2 · 0.15 ·
 *   sin 60° = 0.26 from the start's;
 * - a swatch filled `oklab(L 0 0)`, L 0.6 at 50 and 0.1 more a px: back at 50.01, L 0.001 more, which the toe reads
 *   as 0.00115, 0.36 px, under half a px; at 50.02, 0.73 px, over it;
 * - a swatch filled by a palette's token, `warm` (#ff0000) at the start and another past 50.2: `also` (#ff0000 too),
 *   the same; `cool` (#0000ff), ΔE 0.54 (OKLab red 0.628 0.225 0.126, blue 0.452 −0.032 −0.312); `night`, red in the
 *   light palette and blue in the dark;
 * - a readout of the value to one place, its width fixed (tabular digits): at 50.04 it says 50.0 as at the start; at
 *   50.4, 50.4;
 * - a curve from (100, 80) down to its bend at (m, 95) and back up to (200, 80), each run straight, so its box is
 *   fixed: m 150 at the start and 100 px a px of value, the bend moving 0.4 px back at 50.004 and 0.6 px at 50.006;
 *   at zoom 2 (`Camera.make({ zoom })`), 0.4 scene px is 0.8 screen px.
 *
 * A landing is read as `fade.test.ts` reads one: the slider between a stop just past 150 and one at 250, pressed on the
 * knob at 150 (its box's left at 145) and moved 3 px down, the stop's render held back till then; each mark beside the
 * knob follows the value from 150 as it does from 50 above. At 150.3 the knob moves 0.3 px, the hue 90° (ΔE 2 · 0.15 ·
 * sin 45° = 0.21), the readout from 150.0 to 150.3 and the bend 30 px: each fades in, the knob's box from 145. At
 * 150.01 the lightness moves 0.36 px: shown at once; at 150.02, 0.73 px: faded in. So does each landing, at 150.3,
 * that a box as drawn misses: a picture (20 × 20, at (220, 40)) turned upside down about its middle, its box where it
 * was and every corner 20 px away; a round corner drawn twice as large, a 10 × 10 box's radius 2 drawn through a map
 * that doubles it (its box and corners as the 20 × 20 box's of radius 2 it becomes, its corner 4 px against 2); and a
 * swatch's opacity from 1 to 0.9 on a render whose own scene is 0 × 0, a tenth of a whole fade, the 316.23 px of the
 * scene pressed on (31.62 px), not of the render's.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Camera from "effect-diagram/Camera"
import * as Drag from "effect-diagram/Drag"
import * as Scene from "effect-diagram/Scene"
import * as Array from "effect/Array"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Stream from "effect/Stream"
import { coloursOf, repaint } from "../../../drag/src/internal/drag/feel/space.ts"
import { seenMove, unseen } from "../../../drag/src/internal/drag/seen.ts"
import { isRect } from "../tags.ts"
import { along, continuous, KNOB, pressAt, sample, sceneAt, type Slider, slider, stops } from "./slider.ts"

/** A value to six places. */
const valueOf = (s: Slider) => Number.round(s.value, 6)

/** The slider at `value` with `mark`'s drawing of it beside the knob. */
const beside = (mark: (value: number) => Scene.Mark) => (value: number): Scene.Scene => {
  const s = sceneAt(value)
  return { ...s, marks: [...s.marks, mark(value)] }
}

/**
 * The slider dragged by its value, each state drawn by `draw`: pressed at 50 at `zoom` (1 unless given), out 10 screen
 * px and back to `to` on the track, dropped.
 */
const droppedAt = (draw: (value: number) => Scene.Scene, to: number, zoom = 1) =>
  Effect.gen(function*() {
    const target = slider({ spec: (state) => continuous(state), render: (state) => Effect.succeed(draw(state.value)) })
    const at = { x: 50 * zoom, y: 50 * zoom }
    const s = yield* Drag.start(target, { ...pressAt(50, { at }), scene: draw(50), camera: Camera.make({ zoom }) })
    yield* along(s, [at.x + 10, to * zoom], 1, at.y)
    return Option.map(yield* s.drop, valueOf)
  })

/** A 20 × 20 swatch right of the knob's track, filled `fill`. */
const swatch = (fill: string): Scene.Mark => ({
  _tag: "Rect",
  id: "swatch",
  role: "node",
  x: 220,
  y: 40,
  width: 20,
  height: 20,
  paint: { fill }
})

/** The palette the token rows draw with: `night` red only in the light palette. */
const PALETTE: Scene.Scene["palette"] = {
  warm: { light: "#ff0000" },
  also: { light: "#ff0000" },
  cool: { light: "#0000ff" },
  night: { light: "#ff0000", dark: "#0000ff" }
}

/** The swatch's hue 300° a px of value from `from`'s. */
const hued = (from: number) => beside((value) => swatch(`oklch(0.6 0.15 ${(value - from) * 300})`))

/** The swatch's lightness 0.6 at `from`, 0.1 more a px. */
const lit = (from: number) => beside((value) => swatch(`oklab(${0.6 + (value - from) * 0.1} 0 0)`))

/** The swatch filled `warm`, and `past` from 50.2 on. */
const tokened = (past: string) => (value: number): Scene.Scene => ({
  ...beside(() => swatch(value < 50.2 ? "warm" : past))(value),
  palette: PALETTE
})

/** The value to one place, right-aligned at (290, 30), its width fixed. */
const readout = (value: number): Scene.Mark => ({
  _tag: "Text",
  id: "readout",
  role: "label",
  x: 290,
  y: 30,
  lines: [value.toFixed(1)],
  widths: [24],
  font: { family: "sans-serif", size: 12 },
  anchor: "end"
})

/** A straight run from (x0, y0) to (x1, y1) as a cubic segment: its handles at the thirds, then its end. */
const straight = (x0: number, y0: number, x1: number, y1: number): ReadonlyArray<number> => [
  x0 + (x1 - x0) / 3,
  y0 + (y1 - y0) / 3,
  x0 + (2 * (x1 - x0)) / 3,
  y0 + (2 * (y1 - y0)) / 3,
  x1,
  y1
]

/** From (100, 80) down to the bend at (150 + 100 (value − from), 95) and back up to (200, 80). */
const curve = (from: number) => (value: number): Scene.Mark => {
  const m = 150 + (value - from) * 100
  return {
    _tag: "Path",
    id: "curve",
    role: "edge",
    outline: {
      fillRule: "nonzero",
      contours: [{ closed: false, points: [100, 80, ...straight(100, 80, m, 95), ...straight(m, 95, 200, 80)] }]
    }
  }
}

describe("Drag session: a continuous drag back at the start counts what one sees", () => {
  it.effect("lands a swatch's fill turned a clearly different colour", () =>
    Effect.gen(function*() {
      expect(yield* droppedAt(hued(50), 50.4)).toEqual(Option.some(50.4))
    }))

  it.effect("lands a fill whose colour moves half a screen px of a whole fade, not one nearer", () =>
    Effect.gen(function*() {
      expect([yield* droppedAt(lit(50), 50.01), yield* droppedAt(lit(50), 50.02)]).toEqual([
        Option.none(),
        Option.some(50.02)
      ])
    }))

  it.effect("reads a token through the palette, the dark one too", () =>
    Effect.gen(function*() {
      expect([
        yield* droppedAt(tokened("also"), 50.4),
        yield* droppedAt(tokened("cool"), 50.4),
        yield* droppedAt(tokened("night"), 50.4)
      ]).toEqual([Option.none(), Option.some(50.4), Option.some(50.4)])
    }))

  it.effect("lands a text that says other words, its box unmoved", () =>
    Effect.gen(function*() {
      const scrubbed = beside(readout)
      expect([yield* droppedAt(scrubbed, 50.04), yield* droppedAt(scrubbed, 50.4)]).toEqual([
        Option.none(),
        Option.some(50.4)
      ])
    }))

  it.effect("lands a path whose point moves half a screen px inside its box, at every zoom", () =>
    Effect.gen(function*() {
      const bent = beside(curve(50))
      expect([
        yield* droppedAt(bent, 50.004),
        yield* droppedAt(bent, 50.006),
        yield* droppedAt(bent, 50.004, 2)
      ]).toEqual([Option.none(), Option.some(50.006), Option.some(50.004)])
    }))
})

/** A 20 × 20 picture at (220, 40), turned upside down about its middle (230, 50) where `turned`. */
const picture = (turned: boolean): Scene.Mark => ({
  _tag: "Image",
  id: "picture",
  role: "node",
  x: 220,
  y: 40,
  width: 20,
  height: 20,
  href: "asset:arrow",
  ...(turned ? { transform: [-1, 0, 0, -1, 460, 100] as const } : {})
})

/** A map that doubles every length about (220, 40): x' = 2x − 220, y' = 2y − 40. */
const DOUBLED: Scene.Matrix = [2, 0, 0, 2, -220, -40]

/** A `size` × `size` box at (220, 40), its corners round by 2, drawn through `transform`. */
const rounded = (size: number, transform: Scene.Matrix | undefined): Scene.Mark => ({
  _tag: "Rect",
  id: "rounded",
  role: "node",
  x: 220,
  y: 40,
  width: size,
  height: size,
  radius: 2,
  ...(transform === undefined ? {} : { transform })
})

/** The slider with a swatch beside it, its opacity 0.9 past 150 on a render whose own scene is 0 × 0. */
const shrunk = (value: number): Scene.Scene => {
  const s = beside(() => ({ ...swatch("#808080"), paint: { fill: "#808080", opacity: value > 150 ? 0.9 : 1 } }))(value)
  return value > 150 ? { ...s, width: 0, height: 0 } : s
}

/** The left edge of the knob's box on a preview, to a millionth of a px. */
const knobOf = (p: Drag.Preview<Slider>) =>
  Option.getOrUndefined(Option.map(
    Array.findFirst(p.scene.marks, (mark) => mark.part === KNOB),
    (mark) => (isRect(mark) ? Number.round(mark.x, 6) : undefined)
  ))

/**
 * The knob's box when the stop at `stop` lands, and once the pointer has rested past `admitMs` (eight samples, 128
 * ms): the slider between that stop and 250, each drawn by `draw`, pressed on the knob at 150 and moved 3 px down, the
 * stop's render held back till then.
 */
const landing = (draw: (value: number) => Scene.Scene, stop: number) =>
  Effect.gen(function*() {
    const gate = yield* Deferred.make<void>()
    const target = slider({
      spec: () => stops([stop, 250]),
      render: (state) => Effect.as(state.value === stop ? Deferred.await(gate) : Effect.void, draw(state.value))
    })
    const s = yield* Drag.start(target, { ...pressAt(150), scene: draw(150) })
    const below = (seq: number) =>
      Effect.andThen(
        s.move(sample(150, seq, 53)),
        Stream.runHead(Stream.filter(s.previews, (p) => p.pointerSeq >= seq))
      )
    yield* below(1)
    yield* Deferred.succeed(gate, undefined)
    yield* s.awaitSettled
    const landed = knobOf(yield* s.latest)
    for (let seq = 2; seq <= 9; seq++) yield* below(seq)
    return [landed, knobOf(yield* s.latest)]
  })

describe("Drag session: a render landing at rest counts what one sees", () => {
  it.effect("fades in a colour, a text or a path's point that changes, the knob's box moving 0.3 px", () =>
    Effect.gen(function*() {
      expect([
        yield* landing(hued(150), 150.3),
        yield* landing(beside(readout), 150.3),
        yield* landing(beside(curve(150)), 150.3)
      ]).toEqual(Array.replicate([145, 145.3], 3))
    }))

  it.effect("shows at once a colour that moves under half a screen px of a whole fade, and fades in one past it", () =>
    Effect.gen(function*() {
      expect([yield* landing(lit(150), 150.01), yield* landing(lit(150), 150.02)]).toEqual([
        [145.01, 145.01],
        [145, 145.02]
      ])
    }))

  it.effect("fades in a turn, a round corner through a map, and a fade on a render drawn on no scene's size", () =>
    Effect.gen(function*() {
      expect([
        yield* landing(beside((value) => picture(value > 150)), 150.3),
        yield* landing(beside((value) => (value > 150 ? rounded(20, undefined) : rounded(10, DOUBLED))), 150.3),
        yield* landing(shrunk, 150.3)
      ]).toEqual(Array.replicate([145, 145.3], 3))
    }))
})

describe("Drag's measure of a change: a colour's lightness as one sees it", () => {
  /** A 10 × 10 box stroked `stroke`, on a scene whose whole fade is counted as 100 px. */
  const stroked = (stroke: string): Scene.Scene => ({
    ...Scene.empty(100, 100),
    marks: [{ _tag: "Rect", id: "box", role: "node", x: 0, y: 0, width: 10, height: 10, paint: { stroke } }]
  })

  it("counts a stroke's step out of black, #020101 to #000000, by okhsl's toe: 1.94 px of a 100 px fade, not 7.28", () => {
    // #020101 is OKLab L 0.07245, a 0.00628, b 0.00214, 0.0728 from black; okhsl's toe reads L as 0.01825, so it is
    // 0.0194 from black, a whole change (black to white) being 1.
    expect(seenMove(stroked("#020101"), stroked("#000000"), 1, 100, true)).toBeCloseTo(1.94, 2)
  })
})

/**
 * A 10 × 10 box on a 300 × 100 scene, its whole fade 316.23 px, filled `fill` (none where not given) at `opacity`:
 * `night` red in the light palette and blue in the dark, `ember` red in both.
 */
const boxed = (fill: string | undefined, opacity = 1): Scene.Scene => ({
  ...Scene.empty(300, 100),
  palette: { night: { light: "#ff0000", dark: "#0000ff" }, ember: { light: "#ff0000", dark: "#ff0000" } },
  marks: [{
    _tag: "Rect",
    id: "box",
    role: "node",
    x: 10,
    y: 10,
    width: 10,
    height: 10,
    paint: { ...(fill === undefined ? {} : { fill }), opacity }
  }]
})

/** A whole fade on `boxed`'s scene: its diagonal. */
const WHOLE = Math.hypot(300, 100)

/**
 * The inks a text and an icon naming no fill are drawn in: `text` black in the light palette and white in the dark,
 * `text2` grey (#808080) in both.
 */
const INKS: Scene.Scene["palette"] = { text: { light: "#000000", dark: "#ffffff" }, text2: { light: "#808080" } }

/**
 * A text (one line, 24 px wide, at (10, 20)) or a 16 px icon (at (10, 10)) on `boxed`'s 300 × 100 scene, filled `fill`
 * (none named where not given), on `palette` (no token unless given).
 */
const inked = (tag: "Text" | "Icon", fill: string | undefined, palette: Scene.Scene["palette"] = {}): Scene.Scene => {
  const paint = fill === undefined ? {} : { paint: { fill } }
  const font = { family: "sans-serif", size: 12 }
  const mark: Scene.Mark = tag === "Text"
    ? {
      _tag: "Text",
      id: "ink",
      role: "label",
      x: 10,
      y: 20,
      lines: ["ink"],
      widths: [24],
      font,
      anchor: "start",
      ...paint
    }
    : { _tag: "Icon", id: "ink", role: "label", x: 10, y: 10, size: 16, name: "star", ...paint }
  return { ...Scene.empty(300, 100), palette, marks: [mark] }
}

describe("Drag's measure of a change and still's agree", () => {
  // `still` lets a frame move a mark its fade's pace over the frame's time, the pointer's travel and half a px: shown
  // at once with the pointer still, half a px. What the engine shows at once or lands nothing for (`unseen`) is what
  // still's reading of a repaint (`repaint`) puts under half a px, each counting a whole change as a whole fade.
  const mostRepainted = (from: Scene.Scene, to: Scene.Scene) => {
    const after = coloursOf(to)
    return Number.ReducerMax.combineAll(
      Array.flatMap([...coloursOf(from)], ([id, colour]) => {
        const now = after.get(id)
        return now === undefined ? [] : [repaint(colour, now) * WHOLE]
      })
    )
  }
  const both = (from: Scene.Scene, to: Scene.Scene) =>
    [
      unseen(from, to, 1, WHOLE),
      Number.round(mostRepainted(from, to), 1)
    ] as const

  it("reads a colour's change alike, what the engine counts unseen still accepts at once, and no more", () => {
    expect([
      // The first step out of black, #020101 (OKLab L 0.07245) to #000000: 0.0194 by okhsl's toe, 6.14 px.
      both(boxed("#020101"), boxed("#000000")),
      // L 0.6 to 0.601: the toe's 0.00115, 0.36 px.
      both(boxed("oklab(0.6 0 0)"), boxed("oklab(0.601 0 0)")),
      // Black to clear, its alpha 1 to 0: a whole change.
      both(boxed("#000000"), boxed("rgba(0, 0, 0, 0)")),
      // No fill to red: a paint one drawing lacks, read as clear, red's alpha from 0 to 1: a whole change.
      both(boxed(undefined), boxed("#ff0000")),
      // No fill to red at alpha 0.001: read as clear, its alpha 0.001 apart and its colour by it, 0.32 px.
      both(boxed(undefined), boxed("rgba(255, 0, 0, 0.001)")),
      // Red to red in the light palette, blue to red in the dark: OKLab 0.452 −0.032 −0.312 to 0.628 0.225 0.126, the
      // toe's lightness 0.367 to 0.568, 0.546 apart, 172.66 px.
      both(boxed("night"), boxed("ember")),
      // Black to white, the box at half opacity: a whole change, by half the mark showing.
      both(boxed("#000000", 0.5), boxed("#ffffff", 0.5))
    ]).toEqual([
      [false, 6.1],
      [true, 0.4],
      [false, 316.2],
      [false, 316.2],
      [true, 0.3],
      [false, 172.7],
      [false, 158.1]
    ])
  })

  // A text that names no fill is drawn in its palette's `text`, an icon in its `text2`, either in black where the
  // palette lacks the token (the writers' `describeMark`), and `between` mixes it so (morph's INK_SNAPS): its ink, not
  // clear. A fill of `none` draws nothing: clear, as `between` mixes it, for any mark.
  it("reads a text's or an icon's fill it names none of as its ink, and a fill of none as clear, alike", () => {
    expect([
      // A text naming no fill on a palette with no `text`: black, as filled black, nothing moves.
      both(inked("Text", undefined), inked("Text", "#000000")),
      // On INKS: `text`, as filled `text`, black to black in the light palette and white to white in the dark.
      both(inked("Text", undefined, INKS), inked("Text", "text", INKS)),
      // An icon naming no fill on INKS: `text2`, as filled `text2`, #808080 in both palettes.
      both(inked("Icon", undefined, INKS), inked("Icon", "text2", INKS)),
      // A text filled `none` to one naming none: clear to its ink, black, alpha 0 to 1: a whole change.
      both(inked("Text", "none"), inked("Text", undefined)),
      // A box filled `none` to red: clear to red, alpha 0 to 1: a whole change.
      both(boxed("none"), boxed("#ff0000")),
      // `none` to red at alpha 0.001: clear, as from no fill, 0.001 of a whole change, 0.32 px.
      both(boxed("none"), boxed("rgba(255, 0, 0, 0.001)")),
      // No fill to `none`: clear to clear, nothing moves.
      both(boxed(undefined), boxed("none"))
    ]).toEqual([[true, 0], [true, 0], [true, 0], [false, 316.2], [false, 316.2], [true, 0.3], [true, 0]])
  })
})
