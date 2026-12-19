/**
 * Containers placing their children: each container's arrangement is a function of its children's sizes, so it runs
 * once when the container is laid out and again whenever a relation below it has moved something (re-place). A
 * container owns the places of the children it places, and a second owner of one fails with `Overconstrained`.
 */
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import { LayoutError } from "../../Solver.ts"
import { behind, extent, fit, type Laid, type Laying, type Relay, sameConstraints, sides, type Slot } from "./laid.ts"
import type * as N from "./node.ts"
import {
  isBackdrop,
  isBeside,
  isCanvas,
  isColumn,
  isGrid,
  isLocal,
  isOverlay,
  isPad,
  isQualify,
  isRelations,
  isRow,
  isZStack
} from "./node.ts"
import type { BoxAnchor } from "./visualTypes.ts"

/** Fails Stage 1: thrown inside it, caught where it is run and given back as the Effect's or Result's failure. */
export const fail = (
  reason: LayoutError["reason"],
  node: string,
  dimensions: ReadonlyArray<string>,
  owners: ReadonlyArray<string>,
  detail?: string
): never => {
  throw new LayoutError({ reason, node, dimensions, owners, ...(detail === undefined ? {} : { detail }) })
}

const SLOTS: Readonly<Record<string, Slot>> = {
  left: "x",
  centerX: "x",
  right: "x",
  width: "w",
  top: "y",
  centerY: "y",
  bottom: "y",
  height: "h"
}

/** The slot a dimension writes: left, centerX and right are all the node's x place. */
export const slotOf = (dimension: string): Slot => SLOTS[dimension] ?? "x"

/** What to call a node in a diagnostic: its id, else its first name, else its path. */
export const nameOf = (l: Laid): string => l.ownId ?? l.names[0] ?? (l.key === "" ? l.node._tag : l.key)

/** An owner claims one dimension of a node; a second owner of the same slot fails with `Overconstrained`. */
export const claim = (l: Laid, owner: string, dimension: string): void => {
  const slot = slotOf(dimension)
  const held = l.owner[slot]
  if (held !== undefined && held[0] !== owner) {
    fail("Overconstrained", nameOf(l), [held[1], dimension], [held[0], owner])
  }
  l.owner[slot] = [owner, dimension]
}

/** A container's label in diagnostics: its kind, and its id or first name when it has one. */
export const ownerLabel = (tag: string, l: Laid): string => {
  const id = l.ownId ?? l.names[0]
  return id === undefined ? tag : `${tag}#${id}`
}

/** The children a container lays out (its main content), in order. */
export const mains = (l: Laid): ReadonlyArray<Laid> => Array.filter(l.children, (c) => c.role === "main")

type Align = "start" | "center" | "end" | "stretch"
const CROSS: Readonly<Record<Align, readonly [string, string]>> = {
  start: ["top", "left"],
  center: ["centerY", "centerX"],
  end: ["bottom", "right"],
  stretch: ["top", "left"]
}

const offsetIn = (align: Align, room: number, size: number): number =>
  align === "center" ? (room - size) / 2 : align === "end" ? room - size : 0

/** A row's or a column's claims on its children. */
export const claimStack = (l: Laid, node: N.StackNode): void => {
  const across = isRow(node)
  const owner = ownerLabel(across ? "row" : "column", l)
  const [y, x] = CROSS[node.options.align ?? "start"]
  for (const c of mains(l)) {
    claim(c, owner, across ? "left" : x)
    claim(c, owner, across ? y : "top")
    if (node.options.align === "stretch") claim(c, owner, across ? "height" : "width")
  }
}

/** A row's or a column's children one after another, aligned across. */
const stack = (l: Laid, node: N.StackNode): void => {
  const o = node.options
  const across = isRow(node)
  const gap = o.gap ?? 0
  const kids = mains(l)
  const length = Array.reduce(kids, 0, (n, k) => n + (across ? k.width : k.height)) +
    gap * Number.max(0, kids.length - 1)
  const thick = Array.reduce(kids, 0, (n, k) => Number.max(n, across ? k.height : k.width))
  const [w, h] = fit(
    l.c,
    across ? o.width ?? length : o.width ?? thick,
    across ? o.height ?? thick : o.height ?? length
  )
  let at = 0
  for (const k of kids) {
    if (across) {
      k.x = at
      k.y = offsetIn(o.align ?? "start", h, k.height)
      at += k.width + gap
    } else {
      k.y = at
      k.x = offsetIn(o.align ?? "start", w, k.width)
      at += k.height + gap
    }
  }
  l.width = w
  l.height = h
}

const gapsOf = (gap: number | readonly [number, number] | undefined): readonly [number, number] =>
  gap === undefined ? [0, 0] : typeof gap === "number" ? [gap, gap] : gap

/** The columns of a grid. */
const columnsOf = (node: N.GridNode): number => Number.max(1, Math.floor(node.options.columns))

/** A grid's claims on its cells. */
export const claimGrid = (l: Laid, node: N.GridNode): void => {
  const owner = ownerLabel("grid", l)
  const [y, x] = CROSS[node.options.align ?? "start"]
  for (const c of mains(l)) {
    claim(c, owner, x)
    claim(c, owner, y)
  }
}

const runs = (sizes: ReadonlyArray<number>, shared: boolean): ReadonlyArray<number> => {
  const most = Array.reduce(sizes, 0, Number.max)
  return shared ? Array.map(sizes, () => most) : sizes
}

const starts = (sizes: ReadonlyArray<number>, gap: number): ReadonlyArray<number> =>
  Array.map(sizes, (_, i) => Number.sumAll(Array.take(sizes, i)) + gap * i)

/** A grid's cells in rows of `columns`, each column as wide as its widest cell and each row as tall as its tallest. */
const grid = (l: Laid, node: N.GridNode): void => {
  const n = columnsOf(node)
  const kids = mains(l)
  const rows = Math.ceil(kids.length / n)
  const [cg, rg] = gapsOf(node.options.gap)
  const widths = runs(
    Array.makeBy(
      Number.min(n, kids.length),
      (k) => Array.reduce(kids, 0, (m, c, i) => (i % n === k ? Number.max(m, c.width) : m))
    ),
    node.shared?.x ?? false
  )
  const heights = runs(
    Array.makeBy(
      rows,
      (r) => Array.reduce(kids, 0, (m, c, i) => (Math.floor(i / n) === r ? Number.max(m, c.height) : m))
    ),
    node.shared?.y ?? false
  )
  const xs = starts(widths, cg)
  const ys = starts(heights, rg)
  const align = node.options.align ?? "start"
  Array.forEach(kids, (c, i) => {
    const k = i % n
    const r = Math.floor(i / n)
    c.x = (xs[k] ?? 0) + offsetIn(align, widths[k] ?? 0, c.width)
    c.y = (ys[r] ?? 0) + offsetIn(align, heights[r] ?? 0, c.height)
  })
  const total = (sizes: ReadonlyArray<number>, gap: number) =>
    Number.sumAll(sizes) + gap * Number.max(0, sizes.length - 1)
  const [w, h] = fit(l.c, total(widths, cg), total(heights, rg))
  l.width = w
  l.height = h
}

/** Shares of a box a named spot is at. */
export const SPOT: Readonly<Record<BoxAnchor, readonly [number, number]>> = {
  topLeft: [0, 0],
  top: [0.5, 0],
  topRight: [1, 0],
  left: [0, 0.5],
  center: [0.5, 0.5],
  right: [1, 0.5],
  bottomLeft: [0, 1],
  bottom: [0.5, 1],
  bottomRight: [1, 1]
}

/** A z-stack's claims on its children. */
export const claimZ = (l: Laid, node: N.ZStackNode): void => {
  const owner = ownerLabel("zStack", l)
  const [u, v] = SPOT[node.anchor]
  for (const c of mains(l)) {
    claim(c, owner, u === 0 ? "left" : u === 1 ? "right" : "centerX")
    claim(c, owner, v === 0 ? "top" : v === 1 ? "bottom" : "centerY")
  }
}

/** Children on top of each other, each at the anchor of the box of the largest. */
const zStack = (l: Laid, node: N.ZStackNode): void => {
  const kids = mains(l)
  const [w, h] = fit(
    l.c,
    Array.reduce(kids, 0, (m, c) => Number.max(m, c.width)),
    Array.reduce(kids, 0, (m, c) => Number.max(m, c.height))
  )
  const [u, v] = SPOT[node.anchor]
  for (const c of kids) {
    c.x = (w - c.width) * u
    c.y = (h - c.height) * v
  }
  l.width = w
  l.height = h
}

/** A free container (canvas, overlay, relations, a scope): its children stay where they are; it holds them all. */
const free = (l: Laid, width?: number, height?: number): void => {
  const [ew, eh] = extent(l)
  const [w, h] = fit(l.c, width ?? ew, height ?? eh)
  l.width = w
  l.height = h
}

/** Padding's claim on its child, and the child moved in by it. */
const pad = (l: Laid, node: N.PadNode): void => {
  const s = sides(node.padding)
  const child = mains(l)[0]
  const [cw, ch] = child === undefined ? [0, 0] : [child.width, child.height]
  if (child !== undefined) {
    child.x = s.left
    child.y = s.top
  }
  const [w, h] = fit(l.c, cw + s.left + s.right, ch + s.top + s.bottom)
  l.width = w
  l.height = h
}

/** The unit vector of a direction (right when it has no length). */
export const unit = (d: { readonly x: number; readonly y: number }): readonly [number, number] => {
  const n = Math.hypot(d.x, d.y)
  return n === 0 || !globalThis.Number.isFinite(n) ? [1, 0] : [d.x / n, d.y / n]
}

/** A box's envelope about its centre along a unit direction: how far it reaches that way. */
export const reach = (w: number, h: number, ux: number, uy: number): number => (Math.abs(ux) * w + Math.abs(uy) * h) / 2

/** `that` beside `self`, their centres on the line along `direction`, touching (plus the gap). */
const beside = (l: Laid, node: N.BesideNode): void => {
  const self = l.children[0]
  const that = l.children[1]
  if (self === undefined || that === undefined) return
  const [ux, uy] = unit(node.direction)
  const far = reach(self.width, self.height, ux, uy) + node.gap + reach(that.width, that.height, ux, uy)
  const cx = self.width / 2 + ux * far
  const cy = self.height / 2 + uy * far
  const tx = cx - that.width / 2
  const ty = cy - that.height / 2
  const dx = -Number.min(0, tx)
  const dy = -Number.min(0, ty)
  self.x = dx
  self.y = dy
  that.x = tx + dx
  that.y = ty + dy
  free(l)
}

/** The room a backdrop's host leaves it: the host's size within the pair's constraints. */
const hosted = (l: Laid): readonly [width: number, height: number] => {
  const host = mains(l)[0]
  return fit(l.c, host?.width ?? 0, host?.height ?? 0)
}

/**
 * Lays a container's backdrop out again when what its host gives it has changed since it was laid out; `arrange` then
 * places the pair. Nothing else is laid out again as a container is placed.
 */
export const regrow = function*(l: Laid, relay: Relay): Laying<void> {
  if (!isBackdrop(l.node)) return
  const back = Option.getOrUndefined(Array.findFirst(l.children, (c) => c.role === "backdrop"))
  if (back === undefined) return
  const [w, h] = hosted(l)
  const within = behind(l.c, w, h)
  if (sameConstraints(back.c, within)) return
  const again = yield* relay(back.node, within)
  again.role = "backdrop"
  again.owner = back.owner
  again.c = within
  l.children[l.children.indexOf(back)] = again
}

/**
 * A backdrop behind its host: at least the host's size, more where it asks for more (a rectangle's own width or least
 * height); the pair takes the larger of the two, the host at its top left.
 */
const backdrop = (l: Laid): void => {
  const host = mains(l)[0]
  const back = Option.getOrUndefined(Array.findFirst(l.children, (c) => c.role === "backdrop"))
  const [w, h] = hosted(l)
  if (host !== undefined) {
    host.x = 0
    host.y = 0
  }
  l.width = Number.max(w, back?.width ?? 0)
  l.height = Number.max(h, back?.height ?? 0)
}

/**
 * A container placed again from its children's sizes; a leaf, a link or a custom layout stays where it is. Guards,
 * not a matcher, as each case reads the laid node: this runs for every container, again on every settling round.
 */
export const arrange = (l: Laid): void => {
  const node = l.node
  if (isRow(node) || isColumn(node)) return stack(l, node)
  if (isGrid(node)) return grid(l, node)
  if (isZStack(node)) return zStack(l, node)
  if (isCanvas(node)) return free(l, node.options.width, node.options.height)
  if (isOverlay(node) || isRelations(node) || isQualify(node) || isLocal(node)) return free(l)
  if (isPad(node)) return pad(l, node)
  if (isBeside(node)) return beside(l, node)
  if (isBackdrop(node)) backdrop(l)
}
