/**
 * A page with tours laid out from its blocks, for the character's tests and the frame bench (src/character/pages.ts
 * lists what each page offers): a column of boxes from the top, each drawing at its natural size with its parts where
 * it draws them (`Camera.toSpace`). Not the browser's layout, but the same kind of data, so every tour plays on known
 * geometry.
 */
import * as Camera from "effect-diagram/Camera"
import * as Page from "effect-diagram/Page"
import * as Scene from "effect-diagram/Scene"
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import type { Reading } from "../src/character/Geometry.ts"
import { type Block, documentBlocks, type Facts } from "../src/character/pages.ts"
import { type Drawing, matchDrawing } from "../src/draw.ts"
import type * as PageDoc from "../src/Page.ts"
import { isIcon, isText } from "./tags.ts"

const COLUMN = { x: 40, width: 720 }
const HEIGHTS: Readonly<Record<Block["kind"], number>> = {
  heading: 44,
  text: 96,
  code: 150,
  note: 80,
  blank: 60,
  diagram: 0,
  example: 150,
  shows: 300,
  region: 300
}

/** The scene a drawing shows in the column: the widest form that fits it, or its one width. */
export const sceneIn: (d: Drawing) => Scene.Scene = /*#__PURE__*/ matchDrawing({
  at: (d) => d.scene,
  forms: (d) => (Array.filter(d.forms, (f) => f.from <= COLUMN.width).at(-1) ?? d.forms[0]!).scene
})

/** Words or an icon: the marks a part's outline leaves out. */
const isUnoutlined = /*#__PURE__*/ Predicate.or(isText, isIcon)

/** An outline as a page shape's: its first contour's points, and whether that closes. */
const pageOutline = (o: Scene.Outline): Pick<Page.Shape, "outline" | "closed"> => ({
  outline: o.contours[0]?.points ?? [],
  closed: o.contours[0]?.closed ?? false
})

/**
 * A page laid out from its blocks: a column of boxes from the top, each drawing at its natural size with its parts
 * where it draws them (`Camera.toSpace`). Not the browser's layout, but the same kind of data, for tests and stills.
 */
export const layout = (facts: Facts, extra: ReadonlyArray<Block> = []): Reading => {
  const parts: Record<string, Page.Shape> = {}
  let y = 120
  for (const b of [...facts.blocks, ...extra]) {
    const scene = b.drawing === undefined ? undefined : sceneIn(b.drawing)
    const height = scene === undefined ? b.height ?? HEIGHTS[b.kind] : scene.height + (b.kind === "example" ? 160 : 30)
    const top = b.kind === "example" ? y + 160 : y
    parts[b.id] = {
      box: { x: COLUMN.x, y, width: scene === undefined ? COLUMN.width : Math.max(scene.width, 1), height }
    }
    for (const p of scene === undefined ? [] : Scene.parts(scene)) {
      const ms = Array.filter(scene?.marks ?? [], (m) => m.part === p.part || (m.parts ?? []).includes(p.part))
      const outlines = Array.flatMap(ms, (m) => (isUnoutlined(m) ? [] : [Scene.outline(m)]))
      // A closed shape for a node, else the longest line for an edge.
      const shape = Option.getOrElse(
        Array.findFirst(outlines, (o) => Array.some(o.contours, (c) => c.closed)),
        () => outlines.sort((a, c) => Scene.length(c) - Scene.length(a))[0]
      )
      const bounds = Scene.bounds(ms)
      const placed = shape === undefined
        ? undefined
        : Camera.toSpace({ x: COLUMN.x, y: top, scale: 1, rotate: 0 }, shape)
      parts[`${b.id}#${p.part}`] = {
        box: { x: bounds.x + COLUMN.x, y: bounds.y + top, width: bounds.width, height: bounds.height },
        ...(placed === undefined ? {} : pageOutline(placed))
      }
    }
    y += height + 24
  }
  const view = { x: 0, y: 0, width: 1280, height: 800 }
  const region = (id: string, dx: number, dy: number, width: number, height: number) => {
    const b = parts[id]?.box
    return b === undefined ? undefined : { box: { x: b.x + dx, y: b.y + dy, width, height } }
  }
  for (const name of facts.ui) {
    const shape = name === "search"
      ? region("gallery", 16, 12, 420, 40)
      : name === "play"
      ? region("play", 16, 12, 420, 40)
      : name === "play-out"
      ? region("play", 380, 60, 340, 220)
      : { box: { x: view.width - 76, y: view.height - 84, width: 40, height: 40 } }
    if (shape !== undefined) parts[`ui:${name}`] = shape
  }
  return { snapshot: Page.snapshotOf(parts, view), width: view.width, height: y + 200 }
}

/** The page's layout after an edit: its document's blocks as the edit leaves them. */
export const layoutAfter = (facts: Facts, doc: PageDoc.Page): Reading =>
  layout({ ...facts, doc, blocks: documentBlocks(doc, facts.own ?? {}) })
