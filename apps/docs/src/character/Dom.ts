/**
 * The page as the character reads and touches it, in the browser (R-CHAR-50). Anchors resolve to elements: a block
 * by its id, a part by the `data-mark`s of its marks inside its block (the build ships which marks draw each part,
 * from draw.ts's `marksOf`), a `ui:` action by its control. Reading (`read`) takes every target's box and outline in
 * document px, in one pass, when the page loads, resizes, stops scrolling or changes: never in a frame. A drawn part's
 * outline is its element's own geometry (path data, a rectangle, an ellipse) mapped through its screen matrix.
 *
 * Touches put one class on an anchor's elements; the CSS animates it.
 */
import * as Scene from "effect-diagram/Scene"
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as String from "effect/String"
import { polygon } from "./Shapes.ts"
import { boxOutline, type Stage, type Target } from "./Stage.ts"

/** The page's own controls a `ui:` anchor names. */
export const controls: Readonly<Record<string, string>> = {
  search: "#gallery input",
  play: "#play textarea",
  "play-out": "#play .out",
  dock: "#ch-dock",
  undo: "#ch-undo"
}

type Marks = Readonly<Record<string, ReadonlyArray<string>>>

/** An anchor's block, and its part after the `#`, if any. */
const splitAnchor = (a: string): readonly [string, string | undefined] =>
  Option.match(String.indexOf(a, "#"), {
    onNone: () => [a, undefined] as const,
    onSome: (i) => [String.slice(a, 0, i), String.slice(a, i + 1)] as const
  })

/** Every element an anchor names (in every form of a responsive drawing). */
export const elementsOf = (doc: Document, anchor: string, marks: Marks): ReadonlyArray<Element> => {
  if (String.startsWith(anchor, "ui:")) {
    const sel = controls[String.slice(anchor, 3)]
    const el = sel === undefined ? null : doc.querySelector(sel)
    return el === null ? [] : [el]
  }
  const [block, part] = splitAnchor(anchor)
  const el = doc.getElementById(block)
  if (el === null) return []
  if (part === undefined) return [el]
  const ids = new Set(marks[anchor] ?? [part])
  return Array.filter(el.querySelectorAll("[data-mark]"), (e) => ids.has(e.getAttribute("data-mark") ?? ""))
}

const num = (el: Element, name: string): number => Number(el.getAttribute(name) ?? 0) || 0

/** Path data as an outline: the first subpath, absolute or relative M, L, H, V, C, Q and Z. */
export const parsePath = (d: string): Scene.Outline | undefined => {
  const tokens = Option.getOrElse(String.match(d, /[MLHVCQZmlhvcqz]|-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/g), () => [])
  const pts: Array<number> = []
  let [i, cmd, x, y, sx, sy, closed] = [0, "", 0, 0, 0, 0, false]
  const n = () => Number(tokens[i++])
  const line = (bx: number, by: number) => {
    pts.push(x, y, bx, by, bx, by)
    ;[x, y] = [bx, by]
  }
  while (i < tokens.length) {
    if (/[A-Za-z]/.test(tokens[i]!)) cmd = tokens[i++]!
    const rel = cmd === String.toLowerCase(cmd)
    const [ox, oy] = rel ? [x, y] : [0, 0]
    switch (String.toUpperCase(cmd)) {
      case "M":
        if (pts.length > 0) return { points: pts, closed }
        ;[x, y] = [ox + n(), oy + n()]
        ;[sx, sy] = [x, y]
        pts.push(x, y)
        cmd = rel ? "l" : "L"
        break
      case "L":
        line(ox + n(), oy + n())
        break
      case "H":
        line((rel ? x : 0) + n(), y)
        break
      case "V":
        line(x, (rel ? y : 0) + n())
        break
      case "C": {
        const c = [ox + n(), oy + n(), ox + n(), oy + n(), ox + n(), oy + n()]
        pts.push(...c)
        ;[x, y] = [c[4]!, c[5]!]
        break
      }
      case "Q": {
        const [qx, qy, ex, ey] = [ox + n(), oy + n(), ox + n(), oy + n()]
        pts.push(
          x + (2 / 3) * (qx - x),
          y + (2 / 3) * (qy - y),
          ex + (2 / 3) * (qx - ex),
          ey + (2 / 3) * (qy - ey),
          ex,
          ey
        )
        ;[x, y] = [ex, ey]
        break
      }
      case "Z":
        if (x !== sx || y !== sy) line(sx, sy)
        closed = true
        break
      default:
        i++
    }
  }
  return pts.length >= 8 ? { points: pts, closed } : undefined
}

/** An SVG element's own outline in its user space. */
const localOutline = (el: Element): Scene.Outline | undefined => {
  const base = { id: "e", role: "decoration" as const }
  switch (String.toLowerCase(el.tagName)) {
    case "path":
      return parsePath(el.getAttribute("d") ?? "")
    case "rect": {
      const rect = {
        ...base,
        _tag: "Rect" as const,
        x: num(el, "x"),
        y: num(el, "y"),
        width: num(el, "width"),
        height: num(el, "height"),
        radius: num(el, "rx")
      }
      return Scene.outline(rect, 8)
    }
    case "ellipse":
    case "circle": {
      const r = num(el, "r")
      return Scene.outline({
        ...base,
        _tag: "Ellipse",
        cx: num(el, "cx"),
        cy: num(el, "cy"),
        rx: r || num(el, "rx"),
        ry: r || num(el, "ry")
      }, 12)
    }
    case "line":
      return polygon([num(el, "x1"), num(el, "y1"), num(el, "x2"), num(el, "y2")], false)
    default:
      return undefined
  }
}

interface Matrix {
  readonly a: number
  readonly b: number
  readonly c: number
  readonly d: number
  readonly e: number
  readonly f: number
}

const mapOutline = (o: Scene.Outline, m: Matrix, sx: number, sy: number): Scene.Outline => {
  const p = o.points
  const out = new globalThis.Array<number>(p.length)
  for (let i = 0; i + 1 < p.length; i += 2) {
    out[i] = m.a * p[i]! + m.c * p[i + 1]! + m.e + sx
    out[i + 1] = m.b * p[i]! + m.d * p[i + 1]! + m.f + sy
  }
  return { points: out, closed: o.closed }
}

const shown = (el: Element): boolean => {
  const r = el.getBoundingClientRect()
  return r.width > 0 || r.height > 0
}

/** The element that gives a part its outline: a closed shape for a node, the longest open line for an edge. */
const shapeOf = (els: ReadonlyArray<Element>): { readonly el: Element; readonly local: Scene.Outline } | undefined => {
  const all = Array.flatMap(els, (el) => {
    const local = localOutline(el)
    return local === undefined ? [] : [{ el, local, length: Scene.length(local) }]
  })
  const lines = Array.filter(all, (x) => !x.local.closed).sort((a, b) => b.length - a.length)
  return Option.getOrElse(Array.findFirst(all, (x) => x.local.closed), () => lines[0])
}

/**
 * Reads every anchor's target at once, in document px: the stage verbs read until the next read. A layout read,
 * so it runs on load, resize, scroll end and mutation, never in a frame.
 */
export const read = (
  doc: Document,
  win: Window,
  anchors: ReadonlyArray<string>,
  marks: Marks,
  order: Readonly<Record<string, ReadonlyArray<string>>>
): Stage => {
  const [sx, sy] = [win.scrollX, win.scrollY]
  const targets = new Map<string, Target>()
  for (const anchor of anchors) {
    const els = Array.filter(elementsOf(doc, anchor, marks), shown)
    if (els.length === 0) continue
    let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity]
    for (const el of els) {
      const r = el.getBoundingClientRect()
      ;[x0, y0, x1, y1] = [
        Math.min(x0, r.left + sx),
        Math.min(y0, r.top + sy),
        Math.max(x1, r.right + sx),
        Math.max(y1, r.bottom + sy)
      ]
    }
    const box = { x: x0, y: y0, width: x1 - x0, height: y1 - y0 }
    const part = String.includes(anchor, "#") ? shapeOf(els) : undefined
    const ctm = part === undefined ? null : (part.el as SVGGraphicsElement).getScreenCTM?.() ?? null
    const outline = part !== undefined && ctm !== null ? mapOutline(part.local, ctm, sx, sy) : boxOutline(box)
    targets.set(anchor, { anchor, box, outline, line: part !== undefined && ctm !== null && !part.local.closed })
  }
  const root = doc.documentElement
  const view = { x: sx, y: sy, width: win.innerWidth, height: win.innerHeight }
  return {
    width: Math.max(root.scrollWidth, view.width),
    height: Math.max(root.scrollHeight, view.height),
    view,
    home: { x: sx + view.width - 56, y: sy + view.height - 64 },
    target: (a) => targets.get(a),
    order: (b) => order[b] ?? []
  }
}
