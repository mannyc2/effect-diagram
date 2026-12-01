/**
 * Styles. A style is data: the ground the character stands on, its line, the tones of the box's three lit faces and
 * of each feature, and the effects a mark has, grain and glow. `piecesOf` turns one into a piece for every part, so a
 * style is a figure's fourth stage, as a skin is a renderer in David Hill's engine.
 *
 * A style is code-backed data, not a look of rules alone, because a rule paints every mark of a part one tone, and an
 * eye is a white, a pupil and a glint (REWRITE.md at f57f40e5a, "From the character engine", idea 3). Rules still paint over a
 * style, a part at a time.
 *
 * @since 0.1.0
 */
import { Schema } from "effect"
import type { Mark, Type } from "../../src/index.ts"
import type * as Layout from "./Layout.ts"

/**
 * A style: its name, its label and a line about it, and its tones and effects.
 *
 * @stability unstable
 * @category schemas
 * @since 0.1.0
 */
export const Style = Schema.Struct({
  name: Schema.String,
  label: Schema.String,
  about: Schema.String,
  ground: Schema.String,
  line: Schema.String,
  width: Schema.Finite,
  front: Schema.String,
  side: Schema.String,
  top: Schema.String,
  eye: Schema.String,
  ink: Schema.String,
  glint: Schema.String,
  mouth: Schema.String,
  hand: Schema.String,
  paper: Schema.String,
  tape: Schema.String,
  stamp: Schema.String,
  shadow: Schema.String,
  guides: Schema.optionalKey(Schema.String.annotate({ description: "The construction lines' tone, where the style draws them" })),
  grain: Schema.optionalKey(Schema.Finite),
  glow: Schema.optionalKey(Schema.Finite.annotate({ description: "How far a line's glow spreads, in pixels" }))
}).annotate({ title: "Style", description: "How a character is drawn: its tones, its line and its effects" })

/**
 * A style.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Style = typeof Style.Type

/**
 * The styles, the house style first.
 *
 * @stability unstable
 * @category constants
 * @since 0.1.0
 */
export const STYLES: ReadonlyArray<Style> = [
  {
    name: "kraft",
    label: "Kraft",
    about: "The house style: brown board, white mittens and a warm paper ground.",
    ground: "#f5f1e8",
    line: "#3b2f22",
    width: 2,
    front: "#d2a46e",
    side: "#b0804b",
    top: "#e4bf8c",
    eye: "#ffffff",
    ink: "#2a211a",
    glint: "#ffffff",
    mouth: "#5a2a22",
    hand: "#ffffff",
    paper: "#fbfaf6",
    tape: "rgba(255, 238, 200, 0.6)",
    stamp: "#c2410c",
    shadow: "#3b2f22"
  },
  {
    name: "pencil",
    label: "Pencil",
    about: "Graphite on white, with the blue lines the box is built from.",
    ground: "#f7f7f4",
    line: "#3a3a3a",
    width: 1.6,
    front: "#fbfbf9",
    side: "#e4e4e0",
    top: "#f0f0ec",
    eye: "#ffffff",
    ink: "#2b2b2b",
    glint: "#ffffff",
    mouth: "#3a3a3a",
    hand: "#fbfbf9",
    paper: "#ffffff",
    tape: "rgba(0, 0, 0, 0.06)",
    stamp: "#cfcfca",
    shadow: "#555555",
    guides: "#5b8fd6",
    grain: 0.18
  },
  {
    name: "ink",
    label: "Ink",
    about: "A comic's line: heavy outlines, white faces and a solid black side.",
    ground: "#ffffff",
    line: "#000000",
    width: 3.2,
    front: "#ffffff",
    side: "#111111",
    top: "#ffffff",
    eye: "#ffffff",
    ink: "#000000",
    glint: "#ffffff",
    mouth: "#000000",
    hand: "#ffffff",
    paper: "#ffffff",
    tape: "#e5e5e5",
    stamp: "#000000",
    shadow: "#000000"
  },
  {
    name: "blueprint",
    label: "Blueprint",
    about: "White lines on blue, every edge drawn, the hidden ones too.",
    ground: "#1d3f73",
    line: "#e6f0ff",
    width: 1.4,
    front: "rgba(255, 255, 255, 0.06)",
    side: "rgba(255, 255, 255, 0.12)",
    top: "rgba(255, 255, 255, 0.18)",
    eye: "rgba(255, 255, 255, 0.1)",
    ink: "#e6f0ff",
    glint: "#1d3f73",
    mouth: "rgba(230, 240, 255, 0.3)",
    hand: "rgba(255, 255, 255, 0.08)",
    paper: "rgba(255, 255, 255, 0.12)",
    tape: "rgba(255, 255, 255, 0.15)",
    stamp: "#9cc3ff",
    shadow: "#0b2347",
    guides: "#9cc3ff"
  },
  {
    name: "neon",
    label: "Neon",
    about: "Tubes of light on a dark wall.",
    ground: "#0b0b14",
    line: "#ff4fd8",
    width: 2.2,
    front: "#141428",
    side: "#0f0f1f",
    top: "#1a1a33",
    eye: "#0b0b14",
    ink: "#5ef0ff",
    glint: "#ffffff",
    mouth: "#0b0b14",
    hand: "#141428",
    paper: "#141428",
    tape: "rgba(94, 240, 255, 0.25)",
    stamp: "#ff4fd8",
    shadow: "#ff4fd8",
    glow: 6
  },
  {
    name: "riso",
    label: "Riso",
    about: "Two inks, fluorescent pink and blue, printed with grain.",
    ground: "#f4efe6",
    line: "#2a5bd7",
    width: 2.4,
    front: "#ff6f91",
    side: "#2a5bd7",
    top: "#ffa3b8",
    eye: "#f4efe6",
    ink: "#2a5bd7",
    glint: "#f4efe6",
    mouth: "#2a5bd7",
    hand: "#ff6f91",
    paper: "#f4efe6",
    tape: "rgba(42, 91, 215, 0.25)",
    stamp: "#2a5bd7",
    shadow: "#2a5bd7",
    grain: 0.15
  }
]

/**
 * A style by its name, from the six or a longer list such as `Styles.ALL`, or the house style.
 *
 * @stability unstable
 * @category getters
 * @since 0.1.0
 */
export const styleOf = (name: string, styles: ReadonlyArray<Style> = STYLES): Style => styles.find((style) => style.name === name) ?? HOUSE

/**
 * The styles with more after them: each extra whose name is new joins at the end, and one whose name is taken takes
 * that style's place.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const including = (extra: ReadonlyArray<Style>, styles: ReadonlyArray<Style> = STYLES): ReadonlyArray<Style> => {
  const byName = new Map(styles.map((style) => [style.name, style]))
  for (const style of extra) byName.set(style.name, style)
  return [...byName.values()]
}

/**
 * The house style, kraft.
 *
 * @stability unstable
 * @category constants
 * @since 0.1.0
 */
export const HOUSE: Style = STYLES[0]!

const path = (segments: ReadonlyArray<Mark.Segment>): Mark.Shape => ({ type: "path", segments })

/**
 * A mark's opacity, left out where it shows whole.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const shown = (opacity: number): Readonly<{ opacity?: number }> => (opacity >= 0.999 ? {} : { opacity: Math.max(0, opacity) })

/**
 * The effects a style gives a mark: its grain, and its glow, where the mark glows, so a mark drawn beside the
 * character, as an emote is, looks drawn by the same hand.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const effectsOf = (style: Style, glows = true): Partial<Mark.Mark> => ({
  ...(style.grain === undefined ? {} : { grain: style.grain }),
  ...(style.glow === undefined || !glows ? {} : { glow: { tone: style.line, blur: style.glow, opacity: 0.85 } })
})

const effects = effectsOf

const CLEAR = "rgba(0, 0, 0, 0)"

const FACE_TONE = { front: "front", left: "side", right: "side", top: "top", bottom: "top" } as const

/**
 * A piece for every part, drawn in a style.
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const piecesOf = (style: Style): Type.Pieces<Layout.Places> => ({
  diagram: ({ instance, place }) => [
    { id: "ground", role: "ground", of: instance.of, shape: { type: "box", x: 0, y: 0, width: place.width, height: place.height }, fill: style.ground },
    {
      id: "shadow",
      role: "shadow",
      of: instance.of,
      shape: { type: "ellipse", cx: place.shadow.cx, cy: place.shadow.cy, rx: place.shadow.rx, ry: place.shadow.ry },
      fill: style.shadow,
      opacity: 0.16 * place.shadow.opacity
    }
  ],
  body: ({ instance, place }) => [
    ...place.faces.map((face): Mark.Mark => ({
      id: `body.${face.side}`,
      role: "face",
      kind: face.side,
      of: instance.of,
      shape: path(face.path),
      fill: style[FACE_TONE[face.side]],
      stroke: style.line,
      strokeWidth: style.width,
      ...effects(style, true),
      ...shown(face.shown),
      ...(face.shown > 0.3 && face.side !== "bottom" ? { press: true, title: `The box's ${face.side}` } : {})
    })),
    // The inside, dark under the top where the flaps open, and a crease at each bottom corner of the front.
    { id: "body.inside", role: "inside", of: instance.of, shape: path(place.inside.path), fill: style.side, ...shown(place.inside.shown) },
    { id: "body.inside.shade", role: "inside", of: instance.of, shape: path(place.inside.path), fill: "#000000", ...shown(place.inside.shown * 0.55) },
    ...place.dents.map((dent, at): Mark.Mark => ({
      id: `body.dent.${at === 0 ? "left" : "right"}`,
      role: "dent",
      of: instance.of,
      shape: path(dent.path),
      fill: "none",
      stroke: style.line,
      strokeWidth: style.width * 0.75,
      ...shown(dent.shown)
    })),
    ...(style.guides === undefined
      ? []
      : [{ id: "body.guides", role: "guide", of: instance.of, shape: path(place.guides), fill: "none", stroke: style.guides, strokeWidth: 1, dash: "dashed" as const, opacity: 0.7 }])
  ],
  postage: ({ instance, place }) => {
    const { label, tape, stamp } = place
    const ink = { fill: "none", stroke: style.ink, ...effects(style, true) }
    return [
      { id: "tape.top", role: "tape", of: instance.of, shape: path(tape.top), fill: style.tape, ...shown(tape.shownTop) },
      { id: "tape.front", role: "tape", of: instance.of, shape: path(tape.front), fill: style.tape, ...shown(tape.shownFront) },
      { id: "label.paper", role: "label", of: instance.of, shape: path(label.paper), fill: style.paper, stroke: style.line, strokeWidth: style.width * 0.6, ...shown(label.shown) },
      { id: "label.lines", role: "label", of: instance.of, shape: path(label.lines), ...ink, strokeWidth: 1.2, ...shown(label.shown) },
      { id: "label.bars", role: "label", of: instance.of, shape: path(label.bars), ...ink, strokeWidth: 1.6, ...shown(label.shown) },
      { id: "stamp.paper", role: "stamp", of: instance.of, shape: path(stamp.paper), fill: style.paper, stroke: style.line, strokeWidth: style.width * 0.6, dash: "dotted", ...shown(stamp.shown) },
      { id: "stamp.art", role: "stamp", of: instance.of, shape: path(stamp.art), fill: style.stamp, ...shown(stamp.shown) },
      { id: "stamp.postmark", role: "stamp", of: instance.of, shape: path(stamp.postmark), ...ink, strokeWidth: 1.1, ...shown(stamp.shown * 0.7) },
      { id: "stamp.cancel", role: "stamp", of: instance.of, shape: path(stamp.cancel), ...ink, strokeWidth: 1.1, ...shown(stamp.shown * 0.7) }
    ]
  },
  eye: ({ instance, place }) => [
    { id: `eye.${instance.key}.white`, role: "eye", of: instance.of, shape: path(place.white), fill: style.eye, stroke: style.line, strokeWidth: style.width * 0.8, ...effects(style, true), ...shown(place.shown) },
    { id: `eye.${instance.key}.pupil`, role: "pupil", of: instance.of, shape: path(place.pupil), fill: style.ink, ...effects(style, true), ...shown(place.shown * place.pupilShown) },
    { id: `eye.${instance.key}.glint`, role: "glint", of: instance.of, shape: path(place.glint), fill: style.glint, ...shown(place.shown * place.glintShown) },
    { id: `eye.${instance.key}.grip`, role: "grip", of: instance.of, shape: path(place.grip), fill: CLEAR, ...(place.shown > 0.3 ? { press: true, title: `The ${instance.key} eye: drag it to look` } : {}) }
  ],
  brow: ({ instance, place }) => [{ id: `brow.${instance.key}`, role: "brow", of: instance.of, shape: path(place.path), fill: style.ink, ...effects(style, true), ...shown(place.shown) }],
  mouth: ({ instance, place }) => [
    { id: "mouth", role: "mouth", of: instance.of, shape: path(place.path), fill: style.mouth, stroke: style.ink, strokeWidth: style.width * 0.9, ...effects(style, true), ...shown(place.shown) },
    // The teeth, white as the eyes, under the upper lip: always drawn, clear until they show, so any two drawings blend.
    { id: "mouth.teeth", role: "teeth", of: instance.of, shape: path(place.teeth), fill: style.eye, stroke: style.ink, strokeWidth: style.width * 0.35, ...effects(style, true), ...shown(place.shown * place.teethShown) },
    { id: "mouth.grip", role: "grip", of: instance.of, shape: path(place.grip), fill: CLEAR, ...(place.shown > 0.3 ? { press: true, title: "The mouth: drag it down to open it" } : {}) }
  ],
  flap: ({ instance, place }) => [
    {
      id: `flap.${instance.key}`,
      role: "flap",
      of: instance.of,
      shape: path(place.path),
      fill: place.inner ? style.side : style.top,
      stroke: style.line,
      strokeWidth: style.width,
      ...effects(style, true),
      ...shown(place.shown),
      ...(place.shown > 0.3 ? { press: true, title: `The ${instance.key} flap: drag it to swing it open or shut` } : {})
    }
  ],
  tape: ({ instance, place }) => [
    // Packing tape: a flat pale strip with a glossy middle, its end torn across.
    { id: "tape.edge", role: "tape", of: instance.of, shape: path(place.strip), fill: "none", stroke: style.line, strokeWidth: place.width + style.width * 0.9, ...shown(place.shown) },
    { id: "tape.strip", role: "tape", of: instance.of, shape: path(place.strip), fill: "none", stroke: style.paper, strokeWidth: place.width, ...shown(place.shown) },
    { id: "tape.shine", role: "tape", of: instance.of, shape: path(place.strip), fill: "none", stroke: style.tape, strokeWidth: place.width * 0.45, ...shown(place.shown) },
    { id: "tape.pad", role: "tape", of: instance.of, shape: path(place.pad), fill: style.paper, stroke: style.line, strokeWidth: style.width * 0.6, ...shown(place.shown) }
  ],
  beam: ({ instance, place }) => [
    { id: "beam.fan", role: "beam", of: instance.of, shape: path(place.fan), fill: style.stamp, ...shown(place.shown * 0.13) },
    { id: "beam.line", role: "beam", of: instance.of, shape: path(place.line), fill: style.stamp, ...effects(style, true), ...shown(place.shown) }
  ],
  hand: ({ instance, place }) => {
    const mitten = { of: instance.of, fill: style.hand, stroke: style.line, strokeWidth: style.width * 0.85, ...effects(style, true) }
    return [
      ...place.fingers.map((finger, at): Mark.Mark => ({ id: `hand.${instance.key}.finger.${at}`, role: "finger", shape: path(finger), ...mitten })),
      { id: `hand.${instance.key}.thumb`, role: "thumb", shape: path(place.thumb), ...mitten },
      { id: `hand.${instance.key}.palm`, role: "palm", shape: path(place.palm), ...mitten }
    ]
  }
})
