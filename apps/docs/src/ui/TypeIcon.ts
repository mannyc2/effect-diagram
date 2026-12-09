/**
 * A diagram type's icon: its glyph from glyphs.ts, points and lines in ink with one part in the type's own hue, so a
 * type looks the same wherever it is named: on a card, in a picker, beside its page's title. Decorative; the type's
 * name is always written beside it. An example of a type of its own (`custom`) has a glyph of its own.
 */
import * as Array from "effect/Array"
import type { Html } from "effect/ui/html"
import { type Key, keys } from "../keys.ts"
import { define } from "./Design.ts"
import { glyphs, type Shape } from "./glyphs.ts"

export const sizes = ["md", "sm", "lg", "xl"] as const
/** `ink` on paper and cards; `inverse` on an ink surface, such as GuideCard's; `faint` for a type not drawn yet. */
export const tones = ["ink", "inverse", "faint"] as const

export interface TypeIconProps {
  readonly type: Key | "custom"
  readonly size?: (typeof sizes)[number]
  readonly tone?: (typeof tones)[number]
}

/** A type of the example's own: a box handing a line to a dot, in the accent of the first type. */
const custom: readonly [number, ReadonlyArray<Shape>] = [
  1,
  [
    { tag: "rect", role: "mark", x: 3, y: 7, width: 9, height: 10, rx: 2.4, extra: {} },
    { tag: "path", role: "line", d: "M12 12h6", extra: {} },
    { tag: "circle", role: "ink", cx: 19.5, cy: 12, r: 2, extra: {} }
  ]
]

const shape = <M>(h: Html.H<M>, s: Shape) => {
  const paint = { class: `type-icon-${s.role}`, ...s.extra }
  switch (s.tag) {
    case "rect":
      return h.rect.attrs({
        x: `${s.x}`,
        y: `${s.y}`,
        width: `${s.width}`,
        height: `${s.height}`,
        rx: `${s.rx}`,
        ...paint
      })
    case "circle":
      return h.circle.attrs({ cx: `${s.cx}`, cy: `${s.cy}`, r: `${s.r}`, ...paint })
    case "ellipse":
      return h.ellipse.attrs({ cx: `${s.cx}`, cy: `${s.cy}`, rx: `${s.rx}`, ry: `${s.ry}`, ...paint })
    case "path":
      return h.path.attrs({ d: s.d, ...paint })
  }
}

export const TypeIcon = <M>(h: Html.H<M>, { size = "md", tone = "ink", type }: TypeIconProps) => {
  const [hue, shapes] = type === "custom" ? custom : glyphs[type]
  return h.svg.attrs({
    class: "type-icon",
    viewBox: "0 0 24 24",
    "aria-hidden": "true",
    "data-size": size,
    "data-tone": tone,
    "data-hue": `${hue}`,
    "data-type": type
  }).children(...Array.map(shapes, (s) => shape(h, s)))
}

export const spec = define<TypeIconProps>()({
  name: "TypeIcon",
  group: "Primitives",
  summary: "Each diagram type's icon, in ink with one part in the type's hue.",
  variants: { type: [...keys, "custom"], size: sizes, tone: tones },
  props: {
    type: { about: "The type, by its key; `custom` for an example's own type." },
    size: { default: `"md"`, about: "18, 24, 32 or 64 px." },
    tone: { default: `"ink"`, about: "Ink on paper, paper on ink, or faint for a type with nothing drawn yet." }
  },
  stage: "compact",
  // An inverse icon is drawn on ink, where it is used.
  demo: (h, choice) => h.span.attrs({ class: "type-icon-demo", "data-tone": choice.tone }).children(TypeIcon(h, choice))
})
