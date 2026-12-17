/**
 * Looks. A look is data handed to every draw, never the OS colour scheme unless a writer is asked for "auto". A draw
 * given no look takes the look around it, `Current`: `standard` unless `layer` provides another or `withOverride`
 * merges an override over it. Every scene records the look's name and the colours its marks use, so one scene
 * writes light or dark with no new layout.
 *
 * A look's parts do different work. `metrics` (fonts, type scale, spacing, padding, corner radius, line widths, wrap
 * width) change layout. The `light` and `dark` palettes, shapes, markers and rules change the drawing but not its
 * layout: a type reads the palette as it draws (a rim where a slice meets a canvas of its colour, text that reads on
 * its fill). The defs (gradients, patterns, and effects such as shadows) only paint. `affects` says which a change
 * touched, so a restyle of the defs calls `Scene.repaint` and never draws again. Rules restyle parts by the shared `Part.Select` language; their text fields apply before measuring,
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
import type * as Observe from "@effect-diagram/doc/Observe"
import type * as Part from "@effect-diagram/doc/Part"
import type * as Problem from "@effect-diagram/doc/Problem"
import type * as Combiner from "effect/Combiner"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import { dual } from "effect/Function"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as Reducer from "effect/Reducer"
import type * as Schema_ from "effect/Schema"
import * as SubscriptionRef from "effect/SubscriptionRef"
import * as Audit from "./internal/look/audit.ts"
import * as Derive from "./internal/look/derive.ts"
import * as Plain from "./internal/look/look.ts"
import type { Brand, Look, Metrics, Override, Palette, Rule, Style } from "./internal/look/lookTypes.ts"
import { LookSchema, TypeId } from "./internal/look/lookTypes.ts"
import * as Palettes from "./internal/look/palettes.ts"
import * as Presets from "./internal/look/presets.ts"
import * as Rules from "./internal/look/style.ts"
import type * as Scene from "./internal/scene/sceneTypes.ts"

export {
  MarkerDefSchema,
  OverrideSchema,
  rule,
  RuleSchema,
  ShapeDefSchema,
  StyleSchema
} from "./internal/look/lookTypes.ts"

export {
  /** A look's brand: an own string key every look carries, so a spread keeps it. `isLook` checks it. */
  TypeId
} from "./internal/look/lookTypes.ts"

/**
 * Whether a value is a look: it carries the look brand. Total: any value may be asked, and an override (a partial
 * look an author writes) is not one.
 */
export const isLook = (u: unknown): u is Look => Predicate.hasProperty(u, TypeId) && u[TypeId] === TypeId
export type {
  Brand,
  Look,
  MarkerDef,
  Metrics,
  Motion,
  Override,
  Palette,
  Rule,
  Scheme,
  ShapeDef,
  Shaping,
  Style,
  Styles,
  TypeStep
} from "./internal/look/lookTypes.ts"
export { CurveSpecSchema, PresetSchema } from "./internal/look/motion.ts"
export type { CurveName, CurveSpec, Direction, PosePreset, Preset, PresetName } from "./internal/look/motion.ts"

/**
 * The Schema of a look, for files, tools and a board's restyle: decoding checks the ranges a real look keeps (text
 * from the 11 px floor to 48 px, strokes 0.5 to 8 px, widths 320 to 4,096 px, motion to 10 s) and brands it; encoding
 * leaves the brand out.
 */
export const Schema: Schema_.Codec<Look, unknown> = LookSchema
export type { Resolved } from "./internal/look/style.ts"

/** The designed default (r11's tokens), light and dark. */
export const standard: Look = Presets.standard

/** Print and e-ink: greyscale, series told apart by dash and hatch as well as tone. */
export const print: Look = Presets.print

/** High contrast: 7:1 text, strong lines, no tints. */
export const contrast: Look = Presets.contrast

/** Mermaid's default palette and shapes, for migrating pages that should look as they did. */
export const mermaid: Look = Presets.mermaid

/**
 * Overrides merged over a look left to right: objects one level deep, rules concatenated, types merged per type.
 * Subject first, or piped. Plain.
 *
 * A whole look is an override too, so the subject is told by its place: a call with a look and at least one more
 * argument is subject first; a call with one argument (`pipe(a, Look.merge(b))`, `b` a look or not) is piped.
 */
export const merge: {
  (self: Look, override: Override | undefined, ...overrides: ReadonlyArray<Override | undefined>): Look
  (...overrides: ReadonlyArray<Override | undefined>): (self: Look) => Look
} = /*#__PURE__*/ dual((args) => args.length > 1 && isLook(args[0]), Plain.merge)

/**
 * The look a draw takes when it is given none (`options.look` wins over it): `standard` unless provided. A pure default,
 * so a `Context.Reference`; a long-lived host that switches looks live keeps its look as state, not here.
 */
export class Current extends /*#__PURE__*/ Context.Reference<Look>("~effect-diagram/scene/Look/Current", {
  defaultValue: () => Presets.standard
}) {}

/** A layer that makes `look` the look draws take when they are given none (`Current`). */
export const layer = (look: Look): Layer.Layer<never> => Layer.succeed(Current, look)

/**
 * The live look of a long-lived host (a board, a stage): one look as state, which a host changes as the reader
 * switches themes and every view subscribed to it redraws (`Look.affects` says how much): a board given no look takes
 * it as its look and follows it. `Current` stays the pure default a single draw takes; this is for what keeps running.
 * Provide it with `layerTheme`.
 */
export class ThemeService extends /*#__PURE__*/ Context.Service<ThemeService, {
  /** The look now, and every look after it. */
  readonly current: SubscriptionRef.SubscriptionRef<Look>
}>()("~effect-diagram/scene/Look/ThemeService") {}

/** A live theme that starts at `look` (`ThemeService`): the host sets its `current` to switch looks. */
export const layerTheme = (look: Look): Layer.Layer<ThemeService> =>
  Layer.effect(ThemeService, Effect.map(SubscriptionRef.make(look), (current) => ThemeService.of({ current })))

/**
 * An effect run with an override merged over the look around it (`Current`), as `merge` merges: nested overrides
 * compose, the inner over the outer, so `withOverride(withOverride(e, f), g)` is `withOverride(e, merge of g then f)`
 * and none is dropped (two `Layer`s side by side would each see only the outer look).
 */
export const withOverride: {
  (override: Override): <A, E, R>(self: Effect.Effect<A, E, R>) => Effect.Effect<A, E, R>
  <A, E, R>(self: Effect.Effect<A, E, R>, override: Override): Effect.Effect<A, E, R>
} = /*#__PURE__*/ dual(
  2,
  <A, E, R>(self: Effect.Effect<A, E, R>, override: Override): Effect.Effect<A, E, R> =>
    Effect.updateService(self, Current, (outer) => Plain.merge(outer, override))
)

/**
 * Overrides combined as `merge` merges them, the later over the earlier, from the empty override: fold a list of
 * overrides into one before merging it over a look.
 */
export const ReducerOverride: Reducer.Reducer<Override> = /*#__PURE__*/ Reducer.make<Override>(Plain.combine, {})

/** Two overrides as one, the second over the first, as `merge` merges them (`ReducerOverride` without its empty). */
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
export const tint: {
  (css: string): (look: Look) => { readonly swatch: Scene.Swatch; readonly problems: ReadonlyArray<Problem.Problem> }
  (look: Look, css: string): { readonly swatch: Scene.Swatch; readonly problems: ReadonlyArray<Problem.Problem> }
} = /*#__PURE__*/ dual(2, Palettes.tint)

/**
 * What work a look change needs: `layout`, `redraw` (palettes, shapes, markers, rules), `paint` (the defs:
 * `Scene.repaint`), or `none`. Plain.
 */
export const affects: (before: Look, after: Look) => "layout" | "redraw" | "paint" | "none" = Plain.affects

/**
 * The look one type draws in: the base, then that type's refinements, holding no type's refinements itself, so its
 * rules are all the type sees and taking it again changes nothing. Plain.
 */
export const forType: {
  (type: string): (look: Look) => Look
  (look: Look, type: string): Look
} = /*#__PURE__*/ dual(2, Plain.forType)

/**
 * A token's colour in a palette (`accent`, `categorical.3`); none when the palette names none. The categorical colours
 * cycle: `categorical.9` of eight is `categorical.1`. Plain.
 */
export const colorOf: {
  (token: string): (palette: Palette | undefined) => Option.Option<string>
  (palette: Palette | undefined, token: string): Option.Option<string>
} = /*#__PURE__*/ dual(
  2,
  (palette: Palette | undefined, token: string): Option.Option<string> =>
    Option.fromUndefinedOr(Palettes.colorOf(palette, token))
)

/** The look's palettes by scheme: light, then dark when the look has one. Plain. */
export const schemesOf: (look: Look) => ReadonlyArray<readonly ["light" | "dark", Palette]> = Palettes.schemesOf

/** The shapes and line ends every drawing knows without path data (`ShapeDef` adds others). */
export const NATIVE_SHAPES: ReadonlyArray<string> = Presets.NATIVE_SHAPES

/**
 * The style a part's marks of one role get from the look's rules: every rule that picks them, least specific first,
 * ties in order. Plain.
 */
export const styler: {
  (type: string): (look: Look) => (collection: string, key: string, element: unknown, role: string) => Style
  (look: Look, type: string): (collection: string, key: string, element: unknown, role: string) => Style
} = /*#__PURE__*/ dual(2, Plain.styler)

/**
 * The styles of one type's model (`Diagram.DrawEnv.style`): each part's element found by its key in the collections
 * the type keys, so `class` and `where` test the part's own fields; under the rules, the type's own style for a part
 * (`own`, as `Drawable.styles` gives it). Plain.
 */
export const stylesOf: (
  look: Look,
  type: string,
  keyings: ReadonlyArray<Part.Keying>,
  model: unknown,
  own?: Iterable<readonly [part: string, style: Style]>
) => Rules.Resolved = Rules.make

/**
 * Every mark painted from its style, but for the fields the type `draws` itself: text takes `color`, a shape or line
 * its `fill` and `stroke` as drawn, every mark `opacity`. A mark whose style hides it is left out, an unseen one kept
 * as it is, and words on a part whose shape a rule fills read on it (`ink`) unless a rule sets their colour. Plain.
 */
export const paint: (
  scene: Scene.Scene,
  styles: Rules.Resolved,
  look: Look,
  draws: ReadonlyArray<keyof Style>,
  sink?: Observe.Sink
) => Scene.Scene = Rules.paint

/**
 * Each field a rule sets that the type does not draw, as `unhonored` with a fix where the model's own look holds the
 * rule (`own`, by path): a shaping field the drawing does not read (`draws`), and for a type with no parts, any rule
 * for it. A rule that picks no part says nothing. Plain.
 */
export const unhonored: (
  styles: Rules.Resolved,
  type: string,
  draws: ReadonlyArray<keyof Style>,
  own: ReadonlyArray<readonly [rule: Rule, at: string]>,
  scoped?: ReadonlyArray<Rule>,
  marks?: ReadonlyArray<Scene.Mark>
) => Array<Problem.Problem> = Rules.unhonored

/** A rule's stroke width, a token or px, in the look's strokes; none when the rule sets none. Plain. */
export const widthOf: {
  (width: Style["strokeWidth"]): (metrics: Metrics) => Option.Option<number>
  (metrics: Metrics, width: Style["strokeWidth"]): Option.Option<number>
} = /*#__PURE__*/ dual(
  2,
  (metrics: Metrics, width: Style["strokeWidth"]): Option.Option<number> =>
    Option.fromUndefinedOr(Rules.widthOf(metrics, width))
)
