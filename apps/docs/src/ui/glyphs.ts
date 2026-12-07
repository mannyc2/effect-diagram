/**
 * The 33 type icons as data, from sketch A: points and lines on a 24-unit square, the grammar the drawings use. Each
 * type has its hue (1 to 12, `--hue-<n>`) and its shapes, each with a paint role that TypeIcon.css turns into fill
 * and stroke: `line` an ink stroke, `ink` an ink fill, `accent` the type's hue, `mark` the hue outlined in ink,
 * `faint` a faint stroke, `accent-line` a stroke in the hue. The root carries the stroke's width and caps, so a
 * shape's own `stroke-width` here wins over it.
 */
import type { Key } from "../keys.ts"

export type Role = "line" | "ink" | "accent" | "mark" | "faint" | "accent-line"

/** What a shape sets beyond its geometry and role. */
export interface Extra {
  readonly "stroke-width"?: string
  readonly "stroke-dasharray"?: string
  readonly "stroke-opacity"?: string
  readonly "fill-opacity"?: string
  readonly "stroke-linecap"?: "butt"
}

export type Shape =
  | {
    readonly tag: "rect"
    readonly role: Role
    readonly x: number
    readonly y: number
    readonly width: number
    readonly height: number
    readonly rx: number
    readonly extra: Extra
  }
  | {
    readonly tag: "circle"
    readonly role: Role
    readonly cx: number
    readonly cy: number
    readonly r: number
    readonly extra: Extra
  }
  | {
    readonly tag: "ellipse"
    readonly role: Role
    readonly cx: number
    readonly cy: number
    readonly rx: number
    readonly ry: number
    readonly extra: Extra
  }
  | { readonly tag: "path"; readonly role: Role; readonly d: string; readonly extra: Extra }

const r = (role: Role, x: number, y: number, width: number, height: number, rx: number, extra: Extra = {}): Shape => ({
  tag: "rect",
  role,
  x,
  y,
  width,
  height,
  rx,
  extra
})
const c = (role: Role, cx: number, cy: number, radius: number, extra: Extra = {}): Shape => ({
  tag: "circle",
  role,
  cx,
  cy,
  r: radius,
  extra
})
const e = (role: Role, cx: number, cy: number, rx: number, ry: number, extra: Extra = {}): Shape => ({
  tag: "ellipse",
  role,
  cx,
  cy,
  rx,
  ry,
  extra
})
const p = (role: Role, d: string, extra: Extra = {}): Shape => ({ tag: "path", role, d, extra })

/** Each type's hue and shapes. */
export const glyphs: Readonly<Record<Key, readonly [hue: number, shapes: ReadonlyArray<Shape>]>> = {
  agentflow: [12, [
    p("line", "M18.2 7.3A8 8 0 1 0 20 12"),
    p("line", "m15.5 7.4 2.8.1.2-2.8"),
    c("mark", 12, 12, 3, { "stroke-width": "1.5" }),
    c("ink", 4.4, 14.5, 1.4)
  ]],
  architecture: [5, [
    p("line", "M5 5l5 5M19 5l-5 5M5 19l5-5M19 19l-5-5"),
    r("mark", 9, 9, 6, 6, 1.6),
    c("ink", 4.5, 4.5, 2),
    c("ink", 19.5, 4.5, 2),
    c("ink", 4.5, 19.5, 2),
    c("line", 19.5, 19.5, 2)
  ]],
  block: [4, [
    r("line", 3, 3, 8, 7.5, 1.8),
    r("mark", 13, 3, 8, 7.5, 1.8),
    r("line", 3, 13, 18, 8, 1.8)
  ]],
  c4: [3, [
    c("line", 6.5, 6, 2.7),
    p("line", "M2.5 14.5c0-3 1.8-4.6 4-4.6s4 1.6 4 4.6"),
    p("line", "M10.5 12h2.5"),
    r("mark", 13, 7, 8.5, 12, 2.2),
    p("line", "M15.4 11h3.7M15.4 14.4h2.5")
  ]],
  class: [3, [
    r("line", 4.5, 3, 15, 18, 2.6),
    p("line", "M4.5 8.6h15"),
    r("accent", 5.3, 3.8, 13.4, 4, 1.6),
    p("line", "M7.5 12.3h7M7.5 16.4h5")
  ]],
  cynefin: [6, [
    p("line", "M12 2.5v6.2M12 15.3v6.2M2.5 12h6.2M15.3 12h6.2"),
    c("mark", 12, 12, 3.3, { "stroke-width": "1.5" }),
    c("ink", 6.5, 6.5, 1.3),
    c("ink", 17.5, 6.5, 1.3),
    c("ink", 6.5, 17.5, 1.3),
    c("ink", 17.5, 17.5, 1.3)
  ]],
  er: [5, [
    r("line", 2.5, 7.5, 7, 9, 1.8),
    r("mark", 14.5, 7.5, 7, 9, 1.8),
    p("line", "M9.5 12h5M12 12l2.5-2.6M12 12l2.5 2.6")
  ]],
  eventmodeling: [5, [
    p("line", "M3 12h18", { "stroke-opacity": ".4" }),
    r("mark", 2.5, 3.5, 6, 6, 1.2, { "stroke-width": "1.4" }),
    r("line", 9, 14.5, 6, 6, 1.2),
    r("ink", 15.5, 3.5, 6, 6, 1.2),
    p("line", "M8.5 9.5l2 4.5M15 14.5l2-4.5")
  ]],
  flowchart: [1, [
    r("line", 6, 2.5, 12, 6, 2.2),
    p("line", "M12 8.5v6"),
    p("line", "M9.6 12.6 12 15.2l2.4-2.6"),
    r("mark", 6, 15.5, 12, 6, 2.2),
    c("ink", 12, 8.6, 1.5)
  ]],
  gantt: [6, [
    p("line", "M3 21h18"),
    r("ink", 3, 3.5, 9, 4, 2),
    r("mark", 8, 9.5, 10, 4, 2, { "stroke-width": "1.2" }),
    r("line", 13, 15.5, 8, 4, 2)
  ]],
  gitgraph: [7, [
    p("line", "M6 3v18"),
    p("line", "M6 7.5c0 4 11 2 11 7v1.5c0 3-7 2.5-11 4.5"),
    c("ink", 6, 5, 2.1),
    c("mark", 17, 14, 2.4, { "stroke-width": "1.4" }),
    c("ink", 6, 20, 2.1)
  ]],
  info: [9, [
    c("line", 12, 12, 8.6),
    p("line", "M12 11v6"),
    c("mark", 12, 7.6, 1.4, { "stroke-width": "1" })
  ]],
  ishikawa: [1, [
    p("line", "M2.5 12h15.5M7 12 4.5 6.5M12 12 9.5 6.5M7 12l-2.5 5.5M12 12l-2.5 5.5M16.5 12 14 6.5M16.5 12 14 17.5"),
    c("mark", 20, 12, 2.5, { "stroke-width": "1.5" })
  ]],
  journey: [8, [
    p("line", "M3 17 8 10l5 4 5-8 3 3.5"),
    c("ink", 3, 17, 1.6),
    c("ink", 8, 10, 1.6),
    c("ink", 13, 14, 1.6),
    c("mark", 18, 6, 2.3, { "stroke-width": "1.3" }),
    c("ink", 21, 9.5, 1.4)
  ]],
  kanban: [7, [
    r("ink", 3, 4, 5, 4, 1.2),
    r("line", 3, 9.5, 5, 4, 1.2),
    r("mark", 9.5, 4, 5, 4, 1.2, { "stroke-width": "1.3" }),
    r("line", 16, 4, 5, 4, 1.2),
    r("line", 16, 9.5, 5, 4, 1.2),
    r("line", 16, 15, 5, 4, 1.2)
  ]],
  mindmap: [10, [
    p("line", "M12 12C9 12 8 6 4.5 6M12 12c3 0 4-6.5 7.5-6.5M12 12c-3 0-4 6.5-7.5 6.5M12 12c3 0 4 6 7.5 6"),
    c("ink", 12, 12, 3),
    c("ink", 4.5, 6, 1.7),
    c("mark", 19.5, 5.5, 2.1, { "stroke-width": "1.2" }),
    c("ink", 4.5, 18.5, 1.7),
    c("ink", 19.5, 18, 1.7)
  ]],
  packet: [6, [
    r("line", 2.5, 5, 19, 6, 1.4),
    p("line", "M8.8 5v6M15.2 5v6"),
    r("mark", 2.5, 13, 12.5, 6, 1.4),
    r("line", 15, 13, 6.5, 6, 1.4)
  ]],
  pie: [9, [
    c("line", 12, 12, 8.6),
    p("mark", "M12 12V3.4a8.6 8.6 0 0 1 8.2 11.2Z")
  ]],
  quadrant: [1, [
    r("line", 3, 3, 18, 18, 2.6),
    p("line", "M12 3v18M3 12h18", { "stroke-opacity": ".45" }),
    c("mark", 7.4, 7.2, 2.1, { "stroke-width": "1.2" }),
    c("ink", 16.5, 8.7, 1.5),
    c("ink", 8.7, 16.3, 1.5),
    c("ink", 17, 17, 1.5)
  ]],
  radar: [8, [
    p("line", "M12 2.8 20.8 9.2 17.4 19.6H6.6L3.2 9.2Z"),
    p("mark", "M12 6.5 17.5 10 14.5 16.5H9.5L7.5 10.5Z", { "fill-opacity": ".85", "stroke-width": "1.4" })
  ]],
  railroad: [10, [
    p("line", "M2 15h20"),
    p("line", "M6 15c0-5 2-6 6-6s6 1 6 6"),
    c("ink", 2.8, 15, 1.6),
    c("line", 21.2, 15, 1.6),
    r("mark", 8, 12.2, 8, 5.6, 2.8, { "stroke-width": "1.5" })
  ]],
  requirement: [2, [
    r("line", 4, 3, 16, 18, 2.6),
    p("line", "M4 8.5h16"),
    r("accent", 4.8, 3.8, 14.4, 3.9, 1.6),
    p("line", "m7.5 13.5 1.8 1.8 3.2-3.4M14.5 14h2.5M7.5 18h9.5")
  ]],
  sankey: [12, [
    p("accent-line", "M4 6.5c7 0 8 7.5 16 7.5", { "stroke-width": "4.5", "stroke-linecap": "butt" }),
    p("faint", "M4 16.5c7 0 8-5.5 16-5.5", { "stroke-opacity": ".55", "stroke-width": "3", "stroke-linecap": "butt" }),
    p("line", "M3.5 3.5v6M3.5 14.5v4M20.5 8.5v8")
  ]],
  sequence: [2, [
    p("line", "M5.5 3v18M18.5 3v18", { "stroke-dasharray": "0.1 3.2" }),
    c("ink", 5.5, 8.5, 1.7),
    p("line", "M5.5 8.5h11.5"),
    p("line", "m15 6.4 2.3 2.1-2.3 2.1"),
    c("mark", 18.5, 15.5, 1.7, { "stroke-width": "1.2" }),
    p("line", "M18.5 15.5H7"),
    p("line", "m9 13.4-2.3 2.1L9 17.6")
  ]],
  state: [4, [
    c("ink", 5, 5, 2.3),
    p("line", "M5 7.3v3.5"),
    r("mark", 2, 11, 12.5, 6.5, 3.25),
    p("line", "M14.5 14.2h3.6"),
    c("line", 20.5, 14.2, 2.3),
    c("ink", 20.5, 14.2, 1)
  ]],
  swimlane: [11, [
    r("line", 3, 3, 18, 18, 2.4),
    p("line", "M3 9h18M3 15h18", { "stroke-opacity": ".45" }),
    r("ink", 5.5, 4.6, 6, 2.8, 1.4),
    r("mark", 11, 10.6, 7, 2.8, 1.4, { "stroke-width": "1" }),
    r("line", 7, 16.6, 6, 2.8, 1.4)
  ]],
  timeline: [11, [
    p("line", "M2.5 12h19M5.5 12V6.5M12 12v5.5M18.5 12V6.5"),
    c("ink", 5.5, 12, 1.9),
    c("mark", 12, 12, 2.3, { "stroke-width": "1.3" }),
    c("ink", 18.5, 12, 1.9),
    c("ink", 5.5, 5, 1.2),
    c("ink", 12, 19, 1.2),
    c("ink", 18.5, 5, 1.2)
  ]],
  treemap: [9, [
    r("line", 3, 3, 18, 18, 2.4),
    p("line", "M11.5 3v18M3 13.5h8.5M11.5 9.5H21M16.5 9.5V21"),
    r("accent", 3.8, 3.8, 6.9, 8.9, 1.4)
  ]],
  treeview: [4, [
    p("line", "M5 4v14.5M5 9h4.5M5 18.5h4.5M12 13.5h3"),
    c("ink", 5, 4, 1.8),
    r("mark", 9.5, 7, 11, 4, 2, { "stroke-width": "1.3" }),
    r("line", 9.5, 16.5, 9, 4, 2),
    p("line", "M11.8 11v2.5"),
    c("ink", 16.5, 13.5, 1.5)
  ]],
  usecase: [3, [
    c("line", 5.5, 6, 2.2),
    p("line", "M5.5 8.2v6M2.8 10.8h5.4M5.5 14.2l-2.4 4.6M5.5 14.2l2.4 4.6"),
    p("line", "M8.5 11.5h3"),
    e("mark", 16.5, 11.5, 5, 3.6, { "stroke-width": "1.5" })
  ]],
  venn: [7, [
    c("mark", 9, 12, 6.2, { "fill-opacity": ".85", "stroke-width": "1.5" }),
    c("line", 15, 12, 6.2)
  ]],
  wardley: [2, [
    p("line", "M3 3v18h18"),
    p("line", "M8 6.5 12.5 11.5 18 16.5M8 6.5l8 2", { "stroke-opacity": ".7" }),
    c("mark", 8, 6.5, 2.2, { "stroke-width": "1.4" }),
    c("ink", 12.5, 11.5, 1.6),
    c("ink", 18, 16.5, 1.6),
    c("ink", 16, 8.5, 1.6)
  ]],
  xychart: [8, [
    p("line", "M3 21h18"),
    r("line", 4.5, 12, 3.6, 9, 1.4),
    r("mark", 10.2, 5, 3.6, 16, 1.4, { "stroke-width": "1.4" }),
    r("line", 15.9, 9, 3.6, 12, 1.4)
  ]]
}
