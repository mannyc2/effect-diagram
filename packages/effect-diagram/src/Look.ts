/**
 * Looks. A look is data handed to every draw: never ambient, never a layer, never the OS colour scheme unless a
 * writer is asked for "auto". A draw given no look uses `standard`, and every scene records the look's name and
 * the colours its marks use, so one scene writes light or dark with no new layout.
 *
 * A look has two halves that do different work. `metrics` (fonts, type scale, spacing, padding, corner radius,
 * line widths, wrap width) change layout. `light` and `dark` palettes and shadows only paint.
 * `affects` says which half a change touched, so a restyle that only paints calls `Scene.repaint` and never lays
 * out again. Rules restyle parts by the shared `Part.Select` language; their text fields apply before measuring,
 * so a styled label is measured as drawn.
 *
 * Every visual decision is a token, no type hard-codes a colour or a size, `derive` builds a checked look from one
 * brand colour, and `audit` reports contrast, separation and legibility problems with fixes. The default's values
 * are r11's `look-tokens.json`: OKLCH palettes in light and dark named by contrast job, Okabe-Ito categories, five
 * type steps on two text levels, a 4 px grid, four stroke weights, one accent, a 12 px floor, and Geist subset to
 * 11.6 KB, embedded when a page imports its data.
 *
 * @since 1.0.0
 */
import type * as Combiner from "effect/Combiner"
import * as Reducer from "effect/Reducer"
import * as Audit from "./internal/look/audit.ts"
import * as Derive from "./internal/look/derive.ts"
import * as Plain from "./internal/look/look.ts"
import type { Brand, Look, Override, Rule, Style } from "./internal/look/lookTypes.ts"
import * as Palettes from "./internal/look/palettes.ts"
import * as Presets from "./internal/look/presets.ts"
import type * as Scene from "./internal/scene/sceneTypes.ts"
import type * as Problem from "./Problem.ts"

export { MarkerDef, override, Rule, schema, ShapeDef, Style } from "./internal/look/lookTypes.ts"
export type { Brand, Look, Metrics, Motion, Override, Palette, Scheme, TypeStep } from "./internal/look/lookTypes.ts"
export { Curve, Preset } from "./internal/look/motion.ts"
export type { CurveName, Direction, PosePreset, PresetName } from "./internal/look/motion.ts"

/** The designed default (r11's tokens), light and dark. */
export const standard: Look = Presets.standard

/** Print and e-ink: greyscale, series told apart by dash and hatch as well as tone. */
export const print: Look = Presets.print

/** High contrast: 7:1 text, strong lines, no tints. */
export const contrast: Look = Presets.contrast

/** Mermaid's default palette and shapes, for migrating pages that should look as they did. */
export const mermaid: Look = Presets.mermaid

/** Overrides merged left to right: objects one level deep, rules concatenated, types merged per type. Plain. */
export const merge: (look: Look, ...overrides: ReadonlyArray<Override | undefined>) => Look = Plain.merge

export const ReducerOverride: Reducer.Reducer<Override> = /*#__PURE__*/ Reducer.make<Override>(Plain.combine, {})

export const CombinerOverride: Combiner.Combiner<Override> = ReducerOverride

/**
 * A full look from one brand colour (and optionally a background, a font and a density): surface tints, a series
 * palette at fixed OKLCH lightness and chroma rotated from the accent, semantic colours pulled toward it, a dark
 * palette, all checked by `audit` and nudged until they pass. Plain.
 */
export const derive: (from: Brand) => Look = Derive.derive

/** Text contrast (4.5:1), mark contrast (3:1), series separation, text under the floor, unknown names. Plain. */
export const audit: (look: Look) => ReadonlyArray<Problem.Problem> = Audit.audit

/**
 * An author's colour (`box Purple`, `rect rgb(...)`, a group's fill) as a wash the look stays legible on; every
 * region an author colours goes through it. It reads any CSS colour: 148 names, `transparent`, hex of 3, 4, 6 or 8
 * digits, `rgb[a]()`, `hsl[a]()`. Per scheme it returns the strongest wash on which the look's line tokens keep 3:1
 * and its text tokens 4.5:1 (alpha from 0.3, or the colour's own, down by 0.01). A colour that does not read is
 * `wrong-value` (a warning) and gets the look's `subtle`. A type puts the swatch in the scene's palette under a
 * token named by a short hash of the colour (`tint-1x2y3z`), so it travels as a custom property like any token. A
 * shape's own `fill` is not tinted: it keeps the author's colour, and `audit` reports the contrast of its text. Plain.
 */
export const tint: (
  look: Look,
  css: string
) => { readonly swatch: Scene.Swatch; readonly problems: ReadonlyArray<Problem.Problem> } = Palettes.tint

/** What work a look change needs: `layout`, `redraw` (shapes/markers/dash/rules), `paint` (`Scene.repaint`), or `none`. Plain. */
export const affects: (before: Look, after: Look) => "layout" | "redraw" | "paint" | "none" = Plain.affects

/** The look one type sees: the base, then its per-type refinements. Plain. */
export const forType: (look: Look, type: string) => Look = Plain.forType

/**
 * A type's look rules resolved for one model (`Diagram.Context.style`): the style a part's marks of one role get, the
 * chrome's (no part) from the rules that name its role. A drawing reads what it measures or places (`Shaping`) and
 * `hidden`; the draw paints the rest on every mark.
 */
export interface Styles {
  (part: string | undefined, role: string): Style
  /** The rules, least specific first. */
  readonly rules: ReadonlyArray<Rule>
}

/** What a rule sets that only a drawing can honour, since it changes what is measured or placed. */
export type Shaping = "size" | "weight" | "font" | "shape" | "icon" | "head" | "tail"

/**
 * The style a part's marks of one role get from the look's rules: every rule that picks them, least specific first,
 * ties in order. Plain.
 */
export const styler: (
  look: Look,
  type: string
) => (collection: string, key: string, element: unknown, role: string) => Style = Plain.styler
