/**
 * The catalog's `all` hands a part back to its start far from every state: past the feel's `farPx` from the nearest,
 * and to the nearest again inside that less its `stickinessPx` (D6). The feel is the one in effect at the press, a
 * host's `Drag.layerFeel` among them, in screen px over the camera's zoom, like every feel distance: a spec that names
 * no gaps reads them there, and the catalog names none.
 *
 * Pressed on node A of the hand-drawn flowchart (`flow.ts`) at its middle, (36, 36), the press is the grabbed point. A's
 * one state besides the start is A after B (`move:36.0:1`), which the catalog guesses past B's bottom (120) by 12 px
 * and half A's height, A's middle at (36, 152). It is drawn here by hand just there, so its target is where it is
 * guessed and never glides. The pointer goes straight down past it, to (36, 152 + d): A after B is d px off and the
 * start 116 px more, so A after B is the nearest, and the start is shown (a drop puts A back: no choice) only where the
 * background is on. Each case is worked by hand from its feel:
 *
 * - the default feel at zoom 1: on past 48, off inside 40;
 * - a feel 96 px far at zoom 1: on past 96, off inside 88;
 * - that feel at zoom 2, where 96 screen px are 48 of the scene's and 88 are 44: on past 48, off inside 44.
 *
 * Each step is past the 2 px of tremor, and no match changes back within the 8 px stickiness of where it changed (law
 * 3), so the feel's gaps alone decide.
 */
import { expect, layer } from "@effect/vitest"
import * as Camera from "effect-diagram/Camera"
import * as Diagram from "effect-diagram/Diagram"
import * as Drag from "effect-diagram/Drag"
import * as DragTarget from "effect-diagram/DragTarget"
import * as Scene from "effect-diagram/Scene"
import * as Testing from "effect-diagram/testing/text"
import { Flowchart } from "effect-diagram/types/flowchart"
import * as Units from "effect-diagram/Units"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import { moveTo } from "../drag/slider.ts"
import { type Model, model, scene } from "./flow.ts"

const A = "nodes/a"

/** A after B, by hand: A 12 px below B in their rank, and the line from A's right side to C's left. */
const after: Scene.Scene = {
  ...scene,
  height: 188,
  marks: [
    { _tag: "Rect", id: A, part: A, role: "node", x: 16, y: 132, width: 40, height: 40 },
    ...Array.filter(scene.marks, (m) => m.part === "nodes/b" || m.part === "nodes/c"),
    {
      _tag: "Path",
      id: "edges/a->c",
      part: "edges/a->c",
      role: "edge",
      outline: { contours: [{ points: [56, 152, 72, 152, 88, 36, 104, 36], closed: false }], fillRule: "nonzero" }
    }
  ]
}

/** The flowchart's own drags, A after B (the one state that writes layout rules) drawn by hand, the start as on screen. */
const target: Drag.Target<Model, Diagram.Choice> = {
  ...DragTarget.make(Flowchart),
  render: (state) => Effect.succeed(state.layout === undefined ? scene : after)
}

/** How far below A after B's middle, (36, 152), the pointer steps, in the scene's px. */
const STEPS = [40, 46, 50, 60, 94, 98, 91, 86, 42]

/** Pressed on A's middle at `zoom`, stepped down `STEPS`: at each, the key of what a drop lands, if anything. */
const walk = (zoom: number) =>
  Effect.gen(function*() {
    const s = yield* Drag.start(target, {
      state: model,
      scene,
      part: A,
      pointer: Drag.sample({ x: 36 * zoom, y: 36 * zoom }, 0, 0),
      camera: Camera.make({ zoom })
    })
    const choices: Array<string | undefined> = []
    for (const [i, d] of STEPS.entries()) {
      const p = yield* moveTo(s, 36 * zoom, (152 + d) * zoom, i + 1)
      choices.push(Option.getOrUndefined(Option.map(p.choice, (c) => c.key)))
    }
    return choices
  })

const AFTER = "move:36.0:1"
const NONE = undefined

layer(Testing.TestTextMetrics.layer())("the catalog's whenFar reads the feel in effect (D6)", (it) => {
  it.effect("a catalog drag reaches its start past the farPx of the feel in effect, over the camera's zoom", () =>
    Effect.gen(function*() {
      const far96 = Drag.layerFeel({ farPx: Units.ScreenPx.set(96) })
      expect({
        byDefault: yield* walk(1),
        far96: yield* Effect.provide(walk(1), far96),
        far96AtZoom2: yield* Effect.provide(walk(2), far96)
      }).toEqual({
        // 40 and 46 inside 48; past it from 50, and never back inside 40.
        byDefault: [AFTER, AFTER, NONE, NONE, NONE, NONE, NONE, NONE, NONE],
        // Inside 96 to 94; past it at 98, and at 91, not yet inside 88; back at 86.
        far96: [AFTER, AFTER, AFTER, AFTER, AFTER, NONE, NONE, AFTER, AFTER],
        // 48 and 44 of the scene's px: as the default to 86, then back at 42, inside 44.
        far96AtZoom2: [AFTER, AFTER, NONE, NONE, NONE, NONE, NONE, NONE, AFTER]
      })
    }))
})
