/**
 * The look vocabulary `Look` shares with its plain code (`./look.ts`, `../scene/scene.ts`): a look's types, and the
 * Schemas that read a look, an override and their parts. `Look` re-exports them. Each type a look's Schema reads is
 * the Schema's own: its fields, the ranges it keeps and their docs are written once, on the Schema, and the type is
 * taken from it. `Override` is written out by hand, since it holds overrides by type, which its Schema reads one level
 * deep (B5).
 */
import * as Part from "@effect-diagram/doc/Part"
import * as Text from "@effect-diagram/text/Text"
import * as Order from "effect/Order"
import * as Schema from "effect/Schema"
import * as Struct from "effect/Struct"
import type * as Scene from "../scene/sceneTypes.ts"
import {
  blendMode,
  defs,
  effectNames,
  FinishOverrideSchema,
  FinishSchema,
  type Of,
  within
} from "../scene/sceneTypes.ts"
import * as Motions from "./motion.ts"

const opt = Schema.optionalKey

/** Any finite number, as Mermaid's CSS writes one; `Testing.arbitrary` draws only from `minimum` to `maximum`. */
const drawn = (minimum: number, maximum: number) =>
  Schema.Finite.check(Schema.makeFilter(() => true, { arbitraryConstraint: { minimum, maximum, order: Order.Number } }))

/**
 * A text size in px, 11 to 48. Generated looks keep their steps from 12, every built-in look's least step, so a merged
 * look's text stays over its floor as `audit` asks; decoding keeps the wider range.
 */
const px = /*#__PURE__*/ within(11, 48, 12)

/** The legible floor in px, 11 to 32; generated looks keep it at or under 12, every built-in look's floor. */
const floor = /*#__PURE__*/ within(11, 32, 11, 12)

/** A space, a padding or a corner, in px: 0 to 64. */
const pad = /*#__PURE__*/ within(0, 64)

/** A CSS weight, 100 to 900. */
const weight = /*#__PURE__*/ within(100, 900)

/** A drawing's width, in px: 320 to 4,096. */
const room = /*#__PURE__*/ within(320, 4096)

/** A stroke, in px: 0.5 to 8. */
const line = /*#__PURE__*/ within(0.5, 8)

const _TypeStep = /*#__PURE__*/ (() =>
  Schema.Struct({
    /** The font size, in px. */
    size: px,
    /** The line height, in px: 11 to 96. */
    line: within(11, 96),
    /** The CSS weight. */
    weight
  }))()

/** One step of the type scale: size and line height in px, and weight. */
export interface TypeStep extends Of<typeof _TypeStep> {}

const TypeStepSchema: Schema.Codec<TypeStep> = _TypeStep

/** A face as a look keeps it: its size in the type scale's range, its weight a CSS one, its line height 1 to 2.5. */
const _LookFont =
  /*#__PURE__*/ (() =>
    Text.Font.mapFields((f) => ({ ...f, size: px, weight: opt(weight), lineHeight: opt(within(1, 2.5)) })))()

const LookFont: Schema.Codec<Text.Font> = _LookFont

const _Metrics = /*#__PURE__*/ (() =>
  Schema.Struct({
    /** The face, with its file: the default is a Geist subset (11.6 KB woff2) named "Geist ED". */
    font: LookFont,
    /** The monospaced face, for code and figures that line up. */
    mono: LookFont,
    /** Two text levels for most labels (14 px, 12 px secondary) and a 20 px title. */
    type: Schema.Struct({
      /** Captions and the smallest notes. */
      caption: TypeStepSchema,
      /** Running text. */
      body: TypeStepSchema,
      /** Labels on shapes and lines. */
      label: TypeStepSchema,
      /** Headings of groups and sections. */
      heading: TypeStepSchema,
      /** A drawing's title. */
      title: TypeStepSchema
    }),
    /** A drawing's spacing: its grid, and the room inside boxes and around the drawing. */
    space: Schema.Struct({
      /** The grid step, in px: 1 to 16. */
      grid: within(1, 16),
      /** A node's padding, in px: top and bottom, then left and right. */
      nodePadding: Schema.Tuple([pad, pad]),
      /** A group's padding, in px: a graph draws half of it and 4 more between a group's box and what is in it. */
      groupPadding: pad,
      /** The room around a drawing, in px: on a wide page and on a narrow one. */
      margin: Schema.Struct({
        /** On a wide page. */
        wide: pad,
        /** On a narrow page. */
        narrow: pad
      })
    }),
    /**
     * How close things sit: `compact` draws `space` and a graph's default node and rank spacing at 0.75×, `regular`
     * as given, `airy` at 1.3× (rounded to whole px). A layout's own spacing is drawn as given.
     */
    density: Schema.Literals(["compact", "regular", "airy"]),
    /** Four weights: grid 1, border 1, edge 1.5, emphasis 2 (px). */
    stroke: Schema.Struct({
      /** Gridlines and guides. */
      grid: line,
      /** Shapes' borders. */
      border: line,
      /** Lines between shapes. */
      edge: line,
      /** What is picked out. */
      emphasis: line
    }),
    /** Corner radii, in px. */
    radius: Schema.Struct({
      /** A node's corners. */
      node: pad,
      /** A group's corners. */
      group: pad,
      /** A bar's corners (charts, timelines). */
      bar: pad
    }),
    /** Arrowheads scale with the stroke: a filled triangle, tip on the target's border. */
    arrowhead: Schema.Struct({
      /** Its length, in line widths: 1 to 16. */
      lengthPerStroke: within(1, 16),
      /** Half its width, in line widths: 0.5 to 8. */
      halfWidthPerStroke: within(0.5, 8)
    }),
    /** How lines between shapes bend: in curves, at right angles, or not at all. */
    curve: Schema.Literals(["curved", "orthogonal", "straight"]),
    /** How labels wrap. */
    label: Schema.Struct({
      /**
       * Wrap width in em, 4 to 80; labels wrap before anything shrinks. In a flow down the page one of 10 to 14 is 10,
       * and a wider one five sevenths of itself.
       */
      wrap: within(4, 80),
      /** The most lines a label takes before it is cut short: a whole number, 1 to 20. */
      maxLines: within(1, 20).check(Schema.isInt())
    }),
    /** The legible floor in CSS px: fitting never draws text smaller. The default is 12. */
    minText: floor,
    /** Widths past which a type stops stretching (gantt 1200, XY 960); extra room becomes margin. */
    maxWidth: Schema.Record(Schema.String, room),
    /** The width a drawing gets when a draw gives none, in CSS px (near today's 816 in `standard`); `maxWidth` caps. */
    readingWidth: room
  }))()

/** The half of a look that changes layout. */
export interface Metrics extends Of<typeof _Metrics> {}

const MetricsSchema: Schema.Codec<Metrics> = _Metrics

const _Palette = /*#__PURE__*/ (() =>
  Schema.Struct({
    /** The page behind everything. */
    canvas: Schema.String,
    /** A shape's fill. */
    surface: Schema.String,
    /** A quieter fill: groups, bands, a hovered row. */
    subtle: Schema.String,
    /** Fills that recede: disabled parts, tracks behind bars. */
    muted: Schema.String,
    /** Guides that identify nothing (gridlines); exempt from 3:1. */
    grid: Schema.String,
    /** Shapes' borders, 3:1 on the canvas. */
    border: Schema.String,
    /** Lines between shapes, 3:1 on the canvas. */
    edge: Schema.String,
    /** Lines and marks that stand out. */
    strong: Schema.String,
    /** Text, 4.5:1 on the canvas and surfaces. */
    text: Schema.String,
    /** Secondary text, 4.5:1 as well. */
    text2: Schema.String,
    /** Text on an accent fill. */
    textOnAccent: Schema.String,
    /** The one accent: data marks, tags, focus. */
    accent: Schema.String,
    /** A wash of the accent, for fills that carry it. */
    accentTint: Schema.String,
    /** The accent as a line, 3:1 on the canvas. */
    accentLine: Schema.String,
    /** The accent as text, 4.5:1 on the canvas. */
    accentText: Schema.String,
    /** What failed or is at risk. */
    danger: Schema.String,
    /** A wash of `danger`, for fills. */
    dangerTint: Schema.String,
    /** What needs a look. */
    warning: Schema.String,
    /** What went well. */
    success: Schema.String,
    /** Okabe-Ito, only when categories carry meaning; direct labels past eight. */
    categorical: Schema.Array(Schema.String),
    /** Steps from low to high, for one measure. */
    sequential: Schema.Array(Schema.String),
    /** Steps out from a middle both ways, for a measure with a centre. */
    diverging: Schema.Array(Schema.String),
    /** Dash patterns, as SVG's `stroke-dasharray` takes them. */
    dash: Schema.Struct({
      /** A reply (sequence diagrams' dashed returns). */
      reply: Schema.String,
      /** A line that leads nowhere. */
      deadEnd: Schema.String
    })
  }))()

/**
 * The half of a look that only paints: colours named by the contrast job they do. Every text pair passes 4.5:1, every
 * line that identifies something 3:1, in light and dark (`audit` says where a look of one's own does not). The text of
 * the built-in looks passes APCA |Lc| >= 60 too, but for `mermaid`, whose colours are Mermaid's.
 */
export interface Palette extends Of<typeof _Palette> {}

const PaletteSchema: Schema.Codec<Palette> = _Palette

const _ShapeDef = /*#__PURE__*/ (() =>
  Schema.Struct({
    /** SVG path data in a unit box (0 to 1 each way). */
    path: Schema.String,
    /** Whether it is filled; an outline that is not is only stroked. */
    filled: opt(Schema.Boolean)
  }))()

/** A node outline as SVG path data in a unit box, stretched to the node's box. */
export interface ShapeDef extends Of<typeof _ShapeDef> {}

/** The Schema of a shape: SVG path data, and whether it is filled. */
export const ShapeDefSchema: Schema.Codec<ShapeDef> = _ShapeDef

const _MarkerDef = /*#__PURE__*/ (() =>
  Schema.Struct({
    /** SVG path data in a unit box, its tip at (1, 0.5). */
    path: Schema.String,
    /** How big it is drawn, in line widths: 1 to 16. */
    size: opt(within(1, 16)),
    /** Whether it is filled; one that is not is only stroked. */
    filled: opt(Schema.Boolean)
  }))()

/** A line end as SVG path data in a unit box, tip at (1, 0.5), drawn at `size` times the line width. */
export interface MarkerDef extends Of<typeof _MarkerDef> {}

/** The Schema of a line end: SVG path data, its size in line widths, and whether it is filled. */
export const MarkerDefSchema: Schema.Codec<MarkerDef> = _MarkerDef

const _Style = /*#__PURE__*/ (() =>
  Schema.Struct({
    /** A shape's fill: a palette name, a CSS colour, or a gradient or pattern the look's `defs` name. */
    fill: opt(Schema.String),
    /** A shape's or line's stroke colour. */
    stroke: opt(Schema.String),
    /** A stroke token, or px (Mermaid's `stroke-width:2px`). */
    strokeWidth: opt(Schema.Union([Schema.Literals(["grid", "border", "edge", "emphasis"]), drawn(0, 8)])),
    /** A dash pattern, in px: on, off, and so on. */
    dash: opt(Schema.Array(drawn(0, 16))),
    /** The part's opacity, 0 to 1. */
    opacity: opt(drawn(0, 1)),
    /** A node's shape by name (the look's `shapes` or the type's), drawn by the graph types. */
    shape: opt(Schema.String),
    /** A line's end marker at its target, by name, drawn by the graph types. */
    head: opt(Schema.String),
    /** A line's end marker at its source, by name, drawn by the graph types. */
    tail: opt(Schema.String),
    /** An icon by name, drawn on architecture's services and groups. */
    icon: opt(Schema.String),
    /** Leaves the part undrawn (hide a series, a slice); the part stays in the model. */
    hidden: opt(Schema.Boolean),
    /** Text colour (Mermaid's `color:`). */
    color: opt(Schema.String),
    /** Effects by name in the look's `defs.effects`, on a part's shapes and lines: a shadow, a sticker, a glow. */
    effect: opt(effectNames),
    /** How a part's shapes and lines mix with what is under them. */
    blend: opt(blendMode),
    /** The text's step of the type scale; applied before measuring. */
    size: opt(Schema.Literals(["caption", "body", "label", "heading", "title"])),
    /** The text's weight; applied before measuring. */
    weight: opt(Schema.Literals([400, 500, 600, 700])),
    /** The text's face, the body's or the mono one; applied before measuring. */
    font: opt(Schema.Literals(["body", "mono"]))
  }).annotate({ identifier: "Style" }))()

/**
 * What a rule sets. Colours are palette names (`accent`, `categorical.3`, `danger`) or CSS colours. Its numbers are
 * any finite number, as Mermaid's CSS writes them; the styles `Testing.arbitrary` draws keep strokes to 8 px, dashes
 * to 16 and opacity 0 to 1.
 */
export interface Style extends Of<typeof _Style> {}

/** The Schema of what a rule sets. */
export const StyleSchema: Schema.Codec<Style> = _Style

const _Rule = /*#__PURE__*/ (() =>
  Schema.Struct({
    /** The parts and marks it picks, in the shared `Part.Select` language. */
    when: Part.Select,
    /** What it sets on them. */
    set: StyleSchema
  }).annotate({ identifier: "LookRule" }))()

/** A style rule: the parts and marks it picks, and what it sets. */
export interface Rule extends Of<typeof _Rule> {}

/** The Schema of a style rule. */
export const RuleSchema: Schema.Codec<Rule> = _Rule

/** A rule from what it picks and what it sets: `rule({ role: "edge" }, { stroke: "accent" })`. */
export const rule = (when: Part.Select, set: Style): Rule => ({ when, set })

/**
 * A type's look rules resolved for one model (`Diagram.DrawAttempt.style`): the style a part's marks of one role get, the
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

const _Motion = /*#__PURE__*/ (() =>
  Schema.Struct({
    /** A transition's length, in ms: 0 to 10,000. */
    duration: within(0, 10_000),
    /** The curve a transition moves along when it names none. */
    easing: Motions.CurveSpecSchema,
    /** The preset reveals and hides take when they name none. */
    reveal: opt(Motions.PresetSchema),
    /** The curve of going from one place to another, where that is not `easing` (arriving at rest): for a film to read. */
    travel: opt(Motions.CurveSpecSchema),
    /** Pictures a second, for a look that is animated on twos or threes (every frame unless given): for a film to read. */
    cadence: opt(within(1, 120))
  }))()

/**
 * Motion defaults: a transition's length (ms) and curve, and the preset a timeline's reveals and hides take when they
 * name none (`Motion.timeline`'s `reveal`).
 */
export interface Motion extends Of<typeof _Motion> {}

const MotionSchema: Schema.Codec<Motion> = _Motion

/**
 * A look's brand: an own string key every look carries, so a spread keeps it. Its Schema fills it in when decoding and
 * leaves it out when encoding.
 */
export const TypeId = "~effect-diagram/scene/Look" as const

/** A look's brand, as a type. */
export type TypeId = typeof TypeId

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
  /**
   * How a finished drawing is painted: its colours, defs and surfaces merged by name, each other field whole. It keeps
   * the look's own rows, so to change one style for another, draw in the other look.
   */
  readonly finish?: Partial<Scene.Finish> | undefined
}

/**
 * The Schema of one type's override, as a look's `types` hold them: a look's own fields, each group one level deep, so
 * its JSON Schema stays small enough for an agent's context. It reads no `types`: `forType` reads no deeper.
 */
const _TypeOverride = /*#__PURE__*/ (() => {
  const part = <F extends Schema.Struct.Fields>(s: Schema.Struct<F>) => opt(s.mapFields(Struct.map(opt)))
  const metrics = _Metrics.fields
  // Named, so an override and its `types` share them in a JSON Schema rather than each spelling them out.
  const tints = _Palette.mapFields(Struct.map(opt)).annotate({ identifier: "LookPaletteOverride" })
  return Schema.Struct({
    name: opt(Schema.String),
    metrics: opt(
      Schema.Struct({
        font: part(_LookFont),
        mono: part(_LookFont),
        type: part(metrics.type),
        space: part(metrics.space),
        density: opt(metrics.density),
        stroke: part(metrics.stroke),
        radius: part(metrics.radius),
        arrowhead: part(metrics.arrowhead),
        curve: opt(metrics.curve),
        label: part(metrics.label),
        minText: opt(metrics.minText),
        maxWidth: opt(metrics.maxWidth),
        readingWidth: opt(metrics.readingWidth)
      }).annotate({ identifier: "LookMetricsOverride" })
    ),
    light: opt(tints),
    dark: opt(tints),
    shapes: opt(Schema.Record(Schema.String, ShapeDefSchema)),
    markers: opt(Schema.Record(Schema.String, MarkerDefSchema)),
    motion: part(_Motion),
    rules: opt(Schema.Array(RuleSchema)),
    defs: opt(defs.annotate({ identifier: "LookDefs" })),
    finish: opt(FinishOverrideSchema)
  }).annotate({ identifier: "LookTypeOverride" })
})()

/** One type's override, typed as an `Override` (its `types` never there), for a look's `types`. */
const TypeOverrideSchema: Schema.Codec<Override, unknown> = _TypeOverride

/** The Schema of an override: one type's, and overrides by type one level deep, as a look's `types` hold them (B5). */
export const OverrideSchema: Schema.Codec<Override, unknown> =
  /*#__PURE__*/ (() =>
    Schema.Struct({ ..._TypeOverride.fields, types: opt(Schema.Record(Schema.String, _TypeOverride)) })
      .annotate({ identifier: "LookOverride" }))()

const _Look = /*#__PURE__*/ (() =>
  Schema.Struct({
    /** The brand `isLook` checks: every look has it, whatever made it. */
    [TypeId]: Schema.tagDefaultOmit(TypeId),
    /** Its name, recorded on every scene drawn in it. */
    name: Schema.String,
    /** The half that changes layout: faces, type scale, spacing, strokes, corners, widths. */
    metrics: MetricsSchema,
    /** The light palette. */
    light: PaletteSchema,
    /** A dark palette over the same metrics; writers switch between them without new layout. */
    dark: Schema.optional(PaletteSchema),
    /** Node outlines by name, besides the native ones (`NATIVE_SHAPES`). */
    shapes: Schema.Record(Schema.String, ShapeDefSchema),
    /** Line ends by name. */
    markers: Schema.Record(Schema.String, MarkerDefSchema),
    /** Motion defaults: a transition's length and curve, and the reveal preset. */
    motion: MotionSchema,
    /** Style rules, least specific first among equals in order. */
    rules: Schema.Array(RuleSchema),
    /** Per-type refinements, by type name. */
    types: Schema.optional(Schema.Record(Schema.String, TypeOverrideSchema)),
    /** Gradients, patterns and effects by name. */
    defs: Schema.optional(defs),
    /** How a finished drawing is painted, last of all: a style that is laid on, not drawn (`Finish`). */
    finish: Schema.optional(FinishSchema)
  }).annotate({ identifier: "Look" }))()

/**
 * A look. Its `defs` name gradients and patterns a fill may name instead of a colour, and effects a rule's `effect`
 * names; their colours are tokens or CSS colours, so the dark palette repaints them too.
 */
export interface Look extends Of<typeof _Look> {}

/** The Schema of a look, for files, tools and a board's restyle: its numbers keep the ranges each field states. */
export const LookSchema: Schema.Codec<Look, unknown> = _Look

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
