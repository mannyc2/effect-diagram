/**
 * The look vocabulary `Look` shares with its plain code (`./look.ts`, `../scene/scene.ts`): a look's types, and the
 * Schemas that read a look, an override and their parts. `Look` re-exports them.
 */
import * as Part from "@effect-diagram/doc/Part"
import * as Text from "@effect-diagram/text/Text"
import * as Number from "effect/Number"
import * as Order from "effect/Order"
import * as Schema from "effect/Schema"
import * as Struct from "effect/Struct"
import type * as Scene from "../scene/sceneTypes.ts"
import * as Defs from "../scene/schema.ts"
import * as Motions from "./motion.ts"

/** One step of the type scale: size and line height in px, and weight. */
export interface TypeStep {
  /** The font size, in px. */
  readonly size: number
  /** The line height, in px. */
  readonly line: number
  /** The CSS weight, 100 to 900. */
  readonly weight: number
}

/** The half of a look that changes layout. Names and values follow r11's `look-tokens.json`. */
export interface Metrics {
  /** The face, with its file: the default is a Geist subset (11.6 KB woff2) named "Geist ED". */
  readonly font: Text.Font
  /** The monospaced face, for code and figures that line up. */
  readonly mono: Text.Font
  /** Two text levels for most labels (14 px, 12 px secondary) and a 20 px title. */
  readonly type: {
    /** Captions and the smallest notes. */
    readonly caption: TypeStep
    /** Running text. */
    readonly body: TypeStep
    /** Labels on shapes and lines. */
    readonly label: TypeStep
    /** Headings of groups and sections. */
    readonly heading: TypeStep
    /** A drawing's title. */
    readonly title: TypeStep
  }
  /** A 4 px grid; padding and margins are multiples of it. */
  readonly space: {
    /** The grid step, in px. */
    readonly grid: number
    /** A node's padding, in px: top and bottom, then left and right. */
    readonly nodePadding: readonly [block: number, inline: number]
    /** A group's padding, in px. */
    readonly groupPadding: number
    /** The room around a drawing, in px: on a wide page and on a narrow one. */
    readonly margin: {
      /** On a wide page. */
      readonly wide: number
      /** On a narrow page. */
      readonly narrow: number
    }
  }
  /**
   * How close things sit: `compact` draws `space` and a graph's default node and rank spacing at 0.75×, `regular` as
   * given, `airy` at 1.3× (rounded to whole px). A layout's own spacing is drawn as given.
   */
  readonly density: "compact" | "regular" | "airy"
  /** Four weights: grid 1, border 1, edge 1.5, emphasis 2 (px). */
  readonly stroke: {
    /** Gridlines and guides. */
    readonly grid: number
    /** Shapes' borders. */
    readonly border: number
    /** Lines between shapes. */
    readonly edge: number
    /** What is picked out. */
    readonly emphasis: number
  }
  /** Corner radii, in px. */
  readonly radius: {
    /** A node's corners. */
    readonly node: number
    /** A group's corners. */
    readonly group: number
    /** A bar's corners (charts, timelines). */
    readonly bar: number
  }
  /** Arrowheads scale with the stroke: a filled triangle, tip on the target's border. */
  readonly arrowhead: {
    /** Its length, in line widths. */
    readonly lengthPerStroke: number
    /** Half its width, in line widths. */
    readonly halfWidthPerStroke: number
  }
  /** How lines between shapes bend: in curves, at right angles, or not at all. */
  readonly curve: "curved" | "orthogonal" | "straight"
  /** How labels wrap. */
  readonly label: {
    /** Wrap width in em; labels wrap before anything shrinks. */
    readonly wrap: number
    /** The most lines a label takes before it is cut short. */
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
  /** The page behind everything. */
  readonly canvas: string
  /** A shape's fill. */
  readonly surface: string
  /** A quieter fill: groups, bands, a hovered row. */
  readonly subtle: string
  /** Fills that recede: disabled parts, tracks behind bars. */
  readonly muted: string
  /** Guides that identify nothing (gridlines); exempt from 3:1. */
  readonly grid: string
  /** Shapes' borders, 3:1 on the canvas. */
  readonly border: string
  /** Lines between shapes, 3:1 on the canvas. */
  readonly edge: string
  /** Lines and marks that stand out. */
  readonly strong: string
  /** Text, 4.5:1 on the canvas and surfaces. */
  readonly text: string
  /** Secondary text, 4.5:1 as well. */
  readonly text2: string
  /** Text on an accent fill. */
  readonly textOnAccent: string
  /** The one accent: data marks, tags, focus. */
  readonly accent: string
  /** A wash of the accent, for fills that carry it. */
  readonly accentTint: string
  /** The accent as a line, 3:1 on the canvas. */
  readonly accentLine: string
  /** The accent as text, 4.5:1 on the canvas. */
  readonly accentText: string
  /** What failed or is at risk. */
  readonly danger: string
  /** A wash of `danger`, for fills. */
  readonly dangerTint: string
  /** What needs a look. */
  readonly warning: string
  /** What went well. */
  readonly success: string
  /** Okabe-Ito, only when categories carry meaning; direct labels past eight. */
  readonly categorical: ReadonlyArray<string>
  /** Steps from low to high, for one measure. */
  readonly sequential: ReadonlyArray<string>
  /** Steps out from a middle both ways, for a measure with a centre. */
  readonly diverging: ReadonlyArray<string>
  /** Dash patterns, as SVG's `stroke-dasharray` takes them. */
  readonly dash: {
    /** A reply (sequence diagrams' dashed returns). */
    readonly reply: string
    /** A line that leads nowhere. */
    readonly deadEnd: string
  }
}

/** A node outline as SVG path data in a unit box, stretched to the node's box. */
export interface ShapeDef {
  /** SVG path data in a unit box (0 to 1 each way). */
  readonly path: string
  /** Whether it is filled; an outline that is not is only stroked. */
  readonly filled?: boolean
}

/** The Schema of a shape: SVG path data, and whether it is filled. */
export const ShapeDefSchema: Schema.Codec<ShapeDef> = /*#__PURE__*/ Schema.Struct({
  path: Schema.String,
  filled: /*#__PURE__*/ Schema.optionalKey(Schema.Boolean)
})

const opt = Schema.optionalKey
/** A number a real look keeps, `min` to `max`; `Testing.arbitrary` draws only from `lo` to `hi` within it. */
const within = (min: number, max: number, lo = min, hi = max) =>
  Schema.Finite.check(Schema.makeFilter((n: number) => Number.between(n, { minimum: min, maximum: max }), {
    expected: `from ${min} to ${max}`,
    toJsonSchema: () => ({ minimum: min, maximum: max }),
    arbitraryConstraint: { minimum: lo, maximum: hi, order: Order.Number }
  }))
/** Any finite number, as Mermaid's CSS writes one; `Testing.arbitrary` draws only from `minimum` to `maximum`. */
const drawn = (minimum: number, maximum: number) =>
  Schema.Finite.check(Schema.makeFilter(() => true, { arbitraryConstraint: { minimum, maximum, order: Order.Number } }))

/** A line end as SVG path data in a unit box, tip at (1, 0.5), drawn at `size` times the line width. */
export interface MarkerDef {
  /** SVG path data in a unit box, its tip at (1, 0.5). */
  readonly path: string
  /** How big it is drawn, in line widths (1 to 16). */
  readonly size?: number
  /** Whether it is filled; one that is not is only stroked. */
  readonly filled?: boolean
}

/** The Schema of a line end: SVG path data, its size in line widths, and whether it is filled. */
export const MarkerDefSchema: Schema.Codec<MarkerDef> = /*#__PURE__*/ Schema.Struct({
  path: Schema.String,
  size: /*#__PURE__*/ opt(/*#__PURE__*/ within(1, 16)),
  filled: /*#__PURE__*/ opt(Schema.Boolean)
})

/** What a rule sets. Colours are palette names (`accent`, `categorical.3`, `danger`) or CSS colours. */
export interface Style {
  /** A shape's fill: a palette name, a CSS colour, or a gradient or pattern the look's `defs` name. */
  readonly fill?: string
  /** A shape's or line's stroke colour. */
  readonly stroke?: string
  /** A stroke token, or px (Mermaid's `stroke-width:2px`). */
  readonly strokeWidth?: "grid" | "border" | "edge" | "emphasis" | number
  /** A dash pattern, in px: on, off, and so on. */
  readonly dash?: ReadonlyArray<number>
  /** The part's opacity, 0 to 1. */
  readonly opacity?: number
  /** A node's shape by name (the look's `shapes` or the type's), drawn by the graph types. */
  readonly shape?: string
  /** A line's end marker at its target, by name, drawn by the graph types. */
  readonly head?: string
  /** A line's end marker at its source, by name, drawn by the graph types. */
  readonly tail?: string
  /** An icon by name, drawn on architecture's services and groups. */
  readonly icon?: string
  /** Leaves the part undrawn (hide a series, a slice); the part stays in the model. */
  readonly hidden?: boolean
  /** Text colour (Mermaid's `color:`). */
  readonly color?: string
  /** Effects by name in the look's `defs.effects`, on a part's shapes and lines: a shadow, a sticker, a glow. */
  readonly effect?: string | ReadonlyArray<string>
  /** How a part's shapes and lines mix with what is under them. */
  readonly blend?: Scene.BlendMode
  /** The text's step of the type scale; applied before measuring. */
  readonly size?: "caption" | "body" | "label" | "heading" | "title"
  /** The text's weight; applied before measuring. */
  readonly weight?: 400 | 500 | 600 | 700
  /** The text's face, the body's or the mono one; applied before measuring. */
  readonly font?: "body" | "mono"
}

/** The Schema of what a rule sets. */
// dprint-ignore: the fields without a comment, a few per line
export const StyleSchema: Schema.Codec<Style> = /*#__PURE__*/ (() =>
  Schema.Struct({
    fill: opt(Schema.String), stroke: opt(Schema.String),
    strokeWidth: opt(Schema.Union([Schema.Literals(["grid", "border", "edge", "emphasis"]), drawn(0, 8)])),
    dash: opt(Schema.Array(drawn(0, 16))), opacity: opt(drawn(0, 1)),
    shape: opt(Schema.String), head: opt(Schema.String), tail: opt(Schema.String), icon: opt(Schema.String),
    hidden: opt(Schema.Boolean), color: opt(Schema.String), effect: opt(Defs.EffectNames), blend: opt(Defs.BlendMode),
    size: opt(Schema.Literals(["caption", "body", "label", "heading", "title"])),
    weight: opt(Schema.Literals([400, 500, 600, 700])),
    font: opt(Schema.Literals(["body", "mono"]))
  }).annotate({ identifier: "Style" }))()

/** A style rule: the parts and marks it picks, and what it sets. */
export interface Rule {
  /** The parts and marks it picks, in the shared `Part.Select` language. */
  readonly when: Part.Select
  /** What it sets on them. */
  readonly set: Style
}

/** The Schema of a style rule. */
export const RuleSchema: Schema.Codec<Rule> =
  /*#__PURE__*/ (() => Schema.Struct({ when: Part.Select, set: StyleSchema }).annotate({ identifier: "LookRule" }))()

/** A rule from what it picks and what it sets: `rule({ role: "edge" }, { stroke: "accent" })`. */
export const rule = (when: Part.Select, set: Style): Rule => ({ when, set })

/**
 * A type's look rules resolved for one model (`Diagram.DrawEnv.style`): the style a part's marks of one role get, the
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
 * Motion defaults: a transition's length (ms) and curve, and the preset a timeline's reveals and hides take when they
 * name none (`Motion.timeline`'s `reveal`).
 */
export interface Motion {
  /** A transition's length, in ms. */
  readonly duration: number
  /** The curve a transition moves along when it names none. */
  readonly easing: Motions.CurveSpec
  /** The preset reveals and hides take when they name none. */
  readonly reveal?: Motions.Preset | undefined
}

/**
 * A look's brand: an own string key every look carries, so a spread keeps it. Its Schema fills it in when decoding and
 * leaves it out when encoding.
 */
export const TypeId = "~effect-diagram/scene/Look" as const

/** A look's brand, as a type. */
export type TypeId = typeof TypeId

/**
 * A look. Its `defs` name gradients and patterns a fill may name instead of a colour, and effects a rule's `effect`
 * names; their colours are tokens or CSS colours, so the dark palette repaints them too.
 */
export interface Look {
  /** The brand `isLook` checks: every look has it, whatever made it. */
  readonly [TypeId]: TypeId
  /** Its name, recorded on every scene drawn in it. */
  readonly name: string
  /** The half that changes layout: faces, type scale, spacing, strokes, corners, widths. */
  readonly metrics: Metrics
  /** The light palette. */
  readonly light: Palette
  /** A dark palette over the same metrics; writers switch between them without new layout. */
  readonly dark?: Palette | undefined
  /** Node outlines by name, besides the native ones (`NATIVE_SHAPES`). */
  readonly shapes: Readonly<Record<string, ShapeDef>>
  /** Line ends by name. */
  readonly markers: Readonly<Record<string, MarkerDef>>
  /** Motion defaults: a transition's length and curve, and the reveal preset. */
  readonly motion: Motion
  /** Style rules, least specific first among equals in order. */
  readonly rules: ReadonlyArray<Rule>
  /** Per-type refinements, by type name. */
  readonly types?: Readonly<Record<string, Override>> | undefined
  /** Gradients, patterns and effects by name. */
  readonly defs?: Scene.Defs | undefined
}

/** What a model's `look` field, a file, Mermaid front matter or an LLM writes: any field, one level deep. */
export interface Override {
  /** A new name. */
  readonly name?: string | undefined
  /** Metrics to change: each group one level deep (`maxWidth` whole). */
  readonly metrics?:
    | { readonly [K in keyof Metrics]?: K extends "maxWidth" ? Metrics[K] : Partial<Metrics[K]> }
    | undefined
  /** Light colours to change. */
  readonly light?: Partial<Palette> | undefined
  /** Dark colours to change. */
  readonly dark?: Partial<Palette> | undefined
  /** Shapes to add or replace, by name. */
  readonly shapes?: Readonly<Record<string, ShapeDef>> | undefined
  /** Line ends to add or replace, by name. */
  readonly markers?: Readonly<Record<string, MarkerDef>> | undefined
  /** Motion defaults to change. */
  readonly motion?: Partial<Motion> | undefined
  /** Rules added after the look's own. */
  readonly rules?: ReadonlyArray<Rule> | undefined
  /** Per-type refinements, merged per type. */
  readonly types?: Readonly<Record<string, Override>> | undefined
  /** Merged by name: a def given here replaces the look's of that name. */
  readonly defs?: Scene.Defs | undefined
}

/** What `derive` builds a look from: one brand colour, and optionally a name, a background, a font, a density and rules. */
export interface Brand {
  /** The look's name (`derived` unless given). */
  readonly name?: string | undefined
  /** The brand colour, any CSS colour: the accent everything else is pulled toward. */
  readonly accent: string
  /** The light canvas colour (white unless given). */
  readonly background?: string | undefined
  /** The face, when not the default's. */
  readonly font?: Text.Font | undefined
  /** How close things sit: the look's `metrics.density` (`compact` tighter, `airy` roomier than `regular`). */
  readonly density?: Metrics["density"] | undefined
  /** Rules the look starts with. */
  readonly rules?: ReadonlyArray<Rule> | undefined
}

/** Which palette a writer uses: one, both switched by `data-theme` on an ancestor, or both by the OS ("auto"). */
export type Scheme = "light" | "dark" | "attribute" | "auto"

/** The look and override Schemas, built on first use of either. */
// dprint-ignore: the fields of `Metrics` and `Palette`, a few per line
const codecs = () => {
  const str = Schema.String
  const may = opt
  const part = <F extends Schema.Struct.Fields>(s: Schema.Struct<F>) => may(s.mapFields(Struct.map(opt)))
  // Generated looks keep the floor at or under 12 px and steps from 12, every built-in look's floor and least step,
  // so a merged look's text stays over its floor as `audit` asks; decoding keeps the wider ranges.
  const px = within(11, 48, 12)
  const floor = within(11, 32, 11, 12)
  const pad = within(0, 64)
  const weight = within(100, 900)
  const room = within(320, 4096)
  const line = within(0.5, 8)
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
  const font = Text.Font.mapFields((f) => ({ ...f, size: px, weight: opt(weight), lineHeight: opt(within(1, 2.5)) }))
  const maxWidth = Schema.Record(str, room)
  const list = Schema.Array(str)
  const palette = Schema.Struct({
    canvas: str, surface: str, subtle: str, muted: str, grid: str, border: str, edge: str, strong: str, text: str,
    text2: str, textOnAccent: str, accent: str, accentTint: str, accentLine: str, accentText: str, danger: str,
    dangerTint: str, warning: str, success: str, categorical: list, sequential: list, diverging: list,
    dash: Schema.Struct({ reply: str, deadEnd: str })
  })
  const shapes = Schema.Record(str, ShapeDefSchema)
  const markers = Schema.Record(str, MarkerDefSchema)
  const rules = Schema.Array(RuleSchema)
  const motion = Schema.Struct({ duration: within(0, 10_000), easing: Motions.CurveSpecSchema, reveal: may(Motions.PresetSchema) })
  // Named, so an override and its `types` share them in a JSON Schema rather than each spelling them out.
  const tints = palette.mapFields(Struct.map(opt)).annotate({ identifier: "LookPaletteOverride" })
  const defs = Defs.Defs.annotate({ identifier: "LookDefs" })
  const override = Schema.Struct({
    name: may(str), metrics: may(Schema.Struct({
      font: part(font), mono: part(font), type: part(type), space: part(space), density: may(density),
      stroke: part(stroke), radius: part(radius), arrowhead: part(arrowhead), curve: may(curve), label: part(label),
      minText: may(floor), maxWidth: may(maxWidth), readingWidth: may(room)
    }).annotate({ identifier: "LookMetricsOverride" })),
    light: may(tints), dark: may(tints), shapes: may(shapes), markers: may(markers),
    motion: part(motion), rules: may(rules), defs: may(defs)
  }).annotate({ identifier: "LookTypeOverride" })
  const look = Schema.Struct({
    [TypeId]: Schema.tagDefaultOmit(TypeId), name: str, metrics: Schema.Struct({
      font, mono: font, type, space, density, stroke, radius, arrowhead, curve, label, minText: floor, maxWidth,
      readingWidth: room
    }),
    light: palette, dark: Schema.optional(palette), shapes, markers, motion, rules,
    types: Schema.optional(Schema.Record(str, override)), defs: Schema.optional(Defs.Defs)
  }).annotate({ identifier: "Look" })
  // An override's `types` hold overrides one level deep, as a look's do: `forType` reads no deeper.
  const overrides = Schema.Struct({ ...override.fields, types: may(Schema.Record(str, override)) })
    .annotate({ identifier: "LookOverride" })
  return { look: () => look, override: () => overrides }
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
export const LookSchema: Schema.Codec<Look, unknown> = /*#__PURE__*/ built.look()

/**
 * The Schema of an override. Its JSON Schema stays small enough for an agent's context. Its numbers keep the look
 * Schema's ranges; the overrides `Testing.arbitrary` draws also keep their floor at or under 12 px and their type
 * steps and fonts from 12, every built-in look's floor and least step, so the look they make with any built-in one
 * keeps its text over its floor.
 */
export const OverrideSchema: Schema.Codec<Override, unknown> = /*#__PURE__*/ built.override()
