/**
 * The stage: what the character knows of the page, as data (R-CHAR-04, R-CHAR-50). Each anchor (r10 §5) names a
 * target with a box and an outline in document px, read from the page's own layout when it loads, resizes, stops
 * scrolling or changes, never per frame. A drawn part's outline is the drawing's own (an edge's line, a node's
 * shape), so `trace` follows the line drawn and `become` takes the shape drawn.
 *
 * The browser reads it from the DOM (`Dom.ts`); tests and the frame bench lay a page out from its scenes
 * (`Layout.ts`). Verbs read only this.
 */
import * as Scene from "effect-diagram/Scene"
import * as Array from "effect/Array"
import * as Number from "effect/Number"

export interface Target {
  readonly anchor: string
  /** In document px. */
  readonly box: Scene.Box
  /** The part's shape or line, or the block's box, in document px. */
  readonly outline: Scene.Outline
  /** An open line (an edge): what `trace` rolls along. */
  readonly line: boolean
}

export interface Stage {
  readonly width: number
  readonly height: number
  /** The viewport in document px when it was read. */
  readonly view: Scene.Box
  /** Where the character comes out of the dock and goes back to. */
  readonly home: Scene.Point
  readonly target: (anchor: string) => Target | undefined
  /** A drawn block's parts in reading order (R-CHAR-07): what `draw` builds. */
  readonly order: (block: string) => ReadonlyArray<string>
}

/** A box as a rectangle's outline, clockwise from its top-left corner. */
export const boxOutline = (b: Scene.Box): Scene.Outline =>
  Scene.outline({ _tag: "Rect", id: "box", role: "decoration", x: b.x, y: b.y, width: b.width, height: b.height }, 4)

export const centre = (b: Scene.Box): Scene.Point => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 })

/** Past this width a box is a block, not a part: the character sits at its left end, as on a heading's edge. */
const WIDE = 160

/** Where the body sits on a target: on its top edge, at the left end of a wide box, else in the middle. */
export const seat = (t: Target, radius: number): Scene.Point => {
  const b = t.box
  const x = b.width > WIDE ? b.x + radius + 4 : b.x + b.width / 2
  return { x, y: b.y - radius }
}

/** The point of a target nearest to a point: where an arrow's tip touches it. */
export const nearest = (t: Target, p: Scene.Point): Scene.Point => {
  const b = t.box
  return {
    x: Number.clamp(p.x, { minimum: b.x, maximum: b.x + b.width }),
    y: Number.clamp(p.y, { minimum: b.y, maximum: b.y + b.height })
  }
}

/** How far a point is from a target's box: 0 inside. */
export const gap = (t: Target, p: Scene.Point): number => {
  const q = nearest(t, p)
  return Math.hypot(q.x - p.x, q.y - p.y)
}

/** A stage of fixed targets (tests, stills, the bench). */
export const fixed = (
  targets: ReadonlyArray<Target>,
  order: Readonly<Record<string, ReadonlyArray<string>>>,
  size: { readonly width: number; readonly height: number; readonly view: Scene.Box; readonly home: Scene.Point }
): Stage => {
  const byAnchor = new Map(Array.map(targets, (t) => [t.anchor, t] as const))
  return { ...size, target: (a) => byAnchor.get(a), order: (b) => order[b] ?? [] }
}
