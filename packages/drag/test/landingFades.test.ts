/**
 * How a render that lands is faded in, mark by mark, each case cut down to the slider (`slider.ts`) or to a blend of two scenes: the
 * smallest that shows it, its answer worked by hand. Each was a fault once:
 *
 * - TEXT_SNAPS (law 2, `still`): a label whose words change between two states, as a card's meta does on a Kanban
 *   whose cards are keyed by place. Fixed in morph: `Morph.between` crossfades the two in the box they mix to.
 * - PAINT_SNAPS (law 2, `still`): a fill or a stroke one state draws and the other lacks, as Gantt's bars take a
 *   stroke, GitGraph's dots drop a fill and Pie's swatches a stroke, blended by a landing's fade. Fixed in morph: a
 *   paint one state lacks mixes with clear by the weights. `still` failed on the three still, at the fade's first
 *   frame, which draws the stroke at 0.069 where the frame before draws none: the law read a paint one drawing lacks as
 *   a whole change at any alpha (`FAINT_WHOLE`), the measure's. Fixed by m2-drag: both measures read a paint that
 *   draws nothing (none named, or `none`) as clear (`./seen.test.ts`).
 * - INK_SNAPS (law 2, `still`): a text's or an icon's fill one state names and the other lacks, which PAINT_SNAPS's
 *   fix left to the heavier side's turn. Fixed in morph: such a fill mixes by the weights with the ink the mark draws
 *   where it names none (its palette's `text`, an icon's `text2`, black where the palette lacks it), and a fill of
 *   `none` with clear. Both measures read it so (m2-drag, `./seen.test.ts`): a text's or an icon's fill it names none
 *   of as its ink there, not clear, and a fill of `none` as clear.
 * - ALPHA_ROUNDS (law 2, `still`): a blend's alpha written to three places, so a whole fade's frames at 120 Hz step
 *   0.070 and 0.069 by turns for 1/14.4: with PAINT_SNAPS fixed, Mindmap's nodes/X takes its stroke so, 95.83 px in a
 *   frame for 95.80 allowed. The scene's Color writer (`written`), which morph's mixes write through. Fixed: a blend's
 *   alpha is written to four places.
 */
import * as Drag from "@effect-diagram/drag/Drag"
import * as Morph from "@effect-diagram/morph/Morph"
import * as Color from "@effect-diagram/scene/Color"
import * as Scene from "@effect-diagram/scene/Scene"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import { boxOf, KNOB, knobAt, moveTo, pressAt, sceneAt, type Slider, slider } from "./slider.ts"

describe("TEXT_SNAPS: a landing's fade mixes a label whose words change", () => {
  const font = { family: "sans-serif", size: 12 }
  /** The slider with a caption at (20, 80), its words at 150 only: 120 px of them, none at 50. */
  const captioned = (value: number): Scene.Scene => {
    const scene = sceneAt(value)
    const lines = value === 150 ? ["the far right stop"] : [""]
    const caption: Scene.Mark = {
      _tag: "Text",
      id: "caption",
      role: "label",
      x: 20,
      y: 80,
      lines,
      widths: [value === 150 ? 120 : 0],
      font,
      anchor: "start"
    }
    return { ...scene, marks: [...scene.marks, caption] }
  }
  /**
   * Pressed at 50 and moved onto the stop at 150, whose render is held back till the pointer rests there; then it lands
   * and fades in over `admitMs` (120 ms), 2/15 a 16 ms sample (`fade.test.ts`). Law 2 lets a mark move, at rest, the
   * scene's diagonal per `admitMs`: sqrt(300² + 100²) = 316.23 px, so 316.23 × 16 / 120 + 0.5 = 42.66 px a sample. The
   * caption's right edge goes from 20 to 140: mixed with the fade it moves 16 px a sample (120 × 2/15), well within.
   * The fade mixes the two scenes by `Morph.between` (view.ts `framedOf`), which draws both captions in the box the
   * two mix to (morph text.ts), their opacities crossing. It took the words, widths, font and anchor whole from the
   * heavier side, so the caption stayed empty till the fade passed 0.5, then was 120 px at once.
   */
  it.effect(
    "a landing's fade crossfades a caption whose words change in the box its two mix to: its right edge moves 16 px a sample at rest, within still's 42.66, and ends at 140",
    () =>
      Effect.gen(function*() {
        const gate = yield* Deferred.make<void>()
        const target = slider({
          spec: () =>
            Drag.closest(Array.map([50, 150], (value) => Drag.state<Slider>({ value }, { guess: knobAt(value) }))),
          render: (state) => Effect.as(state.value === 150 ? Deferred.await(gate) : Effect.void, captioned(state.value))
        })
        const s = yield* Drag.start(target, { ...pressAt(50), scene: captioned(50) })
        yield* s.move(Drag.sample({ x: 150, y: 50 }, 1, 16))
        yield* Deferred.succeed(gate, undefined)
        yield* s.awaitSettled
        const right = (p: Drag.Preview<Slider>) => {
          const b = boxOf(p, "caption")
          return b === undefined ? NaN : b.x + b.width
        }
        const edges = [right(yield* s.latest)]
        for (let seq = 2; seq <= 9; seq++) edges.push(right(yield* moveTo(s, 150, 50, seq)))
        const steps = Array.map(Array.zip(edges, Array.drop(edges, 1)), ([a, b]) => Math.abs(b - a))
        expect(edges[edges.length - 1]).toBe(140)
        // No step past the bound: none of 120 px at once.
        expect(Array.filter(steps, (step) => step > 42.66)).toEqual([])
      })
  )
})

describe("PAINT_SNAPS: a fill or a stroke one state lacks fades in and out by weight", () => {
  /** The slider at `value`, its knob stroked with `stroke` where given, none where not; a palette with one token. */
  const stroked = (value: number, stroke: string | undefined): Scene.Scene => {
    const scene = sceneAt(value)
    return {
      ...scene,
      palette: { accentLine: { light: "#2255cc", dark: "#88aaff" } },
      marks: Array.map(scene.marks, (m) => (stroke === undefined ? m : { ...m, paint: { stroke } }))
    }
  }
  /** The alpha of the knob's stroke blended at `t`, light and dark, to a hundredth; none where it draws none. */
  const alphasAt = (from: Scene.Scene, to: Scene.Scene, t: number) => {
    const blended = Morph.between(from, to, t)
    const stroke = Array.findFirst(blended.marks, (m) => m.id === KNOB).pipe(
      Option.flatMap((m) => Option.fromUndefinedOr(m.paint?.stroke))
    )
    const alpha = (colour: string) =>
      Option.getOrUndefined(Option.map(Color.toOklab(colour), (c) => Number.round(c[3], 2)))
    return Option.getOrUndefined(Option.map(stroke, (v) => {
      const swatch = blended.palette[v]
      return swatch === undefined ? [alpha(v)] : [alpha(swatch.light), alpha(swatch.dark ?? swatch.light)]
    }))
  }
  /**
   * The knob stroked at 50 and not at 150, blended at 0.25, 0.49, 0.51 and 0.75, as a landing's fade mixes the scene on
   * screen with the render landed (`Morph.between`, view.ts). A stroke one state lacks is clear there (the SVG writer
   * draws none), so premultiplied OKLab mixes the stroke with clear: at 1 - t of its alpha, 0.75, 0.51, 0.49 and 0.25,
   * a written colour's and a palette token's alike, light and dark (spec 02 §3.3: no dark fringe mixing with
   * `transparent`). Law 2 counts a whole change of a stroke, opaque to clear, as the scene's diagonal (spec 04 §4.1): a
   * fade of 2/15 a sample moves it 2/15 of that, as it moves the knob's box. The blend took the heavier side's stroke
   * (morph blend.ts paintOf's `colour`: `tokenMix` answers none where a value is absent, and the heavier side's
   * stands): opaque till 0.5, then none, a whole change in one frame, as Gantt, GitGraph and Pie show at rest.
   */
  it.effect(
    "a stroke one state lacks fades with the weights, a written colour's and a token's, light and dark: at 0.25, 0.49, 0.51 and 0.75 its alpha is 0.75, 0.51, 0.49 and 0.25 (morph blend.ts paintOf; m2-diagnose, M2)",
    () =>
      Effect.sync(() => {
        const ts = [0.25, 0.49, 0.51, 0.75]
        const written = Array.map(ts, (t) => alphasAt(stroked(50, "#d03030"), stroked(150, undefined), t))
        const token = Array.map(ts, (t) => alphasAt(stroked(50, "accentLine"), stroked(150, undefined), t))
        expect({ written, token }).toEqual({
          written: [[0.75], [0.51], [0.49], [0.25]],
          token: [[0.75, 0.75], [0.51, 0.51], [0.49, 0.49], [0.25, 0.25]]
        })
      })
  )
})

describe("INK_SNAPS: a text's or an icon's fill one state lacks mixes by weight with the ink it draws there", () => {
  /**
   * A label, an icon and a note on a 200 × 100 board under `palette`, each filled white (`filled`), or else the label
   * and the icon naming no fill and the note `none`.
   */
  const board = (filled: boolean, palette: Scene.Scene["palette"]): Scene.Scene => {
    const fill = filled ? { paint: { fill: "#ffffff" } } : {}
    const font = { family: "Geist", size: 14 }
    return {
      ...Scene.empty(200, 100),
      palette,
      marks: [
        {
          _tag: "Text",
          id: "label",
          role: "label",
          x: 20,
          y: 30,
          lines: ["a"],
          widths: [8],
          font,
          anchor: "start",
          ...fill
        },
        { _tag: "Icon", id: "icon", role: "label", x: 100, y: 20, size: 16, name: "check", ...fill },
        {
          _tag: "Text",
          id: "note",
          role: "label",
          x: 20,
          y: 70,
          lines: ["b"],
          widths: [8],
          font,
          anchor: "start",
          paint: { fill: filled ? "#ffffff" : "none" }
        }
      ]
    }
  }
  /** Each mark's fill blended at `t`: a token's light and dark colours, a written colour itself; the note's alpha. */
  const fillsAt = (palette: Scene.Scene["palette"], t: number) => {
    const blended = Morph.between(board(true, palette), board(false, palette), t)
    const fillOf = (id: string) =>
      Option.getOrUndefined(
        Option.flatMap(Array.findFirst(blended.marks, (m) => m.id === id), (m) => Option.fromUndefinedOr(m.paint?.fill))
      )
    const colours = (v: string | undefined) => {
      const swatch = v === undefined ? undefined : blended.palette[v]
      return swatch === undefined ? [v] : [swatch.light, swatch.dark ?? swatch.light]
    }
    const note = fillOf("note")
    const alpha = note === undefined
      ? undefined
      : Option.getOrUndefined(Option.map(Color.toOklab(note), (c) => Number.round(c[3], 2)))
    return { label: colours(fillOf("label")), icon: colours(fillOf("icon")), alpha }
  }
  /**
   * The three blended from white at 0.25, 0.49, 0.51 and 0.75, as a landing's fade mixes the scene on screen with the
   * render landed (`Morph.between`). A text that names no fill is drawn in its palette's `text`, an icon in its
   * `text2`, and either in black where the palette has no such token (the SVG writer's `attrs`, `describeMark`): so
   * the fill mixes white with that ink by the weights, in OKLab (spec 02 §3.3). Here `text` is black, white in the
   * dark, and `text2` black in both: white at 1 - t and black at t give the lightness 1 - t, which sRGB writes as
   * #aeaeae, #666666, #606060 and #222222 (173.74, 101.92, 96.27 and 33.53 of 255), the label's dark white throughout
   * and the icon's dark as its light. A note that names `none` draws nothing, so it fades with clear, as a stroke one
   * state lacks does (PAINT_SNAPS): at 1 - t of its alpha, 0.75, 0.51, 0.49 and 0.25. With no palette, the label's ink
   * is black written out. The blend took the heavier side's fill (morph blend.ts paintOf's `colour`: `tokenMix`
   * answers none where a value is absent or is `none`, and the heavier side's stands): white till 0.5, then none named
   * or `none`, the ink or nothing in one frame.
   */
  it.effect(
    "a text's fill one state lacks mixes with its palette's text by the weights, an icon's with text2, black where the palette has neither, and a fill of none with clear: at 0.25, 0.49, 0.51 and 0.75 (morph blend.ts paintOf; m2-diagnose, M2)",
    () =>
      Effect.sync(() => {
        const ts = [0.25, 0.49, 0.51, 0.75]
        const palette = { text: { light: "#000000", dark: "#ffffff" }, text2: { light: "#000000", dark: "#000000" } }
        const toned = Array.map(ts, (t) => fillsAt(palette, t))
        const bare = Array.map(ts, (t) => fillsAt({}, t).label)
        expect({
          label: Array.map(toned, (f) => f.label),
          icon: Array.map(toned, (f) => f.icon),
          note: Array.map(toned, (f) => f.alpha),
          bare
        }).toEqual({
          label: [["#aeaeae", "#ffffff"], ["#666666", "#ffffff"], ["#606060", "#ffffff"], ["#222222", "#ffffff"]],
          icon: [["#aeaeae", "#aeaeae"], ["#666666", "#666666"], ["#606060", "#606060"], ["#222222", "#222222"]],
          note: [0.75, 0.51, 0.49, 0.25],
          bare: [["#aeaeae"], ["#666666"], ["#606060"], ["#222222"]]
        })
      })
  )
})

describe("ALPHA_ROUNDS: a fade's alpha is written as finely as its frames step", () => {
  /**
   * A stroke faded in from clear over a whole fade at 120 Hz, as a landing's frames weigh it: 1/14.4 more a frame,
   * 8.33 ms of `admitMs`' 120, mixed with `transparent` as morph mixes a paint one state lacks (`Color.mixMany`). Law 2
   * allows a frame 1/14.4 of the scene's diagonal and half a px; on Mindmap's 1369.03 px diagonal, an alpha step 0.001
   * over is 1.37 px. Written to three places (the scene's Color.ts `written`), the alphas run 0.069, 0.139, 0.208,
   * 0.278, ..., 0.972, stepping 0.070 and 0.069 by turns, 0.00056 off 1/14.4: Mindmap's nodes/X takes its stroke so
   * once PAINT_SNAPS is fixed, 0.070 of 1369.03 px, 95.83 px in a frame for the 95.80 allowed (95.07, half a px and
   * the pointer's 0.23; `still`, case 5). Written to four, they step 0.0695 and 0.0694, 0.000056 off.
   */
  it.effect(
    "a stroke faded in from clear at 120 Hz over admitMs steps its written alpha by 1/14.4 a frame to within 0.0001 (the scene's Color.ts written; m2-diagnose, M2)",
    () =>
      Effect.sync(() => {
        const alphas = Array.makeBy(14, (k) => {
          const w = (k + 1) / 14.4
          const mixed = Color.mixMany(["transparent", "#808790"], [1 - w, w])
          return Option.getOrElse(Option.flatMap(mixed, (c) => Option.map(Color.toOklab(c), (lab) => lab[3])), () => 0)
        })
        const off = Array.makeBy(13, (k) => Math.abs((alphas[k + 1] ?? 0) - (alphas[k] ?? 0) - 1 / 14.4))
        expect(Array.reduce(off, 0, (most, d) => Math.max(most, d))).toBeLessThanOrEqual(0.0001)
      })
  )
})
