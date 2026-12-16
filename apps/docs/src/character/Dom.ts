/**
 * The page as the character reads and touches it, in the browser (R-CHAR-50): the docs site's page, read here and
 * kept by the overlay (`Site.ts`). Anchors resolve to elements: a block by its id, a part by the `data-mark`s of its
 * marks inside its block (the build ships which marks draw each part, from draw.ts's `marksOf`), a `ui:` action by
 * its control. Reading (`read`) takes every anchor's box and outline in document px, in one pass, when the page
 * loads, resizes, stops scrolling or changes: never in a frame. A drawn part's outline is its element's own geometry,
 * as the browser measures it, mapped through its screen matrix.
 *
 * Touches put one class on an anchor's elements; the CSS animates it. A live board takes the character's grip, its
 * moves and its release as pointer events on the drawing it shows, where a reader's pointer would come.
 */
import * as Page from "effect-diagram/Page"
import * as Scene from "effect-diagram/Scene"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as String from "effect/String"
import type { Reading } from "./Geometry.ts"

type Point = Page.Point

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

/** The live board an anchor's part is on: the board island in its block, and the part's key on it. */
export const boardOf = (doc: Document, anchor: string) => {
  const [block, part] = splitAnchor(anchor)
  const island = doc.getElementById(block)?.querySelector("[data-island=\"Board\"]") ?? null
  return island === null || part === undefined ? Option.none() : Option.some({ island, part })
}

const POINTER = { pointerId: 7, pointerType: "mouse", isPrimary: true, button: 0, bubbles: true, cancelable: true }

/** A pointer event on the drawing a live board shows, at a point in document px, as a reader's pointer comes. */
export const pointer = (win: Window, island: Element, type: "pointerdown" | "pointermove" | "pointerup", at: Point) =>
  Option.map(
    Array.findFirst(island.querySelectorAll("svg.ed-root"), (s) => s.clientWidth > 0),
    (svg) => {
      const clientX = at.x - win.scrollX
      const clientY = at.y - win.scrollY
      const buttons = type === "pointerup" ? 0 : 1
      return svg.dispatchEvent(new PointerEvent(type, { ...POINTER, clientX, clientY, buttons }))
    }
  )

/** Whether an SVG shape's outline closes: every shape's but a line's, a polyline's and an open path's. */
const closes = (el: Element): boolean => {
  const tag = String.toLowerCase(el.tagName)
  return tag === "path" ? /z\s*$/i.test(el.getAttribute("d") ?? "") : tag !== "line" && tag !== "polyline"
}

const shown = (el: Element): boolean => {
  const r = el.getBoundingClientRect()
  return r.width > 0 || r.height > 0
}

/**
 * The element that gives a part its outline: a closed shape for a node, the longest open line for an edge. The
 * browser measures it along its own geometry (`SVGGeometryElement`), so every shape and path command reads alike.
 */
const shapeOf = (els: ReadonlyArray<Element>) => {
  const all = Array.flatMap(els, (el) => {
    const length = el instanceof SVGGeometryElement ? el.getTotalLength() : 0
    return el instanceof SVGGeometryElement && length > 0 ? [{ el, length, closed: closes(el) }] : []
  })
  const lines = Array.filter(all, (x) => !x.closed).sort((a, b) => b.length - a.length)
  return Option.getOrElse(Array.findFirst(all, (x) => x.closed), () => lines[0])
}

/** A shape's outline in document px: a point every 6 px along it (12 to 96), through its screen matrix. */
const outlineOf = (
  part: { readonly el: SVGGeometryElement; readonly length: number; readonly closed: boolean },
  sx: number,
  sy: number
): Scene.Outline | undefined => {
  const m = part.el.getScreenCTM()
  if (m === null) return undefined
  const n = Number.clamp(Math.ceil(part.length / 6), { minimum: 12, maximum: 96 })
  const points = Array.makeBy(n + 1, (i) => {
    const p = part.el.getPointAtLength((part.length * i) / n)
    return { x: m.a * p.x + m.c * p.y + m.e + sx, y: m.b * p.x + m.d * p.y + m.f + sy }
  })
  return Scene.polyline(points, { closed: part.closed })
}

/** Reads every anchor at once, in document px: a layout read, so it runs on load, resize, scroll end and change. */
export const read = (doc: Document, win: Window, anchors: ReadonlyArray<string>, marks: Marks): Reading => {
  const sx = win.scrollX
  const sy = win.scrollY
  const parts: Record<string, Page.Shape> = {}
  for (const anchor of anchors) {
    const els = Array.filter(elementsOf(doc, anchor, marks), shown)
    if (els.length === 0) continue
    let x0 = Infinity
    let y0 = Infinity
    let x1 = -Infinity
    let y1 = -Infinity
    for (const el of els) {
      const r = el.getBoundingClientRect()
      x0 = Math.min(x0, r.left + sx)
      y0 = Math.min(y0, r.top + sy)
      x1 = Math.max(x1, r.right + sx)
      y1 = Math.max(y1, r.bottom + sy)
    }
    const box = { x: x0, y: y0, width: x1 - x0, height: y1 - y0 }
    const part = String.includes(anchor, "#") ? shapeOf(els) : undefined
    const drawn = part === undefined ? undefined : outlineOf(part, sx, sy)
    parts[anchor] = drawn === undefined
      ? { box }
      : { box, outline: drawn.contours[0]?.points ?? [], closed: drawn.contours[0]?.closed ?? false }
  }
  const root = doc.documentElement
  const view = { x: sx, y: sy, width: win.innerWidth, height: win.innerHeight }
  return {
    snapshot: Page.snapshotOf(parts, view),
    width: Math.max(root.scrollWidth, view.width),
    height: Math.max(root.scrollHeight, view.height)
  }
}
