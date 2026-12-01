/**
 * The Schemas of `Mark`'s types, for what decodes a picture: a scene read back from JSON, the command line,
 * a test. Drawing needs none of them, so they live apart from `Mark.ts` and only readers import them.
 */
import { Schema } from "effect"
import type * as M from "./Mark.ts"

const N = Schema.Finite

export const Point = Schema.Struct({ x: N, y: N })
export const Box = Schema.Struct({ x: N, y: N, width: N, height: N })

export const Segment = Schema.Union([
  Schema.Tuple([Schema.Literal("M"), N, N]),
  Schema.Tuple([Schema.Literal("L"), N, N]),
  Schema.Tuple([Schema.Literal("C"), N, N, N, N, N, N]),
  Schema.Tuple([Schema.Literal("Z")])
])

/** An icon or a formula's box and path. A resolver's own SVG isn't read: what JSON holds is no host's resolver. */
export const Inline = Schema.Struct({
  x: N,
  width: N,
  height: N,
  path: Schema.optional(Schema.String),
  viewBox: Schema.optional(Schema.Tuple([N, N])),
  stroked: Schema.optional(Schema.Boolean)
})

export const Run = Schema.Struct({
  text: Schema.String,
  bold: Schema.optional(Schema.Boolean),
  italic: Schema.optional(Schema.Boolean),
  code: Schema.optional(Schema.Boolean),
  strike: Schema.optional(Schema.Boolean),
  href: Schema.optional(Schema.String),
  inline: Schema.optional(Inline)
})

export const TextLine = Schema.Struct({ runs: Schema.Array(Run), width: N, baseline: N })

export const Align = Schema.Literals(["start", "middle", "end"])

export const Words = Schema.Struct({
  size: N,
  lineHeight: N,
  align: Align,
  lines: Schema.Array(TextLine),
  width: N,
  height: N,
  weight: Schema.optional(N),
  mono: Schema.optional(Schema.Boolean)
})

export const Shape = Schema.Union([
  Schema.Struct({ type: Schema.Literal("box"), x: N, y: N, width: N, height: N, radius: Schema.optional(N) }),
  Schema.Struct({ type: Schema.Literal("ellipse"), cx: N, cy: N, rx: N, ry: N }),
  Schema.Struct({ type: Schema.Literal("path"), segments: Schema.Array(Segment) }),
  Schema.Struct({ type: Schema.Literal("text"), x: N, y: N, width: N, height: N })
])

/** A tone: a name, or tones mixed by weight. */
export const Tone = Schema.Union([Schema.String, Schema.Struct({ mix: Schema.Array(Schema.Tuple([Schema.String, N])) })])

const Angle = Schema.optional(N)

/** A part of the model, as the path to it. */
const Of = Schema.Array(Schema.Union([Schema.String, N]))

/**
 * The Schema of a mark as data, for what keeps one and reads it back, as a board's Model keeps the marks of a drag's
 * preview: its shape, words, effects and tones, and the parts it joins. Drawing needs none of it.
 *
 * @stability stable
 * @category schemas
 * @since 0.1.0
 */
export const Mark = Schema.Struct({
  id: Schema.String,
  role: Schema.String,
  of: Of,
  row: Schema.optional(Schema.String),
  layer: Schema.optional(Schema.String),
  joins: Schema.optional(Schema.Array(Of)),
  kind: Schema.optional(Schema.String),
  shape: Shape,
  fill: Schema.optional(Tone),
  stroke: Schema.optional(Tone),
  strokeWidth: Schema.optional(N),
  dash: Schema.optional(Schema.Literals(["dashed", "dotted"])),
  march: Schema.optional(Schema.Literals(["fast", "slow"])),
  words: Schema.optional(Words),
  ink: Schema.optional(Tone),
  turn: Schema.optional(Schema.Struct({ angle: N, x: N, y: N })),
  scale: Schema.optional(Schema.Struct({ by: N, x: N, y: N })),
  opacity: Schema.optional(N),
  style: Schema.optional(Schema.Record(Schema.String, Schema.String)),
  link: Schema.optional(Schema.Struct({ href: Schema.String, title: Schema.optional(Schema.String), target: Schema.optional(Schema.String) })),
  title: Schema.optional(Schema.String),
  name: Schema.optional(Schema.String),
  press: Schema.optional(Schema.Boolean),
  pressed: Schema.optional(Schema.Boolean),
  card: Schema.optional(Schema.Boolean),
  image: Schema.optional(Schema.Struct({ href: Schema.String, fit: Schema.optional(Schema.Literals(["contain", "fill"])) })),
  gradient: Schema.optional(Schema.Struct({ angle: Angle, stops: Schema.Array(Schema.Struct({ at: N, tone: Schema.String, opacity: Schema.optional(N) })) })),
  mask: Schema.optional(Schema.Struct({ angle: Angle, stops: Schema.Array(Schema.Struct({ at: N, opacity: N })) })),
  blur: Schema.optional(N),
  glow: Schema.optional(Schema.Struct({ tone: Schema.String, blur: N, opacity: Schema.optional(N) })),
  grain: Schema.optional(N),
  trace: Schema.optional(N)
}).annotate({
  title: "Mark",
  description: "One box, ellipse, path or piece of text of a drawing, with the id that names it across drawings, its role, and the part of the model it draws"
})

/**
 * The Schema of a picture as data, for what keeps one and reads it back, as a board's Model keeps a drag's preview:
 * its title, its size and its marks with their words, effects and tones, and the parts each joins. A resolver's own
 * SVG isn't read back, since what JSON holds is no host's resolver. Drawing needs none of it.
 *
 * @stability stable
 * @category schemas
 * @since 0.1.0
 */
export const Picture = Schema.Struct({
  title: Schema.optional(Schema.String.annotate({ description: "What a screen reader calls the drawing. A picture with no title has none" })),
  width: N,
  height: N,
  marks: Schema.Array(Mark),
  description: Schema.optional(Schema.String)
}).annotate({ title: "Picture", description: "A drawing as marks, at its size" })

/**
 * A drawing as marks, at its size, as `Mark.ts` writes it: the type of the name the Schema has, so `Picture.Picture`
 * is both, as `Mark.Mark` is.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Picture = M.Picture

/** The Schema's types and Mark's are the same; this holds them to it. */
export type Same = [typeof Mark.Type extends M.Mark ? true : false, (typeof Picture)["Type"] extends M.Picture ? true : false]
export const same: Same = [true, true]
