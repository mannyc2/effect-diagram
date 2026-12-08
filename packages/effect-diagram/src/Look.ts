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
import * as Order from "effect/Order"
import * as Reducer from "effect/Reducer"
import * as Schema from "effect/Schema"
import * as Struct from "effect/Struct"
import * as Plain from "./internal/look/look.ts"
import * as Schemas from "./internal/model/schemas.ts"
import * as Part from "./Part.ts"
import type * as Problem from "./Problem.ts"
import type * as Scene from "./Scene.ts"
import type * as Text from "./Text.ts"

/** One step of the type scale: size and line height in px, and weight. */
export interface TypeStep {
  readonly size: number
  readonly line: number
  readonly weight: number
}

/** The half of a look that changes layout. Names and values follow r11's `look-tokens.json`. */
export interface Metrics {
  /** The face, with its file: the default is a Geist subset (11.6 KB woff2) named "Geist ED". */
  readonly font: Text.Font
  readonly mono: Text.Font
  /** Two text levels for most labels (14 px, 12 px secondary) and a 20 px title. */
  readonly type: {
    readonly caption: TypeStep
    readonly body: TypeStep
    readonly label: TypeStep
    readonly heading: TypeStep
    readonly title: TypeStep
  }
  /** A 4 px grid; padding and margins are multiples of it. */
  readonly space: {
    readonly grid: number
    readonly nodePadding: readonly [block: number, inline: number]
    readonly groupPadding: number
    readonly margin: { readonly wide: number; readonly narrow: number }
  }
  readonly density: "compact" | "regular" | "airy"
  /** Four weights: grid 1, border 1, edge 1.5, emphasis 2 (px). */
  readonly stroke: { readonly grid: number; readonly border: number; readonly edge: number; readonly emphasis: number }
  readonly radius: { readonly node: number; readonly group: number; readonly bar: number }
  /** Arrowheads scale with the stroke: a filled triangle, tip on the target's border. */
  readonly arrowhead: { readonly lengthPerStroke: number; readonly halfWidthPerStroke: number }
  readonly curve: "curved" | "orthogonal" | "straight"
  readonly label: {
    /** Wrap width in em; labels wrap before anything shrinks. */
    readonly wrap: number
    readonly maxLines: number
  }
  /** The legible floor in CSS px: fitting never draws text smaller. The default is 12; never below 11. */
  readonly minText: number
  /** Widths past which a type stops stretching (r11: gantt 1200, XY 960); extra room becomes margin. */
  readonly maxWidth: Readonly<Record<string, number>>
  /** The width a drawing gets when a draw gives none, in CSS px (near today's 816 in `standard`); `maxWidth` caps. */
  readonly readingWidth: number
}

/**
 * The half of a look that only paints: colours named by the contrast job they do (r11). Every text pair passes
 * 4.5:1 and APCA |Lc| >= 60, every line that identifies something 3:1, in light and dark (0 failures, r11).
 */
export interface Palette {
  readonly canvas: string
  readonly surface: string
  readonly subtle: string
  readonly muted: string
  /** Guides that identify nothing (gridlines); exempt from 3:1. */
  readonly grid: string
  readonly border: string
  readonly edge: string
  readonly strong: string
  readonly text: string
  readonly text2: string
  readonly textOnAccent: string
  /** The one accent: data marks, tags, focus. */
  readonly accent: string
  readonly accentTint: string
  readonly accentLine: string
  readonly accentText: string
  readonly danger: string
  readonly dangerTint: string
  readonly warning: string
  readonly success: string
  /** Okabe-Ito, only when categories carry meaning; direct labels past eight. */
  readonly categorical: ReadonlyArray<string>
  readonly sequential: ReadonlyArray<string>
  readonly diverging: ReadonlyArray<string>
  readonly dash: { readonly reply: string; readonly deadEnd: string }
}

/** A node outline as SVG path data in a unit box, stretched to the node's box. */
export const ShapeDef = /*#__PURE__*/ Schema.Struct({
  path: Schema.String,
  filled: /*#__PURE__*/ Schema.optionalKey(Schema.Boolean)
})
export type ShapeDef = typeof ShapeDef.Type

const opt = Schema.optionalKey
/** A number a real look keeps, `min` to `max`; `Testing.arbitrary` draws only from `lo` to `hi` within it. */
const within = (min: number, max: number, lo = min, hi = max) =>
  Schema.Finite.check(Schema.makeFilter((n: number) => n >= min && n <= max, {
    expected: `from ${min} to ${max}`,
    toJsonSchema: () => ({ minimum: min, maximum: max }),
    arbitraryConstraint: { minimum: lo, maximum: hi, order: Order.Number }
  }))
/** Any finite number, as Mermaid's CSS writes one; `Testing.arbitrary` draws only from `minimum` to `maximum`. */
const drawn = (minimum: number, maximum: number) =>
  Schema.Finite.check(Schema.makeFilter(() => true, { arbitraryConstraint: { minimum, maximum, order: Order.Number } }))

/** A line end as SVG path data in a unit box, tip at (1, 0.5), drawn at `size` times the line width. */
export const MarkerDef = /*#__PURE__*/ Schema.Struct({
  path: Schema.String,
  size: /*#__PURE__*/ opt(/*#__PURE__*/ within(1, 16)),
  filled: /*#__PURE__*/ opt(Schema.Boolean)
})
export type MarkerDef = typeof MarkerDef.Type

/** What a rule sets. Colours are palette names (`accent`, `categorical.3`, `danger`) or CSS colours. */
// dprint-ignore: the fields without a comment, a few per line
export const Style = /*#__PURE__*/ (() =>
  Schema.Struct({
    fill: opt(Schema.String), stroke: opt(Schema.String),
    /** A stroke token, or px (Mermaid's `stroke-width:2px`). */
    strokeWidth: opt(Schema.Union([Schema.Literals(["grid", "border", "edge", "emphasis"]), drawn(0, 8)])),
    dash: opt(Schema.Array(drawn(0, 16))), opacity: opt(drawn(0, 1)),
    /** A node's shape by name (the look's `shapes` or the type's), drawn by the graph types. */
    shape: opt(Schema.String),
    /** A line's end markers by name, drawn by the graph types. */
    head: opt(Schema.String), tail: opt(Schema.String),
    /** An icon by name, drawn on architecture's services and groups. */
    icon: opt(Schema.String),
    /** Leaves the part undrawn (hide a series, a slice); the part stays in the model. */
    hidden: opt(Schema.Boolean),
    /** Text colour (Mermaid's `color:`). */
    color: opt(Schema.String),
    /** Text fields: applied before measuring. */
    size: opt(Schema.Literals(["caption", "body", "label", "heading", "title"])),
    weight: opt(Schema.Literals([400, 500, 600, 700])),
    font: opt(Schema.Literals(["body", "mono"]))
  }).annotate({ identifier: "Style" }))()
export type Style = typeof Style.Type

/** A style rule: the parts and marks it picks, and what it sets. */
export const Rule =
  /*#__PURE__*/ (() => Schema.Struct({ when: Part.Select, set: Style }).annotate({ identifier: "LookRule" }))()
export type Rule = typeof Rule.Type

/** Motion defaults for transitions and the board. */
export interface Motion {
  readonly duration: number
  readonly easing: "linear" | "ease" | "ease-in-out" | "spring"
}

/** A look. */
export interface Look {
  readonly name: string
  readonly metrics: Metrics
  readonly light: Palette
  /** A dark palette over the same metrics; writers switch between them without new layout. */
  readonly dark?: Palette | undefined
  readonly shapes: Readonly<Record<string, ShapeDef>>
  readonly markers: Readonly<Record<string, MarkerDef>>
  readonly motion: Motion
  readonly rules: ReadonlyArray<Rule>
  /** Per-type refinements, by type name. */
  readonly types?: Readonly<Record<string, Override>> | undefined
}

/** What a model's `look` field, a file, Mermaid front matter or an LLM writes: any field, one level deep. */
export interface Override {
  readonly name?: string
  readonly metrics?: { readonly [K in keyof Metrics]?: K extends "maxWidth" ? Metrics[K] : Partial<Metrics[K]> }
  readonly light?: Partial<Palette>
  readonly dark?: Partial<Palette>
  readonly shapes?: Readonly<Record<string, ShapeDef>>
  readonly markers?: Readonly<Record<string, MarkerDef>>
  readonly motion?: Partial<Motion>
  readonly rules?: ReadonlyArray<Rule>
  readonly types?: Readonly<Record<string, Override>>
}

/** Which palette a writer uses: one, both switched by `data-theme` on an ancestor, or both by the OS ("auto"). */
export type Scheme = "light" | "dark" | "attribute" | "auto"

/** The look and override Schemas, built on first use of either. */
// dprint-ignore: the fields of `Metrics` and `Palette`, a few per line
const codecs = () => {
  const [str, may] = [Schema.String, opt]
  const part = <F extends Schema.Struct.Fields>(s: Schema.Struct<F>) => may(s.mapFields(Struct.map(opt)))
  // Generated looks keep the floor at or under 12 px and steps from 12, every built-in look's floor and least step,
  // so a merged look's text stays over its floor as `audit` asks; decoding keeps the wider ranges.
  const [px, floor] = [within(11, 48, 12), within(11, 32, 11, 12)]
  const [pad, weight, room, line] = [within(0, 64), within(100, 900), within(320, 4096), within(0.5, 8)]
  const step = Schema.Struct({ size: px, line: within(11, 96), weight })
  const type = Schema.Struct({ caption: step, body: step, label: step, heading: step, title: step })
  const margin = Schema.Struct({ wide: pad, narrow: pad })
  const space = Schema.Struct({ grid: within(1, 16), nodePadding: Schema.Tuple([pad, pad]), groupPadding: pad, margin })
  const density = Schema.Literals(["compact", "regular", "airy"])
  const stroke = Schema.Struct({ grid: line, border: line, edge: line, emphasis: line })
  const radius = Schema.Struct({ node: pad, group: pad, bar: pad })
  const arrowhead = Schema.Struct({ lengthPerStroke: within(1, 16), halfWidthPerStroke: within(0.5, 8) })
  const curve = Schema.Literals(["curved", "orthogonal", "straight"])
  const label = Schema.Struct({ wrap: within(4, 80), maxLines: within(1, 20).check(Schema.isInt()) })
  const font = Schemas.Font.mapFields((f) => ({ ...f, size: px, weight: opt(weight), lineHeight: opt(within(1, 2.5)) }))
  const [maxWidth, list] = [Schema.Record(str, room), Schema.Array(str)]
  const palette = Schema.Struct({
    canvas: str, surface: str, subtle: str, muted: str, grid: str, border: str, edge: str, strong: str, text: str,
    text2: str, textOnAccent: str, accent: str, accentTint: str, accentLine: str, accentText: str, danger: str,
    dangerTint: str, warning: str, success: str, categorical: list, sequential: list, diverging: list,
    dash: Schema.Struct({ reply: str, deadEnd: str })
  })
  const [shapes, markers, rules] = [Schema.Record(str, ShapeDef), Schema.Record(str, MarkerDef), Schema.Array(Rule)]
  const easing = Schema.Literals(["linear", "ease", "ease-in-out", "spring"])
  const motion = Schema.Struct({ duration: within(0, 10_000), easing })
  const override = Schema.Struct({
    name: may(str), metrics: may(Schema.Struct({
      font: part(font), mono: part(font), type: part(type), space: part(space), density: may(density),
      stroke: part(stroke), radius: part(radius), arrowhead: part(arrowhead), curve: may(curve), label: part(label),
      minText: may(floor), maxWidth: may(maxWidth), readingWidth: may(room)
    })),
    light: part(palette), dark: part(palette), shapes: may(shapes), markers: may(markers),
    motion: part(motion), rules: may(rules)
  }).annotate({ identifier: "LookOverride" })
  const look = Schema.Struct({
    name: str, metrics: Schema.Struct({
      font, mono: font, type, space, density, stroke, radius, arrowhead, curve, label, minText: floor, maxWidth,
      readingWidth: room
    }),
    light: palette, dark: Schema.optional(palette), shapes, markers, motion, rules,
    types: Schema.optional(Schema.Record(str, override))
  }).annotate({ identifier: "Look" })
  return { look: () => look, override: () => override }
}
const built = /*#__PURE__*/ codecs()

/**
 * The Schema of a look, for files, tools and a board's restyle. Its numbers keep the ranges a real look keeps: text
 * from the 11 px floor to 48 px (line heights to 96, weights 100 to 900, a font's line height 1 to 2.5), the floor to
 * 32 px, spaces, paddings and corners 0 to 64 px (the grid 1 to 16), strokes 0.5 to 8 px, arrowheads 1 to 16 and 0.5
 * to 8 strokes, a label's wrap 4 to 80 and its lines 1 to 20, widths 320 to 4,096 px, motion 0 to
 * 10,000 ms, and a marker 1 to 16 line widths. A rule's style keeps any finite number, as Mermaid's CSS does (the
 * styles `Testing.arbitrary` draws keep strokes to 8 px, dashes to 16 and opacity 0 to 1).
 */
export const schema: Schema.Codec<Look, unknown> = /*#__PURE__*/ built.look()

/**
 * The Schema of an override. Its JSON Schema stays small enough for an agent's context. Its numbers keep `schema`'s
 * ranges; the overrides `Testing.arbitrary` draws also keep their floor at or under 12 px and their type steps and
 * fonts from 12, every built-in look's floor and least step, so the look they make with any built-in one keeps its
 * text over its floor.
 */
export const override: Schema.Codec<Override, unknown> = /*#__PURE__*/ built.override()

/** The designed default (r11's tokens), light and dark. */
export const standard: Look = Plain.standard

/** Print and e-ink: greyscale, series told apart by dash and hatch as well as tone. */
export const print: Look = Plain.print

/** High contrast: 7:1 text, strong lines, no tints. */
export const contrast: Look = Plain.contrast

/** Mermaid's default palette and shapes, for migrating pages that should look as they did. */
export const mermaid: Look = Plain.mermaid

/** Overrides merged left to right: objects one level deep, rules concatenated, types merged per type. Plain. */
export const merge: (look: Look, ...overrides: ReadonlyArray<Override | undefined>) => Look = Plain.merge

export const ReducerOverride: Reducer.Reducer<Override> = /*#__PURE__*/ Reducer.make<Override>(Plain.combine, {})

export const CombinerOverride: Combiner.Combiner<Override> = ReducerOverride

/**
 * A full look from one brand colour (and optionally a background, a font and a density): surface tints, a series
 * palette at fixed OKLCH lightness and chroma rotated from the accent, semantic colours pulled toward it, a dark
 * palette, all checked by `audit` and nudged until they pass. Plain.
 */
export const derive: (from: {
  readonly name?: string | undefined
  readonly accent: string
  readonly background?: string | undefined
  readonly font?: Text.Font | undefined
  readonly density?: Metrics["density"] | undefined
  readonly rules?: ReadonlyArray<Rule> | undefined
}) => Look = Plain.derive

/** Text contrast (4.5:1), mark contrast (3:1), series separation, text under the floor, unknown names. Plain. */
export const audit: (look: Look) => ReadonlyArray<Problem.Problem> = Plain.audit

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
) => { readonly swatch: Scene.Swatch; readonly problems: ReadonlyArray<Problem.Problem> } = Plain.tint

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
