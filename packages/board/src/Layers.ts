/**
 * One-line host presets: each provides, in one `Effect.provide`, the services a program asks for by name (curation
 * sheet 04, "One-Line Layer Presets"; spec 01 §149).
 *
 * - `headless`: text measured with the bundled face's tables (`Text.layerBuiltin`) and that face as `Text.Fonts`
 *   (`Text.layerFontsBuiltin`), the built-in layout engines as the `Solver` (`Layout.layerBuiltins`), and motion at
 *   full strength (`Preferences.layerStatic(false)`). Pure: no platform, no files, no network.
 * - `render`: `headless` and the fastest rasterizer the host has (`Png.layerAuto`). The rasterizer reads its WASM and
 *   faces through `FileSystem` and `Path`, and the library holds no platform code, so `render` asks for them: the host
 *   provides them (`@effect/platform-bun`'s `BunServices.layer`, or Node's).
 * - `browser`: `headless` today. The browser's own services, a frame clock on animation frames, motion preferences
 *   from the media query and the screen-reader announcer, join with the board in plan milestone M2.
 * - `test`: `headless` today: its text measure is the same on every machine, and the frame clock a program reads by
 *   default is paced on Effect's `Clock`, so a `TestClock` drives it.
 *
 * Every preset gains the drag solver (`Drag.VarySolver`) when it exists (M2).
 *
 * @since 1.0.0
 * @stability unstable
 */
import * as Layout from "@effect-diagram/layout/Layout"
import * as Preferences from "@effect-diagram/motion/Preferences"
import * as Png from "@effect-diagram/render/Png"
import type * as Solver from "@effect-diagram/scene/Solver"
import * as Text from "@effect-diagram/text/Text"
import type * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import type * as Path from "effect/Path"

/**
 * Text measured with the bundled face's tables and that face as the fonts, the built-in layout engines as the solver,
 * and motion at full strength: everything a program that draws, lays out, animates or writes SVG asks for, with no
 * platform.
 */
export const headless: Layer.Layer<Text.TextMetrics | Text.Fonts | Solver.Solver | Preferences.Preferences> =
  /*#__PURE__*/ Layer.mergeAll(
    Text.layerBuiltin,
    Text.layerFontsBuiltin,
    Layout.layerBuiltins,
    /*#__PURE__*/ Preferences.layerStatic(false)
  )

/**
 * `headless` and the fastest rasterizer the host has (`Png.layerAuto`), for PNGs and video frames. It needs the host's
 * `FileSystem` and `Path`, through which the rasterizer reads its WASM and faces, and fails to build with a `PngError`.
 * @stability unstable
 */
export const render: Layer.Layer<
  Text.TextMetrics | Text.Fonts | Solver.Solver | Preferences.Preferences | Png.Rasterizer,
  Png.PngError,
  FileSystem.FileSystem | Path.Path
> = /*#__PURE__*/ Layer.merge(headless, Png.layerAuto)

/**
 * A page's preset: `headless` today, whose measure is the one server and browser share, so their first scenes agree.
 * The frame clock on animation frames, motion preferences from the media query and the announcer join it in M2.
 */
export const browser: Layer.Layer<Text.TextMetrics | Text.Fonts | Solver.Solver | Preferences.Preferences> = headless

/**
 * A test's preset: `headless` today. Its measure is the same on every machine, and the frame clock a program reads by
 * default is paced on Effect's `Clock`, so a `TestClock` steps it.
 */
export const test: Layer.Layer<Text.TextMetrics | Text.Fonts | Solver.Solver | Preferences.Preferences> = headless
