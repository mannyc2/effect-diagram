/**
 * One-line host presets: each provides, in one `Effect.provide`, the services a program asks for by name (curation
 * sheet 04, "One-Line Layer Presets"; spec 01 §149).
 *
 * - `headless`: text measured with the bundled face's tables (`Text.layerBuiltin`) and that face as `Text.Fonts`
 *   (`Text.layerFontsBuiltin`), the built-in layout engines as the `Solver` (`Layout.layerBuiltins`), the drag's solver
 *   (`Drag.layerLevenbergMarquardt`), and motion at full strength (`Preferences.layerStatic(false)`). Pure: no
 *   platform, no files, no network.
 * - `render`: `headless` and the fastest rasterizer the host has (`Png.layerAuto`). The rasterizer reads its WASM and
 *   faces through `FileSystem` and `Path`, and the library holds no platform code, so `render` asks for them: the host
 *   provides them (`@effect/platform-bun`'s `BunServices.layer`, or Node's).
 * - `browser`: a page's. `headless`'s measure, fonts and solvers, which server and browser share so their first scenes
 *   agree; the frame clock on the window's animation frames; the motion preferences from its `prefers-reduced-motion`
 *   query, followed as it changes; and an `A11y.Announcer` that speaks through live regions in its document. These
 *   three are platform code, kept with the views (`ui/browser.ts` and `ui/announcer.ts`: the
 *   curation's `FrameClock.layerUi`, `Preferences.layerUi` and `A11y.layerUi`, the last public as `A11y.layerUi`). The
 *   window is read as the layer is built, and a build with none dies saying so. And an `AtomRegistry`, which a board's
 *   view reads its board through while the page has not built the view's own.
 * - `test`: `headless`: its text measure is the same on every machine, and the frame clock a program reads by default
 *   is paced on Effect's `Clock`, so a `TestClock` drives it.
 *
 * @since 1.0.0
 * @stability unstable
 */
import * as Drag from "@effect-diagram/drag/Drag"
import * as Layout from "@effect-diagram/layout/Layout"
import type * as Solver from "@effect-diagram/layout/Solver"
import * as Preferences from "@effect-diagram/motion/Preferences"
import * as Png from "@effect-diagram/render/Png"
import * as Text from "@effect-diagram/text/Text"
import type * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import type * as Path from "effect/Path"
import type * as AtomRegistry from "effect/reactivity/AtomRegistry"
import type * as A11y from "./A11y.ts"
import * as Browser from "./ui/browser.ts"

/** What every preset shares: the measure, the fonts, the layout engines and the drag's solver. */
const shared: Layer.Layer<Text.TextMetrics | Text.Fonts | Solver.Solver | Drag.VarySolver> = /*#__PURE__*/ Layer
  .mergeAll(Text.layerBuiltin, Text.layerFontsBuiltin, Layout.layerBuiltins, Drag.layerLevenbergMarquardt)

/**
 * Text measured with the bundled face's tables and that face as the fonts, the built-in layout engines as the solver,
 * the drag's solver, and motion at full strength: everything a program that draws, lays out, drags, animates or writes
 * SVG asks for, with no platform.
 */
export const headless: Layer.Layer<
  Text.TextMetrics | Text.Fonts | Solver.Solver | Drag.VarySolver | Preferences.Preferences
> = /*#__PURE__*/ Layer.merge(shared, /*#__PURE__*/ Preferences.layerStatic(false))

/**
 * `headless` and the fastest rasterizer the host has (`Png.layerAuto`), for PNGs and video frames. It needs the host's
 * `FileSystem` and `Path`, through which the rasterizer reads its WASM and faces, and fails to build with a `PngError`.
 * @stability unstable
 */
export const render: Layer.Layer<
  Text.TextMetrics | Text.Fonts | Solver.Solver | Drag.VarySolver | Preferences.Preferences | Png.Rasterizer,
  Png.PngError,
  FileSystem.FileSystem | Path.Path
> = /*#__PURE__*/ Layer.merge(headless, Png.layerAuto)

/**
 * A page's preset: `headless`'s measure (the one server and browser share, so their first scenes agree), fonts and
 * solvers, with the page's own frame clock (the window's animation frames), motion preferences (its
 * `prefers-reduced-motion` query, followed) and announcer (live regions in its document), and the `AtomRegistry` a
 * board's view reads through. It needs a window to build.
 */
export const browser: Layer.Layer<
  | Text.TextMetrics
  | Text.Fonts
  | Solver.Solver
  | Drag.VarySolver
  | Preferences.Preferences
  | A11y.Announcer
  | AtomRegistry.AtomRegistry
> = /*#__PURE__*/ Layer.merge(shared, Browser.layer)

/**
 * A test's preset: `headless`. Its measure is the same on every machine, and the frame clock a program reads by
 * default is paced on Effect's `Clock`, so a `TestClock` steps it.
 */
export const test: Layer.Layer<
  Text.TextMetrics | Text.Fonts | Solver.Solver | Drag.VarySolver | Preferences.Preferences
> = headless
