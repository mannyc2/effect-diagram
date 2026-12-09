/**
 * The interface's icons: lines on a 20-unit square, drawn in the text's colour (`currentColor`) at one stroke, so an
 * icon takes the colour and weight of the words beside it. Decorative: a button or link that holds one names itself
 * in words. The type icons are TypeIcon's.
 */
import * as Array from "effect/Array"
import type { Html } from "effect/ui/html"
import { define } from "./Design.ts"

export const names = [
  "arrow-right",
  "arrow-left",
  "search",
  "chevron-down",
  "close",
  "check",
  "copy",
  "download",
  "external",
  "book",
  "playground",
  "terminal"
] as const
export type Name = (typeof names)[number]

export const sizes = ["md", "sm", "lg"] as const

export interface IconProps {
  readonly name: Name
  readonly size?: (typeof sizes)[number]
}

/** Each icon's shapes: a path's `d`, or a circle as `circle:cx,cy,r`; `dot:` fills the circle. */
const shapes: Readonly<Record<Name, ReadonlyArray<string>>> = {
  "arrow-right": ["M4 10h11M11 5.5 15.5 10 11 14.5"],
  "arrow-left": ["M16 10H5M9 5.5 4.5 10 9 14.5"],
  search: ["circle:8.5,8.5,5.5", "m12.8 12.8 4.2 4.2"],
  "chevron-down": ["M5.5 8 10 12.5 14.5 8"],
  close: ["M5 5l10 10M15 5 5 15"],
  check: ["m4.5 10.5 3.5 3.5 7.5-8"],
  copy: [
    "M9 6.5h5a2.5 2.5 0 0 1 2.5 2.5v5a2.5 2.5 0 0 1-2.5 2.5H9A2.5 2.5 0 0 1 6.5 14V9A2.5 2.5 0 0 1 9 6.5Z",
    "M13.5 4.5V4A1.5 1.5 0 0 0 12 2.5H5A2.5 2.5 0 0 0 2.5 5v7A1.5 1.5 0 0 0 4 13.5h.5"
  ],
  download: ["M10 3v10M5.5 9 10 13.5 14.5 9M4 17h12"],
  external: [
    "M11.5 3.5h5v5M16.5 3.5 9.5 10.5",
    "M8.5 4.5H6A2.5 2.5 0 0 0 3.5 7v7A2.5 2.5 0 0 0 6 16.5h7a2.5 2.5 0 0 0 2.5-2.5v-2.5"
  ],
  book: ["M3 4.5c2.5-1 5-1 7 .8 2-1.8 4.5-1.8 7-.8v11c-2.5-1-5-1-7 .8-2-1.8-4.5-1.8-7-.8Z", "M10 5.3v11"],
  playground: ["M3.5 5.5h6M3.5 10h4M3.5 14.5h6", "circle:14.5,10,3.6", "dot:14.5,10,1.3"],
  terminal: [
    "M5 3.5h10A2.5 2.5 0 0 1 17.5 6v8a2.5 2.5 0 0 1-2.5 2.5H5A2.5 2.5 0 0 1 2.5 14V6A2.5 2.5 0 0 1 5 3.5Z",
    "m6 8 2.5 2L6 12M10.5 12.5H14"
  ]
}

const shape = <M>(h: Html.H<M>, s: string) => {
  const circle = /^(circle|dot):([\d.]+),([\d.]+),([\d.]+)$/.exec(s)
  if (circle === null) return h.path.attr("d", s)
  const [, kind = "", cx = "", cy = "", r = ""] = circle
  return h.circle.attrs({ cx, cy, r, ...(kind === "dot" ? { fill: "currentColor", stroke: "none" } : {}) })
}

export const Icon = <M>(h: Html.H<M>, { name, size = "md" }: IconProps) =>
  h.svg.attrs({
    class: "icon",
    viewBox: "0 0 20 20",
    "aria-hidden": "true",
    "data-size": size,
    "data-icon": name
  }).children(...Array.map(shapes[name], (s) => shape(h, s)))

export const spec = define<IconProps>()({
  name: "Icon",
  group: "Primitives",
  summary: "An icon for the interface, drawn in the colour of the words beside it.",
  variants: { name: names, size: sizes },
  props: {
    name: { about: "Which icon." },
    size: { default: `"md"`, about: "16 px for small controls, 20 px beside body text, 24 px beside a heading." }
  },
  stage: "compact",
  demo: (h, choice) => Icon(h, choice)
})
